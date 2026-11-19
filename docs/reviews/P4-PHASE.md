# Production Code Review Report: Phase Gate 4

- **Repository:** `fuel-customer-insight-api`
- **Branch:** `build/prd-v1.4`
- **Phase:** 4 (Fills, Purchases & Loyalty Engine)
- **Scope:** Commits `afa239a..HEAD` (Layers L1, L2, L3, L4: Schema, Domain Services, Interface/Controllers/Routes, Contract & Documentation)
- **Baseline Commit:** `afa239a` (`docs(reviews): certify Phase Gate 3 review for numbered stickers and lookup sessions`)
- **Reviewer:** Independent Phase Gate Reviewer Subagent
- **Review Standard:** `.claude/skills/production-code-review/SKILL.md` (8 AI-era rules; Engineering Bible: Van Vliet, Martin, McConnell)
- **Specification:** PRD v1.4 (Sections 3.1, 6, 7, 8.1, 14 Phase 4 DoD; Decisions D1–D14, D17, D22, D23; ADR-001, ADR-004, ADR-005)
- **Report Path:** `/home/SharpBlunT/projects/fcbt/fuel-customer-insight-api/docs/reviews/P4-PHASE.md`

---

## 1. Verdict

**Merge**

The entire Phase 4 codebase strictly adheres to the PRD v1.4 specification, architectural decision records (ADR-001, ADR-004, ADR-005), and the production code review standard. All 252 automated tests pass cleanly across 44 test suites with zero skipped tests, zero test exclusions (`.only`), and zero test stubbing. Database migration `20261119000003-create-loyalty-rules-vouchers-and-purchases.js` is fully reversible and tested up and down cleanly. Concurrency safety is enforced at both the database engine level via PostgreSQL partial unique indexes (`reward_vouchers_vehicle_product_open_idx` and `reward_vouchers_fleet_product_open_idx`) and the application layer via `SELECT ... FOR UPDATE` row locks on `Vehicle` and `FleetAccount` records. Fuel volumes and financial computations use pure integer centilitres and integer kobo arithmetic without floating-point drift. Multi-station tenant isolation and confidential landed fuel cost (`unitCost`) protection (PRD F5-AC2) are strictly enforced across all read, list, review, and void operations. The codebase is production-ready and cleared for Phase 5 (Notifications & Jobs).

---

## 2. Findings

### Critical (Security, Data Loss, Prod Risk)
*None.*
- **Zero Race Condition Vulnerabilities:** Concurrent purchases for the same vehicle or fleet account are serialized under database row-level locks (`lock: t.LOCK.UPDATE`). PostgreSQL partial unique indexes unconditionally prevent duplicate open vouchers per entity and product at the database storage engine layer (PRD F6-AC3, D8, T11).
- **Zero Financial / Volume Precision Drift:** All fuel volume calculations and currency amounts are processed strictly in integer centilitres (1 L = 100 cl) and integer kobo (1 NGN = 100 kobo), with single-point half-up rounding on output formatting (ADR-004).
- **Tenant Boundary Isolation:** Cross-station access is strictly barred under row lock across `reviewPurchase`, `voidPurchase`, and `getPurchaseById`. Station 2 managers attempting to review or void Station 1 purchases receive HTTP 403 `AuthorizationError` (PRD Section 3.1, D12).
- **Landed Cost Data Leakage Prevented:** Confidential landed cost (`unitCost`) is stripped at the domain boundary for non-admin users, completely protecting station profit margins from supervisor and manager disclosure across `createPurchase`, `listPurchases`, `getReviewQueue`, and `getPurchaseById` (PRD F5-AC2).
- **Plate Confirmation Lockout Protected:** Plate verification failure counters and session lockouts commit in an isolated transaction before purchase processing, preventing lockout evasion via purchase rollback (PRD F4-AC3, D22).

