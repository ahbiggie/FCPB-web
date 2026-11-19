# Production Code Review: Phase 2 Alignment (PRD v1.4 / BUILD_PROMPT v1.4)

**Review Reference:** P2-ALIGN-01  
**Scope:** ADR-005, D2 loyalty pooling level (`poolLevelFor`), D23 complete odometer excision, and Phase 2 fleet/vehicle infrastructure.  
**Review Standard:** `/home/SharpBlunT/projects/fcbt/production-code-review/SKILL.md` (8 AI-era rules + Engineering Bible: Van Vliet, Martin, McConnell).  

---

### 1. Verdict
**Merge** (after 2 rounds)

---

### 2. Review History & Findings

#### Round 1: Fix First
1. **Critical:** Request body `fleetId` shadowing in `fleet.controller.js` bypassed route station authorization.
2. **Major:** Missing `distinct: true` in `fleetService.listFleets` caused joined vehicle rows to inflate count and pagination.
3. **Major:** Unvalidated `productsUsed` in `createFleet` allowed arbitrary string injection into array column.
4. **Major:** Heuristic argument sniffing in `poolLevelFor` masked errors and risked misclassification.
5. **Major:** Integration test gaps for `GET /fleets`, individual fleet creation, and vehicle `poolLevel` evaluation.
6. **Minor:** Non-transactional vehicle creation and audit logging in `addVehicle`.
7. **Minor:** Non-finite / out-of-bounds `tankCapacityLitres` allowed for non-truck vehicles.

#### Round 2: Merge
All findings fully resolved and verified across 115 passing tests:
- Whitelisted and explicitly destructured request parameters in `addVehicle` and `addDriver`, making `fleetId` strictly derived from the route parameter. Added integration regression test verifying shadowing immunity.
- Added `distinct: true` to `FleetAccount.findAndCountAll` in `listFleets`.
- Enforced `productsUsed` array validation strictly against `VALID_PRODUCTS = ['PMS', 'AGO']`.
- Standardized `poolLevelFor(fleet, vehicle)` with canonical signature, strict object checks, and loud validation failures (no error masking).
- Wrapped `Vehicle.create` and `AuditLog.create` inside a managed Sequelize transaction.
- Added finite bounds checking (`1–60,000` litres) on `tankCapacityLitres`.
- Added HTTP integration tests in `tests/integration/fleet.test.js` asserting `GET /api/v1/fleets` pagination, individual fleet creation, haulage vs other `poolLevel` computation over HTTP, and request body shadowing prevention.


#### Critical (Security, Data Loss, Prod Risk)

* **`src/controllers/fleet.controller.js:208-213` & `232-237` — Cross-Station Tenant Isolation Bypass via Request Body Property Shadowing**
  * **What's wrong:** In both `addVehicle` and `addDriver`, `...req.body` is spread *after* `fleetId: fleet.id`:
    ```javascript
    const vehicle = await fleetService.addVehicle({
        fleetId: fleet.id,
        ...req.body,
        staffUserId: req.user.id,
        ip: req.ip,
    });
    ```
    If an HTTP client includes `fleetId` in the JSON request body (e.g. `POST /api/v1/fleets/1/vehicles` with payload `{"fleetId": 2, "plateNumber": "..."}`), `req.body.fleetId` overrides `fleet.id`. The station authorization check performed by `getAuthorizedFleet(req.params.id, req.user)` is completely bypassed: the vehicle or driver is created under the unauthorized fleet belonging to another station.
  * **Rule:** Rule 4 ("Every input is an attack") & Van Vliet (Station boundary isolation / authorization).
  * **Concrete fix:** Never spread raw `req.body` into domain service calls. Whitelist and explicitly destructure only allowed vehicle/driver attributes in the controller, ensuring `fleetId` is strictly derived from the authorized route parameter:
    ```javascript
    // In addVehicle (fleet.controller.js):
    const { plateNumber, vehicleType, usageCategory, make, colour, defaultProduct, tankCapacityLitres, photoUrl } = req.body;
    const vehicle = await fleetService.addVehicle({
        fleetId: fleet.id,
        plateNumber,
        vehicleType,
        usageCategory,
        make,
        colour,
        defaultProduct,
        tankCapacityLitres,
        photoUrl,
        staffUserId: req.user.id,
        ip: req.ip,
    });

    // In addDriver (fleet.controller.js):
    const { fullName, phone, vehicleIds, defaultVehicleId } = req.body;
    const driver = await fleetService.addDriver({
        fleetId: fleet.id,
        fullName,
        phone,
        vehicleIds,
        defaultVehicleId,
        staffUserId: req.user.id,
        ip: req.ip,
    });
    ```

