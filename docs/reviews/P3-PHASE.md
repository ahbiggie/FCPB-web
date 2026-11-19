# Production Code Review Report: Phase Gate 3

- **Repository:** `fuel-customer-insight-api`
- **Branch:** `build/prd-v1.4`
- **Phase:** 3 (Numbered Stickers, Lookup Sessions & Offline Cache)
- **Scope:** Commits `750d2a0..HEAD` (Layers L1, L2, L3, L4: Schema, Services, Interface, Contract & Docs)
- **Baseline Commit:** `750d2a0` (`fix(fleets): complete phase 2 hardening and contract verification`)
- **Reviewer:** Independent Phase Gate Reviewer Subagent
- **Review Standard:** `/home/SharpBlunT/projects/fcbt/production-code-review/SKILL.md` (8 AI-era rules; Engineering Bible: Van Vliet, Martin, McConnell)
- **Specification:** PRD v1.4 (Section 3.1, Section 4 F3, F4, F15, Section 8, Section 10, Section 14 Phase 3 DoD)

---

## 1. Verdict

**Merge**

The entire Phase 3 build strictly adheres to PRD v1.4 specifications and the production code review standard. All 173 automated unit and integration tests pass cleanly across 29 test suites with zero skips or stubbed assertions. Database migrations are fully reversible and tested cleanly up and down. Concurrency safety is guaranteed via PostgreSQL row-level locks (`FOR UPDATE`) and database partial unique indexes. Edge security controls—including the 20/min upfront guessing rate limiter, 3-attempt plate confirmation lockout with audit logging, strict station boundary isolation, and NDPA 2023 privacy boundaries (omitting phone numbers from the offline cache)—are fully implemented and verified. The code is ready for Phase 4 (Fills & Loyalty Engine).

---

## 2. Findings

### Critical (Security, Data Loss, Prod Risk)
*None.*
- **Zero SQL / Type Injection Crashes:** All input boundaries validate positive integer types, signed 32-bit boundaries (`MAX_POSTGRES_INT = 2147483647`), and RFC 4122 UUID syntax before executing database operations, preventing PostgreSQL 22P02 crashes.
- **Upfront Guessing Rate Limiting:** Rate limiting of 20 lookups/min per staff user (`PRD F4-AC1`) triggers before database lookups, preventing brute-force enumeration of sticker numbers.
- **Row-Locked Serialization:** Concurrent bindings, sticker status updates, and plate confirmations are serialized via row-level locks (`SELECT ... FOR UPDATE`), preventing state-transition race conditions.
- **Privacy Boundary Enforced:** Customer and driver phone numbers are strictly excluded from the forecourt offline sticker cache (`PRD D13, F15-AC1`), protecting NDPA 2023 compliance.

### Major (Correctness, Architecture, Verification)
*None.* All major issues identified in preliminary layer reviews (L1–L4) have been completely resolved and verified:
- **L1 Virtual Getter:** `LookupSession.isConsumed` correctly checks `Boolean(this.getDataValue('consumedAt'))`, avoiding false positives on uninstantiated or unprojected instances.
- **L1 Column Width:** `LookupSession.userAgent` is backed by `TEXT` and defensively clamped to 1024 characters, eliminating mobile User-Agent `VARCHAR(255)` overflow risks.
- **L2 Plate Lockout Concurrency:** `verifyPlateConfirm` locks the `LookupSession` row (`FOR UPDATE`) in a managed transaction, guaranteeing atomic increment of `plateConfirmFailures` and preventing bypass of the 3-attempt lockout threshold.
- **L2 Vehicle Binding Lock:** `bindSticker` locks both `Sticker` and `Vehicle` rows (`FOR UPDATE`) within a transaction, and the database enforces a partial unique index `stickers_vehicle_id_active_unique` on active stickers.
- **L3 Defensive Body Fallback:** All mutating controller actions use `req.body || {}` to prevent unhandled V8 `TypeError` crashes on missing or non-JSON request bodies.
- **L3 Station Boundary Isolation:** `GET /offline/sticker-cache` prevents non-admin staff from accessing another station's cache via `?stationId=...`, returning HTTP 403 `AuthorizationError`.
- **L4 Contract Alignment:** OpenAPI 3.0.3 specification in `docs/openapi.yaml` accurately models all 9 endpoints, nested vehicle schemas, loyalty status objects, and error states.