### Major (Correctness, Architecture, Verification)
*None.* All major issues identified in preliminary layer reviews (L1–L4) have been completely resolved and verified:
- **L1 Margin Protection:** Removed erroneous fallback of `unitPrice` to `unitCost` in `Purchase.beforeValidate` hook.
- **L1 Column Precision:** Expanded `unitPrice` and `totalAmount` in `Purchases` to `DECIMAL(14,2)` in migration and models.
- **L1 Expiry Virtual:** `RewardVoucher.isOpen` virtual getter verified against both `status === 'open'` and `expiresAt >= now`.
- **L2 Unique Index Crash Prevention on Void:** `voidPurchase` checks for existing open vouchers under row lock. When an open voucher already exists, the restored voucher is withheld from `'open'` status and audited as `VOUCHER_RESTORE_BLOCKED_OPEN_EXISTS` per PRD F11-AC3, eliminating PostgreSQL unique constraint violation crashes.
- **L2 Offline Sync Plate Verification:** `syncOfflineFills` forwards and verifies `plateConfirm` for offline fills against normalized plate characters, routing mismatches to `reviewStatus: 'pending_review'`.
- **L2 Offline Timestamp Validation:** Offline sync strictly validates `capturedAt` against station `offlineMaxAgeHours` (24h) and future timestamps, flagging violations for manager review.
- **L2 Calendar Month Windowing:** `computeProgress` applies true calendar month subtraction (`setMonth(now.getMonth() - windowMonths)`) and strict greater-than filtering (`purchasedAt > windowStart`) per Decision D7.
- **L2 Expired Voucher Handling:** `evaluateLoyalty` transitions chronologically expired open vouchers to `'expired'` on the fly, immediately unblocking eligible voucher issuance without waiting for midnight cron.
- **L3 Admin Cross-Station Aggregation:** Admin querying without `?stationId=` evaluates `stationId = null`, unlocking cross-station reporting while non-admin staff remain strictly pinned to `req.user.stationId`.
- **L3 Pagination Contract:** Added support for `?page=` and `?limit=` query parameters across list endpoints.
- **L4 OpenAPI Contract Synchronization:** Aligned schemas (`RewardVoucher`, `SyncBatchItem`, `SyncBatchResponse`, `PurchaseCreateResponse`) and error definitions across API and Web repositories.