---

#### Major (Correctness, Architecture, Verification)

* **`src/services/fleetService.js:570-576` — Incorrect Pagination Count Due to Missing `distinct: true` in `findAndCountAll`**
  * **What's wrong:** `listFleets` queries `FleetAccount.findAndCountAll` with a 1-to-many eager join (`include: [{ model: Vehicle, as: 'vehicles' }]`) without `distinct: true`. Sequelize executes `SELECT count("FleetAccount"."id") FROM "FleetAccounts" LEFT OUTER JOIN "Vehicles"`, which counts the joined vehicle rows rather than distinct fleet accounts. If 1 fleet has 10 vehicles, `total` reports 10 fleets, producing corrupted pagination counts and inflated page numbers.
  * **Rule:** Rule 1 ("No verification debt"), Van Vliet (Lifecycle correctness), McConnell (Defensive SQL construction).
  * **Concrete fix:** Add `distinct: true` to the query options in `listFleets`:
    ```javascript
    const { count, rows } = await FleetAccount.findAndCountAll({
        where,
        distinct: true,
        order: [['createdAt', 'DESC']],
        limit: safeLimit,
        offset,
        include: [{ model: Vehicle, as: 'vehicles', attributes: ['id', 'plateNumber', 'vehicleType', 'usageCategory'] }],
    });
    ```

* **`src/services/fleetService.js:140` — Unvalidated `productsUsed` Accepts Arbitrary Injected Strings**
  * **What's wrong:** In `createFleet`, `productsUsed` is accepted without validating whether its items are members of `VALID_PRODUCTS` (`['PMS', 'AGO']`). While `defaultProduct` in `addVehicle` is strictly validated, `productsUsed` in `createFleet` allows arbitrary strings (e.g. `['INVALID', '<script>']`) to be stored in the PostgreSQL string array column.
  * **Rule:** Rule 4 ("Every input is an attack") & McConnell (Defensive boundary validation).
  * **Concrete fix:** Validate all elements in `productsUsed` against `VALID_PRODUCTS`:
    ```javascript
    if (productsUsed) {
        if (!Array.isArray(productsUsed) || productsUsed.length === 0 || !productsUsed.every((p) => VALID_PRODUCTS.includes(p))) {
            throw new ValidationError(`productsUsed must contain only valid products (${VALID_PRODUCTS.join(', ')})`);
        }
    }
    ```

* **`src/services/fleetService.js:40-56` — Heuristic Parameter Sniffing and Silent Error Masking in `poolLevelFor`**
  * **What's wrong:** `poolLevelFor` uses heuristic sniffing (`arg1.ownerType !== undefined || arg1.operatingPattern !== undefined`) to guess parameter positions. If an unpopulated or partial fleet object is passed without those fields, argument assignment flips, `ownerType` evaluates to `null`, and the function silently returns `'fleet'`. An unpopulated relation on a company haulage vehicle will silently pool at the fleet level instead of failing loudly.
  * **Rule:** Rule 3 ("No error masking") & Martin (Smell: opacity and needless complexity).
  * **Concrete fix:** Adhere strictly to ADR-005 Decision 3 (`poolLevelFor(fleet, vehicle)`). Validate presence of inputs and throw a `TypeError` or `ValidationError` if either `fleet` or `vehicle` is missing or lacks required domain properties:
    ```javascript
    export function poolLevelFor(fleet, vehicle) {
        if (!fleet || typeof fleet !== 'object' || !vehicle || typeof vehicle !== 'object') {
            throw new TypeError('poolLevelFor requires valid fleet and vehicle domain objects');
        }
        const ownerType = fleet.ownerType;
        const usageCategory = vehicle.usageCategory;
        if (ownerType === 'company' && (usageCategory === 'road_transport' || usageCategory === 'haulage')) {
            return 'vehicle';
        }
        return 'fleet';
    }
    ```