### Minor (Style, Naming, Documentation)
1. **In-Memory Rate Limiting Scope (Scalability Observation)**
   - **File / Line:** [src/services/lookupService.js:27](file:///home/SharpBlunT/projects/fcbt/fuel-customer-insight-api/src/services/lookupService.js#L27)
   - **Rule:** Van Vliet (Maintainability & Scalability), Rule 7 (Write down the why).
   - **Detail:** `staffLookupAttempts` uses an in-memory `Map` with a sliding 60-second window. While ideal, zero-latency, and zero-dependency for the single-station pilot deployment (4 staff accounts), in a future horizontally clustered multi-process environment, rate limit state would need to be centralized in Redis or backed by `LookupSessions` startedAt timestamps.
   - **Action:** Retain for pilot; documented in Section 5 recommendations for future multi-station rollout.
2. **LookupCard Loyalty Section Stub (Forward Integration)**
   - **File / Line:** [src/services/lookupService.js:140-145](file:///home/SharpBlunT/projects/fcbt/fuel-customer-insight-api/src/services/lookupService.js#L140-L145)
   - **Rule:** McConnell (Defensive Programming), Van Vliet (Lifecycle).
   - **Detail:** `createLookupResponse` currently returns `{ poolLevel, openVouchers: [] }` for the `loyalty` block.
   - **Action:** Expected design separation for Phase 3; Phase 4 Loyalty Engine will dynamically populate active volume progress and claimable vouchers.

---

## 3. Verification of PRD Section 14 Phase 3 "Done When"

**PRD Requirement:**
> *"Lookup-session and plate-confirm tests pass incl. lost/void/unknown/expired and T18–T19."*

| Done When Criteria | Test File & Location | Status | Details |
|---|---|---|---|
| **Lookup-session tests pass** | `tests/unit/stickerService.test.js:356`<br>`tests/integration/stickerLookup.test.js:510` | **PASS** | `GET /lookup/:stickerNumber` creates `LookupSession` (UUID id, staffUserId, startedAt, 10m TTL expiresAt, userAgent), returns read-only vehicle card and `plateConfirmChars`. |
| **Unknown number handling** | `tests/unit/stickerService.test.js:393`<br>`tests/integration/stickerLookup.test.js:544` | **PASS** | Non-existent sticker number returns HTTP 404 `NotFoundError` ("Active sticker number 999 not found"); no internal data leaked. |
| **Unassigned number handling** | `tests/unit/stickerService.test.js:393`<br>`tests/integration/stickerLookup.test.js:544` | **PASS** | Unassigned sticker returns HTTP 404 `NotFoundError`; no vehicle card created or exposed. |
| **Lost sticker handling** | `tests/unit/stickerService.test.js:303, 393`<br>`tests/integration/stickerLookup.test.js:365, 544` | **PASS** | Lost sticker returns HTTP 404 on lookup. Session verification against a lost sticker returns HTTP 422. Vehicle is freed for rebinding. |
| **Void sticker handling** | `tests/unit/stickerService.test.js:303, 393`<br>`tests/integration/stickerLookup.test.js:365, 544` | **PASS** | Void sticker returns HTTP 404 on lookup. Session verification against a void sticker returns HTTP 422. Old number cannot be rebound or reused. |
| **Expired session handling** | `tests/unit/stickerService.test.js:546`<br>`tests/integration/stickerLookup.test.js:636` | **PASS** | Lookup sessions older than 10 minutes evaluate `isExpired: true` and are rejected with HTTP 422 `UnprocessableEntityError`. |
| **T18 Plate confirmation mismatch & 3-attempt lockout** | `tests/unit/stickerService.test.js:483`<br>`tests/integration/stickerLookup.test.js:647` | **PASS** | Sticker 023 looked up; plate ends `KD7`. Mismatched plate (`KD1`) rejected with HTTP 422 ("failure 1 of 3"). Second mismatch (`XYZ`) rejected with HTTP 422 ("failure 2 of 3"). Third mismatch (`KD9`) locks out session with HTTP 422 and generates immutable `AuditLog` (`LOOKUP_SESSION_LOCKED_OUT`). Subsequent attempts (even with correct `KD7`) reject with HTTP 422. |
| **T19 Zero-padding & integer normalization** | `tests/unit/stickerService.test.js:136, 152`<br>`tests/integration/stickerLookup.test.js:535` | **PASS** | Lookups of `0023`, `23`, and `023` resolve identically to integer 23. `formattedNumber` displays zero-padded to at least 3 digits (`023`), widening past 999 (`1250`). |

**Conclusion:** All Phase 3 "Done When" acceptance criteria are 100% satisfied.

---

## 4. Architecture, Concurrency & Security Audit

### 4.1 Cross-Commit Issues & Architectural Integrity
- **Layer Separation:**
  - **Routes** (`src/routes/sticker.routes.js`, `lookup.routes.js`, `offline.routes.js`): Strict declaration of endpoint paths, RBAC middlewares (`requireRole`), and controller bindings. Route ordering is strictly maintained (e.g., `/qr/:token` before `/:stickerNumber`; `/ranges` before `/:number`).
  - **Controllers** (`src/controllers/sticker.controller.js`, `lookup.controller.js`, `offline.controller.js`): Pure presentation/HTTP adapters. Input sanitization with defensive body guards (`req.body || {}`), parameter validation, error delegation via `next(err)`, and structured JSON responses.
  - **Domain Services** (`src/services/stickerService.js`, `lookupService.js`, `offlineCacheService.js`): All business rules, transaction boundaries, row-level locks, rate limiting, and audit logging live entirely in domain services.
  - **Models** (`src/models/Sticker.js`, `LookupSession.js`, `index.js`): Clean Sequelize models with data integrity validations, zero-padded virtual formatting, and normalized associations.
- **Reuse Before Writing (Rule 2):**
  - Pure domain function `poolLevelFor(fleet, vehicle)` is reused directly from `fleetService.js`.
  - `parseStickerNumber` and `formatStickerNumber` are centralized in `stickerService.js` and imported into `lookupService.js`.
  - `extractPlateConfirmChars` is centralized in `lookupService.js` and shared with `offlineCacheService.js`.
  - Input validation relies on `validators.js` (`validatePositiveInt`).
  - Standardized error hierarchy (`AppError`, `ValidationError`, `NotFoundError`, `ConflictError`, `UnprocessableEntityError`, `RateLimitError`, `AuthorizationError`) is reused across all layers.

### 4.2 Concurrency & Row-Level Locking Audit
- **Sticker Binding (`bindSticker`):**
  - Managed database transaction locks both `Sticker` (`lock: t.LOCK.UPDATE`) and `Vehicle` (`lock: t.LOCK.UPDATE`).
  - Prevents race conditions where two supervisors attempt to bind the same sticker to different vehicles, or bind different stickers to the same vehicle simultaneously.
  - Supported at the database engine level by partial unique index `stickers_vehicle_id_active_unique` on `"Stickers" ("vehicleId") WHERE "status" = 'active' AND "vehicleId" IS NOT NULL`.
- **Sticker Status Transitions (`updateStickerStatus`):**
  - Sticker row locked with `lock: t.LOCK.UPDATE`.
  - Prevents double-marking or race conditions between concurrent status updates. Marking `lost` or `void` automatically satisfies partial index exclusion, immediately freeing the vehicle for rebinding.
- **Lookup Session Verification (`verifyPlateConfirm`):**
  - `LookupSession` row is locked with `lock: t.LOCK.UPDATE` via `findByPk` without outer joins (avoiding PostgreSQL `42P17` errors).
  - Parallel confirmation requests are strictly serialized; `plateConfirmFailures` increments atomically; 3-failure lockout threshold cannot be bypassed via concurrent requests.

### 4.3 Edge Security & Anti-Fraud Audit
- **F4-AC1 Guessing Rate Limit:**
  - Max 20 lookups per minute per staff user.
  - Evaluated **before** database querying in `recordAndCheckLookupRateLimit(staffUserId)`.
  - Rapid invalid sticker number guessing is blocked with HTTP 429 `RateLimitError`, preventing sticker number enumeration attacks.
- **T18 / F4-AC3 Brute-Force Plate Confirmation Defense:**
  - Plate confirmation requires the last 3 alphanumeric characters of the vehicle plate (`case-insensitive`).
  - Exactly 3 failed attempts per session permanently lock out the session.
  - Generates immutable `AuditLog` entry with action `LOOKUP_SESSION_LOCKED_OUT`, recording staff actor, vehicle ID, expected plate, attempted characters, and IP address.
- **D12 Station Boundary Isolation:**
  - Supervisors and managers can only access offline cache for their assigned station (`req.user.stationId`).
  - Query parameter `?stationId=...` requesting a foreign station returns HTTP 403 `AuthorizationError` for non-admin users.
- **D13 & F15-AC1 NDPA 2023 Privacy Boundary:**
  - `getActiveStickerCache` explicitly projects only non-sensitive columns (`attributes: ['id', 'companyName', 'ownerType', 'operatingPattern']` on `FleetAccount`, `['id', 'fullName']` on `Driver`).
  - Customer and driver phone numbers are strictly omitted from the offline cache payload.
- **D21 Sticker Lifecycle Immutability:**
  - `stickerNumber` is unique forever.
  - Lost or void stickers can never be reactivated, rebound, or deleted.

### 4.4 Database Migration Reversibility
- Migration `20261119000002-create-stickers-and-lookup-sessions.js`:
  - `up`: Creates `Stickers` table, status ENUM, indexes, partial unique index `stickers_vehicle_id_active_unique`, `LookupSessions` table, UUID primary key, foreign keys (`CASCADE` on delete for sessions), and composite indexes (`lookup_sessions_staff_started_idx`, `lookup_sessions_sticker_expires_idx`, `lookup_sessions_expires_at_idx`).
  - `down`: Drops `LookupSessions`, drops partial index `stickers_vehicle_id_active_unique`, drops `Stickers` table, drops ENUM type `"enum_Stickers_status"`.
  - Migration rollback and re-apply executed cleanly and verified via `npm run migrate:undo && npm run migrate`.

### 4.5 Test Suite Integrity & Zero Cheating Check
- Total tests: **173 passing tests** across 29 test suites.
- Test skips: **0 `.skip`**, **0 `.only`**, **0 `.todo`** across all test files.
- Test validity: Every test executes real assertions (`assert.equal`, `assert.strictEqual`, `assert.ok`, `assert.rejects`), performing real HTTP operations against the Express application and real transactions against PostgreSQL.

---

## 5. Recommendations for Phase 4 (Fills & Loyalty Engine)

As the project transitions to Phase 4 (`Purchase` changes, `LoyaltyRule`, `RewardVoucher`, caps, duplicate fill blocks, `POST /purchases`, `POST /purchases/sync`, and manager review queue), ensure the following integration points are implemented:

1. **Atomic Consumption of `LookupSession` on Fill Submission:**
   - In `POST /api/v1/purchases` (`PRD F4-AC2`), `purchaseService.createPurchase` must call `verifyPlateConfirm` within its transaction, verify `session.isConsumed === false`, and atomically mark `consumedAt = new Date()` with `session.save({ transaction: t })`.
   - Ensure that a session cannot be re-used across two concurrent purchase requests.
2. **Forecourt Guardrails & Caps (F4-AC4, F4-AC5):**
   - Implement litre cap check: `tankCapacityLitres * 1.05` when defined on `Vehicle`, or fallback to `VehicleCap` by vehicle type.
   - Implement duplicate fill block: reject fills for the same vehicle within 30 minutes (`HTTP 409 Conflict`), requiring manager override with mandatory reason.
3. **Loyalty Snapshotting & Dynamic Progress Calculation (ADR-001, ADR-005, Section 6):**
   - Snapshot `poolLevel` (`'vehicle'` vs `'fleet'`) directly onto the `Purchase` record at creation time.
   - Populate the `loyalty` response block in `createLookupResponse` with live calculated progress towards threshold (PMS: 500L -> 10L voucher, AGO: 1000L -> 15L voucher) and list of unredeemed `RewardVoucher` records.
4. **Offline Batch Sync Verification (`POST /api/v1/purchases/sync`, F15-AC4):**
   - Re-verify plate confirmation on the server side without a lookup session.
   - Fills violating caps or duplicate windows must be routed to `reviewStatus = 'pending_review'` for Manager action rather than rejected outright.
5. **Scheduled Cleanup of Expired Sessions (Phase 5 Prep):**
   - Utilize existing index `lookup_sessions_expires_at_idx` to build a lightweight daily pruning job in Phase 5 to purge expired unconsumed lookup sessions older than 30 days.

---
*Report certified by Independent Phase Gate Reviewer on 19 November 2026.*