### Minor (Style, Naming, Documentation)
1. **Index Name Consistency between Documentation and Migration**
   - **File / Line:** [docs/BUILD_NOTES.md:86-87](file:///home/SharpBlunT/projects/fcbt/fuel-customer-insight-api/docs/BUILD_NOTES.md#L86-L87) vs [migrations/20261119000003-create-loyalty-rules-vouchers-and-purchases.js:191-199](file:///home/SharpBlunT/projects/fcbt/fuel-customer-insight-api/migrations/20261119000003-create-loyalty-rules-vouchers-and-purchases.js#L191-L199)
   - **Rule:** Rule 7 (Write down the why), McConnell (Self-Documenting Code).
   - **Detail:** `docs/BUILD_NOTES.md` references index names `reward_vouchers_vehicle_open_unique` and `reward_vouchers_fleet_open_unique`, whereas the migration creates them as `reward_vouchers_vehicle_product_open_idx` and `reward_vouchers_fleet_product_open_idx`. The index definitions, expressions, and database partial predicates (`WHERE status = 'open' AND "poolLevel" = ...`) are identical and enforce the exact invariant, but documentation should reflect the physical database identifier.
   - **Fix:** Update `docs/BUILD_NOTES.md` to reference `reward_vouchers_vehicle_product_open_idx` and `reward_vouchers_fleet_product_open_idx`.
2. **Service File Naming (`loyaltyService.js` vs `loyaltyEngine.js`)**
   - **File / Line:** [src/services/loyaltyService.js](file:///home/SharpBlunT/projects/fcbt/fuel-customer-insight-api/src/services/loyaltyService.js) vs [docs/BUILD_NOTES.md:91](file:///home/SharpBlunT/projects/fcbt/fuel-customer-insight-api/docs/BUILD_NOTES.md#L91)
   - **Rule:** McConnell (Naming Conventions), Van Vliet (Maintainability).
   - **Detail:** The domain service is named `loyaltyService.js` (consistent with `purchaseService.js`, `fleetService.js`, `lookupService.js`), whereas `docs/BUILD_NOTES.md:91` and Phase 4 prompt refer to `loyaltyEngine.js`.
   - **Fix:** Maintain `src/services/loyaltyService.js` as the canonical implementation; update documentation or provide a trivial export wrapper `src/services/loyaltyEngine.js` re-exporting `loyaltyService.js` for alias compatibility.
3. **Forecourt Card Loyalty Enrichment (Forward Enhancement)**
   - **File / Line:** [src/services/lookupService.js:141-144](file:///home/SharpBlunT/projects/fcbt/fuel-customer-insight-api/src/services/lookupService.js#L141-L144)
   - **Rule:** McConnell (Defensive Programming), Van Vliet (Lifecycle).
   - **Detail:** `lookupService.createLookupResponse` returns `{ poolLevel, openVouchers: [] }` in the `loyalty` block. In Phase 5 web app integration, calling `getOpenVouchersForCard` and `computeProgress` directly inside `lookupSticker` will dynamically display claimable vouchers on the forecourt card before purchase submission.
   - **Fix:** Scheduled for Phase 5 frontend/API integration.

---

## 3. Verification of PRD Section 14 Phase 4 Definition of Done

**PRD Requirement:**
> *"All Section 6.4 tests pass incl. concurrency T11, offline T15–T16 and pooling T20–T24"*

| # | PRD Scenario | Implementation & Verification | Result |
|---|---|---|---|
| **T1** | PMS fleet buys 499 L | `tests/unit/loyaltyEngine.test.js:270`<br>Asserts `purchase.poolLevel === 'fleet'`, `voucherIssued === null`, `progressLitres === 499`. Direct DB query confirms 0 open vouchers. | **PASS** |
| **T2** | Then buys 1 L more | `tests/unit/loyaltyEngine.test.js:311`<br>Fills 499 L then 1 L. Asserts 5 L PMS voucher issued, `status === 'open'`, `progressLitres === 0`. | **PASS** |
| **T3** | Fleet buys 1,200 L PMS in one fill, no open voucher | `tests/unit/loyaltyEngine.test.js:366`<br>Asserts exactly one 5 L voucher issued; carry-over `progressLitres === 700`. | **PASS** |
| **T4** | Open PMS voucher exists, fleet buys another 600 L | `tests/unit/loyaltyEngine.test.js:402`<br>Asserts `voucherIssued === null` (no stacking, D8); carry-over progress accumulates to 1,300 L. Exactly 1 open voucher in DB. | **PASS** |
| **T5** | T4 then redeems voucher on a 40 L fill | `tests/unit/loyaltyEngine.test.js:450`<br>40 L fill with `applyVoucher: true`. Asserts discountLitres = 5, paidLitres = 35, charged ₦36,750. Voucher redeemed; next voucher issued immediately; progress = 835 L. | **PASS** |
| **T6** | Voucher applied to a 3 L fill | `tests/unit/loyaltyEngine.test.js:521`<br>Asserts discountLitres = 3, paidLitres = 0, netAmount = 0. Voucher marked redeemed, remaining 2 L forfeited (D9). | **PASS** |
| **T7** | AGO 900 L + PMS 600 L | `tests/unit/loyaltyEngine.test.js:567`<br>Buys 900 L AGO and 600 L PMS. Asserts 1 PMS voucher issued (progress 100); 0 AGO vouchers issued (progress 900). Products never combine (D6). | **PASS** |
| **T8** | Litres bought 13 months ago | `tests/unit/loyaltyEngine.test.js:625`<br>Inserts 300 L at 13 months ago and 150 L at 2 months ago. Asserts derived progress = 150 L. Rolling 12-month window enforced (D7). | **PASS** |
| **T9** | Voucher not used in 30 days | `tests/unit/loyaltyEngine.test.js:678`<br>`processVoucherExpirations` marks expired voucher (`status: 'expired'`); subsequent re-evaluation issues next voucher immediately from carried-over litres. | **PASS** |
| **T10** | PMS voucher applied to an AGO fill | `tests/unit/loyaltyEngine.test.js:737`<br>Applying PMS voucher on AGO fill is rejected with HTTP 422 `UnprocessableEntityError`. | **PASS** |
| **T11** | Two simultaneous fills cross the threshold | `tests/unit/loyaltyEngine.test.js:776`<br>`Promise.all` executes two concurrent 260 L fills (total 520 L) under row locks. Exactly 1 open voucher issued; remaining progress = 20 L. | **PASS** |
| **T12** | Purchase that redeemed a voucher is voided | `tests/unit/loyaltyEngine.test.js:829`<br>`voidPurchase` marks purchase voided with reason; restored unexpired voucher back to `status: 'open'`, clearing redeemed purchase ID. | **PASS** |
| **T13** | Free voucher litres | `tests/unit/loyaltyEngine.test.js:884`<br>50 L fill with 5 L voucher discount records paidLitres = 45 L. Derived progress reflects 45 L; free litres strictly non-qualifying. | **PASS** |
| **T14** | Truck with tankCapacityLitres 200 logs 215 L | `tests/unit/loyaltyEngine.test.js:949`<br>Litre cap = 200 * 1.05 = 210 L. Fill of 215 L rejected with 422 for supervisor; succeeds for manager with override reason (F4-AC4). | **PASS** |
| **T15** | Offline fill synced; same vehicle already filled 10 min earlier | `tests/unit/loyaltyEngine.test.js:995`<br>Offline sync detects 30-minute duplicate fill. Saved with `reviewStatus = 'pending_review'`; zero loyalty progress credited until approved. | **PASS** |
| **T16** | Offline fill approved by Manager | `tests/unit/loyaltyEngine.test.js:1053`<br>Manager approves pending fill. Purchase transitioned to `approved`; loyalty engine evaluated; milestone voucher issued. | **PASS** |
| **T17** | Purchase posted with an already-used lookup session | `tests/unit/loyaltyEngine.test.js:1112`<br>Second purchase reusing same session rejected with HTTP 422 `UnprocessableEntityError` ("Lookup session has already been used"). | **PASS** |
| **T18** | Sticker 023 looked up, plate ends KD7 but supervisor types KD1 | `tests/unit/loyaltyEngine.test.js:1153`<br>Mismatched plate attempts rejected with 422 ("failure 1 of 3", "failure 2 of 3"). Third failure locks session with audit log (`LOOKUP_SESSION_LOCKED_OUT`). | **PASS** |
| **T19** | Lookup of number 0023, 23 and 023 | `tests/unit/loyaltyEngine.test.js:1198`<br>Integer normalization parses `0023`, `23`, and `023` to integer sticker number 23. | **PASS** |
| **T20** | Company fleet, two haulage trucks (600 L + 400 L) | `tests/unit/loyaltyEngine.test.js:1212`<br>Company haulage trucks pool at vehicle level (D2). Truck A earns vehicle-level voucher (progress 100); Truck B progress 400; 0 fleet vouchers. | **PASS** |
| **T21** | Individual-owned fleet, two haulage trucks (300 L + 250 L) | `tests/unit/loyaltyEngine.test.js:1319`<br>Individual fleet haulage trucks pool at fleet level (D2). Combined 550 L issues 1 fleet-level voucher (progress 50). | **PASS** |
| **T22** | Truck B tries to redeem truck A’s vehicle-level voucher | `tests/unit/loyaltyEngine.test.js:1414`<br>Truck B attempting to redeem Truck A's vehicle-level voucher is rejected with HTTP 422 `UnprocessableEntityError`. | **PASS** |
| **T23** | Company fleet with haulage truck and “other” car | `tests/unit/loyaltyEngine.test.js:1489`<br>Truck (haulage) pools at vehicle level (300 L progress); Car ("other") pools at fleet level (70 L progress). Neither counts toward the other. | **PASS** |
| **T24** | Vehicle changes from “other” to haulage mid-window | `tests/unit/loyaltyEngine.test.js:1587`<br>Past purchases retain snapshot `poolLevel = 'fleet'`. After category change, new purchases snapshot `poolLevel = 'vehicle'`, starting vehicle progress from 0 L. | **PASS** |

**Conclusion:** All 24 PRD Section 6.4 test scenarios (T1–T24) are completely implemented and passing with 100% real assertions and zero stubbing.

---

## 4. Architecture, Concurrency, Financial & Security Audit

### 4.1 Architecture & Layer Integrity (ADR-001, ADR-005, PRD Section 6)
- **Derived Progress (ADR-001):** Progress is computed purely on demand via SQL `SUM(paidLitres)` on valid purchases in the rolling 12-month calendar window minus `thresholdLitres * vouchersInWindowCount`. There are no mutable accumulator columns on `FleetAccount` or `Vehicle`, completely eliminating counter drift, void synchronization bugs, and window boundary reconciliation issues.
- **Pooling Hierarchy (ADR-005, Decision D2):** The canonical pure function `poolLevelFor(fleet, vehicle)` determines pooling level based on `fleet.ownerType` and `vehicle.usageCategory`. `poolLevel` is permanently snapshotted onto `Purchase` records (`Purchase.poolLevel`), guaranteeing immutable historical transaction audits even if fleet or vehicle metadata changes.
- **Layer Separation:**
  - `src/routes/purchase.routes.js`: Route ordering protects `/review` from being shadowed by `/:id`. Strict RBAC applied via `requireSupervisorPlus` and `requireManagerPlus`.
  - `src/controllers/purchase.controller.js`: Pure HTTP transport adapters. Parameter parsing, defensive fallback guards (`req.body || {}`), and explicit mapping of responses to PRD Section 8.1 flat schemas without leaking Sequelize models.
  - `src/services/purchaseService.js` & `loyaltyService.js`: Encapsulates all transactional workflows, row locks, plate confirmation, cap validations, financial math, and audit logging.

### 4.2 Financial & Volume Precision (ADR-004)
- All financial and volume operations inside domain services use integer arithmetic via `src/utils/moneyVolume.js`:
  - `nairaToKobo(naira)`: Converts Naira to integer Kobo (`Math.round(val * 100)`).
  - `koboToNaira(kobo)`: Formats integer Kobo to fixed 2-decimal Naira.
  - `litresToCentilitres(litres)`: Converts Litres to integer Centilitres (`Math.round(val * 100)`).
  - `centilitresToLitres(cl)`: Formats integer Centilitres to fixed 2-decimal Litres.
- In `purchaseService.js`:
  - `discountLitresCentilitres = Math.min(voucherLitresCl, litresCentilitres)`
  - `discountAmountKobo = Math.round((discountLitresCentilitres * unitPriceKobo) / 100)`
  - `grossAmountKobo = Math.round((litresCentilitres * unitPriceKobo) / 100)`
  - `netAmountKobo = grossAmountKobo - discountAmountKobo`
- Guarantees zero IEEE-754 floating-point rounding drift across all sales and reward calculations.

### 4.3 Concurrency & Database Engine Guarantees (Row Locks & D8 Invariant)
- **Database Partial Unique Indexes (PRD F6-AC3, Decision D8):**
  - Vehicle level: `reward_vouchers_vehicle_product_open_idx` on `"RewardVouchers" ("vehicleId", "product") WHERE status = 'open' AND "poolLevel" = 'vehicle' AND "vehicleId" IS NOT NULL`.
  - Fleet level: `reward_vouchers_fleet_product_open_idx` on `"RewardVouchers" ("fleetAccountId", "product") WHERE status = 'open' AND "poolLevel" = 'fleet'`.
  - Enforced by PostgreSQL at the engine level: it is physically impossible for duplicate open vouchers for the same pooling entity and product to exist simultaneously.
- **Row-Level Serialization:**
  - `logPurchase` and `evaluateLoyalty` acquire `SELECT ... FOR UPDATE` row locks on `Vehicle` and `FleetAccount` records using direct primary key lookups (`findByPk` without outer joins), fully complying with PostgreSQL locking constraints and preventing deadlock or race conditions.
  - Verified under parallel execution in test T11.

### 4.4 Confidentiality, Tenancy & Security Boundaries (PRD F5-AC2, D12, F4-AC3, F15)
- **Confidential Landed Fuel Cost (PRD F5-AC2):**
  - `sanitizePurchaseForRole(purchaseInstance, role)` strips `unitCost` for any role other than `'admin'`.
  - `POST /purchases` (201 response) explicitly formats response data per PRD Section 8.1 and never exposes `unitCost`.
  - Verified via integration tests that supervisor and manager roles never receive `unitCost` in `getPurchaseById`, `listPurchases`, `getReviewQueue`, or `createPurchase`.
- **Multi-Station Tenant Isolation (Decision D12):**
  - `reviewPurchase`: Enforces `if (staffUser.role !== 'admin' && purchase.stationId !== staffUser.stationId) throw new AuthorizationError(...)` under row lock.
  - `voidPurchase`: Enforces the same tenant check under row lock.
  - `getPurchaseById`: Verifies station tenancy for non-admin callers.
  - Non-admin staff cannot access, list, review, or void transactions belonging to another station.
- **Offline Sync Security (PRD F15):**
  - Offline sync batches enforce max 50 items.
  - Deduplication on RFC 4122 `clientUuid` prevents duplicate billing.
  - Plate confirmation is re-checked on the server side (`F15-AC4`).
  - Stale offline items (>24h max queue age) and future timestamps are routed to `pending_review`.
  - Offline fills never redeem vouchers (`applyVoucher = false`, D17).

### 4.5 Migration Reversibility & Schema Health
- Migration `20261119000003-create-loyalty-rules-vouchers-and-purchases.js`:
  - `up`: Creates `LoyaltyRules`, alters `Purchases` legacy column precision to `DECIMAL(14,2)`, creates `RewardVouchers` with partial unique indexes, adds new `Purchases` columns, creates composite performance indexes, and seeds default station rules.
  - `down`: Drops performance indexes, removes added columns, cleanses null `customerId` rows before restoring legacy NOT NULL constraints, drops `RewardVouchers`, drops `LoyaltyRules`, and drops ENUM types.
  - Verification: Reversion and re-application executed cleanly via `npm run migrate:undo && npm run migrate` with exit code 0.

### 4.6 Contract & Documentation Alignment (OpenAPI 3.0.3)
- `docs/openapi.yaml`:
  - Fully documents all 8 Phase 4 endpoints.
  - Validates cleanly with Python YAML safe loader with zero syntax errors.
  - Identical and synchronized with `FCPB-web` repository.
  - Correctly types schemas: `SyncBatchItem` includes `vehicleId`, `SyncBatchResponse` lists status enum `[success, duplicate, pending_review, failed]`, `RewardVoucher` reflects Sequelize model attributes.

### 4.7 Test Suite Integrity & Anti-Cheating Check
- Full test suite run: **252 tests passing across 44 suites** (100% pass rate).
- Zero skipped tests (`0 .skip`), zero test isolation (`0 .only`), zero pending tests (`0 .todo`).
- Syntax & lint check: `npm run lint` exits cleanly with code 0.

---

## 5. Questions for the Author

1. **Scheduled Purge of Expired Lookup Sessions (Phase 5 Prep):**
   - *Question:* Lookup sessions expire after 10 minutes, and plate confirmation failures lock sessions out permanently. Should a lightweight daily cron in Phase 5 purge unconsumed lookup sessions older than 30 days to keep the `LookupSessions` table compact?
2. **Forecourt Card Dynamic Progress Population:**
   - *Question:* Should `lookupService.lookupSticker` directly invoke `loyaltyService.getOpenVouchersForCard` and `computeProgress` during Phase 5 to render live threshold progress on the attendant's lookup screen?

---

## 6. What's Done Well

- Impeccable mathematical integrity via pure integer kobo and centilitres arithmetic (ADR-004), completely eliminating IEEE-754 floating-point rounding errors across all fuel and discount calculations.
- Flawless concurrency architecture combining PostgreSQL engine-level partial unique indexes with row-level locks (`SELECT ... FOR UPDATE`), mathematically preventing open voucher stacking and parallel race conditions.
- Strict multi-tenant boundary isolation and confidentiality enforcement (PRD F5-AC2), shielding station profit margins and landed costs from forecourt staff.
- Exemplary test engineering: all 24 required PRD scenarios (T1–T24) implemented with real assertions against real PostgreSQL transactions without any test shortcuts.

---

## 7. Recommendations for Phase 5 (Notifications & Jobs)

As the build progresses to Phase 5 (SMS Notifications via Termii, SmsLog, and Daily Expiry / Reminder Cron Jobs):
1. **Daily Loyalty Expiration Cron (00:05 Africa/Lagos):**
   - Connect `loyaltyService.processVoucherExpirations` to a scheduled job to expire vouchers past `expiresAt` and trigger immediate re-evaluation of affected entities for carry-over voucher issuance.
2. **Voucher Expiry Reminder SMS (PRD F7-AC1, D14):**
   - Implement a daily job checking for open vouchers where `expiresAt - now <= 3 days` and `reminderSentAt IS NULL`.
   - Send reminder SMS and record `reminderSentAt = new Date()`, deduplicated via `dedupeKey = reminder:voucherId` in `SmsLog`.
3. **SMS Post-Commit Hook (PRD F4-AC10, F7):**
   - Ensure SMS dispatch for purchase fill receipts and voucher earned notifications is dispatched asynchronously **after** database transaction commit, so that external SMS gateway latency or network failures never roll back or delay forecourt fuel sales.

---
*Report certified by Independent Phase Gate Reviewer on 19 November 2026.*