* **`tests/integration/fleet.test.js` — Missing HTTP Integration Coverage for Fleet Listing, Individual Fleets, and Vehicle Pooling**
  * **What's wrong:**
    1. `GET /api/v1/fleets` (listFleets) does not have a single 200 OK integration test verifying returned data, pagination, and `poolLevel` over HTTP.
    2. `POST /api/v1/fleets` is only tested with `ownerType: 'company'`; `ownerType: 'individual'` is never tested over HTTP.
    3. Adding a vehicle to an individual fleet to verify `poolLevel: 'fleet'`, or adding a vehicle with `usageCategory: 'other'` to a company fleet over HTTP, is omitted.
  * **Rule:** Rule 5 ("Reproduce before fixing") & Van Vliet (Verification at integration level).
  * **Concrete fix:** Add integration tests in `fleet.test.js` asserting:
    1. `GET /api/v1/fleets` returns 200 with pagination and vehicle `poolLevel`.
    2. `POST /api/v1/fleets` with `ownerType: 'individual'` creates an individual fleet.
    3. Adding a haulage vehicle to an individual fleet evaluates `poolLevel: 'fleet'` in the response payload.

---

#### Minor (Style, Hygiene, Resilience)

* **`src/services/fleetService.js:358-388` — Non-Transactional Vehicle Creation and Audit Logging**
  * **What's wrong:** Unlike `createFleet` and `addDriver` which wrap record creation and audit logging in `sequelize.transaction(...)`, `addVehicle` writes `Vehicle.create` and `AuditLog.create` without a transaction. If audit log insertion fails, the vehicle is left without an audit record.
  * **Rule:** McConnell (Consistency across codebase) & Martin (ACID / transactional integrity).
  * **Concrete fix:** Wrap `Vehicle.create` and `AuditLog.create` inside `sequelize.transaction(async (t) => { ... })`.

* **`src/services/fleetService.js:351-356` — Missing Finiteness and Upper Bound Validation on Non-Truck `tankCapacityLitres`**
  * **What's wrong:** For non-truck/tanker vehicles, `tankCapacityLitres` is parsed with `Number(tankCapacityLitres)` and checked only with `isNaN(parsedCapacity) || parsedCapacity < 1`. Non-finite values like `Infinity` or absurdly large numbers (`1e15`) pass and cause database numeric overflow errors.
  * **Rule:** Rule 4 ("Every input is an attack") & McConnell (Defensive bounds checking).
  * **Concrete fix:** Use `!Number.isFinite(parsedCapacity) || parsedCapacity < 1 || parsedCapacity > 60000`.

---

### 3. Questions Author Must Answer Before Merge

1. In `src/controllers/fleet.controller.js:208` and `232`, was the use of `...req.body` an oversight, and have all other controllers been audited to ensure request body properties never shadow route-authorized identifiers?
2. In `src/services/fleetService.js:36-65`, what was the design rationale for dynamic argument sniffing in `poolLevelFor` rather than enforcing a clean canonical signature `poolLevelFor(fleet, vehicle)` as mandated by ADR-005?

---

### 4. What's Done Well

1. Clean, complete excision of odometer tracking (D23) across models, migrations, and services, verified with explicit negative test assertions (`odometerRequired: undefined`, `lastOdometerKm: undefined`).
2. Robust, fully reversible database migration with explicit PostgreSQL ENUM teardown (`DROP TYPE IF EXISTS`), confirmed via clean `migrate:undo` and `migrate` execution.
