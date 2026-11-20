# Fuel Customer Insight & Fleet Loyalty Build Notes (PRD v1.4)

## Overview
Tracking build execution, review records, package vetting, trade-offs, and technical debt across build phases for PRD v1.4 (19 November 2026, edited by CTO Shaibu Lawal Yusuf).

---

## Step 0: Reconnaissance and Plan
- **Branch:** `build/prd-v1.3` initialized across `fuel-customer-insight-api` and `FCPB-web` (updated to PRD v1.4 specifications).
- **Specs & Reviews Standard:** Canonical `docs/PRD.md` (v1.4) and `docs/BUILD_PROMPT.md` (v1.4) synchronized in root, API, and Web repositories. Review skill installed at `.claude/skills/production-code-review/SKILL.md`.
- **Architectural Decision Records:**
  - `ADR-001`: Loyalty progress is derived, not stored as a running total.
  - `ADR-002`: Lookup sessions and plate confirmation replace optical QR scanning.
  - `ADR-003`: The web app is a server-rendered frontend that calls the API server-to-server.
  - `ADR-004`: Money and volume are handled in integer kobo and integer centilitres.
  - `ADR-005`: Loyalty pools per vehicle or per fleet (D2), decided by pure function `poolLevelFor()` and snapshotted on each purchase.
- **Trade-Offs & Fixed Decisions:** Fully detailed in `docs/decision.md` covering all 24 fixed decisions (D1–D24) and ADR-001 through ADR-005.
- **Build Plan:** Detailed layer-by-layer mapping in `docs/BUILD_PLAN.md` covering acceptance criteria F1–F16 and test suite T1–T24 across Phases 1–9.
- **Specification Updates (PRD v1.4):**
  - **Per-vehicle pooling (D2, ADR-005):** Commercial road-transport and haulage vehicles of corporate fleets pool per vehicle; individual fleets and all other vehicles pool at fleet level.
  - **Complete odometer removal (D23):** Odometer tracking completely excised from models, migrations, domain services, controllers, routes, views, and test suites.
  - **Streamlined daily readings (D15):** One closing meter reading per pump per day; opening is pre-filled from prior close; tank dips and receipts optional; missing readings informational and non-blocking (F13-AC5); POS strictly out of scope (D24).
  - **Volume Watch & Manager Outreach (D16, F14):** Weekly fleet owner SMS removed. Replaced by a P0 Volume Watch dashboard (volume drop ≥ 30% or gap exceedance) and manager outreach logging (`FleetContact`).
  - **Expanded Test Suite:** Extended Section 6.4 test cases to T1–T24 (including T20–T24 pooling scenarios).

---

## Phase 1: Foundation, Authentication & Security Baseline
- **Layer L1 (Schema):** Created tables `Stations`, `StaffUsers`, `RefreshTokens`, `StationSettings`, `AuditLogs` with PostgreSQL-compliant foreign keys, unique constraints, and indexes. Tested additive and reversible migration up/down cleanly. (Review: `docs/reviews/P1-L1-01.md`, Merge after 3 rounds).
- **Layer L2 (Domain):** Auth services implemented: `passwordService` (bcrypt cost 10), `tokenService` (pinned HS256 JWT access tokens, SHA-256 hashed 7d refresh tokens), and `authService` (login, sliding-window 15m lockout after 5 failures, atomic token rotation with row locks, logout revocation, and audit logging). 21 unit tests passing. (Review: `docs/reviews/P1-L2-01.md`, Merge after 2 rounds).
- **Layer L3 (Interface):** Routes mounted under `/api/v1`. Implemented `auth.controller`, `auth.routes`, `health.routes`, `cookieParser`, and RBAC middleware (`authenticate`, `requireRole`). Protected all existing endpoints with authentication (Phase 1 Definition of Done). 42 unit and integration tests passing. (Review: `docs/reviews/P1-L3-01.md`, Merge after 2 rounds).
- **Layer L4 (Contract & Docs):** Published `docs/openapi.yaml`, updated `README.md`, configured CI scripts (`lint`, `test`), and updated `BUILD_NOTES.md`. Verified test suite passing (46 tests, 5 suites, 0 failing) and lint clean.
- **Phase Gate 1 Hardening:** Resolved Phase Gate review findings: replaced dummy hash with valid cost-10 bcrypt hash to eliminate timing leaks, enforced row-locking (`FOR UPDATE`) on lockout counter increment to prevent parallel brute-force race conditions, deferred deactivation verification until post-authentication, suppressed 4xx operational stack traces, added expired JWT access token test, and closed connection pools in test suites (duration reduced from ~23s to ~3.3s). 46 tests passing.

---

## Phase 2: Accounts, Fleet Onboarding & Station Infrastructure (v1.4 Spec Aligned)
- **Layer L1 (Schema):** Created tables `Tanks`, `Pumps`, `PumpAttendants`, `StationPrices`, `FleetAccounts`, `Vehicles`, `VehicleDrivers`, `Otps`, and migrated `Customers` to `Drivers`.
  - *v1.4 Schema Alignment:* Added `ownerType` (`ENUM('company', 'individual')`) to `FleetAccounts`, added `usageCategory` (`ENUM('road_transport', 'haulage', 'other')`) to `Vehicles`. Excised `odometerRequired` and `lastOdometerKm` from migration `20261119000001-create-fleet-and-station-infrastructure.js` and models per D23. Reversible migrations verified up and down cleanly.
- **Layer L2 (Domain Services):** Implemented `phone.js` (E.164 normalization), `moneyVolume.js` (ADR-004 integer kobo/centilitres arithmetic), `otpService.js` (6-digit OTP, SHA-256 storage, 10m expiry, 5-attempt lockout, 3 sends/hr rate limit, row-level locks, timing-safe equality), `priceService.js` (retail pricing, admin cost tracking, audit logging, future-dated price exclusion), and `fleetService.js` (fleet onboarding, OTP verification, NDPA consent dual-gate, vehicle plate normalization, truck/tanker capacity 1–60,000L enforcement, cross-fleet vehicle isolation, driver assignment, audit logging).
  - *v1.4 Domain Updates:* Implemented pure domain function `poolLevelFor(fleet, vehicle)` per D2 and ADR-005. Removed all odometer handling. Added tests covering T20–T24 pooling scenarios.
- **Layer L3 (Interface):** Implemented `fleet.controller.js`, `station.controller.js`, `fleet.routes.js`, and `station.routes.js` mounted under `/api/v1/fleets` and `/api/v1/station`. Enforced strict RBAC (Supervisor+ for fleet operations and forecourt viewing, Manager+ for price updates and forecourt asset creation, Admin strictly for landed costs per PRD Section 3.1 and Section 8). Stripped confidential landed costs from manager price responses, centralized validation in `validators.js`, and enforced cross-station boundary isolation.
  - *v1.4 Interface Updates:* Updated request validation and controllers for `ownerType` and `usageCategory`, removing `odometerRequired`. Unit and integration test suites updated and passing.
- **Layer L4 (Contract & Docs):** Published full Phase 2 OpenAPI 3.0.3 specification in `docs/openapi.yaml` documenting all 16 endpoints for fleets, vehicles, drivers, prices, costs, pumps, tanks, and attendants with precise schemas (`ownerType`, `usageCategory`, `poolLevel`, integer kobo pricing). Synchronized specification across API and Web repositories. 115 tests passing across 13 suites.
- **Phase Gate 2 Hardening:** Independent Phase Gate Review complete (Verdict: Merge, `docs/reviews/P2-PHASE.md`). Verified complete reversibility of migrations (`npm run migrate:undo && npm run migrate`), strict tenant and station isolation across all routes, body parameter shadowing immunity in vehicle and driver creation, constant-time OTP validation with row-locking transactions, and clean execution of full test suite (115/115 passing tests across 13 suites in ~5.1s) and linter. Phase 2 complete.

---

## Phase 3: Numbered Stickers, Lookup Sessions & Offline Cache (v1.4 Spec Aligned)
- **Layer L1 (Schema):**
  - Migration `20261119000002-create-stickers-and-lookup-sessions.js` created tables `Stickers` and `LookupSessions`.
  - Partial unique index `stickers_vehicle_id_active_unique` on `(vehicleId) WHERE status = 'active' AND vehicleId IS NOT NULL` enforcing that an active vehicle can have at most one active sticker (PRD F3-AC3, F3-AC4). Marking a sticker `lost` or `void` automatically frees the vehicle for rebinding.
  - Models: `Sticker.js` (virtual `formattedNumber` zero-padded to 3+ digits e.g. "023", whitespace-to-null token setter, status ENUM) and `LookupSession.js` (`userAgent: TEXT` with 1024-character setter truncation, `isConsumed = Boolean(consumedAt)`, `isExpired`, `isLockedOut = plateConfirmFailures >= 3`).
  - Unit tests: 124 passing unit tests in `tests/unit/modelsPhase3.test.js`. Reversible migration tested clean up/down. (Review: `docs/reviews/P3-L1-01.md`, Merge after 2 rounds).
- **Layer L2 (Domain Services):**
  - `src/services/stickerService.js`: `parseStickerNumber` (023/23/0023 -> 23 with signed 32-bit bound 2147483647), `formatStickerNumber` (zero-pad 3 digits), `generateQrToken` (22-char base64url token for future batches), `registerRange` (batch range 1–50, max 1000 count, 409 Conflict on range overlaps), `listStickers` (sanitized safePage and safeLimit preventing NaN crashes), `getStickerByNumber`, `bindSticker` (row-locked vehicle & sticker, 409 if vehicle already has active sticker), `updateStickerStatus` (atomic lost/void status transitions).
  - `src/services/lookupService.js`: `extractPlateConfirmChars` (last 3 alphanumeric chars uppercase), sliding-window rate limit tracking ALL attempts per staff user (20/min upfront rate limit blocking sticker number guessing per PRD F4-AC1), `lookupSticker` (read-only card, 10m TTL LookupSession, 404 on unassigned/lost/void), `lookupByQrToken`, `verifyPlateConfirm` (managed transaction with row-level lock on `LookupSession` `FOR UPDATE` avoiding outer join lock errors, plate confirmation mismatch handling, atomic counter increments, 3-attempt lockout with `AuditLog` `LOOKUP_SESSION_LOCKED_OUT`, active entity lifecycle validation).
  - `src/services/offlineCacheService.js`: `getActiveStickerCache` (minimal active sticker cache for forecourt offline mode, strictly omitting customer and driver phone numbers per D13 & F15-AC1, ETag generation with weak ETag `W/` normalization, conditional HTTP 304 Not Modified, station boundary validation).
  - Unit tests: 18 comprehensive tests (786 lines) in `tests/unit/stickerService.test.js`. (Review: `docs/reviews/P3-L2-01.md`, Merge after 2 rounds).
- **Layer L3 (Interface / Routes / Controllers):**
  - Controllers: `src/controllers/sticker.controller.js`, `src/controllers/lookup.controller.js`, `src/controllers/offline.controller.js`. Defensive request body guards `(req.body || {})` preventing unhandled V8 TypeErrors.
  - Routes: `src/routes/sticker.routes.js`, `src/routes/lookup.routes.js`, `src/routes/offline.routes.js` mounted under `/api/v1` in `src/routes/index.js`.
  - Route ordering: `/qr/:token` registered before `/:stickerNumber`; `/ranges` registered before `/:number`.
  - RBAC: Admin for sticker batch registration (`POST /stickers/ranges`); Manager+ for sticker listing, detail, and lost/void status updates (`GET /stickers`, `GET /stickers/:number`, `PATCH /stickers/:number/status`); Supervisor+ for sticker binding, lookup, plate confirmation, and offline cache (`POST /stickers/:number/bind`, `GET /lookup/:stickerNumber`, `GET /lookup/qr/:token`, `POST /lookup/plate-confirm`, `GET /offline/sticker-cache`).
  - Security & Station Isolation: Non-admin callers attempting to download offline sticker caches for other stations via `?stationId=...` are rejected with HTTP 403 `AuthorizationError` (Decision D12).
  - Error Handling & Edge Validation: Missing/malformed UUID session IDs in `POST /lookup/plate-confirm` return HTTP 422 `UnprocessableEntityError` per PRD F4-AC3.
  - Integration tests: 18 comprehensive integration tests in `tests/integration/stickerLookup.test.js`. 173 total tests passing across 29 suites with 0 skipped and 100% clean linter. (Review: `docs/reviews/P3-L3-01.md`, Merge after 2 rounds).
- **Layer L4 (Contract & Docs):**
  - Published complete Phase 3 OpenAPI 3.0.3 specification in `docs/openapi.yaml` documenting all 9 endpoints for sticker inventory, lookups, plate confirmation, and offline cache with schemas `Sticker`, `LookupSession`, `LookupCard`, and `OfflineStickerItem`.
  - Synchronized OpenAPI specification and review reports across API and Web repositories.
- **Phase Gate 3 Hardening & Verification:**
  - Independent Phase Gate Review complete (Verdict: Merge, `docs/reviews/P3-PHASE.md`).
  - Verified PRD Section 14 Phase 3 DoD: Lookup session lifecycle, plate confirmation (including T18 3-attempt lockout and audit log, T19 number formatting/padding, and edge states lost/void/unknown/expired) fully passing with real assertions.
  - Concurrency & Row Locks: Verified `FOR UPDATE` row-level locks on `LookupSession` (direct PK lock without outer joins), `Vehicle`, and `Sticker` during state transitions, binding, and verification.
  - Edge Security & Privacy: Verified upfront in-memory sliding-window rate limit (20/min per staff user) stopping brute-force guessing attacks (PRD F4-AC1), multi-station boundary isolation (D12), and complete omission of phone numbers from offline cache (D13 & F15-AC1).
  - Reversible migrations verified clean up/down (`npm run migrate:undo && npm run migrate`).
  - 173 tests passing across 29 test suites with 0 skipped and 100% clean linter. Phase 3 complete.

---

## Phase 4: Fills, Purchases & Loyalty Engine (v1.4 Spec Aligned)
- **Layer L1 (Schema):**
  - Migration `20261119000003-create-loyalty-rules-vouchers-and-purchases.js` created tables `LoyaltyRules` and `RewardVouchers`, and extended `Purchases` with loyalty, financial, forecourt audit, and offline synchronization columns.
  - Seeding: Station default rules initialized (AGO: 1000L threshold, 5L voucher, 30d expiry, 12m window; PMS: 500L threshold, 5L voucher, 30d expiry, 12m window).
  - PostgreSQL Partial Unique Indexes:
    - `reward_vouchers_vehicle_product_open_idx` on `(vehicleId, product) WHERE status = 'open' AND poolLevel = 'vehicle' AND vehicleId IS NOT NULL`
    - `reward_vouchers_fleet_product_open_idx` on `(fleetAccountId, product) WHERE status = 'open' AND poolLevel = 'fleet'`
    - Enforces at the database engine level that an entity can have at most one open voucher per product at any given time (PRD Section 6.3, D8, T10).
  - Reversible migrations verified up and down cleanly. (Review: `docs/reviews/P4-L1-01.md`, Merge after 2 rounds).
- **Layer L2 (Domain Services):**
  - `src/services/loyaltyEngine.js`:
    - Derived loyalty progress: `SUM(paidLitres) - threshold * vouchersInWindow` (ADR-001). No running total columns.
    - Pure integer kobo & centilitres financial arithmetic (ADR-004) preventing floating-point drift.
    - Transactional loyalty evaluation inside purchase ACID transactions.
    - Carry-over volume logic (e.g. 520L on 500L threshold issues 5L voucher and retains 20L progress towards next voucher).
    - Single open voucher per product invariant (D8, T10) - excess fills accumulate progress without issuing redundant vouchers until open voucher is redeemed or expired.
    - Chronological expiration check during evaluation issuing replacement voucher immediately if threshold is satisfied.
    - Full pooling hierarchy support (D2, ADR-005): commercial haulage/transport vehicles pool at vehicle level; individual fleets and corporate light vehicles pool at fleet level.
    - Concurrency protection: `FOR UPDATE` row-level locks on `Vehicle` or `FleetAccount` based on `poolLevel` preventing parallel race conditions.
  - `src/services/purchaseService.js`:
    - `logPurchase`: Online fill logging with single-use `LookupSession` consumption, plate confirmation verification (F4-AC3), 5% vehicle litre cap check (`tankCapacityLitres * 1.05` or category defaults, F4-AC4), 30-minute duplicate fill blocking (F4-AC5) with manager override gating, voucher redemption with remainder forfeiture (D9, T6), landed price calculation, and transactional loyalty evaluation.
    - `syncOfflineFills`: Processes batches of up to 50 offline fills from client IndexedDB (F15). Deduplicates on `clientUuid` (F15-AC6). Gracefully routes fills exceeding `offlineMaxAgeHours` or with stale timestamps to `pending_review` (F15-AC4).
    - `voidPurchase`: Voids purchases, restores redeemed vouchers back to open status (PRD F11, T12), records manager justification and immutable audit logs. Issued vouchers are not clawed back (Open-Q4).
    - `reviewPurchase`: Manager approval or rejection of pending fills with audit tracking (PRD F15-AC4, T16).
    - `listPurchases` & `getReviewQueue`: Multi-station boundary isolation (D12) and confidential landed cost stripping (`unitCost`) for supervisor/manager roles (F5-AC2).
  - Unit tests: Complete test-first implementation covering T1–T24 in `tests/unit/loyaltyEngine.test.js` (24 test scenarios). (Review: `docs/reviews/P4-L2-01.md`, Merge after 2 rounds).
- **Layer L3 (Interface / Routes / Controllers):**
  - Controllers: `src/controllers/purchase.controller.js` implementing `createPurchase`, `syncPurchases`, `getReviewQueue`, `reviewPurchase`, `listPurchases`, `getPurchaseById`, `voidPurchase`, `getPurchasesByCustomer`.
  - Conforms strictly to PRD Section 8.1 flat schema for `createPurchase` without exposing confidential `unitCost` or raw internal Sequelize models.
  - Routes: `src/routes/purchase.routes.js` mounted under `/api/v1/purchases` with RBAC (`requireSupervisorPlus` and `requireManagerPlus`).
  - Tenant Isolation: Enforced multi-station isolation under row-level locks in `reviewPurchase`, `voidPurchase`, and `getPurchaseById`, rejecting cross-station attempts with 403 `AuthorizationError` (Decision D12).
  - Multi-Station Admin Access: Admin queries evaluate `stationId = null` when `req.query.stationId` is omitted, unlocking cross-station aggregation while non-admins remain strictly pinned to their station.
  - Pagination: Robust `?page=` and `?limit=` (max 100) support with fallback to `offset`.
  - Defensive Validation: Centralized `validatePositiveInt` and RFC 4122 `isUuid` validation in `src/utils/validators.js`.
  - Integration tests: 23 comprehensive integration tests across 8 suites in `tests/integration/purchase.test.js`. (Review: `docs/reviews/P4-L3-01.md`, Merge after 2 rounds).
- **Layer L4 (Contract & Docs):**
  - Published complete Phase 4 OpenAPI 3.0.3 specification in `docs/openapi.yaml` documenting all 8 purchase endpoints (`/purchases`, `/purchases/sync`, `/purchases/review`, `/purchases/{id}/review`, `/purchases/{id}/void`, `/purchases/{id}`, `/purchases/customer/{id}`) and schema components (`Purchase`, `PurchaseCreateResponse`, `RewardVoucher`, `LoyaltyRule`, `SyncBatchItem`, `SyncBatchResponse`).
  - Synchronized OpenAPI specification across API and Web repositories.

### Phase 5: Notifications & Scheduled Background Jobs (PRD F7, Section 6.3, Section 8, Section 12)
- **Layer L1 (Schema & DB Migration):**
  - Migration: `migrations/20261119000004-create-sms-logs.js` creating table `SmsLogs` with columns `recipient`, `template`, `body`, `status ENUM('pending', 'queued', 'sent', 'failed', 'dry_run')`, `attempts`, `providerResponse JSONB`, polymorphic `relatedEntity` and `relatedId`, `dedupeKey` with PostgreSQL partial unique index `sms_logs_dedupe_key_unique WHERE "dedupeKey" IS NOT NULL`, `errorMessage`, `sentAt`, `stationId`.
  - Model: `src/models/SmsLog.js` with `DataTypes.VIRTUAL` attributes `isSuccessful` and `canRetry` for JSON serialization.
  - Reversible database migration verified clean: `npm run migrate:undo && npm run migrate` (reverted in 0.006s, migrated in 0.015s).
  - Unit tests: 13 unit tests in `tests/unit/modelsPhase5.test.js`. (Review: `docs/reviews/P5-L1-01.md`, Merge after 2 rounds).
- **Layer L2 (Domain Services & Templates):**
  - Config: `src/config/env.js` with `sms.dryRun` defaulting to `process.env.SMS_DRY_RUN === 'true' || env === 'test'`. Fail-fast production credential validation when `dryRun` is false.
  - Gateway: `src/utils/termii.js` wrapping Termii REST API with mandatory 10-second HTTP timeout (`timeout: 10000`) preventing hanging sockets.
  - Templates: `src/templates/smsTemplates.js` enforcing GSM 160-character ceiling, compact Naira currency formatting (`formatNaira`), litre formatting (`formatLitres`), and date formatting across all 8 message types: OTP, Welcome, Fill Receipt (Driver), Fill Receipt (Owner), Voucher Earned (Driver), Voucher Earned (Owner), Voucher Reminder (3-day), Voucher Expired.
  - Notification Service: `src/services/notificationService.js` implementing E.164 phone normalization, deduplication across all statuses with recovery for failed attempts, atomic race-condition handling on unique `dedupeKey`, exponential backoff retry up to 3 attempts, dry-run simulation mode, and domain dispatchers with isolated error boundaries preventing driver phone errors from halting owner receipts.
  - Unit tests: 22 comprehensive unit tests in `tests/unit/notificationService.test.js` executing in 419ms with zero pool leaks. (Review: `docs/reviews/P5-L2-01.md`, Merge after 2 rounds).
- **Layer L3 (Interface & Scheduled Jobs):**
  - Scheduled Job: `src/jobs/voucherExpiryJob.js` running daily at 00:05 Africa/Lagos (or callable on-demand / CLI entrypoint). Performs atomic conditional voucher expiration (`status = 'open'`), dispatches expiry SMS, evaluates unique affected entity/products for carry-over loyalty volume, and dispatches 3-day reminder SMS without premature stamping on delivery failure.
  - Controllers: `src/controllers/notification.controller.js` implementing `sendManualSms`, `getSmsLogs`, `retrySms`, and `triggerVoucherExpiryJob`.
  - Routes: `src/routes/notification.routes.js` mounted under `/api/v1/notifications`.
  - Role-Based Access Control: Enforced PRD Section 8 line 485 restricting manual SMS dispatch to Admin only (`requireRole('admin')`). Restricted SMS log queries and retries to Admin and Manager.
  - Multi-Station Tenant Isolation (D12): Non-admin managers strictly restricted to their station (`log.stationId === user.stationId`), rejecting cross-station and unassigned/central SMS retry attempts with 403 `AuthorizationError`.
  - Integration tests: 21 comprehensive integration tests across 5 suites in `tests/integration/notification.test.js` (Review: `docs/reviews/P5-L3-01.md`, Merge after 2 rounds).
- **Layer L4 (Contract & Docs):**
  - Updated `docs/openapi.yaml` with OpenAPI 3.0.3 specification for all notification endpoints (`/notifications/sms`, `/notifications/sms/logs`, `/notifications/sms/{id}/retry`, `/notifications/jobs/voucher-expiry`) and component schemas (`SmsLog`, `SendSmsRequest`, `SendSmsResponse`, `SmsLogsListResponse`, `RetrySmsResponse`, `VoucherExpiryJobResponse`).
  - Synchronized OpenAPI specification and build notes across API and Web repositories.

---

### Phase 6: Forecourt Readings, Reconciliation, Reporting, Prospects & Volume Watch (PRD F6, F8, F9, F10, F12, F13, F14, D12, D15, D16)
- **Layer L1 (Schema & DB Migration):**
  - Migrations:
    - `migrations/20261119000005-create-forecourt-readings-notes-flags.js` creating `PumpReadings`, `TankReadings`, `DailyStationNotes`, and `ReconciliationFlags` with composite unique indexes on `(stationId, date, pumpId)` and `(stationId, date, tankId)`.
    - `migrations/20261119000006-create-prospects-activities-contacts.js` creating `Prospects` (with ENUM stages and lostReason), `ProspectActivities`, `FleetContacts` (with outreach types and triggers), and `StationBaselineThroughputs`.
  - Models: Added `PumpReading`, `TankReading`, `DailyStationNote`, `ReconciliationFlag`, `Prospect`, `ProspectActivity`, `FleetContact`, and `StationBaselineThroughput` with multi-tenant row isolation under row lock (Decision D12).
  - Reversible database migration verified clean: `npm run migrate:undo && npm run migrate`.
  - Unit tests: 19 unit tests in `tests/unit/modelsPhase6.test.js`. (Review: `docs/reviews/P6-L1-01.md`, Merge after 2 rounds).
- **Layer L2 (Domain Services):**
  - Forecourt & Reconciliation Service: `src/services/reconciliationService.js` implementing prefilling opening meters from previous day's closing reading, non-blocking reconciliation variance flags evaluation (>2% pump variance or tank dip discrepancy per D15), opening meter updates with audited reasons (422 rejection on closing < opening without meter reset per F13-AC2), baseline throughput import, and note management.
  - Prospect Service: `src/services/prospectService.js` managing sales pipeline stages (`new` through `lost`), automatic contact activity timeline logging, search/stage filtering, and atomic conversion into active `FleetAccount` with 409 Conflict rejection on duplicate conversions.
  - Volume Watch Service: `src/services/volumeWatchService.js` implementing proactive churn risk detection (active, drop, churn_risk, lapsed per D16), uncontacted 48-hour badge count, and outreach contact logging scoped strictly to `fleet.stationId`.
  - Reporting Service: `src/services/reportingService.js` providing daily performance summary (throughput, loyalty litres, loyalty share %), volume vs 8-week baseline lift comparison, and top customers ranking (fleet/vehicle, 7/30/90 days) with confidential landed fuel costs (`unitCost`, `netMargin`) strictly redacted for non-admin callers (PRD F5-AC2, F8-AC2, F10-AC3).
  - Loyalty Service: `src/services/loyaltyService.js` added `updateLoyaltyRule` with station scoping and immutable audit logging.
  - Unit tests: 24 unit tests in `tests/unit/reconciliationReportingService.test.js` and `tests/unit/volumeWatchService.test.js`. (Review: `docs/reviews/P6-L2-01.md`, Merge after 2 rounds).
- **Layer L3 (Interface & Endpoints):**
  - Forecourt Readings Controllers & Routes: `src/controllers/readings.controller.js`, `src/routes/readings.routes.js` mounted at `/api/v1/readings` (`/daily`, `/`, `/:type/:id`, `/baseline/import`).
  - Daily Notes: `src/controllers/dailyNotes.controller.js`, `src/routes/dailyNotes.routes.js` mounted at `/api/v1/daily-notes` (`GET /`, `POST /`).
  - Forecourt Reconciliation: `src/controllers/reconciliation.controller.js`, `src/routes/reconciliation.routes.js` mounted at `/api/v1/reconciliation` (`GET /`, `PATCH /flags/:id`).
  - Reports: `src/controllers/reports.controller.js`, `src/routes/reports.routes.js` mounted at `/api/v1/reports` (`/daily`, `/top-customers`, `/volume-vs-baseline`, `/volume-watch`, `/volume-watch/badge`).
  - Prospects Pipeline: `src/controllers/prospects.controller.js`, `src/routes/prospects.routes.js` mounted at `/api/v1/prospects` (`GET /`, `POST /`, `GET /:id`, `PATCH /:id`, `POST /:id/convert`, `GET /:id/activities`, `POST /:id/activities`).
  - Fleet Outreach: `src/controllers/fleet.controller.js`, `src/routes/fleet.routes.js` mounted at `/api/v1/fleets/:id/contacts`.
  - Loyalty Rules & Audit Logs: `src/controllers/loyaltyRules.controller.js`, `src/controllers/auditLogs.controller.js`, mounted at `/api/v1/loyalty-rules` and `/api/v1/audit-logs`.
  - Integration tests: 17 integration tests across 16 suites in `tests/integration/readings.test.js`, `tests/integration/reports.test.js`, `tests/integration/prospects.test.js` covering RBAC, input validation, confidential landed costs, CSV exports, atomic conversions, and multi-tenant isolation. (Review: `docs/reviews/P6-L3-01.md`, Merge after 2 rounds).
- **Layer L4 (Contract & Docs):**
  - Updated `docs/openapi.yaml` with OpenAPI 3.0.3 specification for all 19 Phase 6 endpoints across Forecourt Readings, Daily Notes, Reconciliation, Reports, Prospects Pipeline, Loyalty Rules, Audit Logs, and Fleet Outreach, with 20+ component schemas.
  - Updated `docs/BUILD_NOTES.md` and synchronized specification documents across API, Web, and root project `docs/`.

---

### Phase 7: Web Application (PRD Section 9, D13, ADR-003)
- **Layer W1 (Scaffolding & Auth Client):**
  - Application Scaffolding: Node/Express server in `FCPB-web` configured with EJS template engine (auto-escaping enabled), semantic layout views, and static assets.
  - Server-to-Server API Client: `src/services/apiClient.js` implementing typed `ApiError`, 10-second timeout (`AbortSignal.timeout`), and server-to-server HTTP proxying to `/api/v1` without exposing tokens to browser storage.
  - Session & CSRF Security: `cookie-session` with `httpOnly`, `SameSite=Lax`, and `secure: isProduction`. Double-submit crypto-secure CSRF middleware (`src/middleware/csrf.js`) protecting all form posts.
  - Authentication & RBAC Guards: `src/middleware/auth.js` implementing `requireAuth`, `requireRole`, `loadUser`, and `redirectIfAuthenticated`.
  - Routes & Controllers: `src/controllers/auth.controller.js` (`GET /login`, `POST /login`, `POST /logout`), `src/controllers/home.controller.js` (`GET /`).
  - Automated tests: 20 automated tests passing (9 unit tests in `tests/unit/apiClient.test.js`, 11 integration tests in `tests/integration/routes.test.js`).
- **Layer W2 (Layout, Mobile CSS & Navigation):**
  - Clean semantic forecourt layouts, responsive mobile-first CSS (`public/css/style.css` < 20kb), high-contrast touch targets (≥ 48px), role-based forecourt navigation, flash banner messaging. Automated test suite: `tests/integration/layout.test.js`. (Review: `docs/reviews/P7-W2-01.md`, Merge).
- **Layer W3 (Batches 1–7 Core User Journeys):**
  - Batch 1: Home Dashboard & Navigation Badges (`views/home.ejs`, `tests/integration/home.test.js`).
  - Batch 2: Multi-step Fleet Onboarding Wizard (`views/fleets/wizard-*.ejs`, `tests/integration/fleetWizard.test.js`).
  - Batch 3: Forecourt Sticker Lookup, Numeric Keypad, Fill Logging & Progress Receipt (`views/fill/*.ejs`, `tests/integration/fill.test.js`, strictly zero odometer per Decision D23).
  - Batch 4: Fleet Account Detail, Vehicles, Drivers, Pooling, Top Customers Report (`views/fleets/detail.ejs`, `views/reports/top-customers.ejs`, `tests/integration/fleetReports.test.js`, Admin-only landed cost & net margin).
  - Batch 5: Commercial Prospects Pipeline, Activity Logging, Volume Watch Outreach Contacts (`views/prospects/*.ejs`, `tests/integration/prospects.test.js`).
  - Batch 6: Forecourt Daily Pump & Tank Dip Readings, Notes & Variance Flags (`views/readings/*.ejs`, `tests/integration/manager.test.js`).
  - Batch 7: Station Settings, Fuel Prices, Landed Cost Management, Sticker Inventory & Audit Log (`views/settings/*.ejs`, `tests/integration/settings.test.js`).
- **Layer W4 (Vanilla Offline Queue & Service Worker):**
  - Vanilla JS offline fill queue (`public/offline.js` < 15kb) using IndexedDB (`fcbt_offline_db`), service worker asset caching (`public/sw.js`), ETag conditional 304 caching, voucher suppression offline (Decision D17), 50-item sync chunking (`/sync` proxy route), and JS-disabled server fallback. Automated test suite: `tests/integration/offline.test.js`. (Review: `docs/reviews/P7-W4-01.md`, Merge).
- **Layer W5 (Quality Pass, Accessibility & Verification):**
  - High-contrast form focus outlines (`outline: 3px solid #0f5132`), 48px touch targets across all 28 views, slow-3G page weight verification (< 100kb), full WCAG AA contrast audit, and comprehensive Web README documentation. Automated test suite: `tests/integration/quality.test.js`. (Review: `docs/reviews/P7-W5-01.md`, Merge).
- **Phase Gate 7 Certification:**
  - Certified **MERGE (APPROVED)** by independent subagent reviewer (`docs/reviews/P7-PHASE.md`). 161 tests across 22 suites passing in 867ms.

---

### Phase 8: Hardening, Full Seed Data & Pilot Readiness (PRD Section 10 & 14.1)
- **API Layer L1 (Seed & Data Baseline):**
  - Canonical pilot seeder: `seeders/20261120000001-pilot-baseline-seeder.js` satisfying PRD Section 14.1 (1 station, 4 staff with bcrypt hashing, 2 tanks [45kL PMS, 35kL AGO], 4 pumps, 4 attendants, prices and landed costs, loyalty rules, 5 fleets [3 company, 2 individual], 20 vehicles, 30 drivers, stickers 001–100, 300 purchases across 14 months, 60 days of contiguous daily pump and tank readings [240 pump, 120 tank, 4 daily station notes], 8 weeks of baseline throughput [112 entries], 10 commercial prospects with activities and Volume Watch contacts).
  - Clean idempotent teardown `down()` reversing all seed data in reverse foreign-key dependency order.
  - Automated integration test suite: `tests/integration/pilotSeeder.test.js` (8 tests).
  - Review: `docs/reviews/P8-L1-01.md`, certified **Merge** after 2 rounds.
- **API Layer L3 (Interface Security & Limits):**
  - Native zero-dependency Helmet security headers (`src/middlewares/securityHeaders.js`): `Content-Security-Policy`, `Strict-Transport-Security: max-age=15552000; includeSubDomains`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, `Referrer-Policy: no-referrer`, `Origin-Agent-Cluster: ?1`, stripping `X-Powered-By`.
  - Body payload limit: 100kb cap on JSON and URL-encoded submissions, returning HTTP 413 on payload limit exceedance (`src/middlewares/errorHandler.js`).
  - Strict CORS policy (`src/app.js`, `src/config/env.js`) with configurable `CORS_ORIGIN` and `exposedHeaders: ['Retry-After', 'X-RateLimit-Limit', 'X-RateLimit-Remaining', 'X-RateLimit-Reset']`.
  - Sliding-window rate limiters (`src/middlewares/rateLimiter.js`):
    - `loginRateLimiter`: 5 attempts / 15 min per normalized phone (or IP).
    - `otpRateLimiter`: 3 sends / hour per phone/fleet.
    - `stickerLookupRateLimiter`: 20 lookups / min per user (or IP).
    - `apiRateLimiter`: 120 requests / min per authenticated user (or IP) mounted with `authenticateOptional` on `/api/v1`.
    - Memory high-water mark protection (`if (hits.size > 10000) cleanup();`) and unref'd cleanup timers.
  - Automated integration test suite: `tests/integration/securityLimits.test.js` (12 tests).
  - Review: `docs/reviews/P8-L3-01.md`, certified **Merge** after 2 rounds.
- **Web Layer W5 (Quality & Hardening):**
  - Native Helmet security headers and CSP (`src/middleware/securityHeaders.js`) with `script-src 'self' 'unsafe-inline'` allowing forecourt keypad and live calculator functions without browser violations.
  - Reverse proxy HTTPS detection with `trust proxy` configuration in `src/app.js` to ensure secure session cookie issuance behind TLS termination (Nginx, ALB, Cloudflare).
  - Dual HTML/JSON 100kb payload caps with HTTP 413 error handling.
  - Production session fail-fast validation when `SESSION_SECRET` is unset.
  - Automated integration test suite: `tests/integration/webSecurity.test.js` (8 tests).
  - Review: `docs/reviews/P8-W5-01.md`, certified **Merge** after 2 rounds.
- **Total Test Suite Metrics Across Repositories:**
  - **API Repo (`fuel-customer-insight-api`):** 389 tests across 114 suites passing cleanly (100% pass, 0 skipped, 0 cheating).
  - **Web Repo (`FCPB-web`):** 169 tests across 26 suites passing cleanly in under 1 second (100% pass, 0 skipped, 0 cheating).
  - **Total:** 558 automated production tests passing across the pilot system.

---

### Phase 9: P1 Win-Back SMS from Volume Watch (PRD Section 2 D16, Section 5, F16-AC1)
- **Layer L2 (Domain: Win-Back SMS Trigger & Contact Logging):**
  - Added `TEMPLATES.WIN_BACK` to `src/templates/smsTemplates.js` with concise GSM-160 compliant messaging (max 131 chars for non-voucher, 139 chars for voucher; guaranteed zero truncation).
  - Implemented `volumeWatchService.sendWinBackSms`: strictly requires `staffUserId` (Manager/Admin action only; never automatic per PRD D16 & F16-AC1).
  - Enforces station tenancy (D12) and manager role verification (`StaffUser` must be manager or admin at the station).
  - Checks for valid, chronologically unexpired open voucher (`expiresAt > now`).
  - Generates deterministic daily deduplication key (`win_back:${stationId}:${fleetId}:${vehicleId || 'fleet'}:${date}`) per PRD F7-AC2.
  - Dispatches SMS via `notificationService.sendSms`, logs outreach in `FleetContact` (outcome: `win_back_sms_sent`), and creates `AuditLog` (`WIN_BACK_SMS_SENT`).
  - Graceful delivery failure handling: on Termii delivery failure, records `FleetContact` with outcome `win_back_sms_failed`, suppresses `followUpAt` (keeping row in Volume Watch for attention), and logs `WIN_BACK_SMS_FAILED`.
  - Comprehensive unit test coverage in `tests/unit/volumeWatchService.test.js` (15 tests) and `tests/unit/notificationService.test.js` (23 tests).
  - Certified **Merge** by independent subagent reviewer (`docs/reviews/P9-L2-01.md`).
- **Layer L3 (Interface: Win-Back SMS Endpoint):**
  - Implemented `POST /api/v1/fleets/:id/win-back-sms` in `src/controllers/fleet.controller.js` and `src/routes/fleet.routes.js`.
  - RBAC gate: restricted strictly to `manager` and `admin` roles (`requireManagerPlus`). Supervisor and attendant roles blocked with 403 Forbidden.
  - Cross-station tenant isolation: Manager cannot trigger outreach for other stations' fleets (403); Admin has multi-station authority.
  - Returns 404 for non-existent fleet; 400 for suspended or inactive fleet; 422 if SMS delivery fails.
  - Automated integration tests: `tests/integration/winBackSms.test.js` (9 tests).
  - Certified **Merge** by independent subagent reviewer (`docs/reviews/P9-L3-01.md`).
- **Layer L4 (Contract & Documentation):**
  - Updated `docs/openapi.yaml` with `POST /fleets/{id}/win-back-sms` specification, parameters, request body schema, and 200/400/401/403/404/422 response schemas.
  - Updated `docs/BUILD_NOTES.md` and `README.md` across both repositories.

---

## Vetted Packages Log
*(Rule 8: needed, maintained, widely used, correctly spelled, compatible licence, pinned in lockfile)*

| Package | Version | License | Purpose | Why standard library was insufficient | Vetted Date |
|---|---|---|---|---|---|
| `bcryptjs` | 2.4.3 | MIT | Password hashing with cost ≥ 10 per PRD F1-AC1 | PRD explicitly mandates bcrypt compatibility; pure JS avoids native build issues | 2026-11-18 |
| `jsonwebtoken` | 9.0.2 | MIT | JWT generation & verification for 15-minute access tokens (F1-AC2) | Industry standard RFC 7519 implementation with robust expiry & signature checks | 2026-11-18 |
| `express` | 5.3.0 | MIT | Web server framework for server-rendered HTML/CSS (PRD Section 9, D13, ADR-003) | Standard production Node HTTP framework with robust middleware ecosystem | 2026-11-20 |
| `ejs` | 7.0.2 | Apache-2.0 | Server-side template engine with automatic HTML escaping (PRD Section 9) | Fast, minimal template engine with auto-escaping; no client-side runtime | 2026-11-20 |
| `cookie-session` | 2.1.1 | MIT | Stateless signed cookie sessions for httpOnly session management (ADR-003) | Lightweight cookie-based session storage; no external Redis requirement on low-cost single-node deployment | 2026-11-20 |
| `dotenv` | 18.0.10 | BSD-2-Clause | Environment configuration management | Loads `.env` configuration securely | 2026-11-20 |
| `supertest` | 7.3.2 | MIT | HTTP route and middleware integration testing (devDependency) | Industry-standard Express integration testing harness | 2026-11-20 |

---

## Open-Q Defaults Used
- **Q1 (Supervisors per shift / queue speed):** Designed for single supervisor flow per pump cluster; measured by server-side lookup sessions.
- **Q2 (Domain & hosting):** Number-only stickers decoupled from public web domain; `APP_BASE_URL` read from env.
- **Q3 (Free voucher litres earning rewards):** Explicitly non-qualifying (`paidLitres = litres - discountLitres`).
- **Q4 (Void reversing issued vouchers):** Issued vouchers are not clawed back; purchase void is flagged in audit trail.
- **Q5 (NDPA consent wording):** Placeholder versioned text configurable via `StationSetting`.
- **Q6 (Tank variance tolerance):** 0.5% default configured in `StationSetting`.
- **Q7 (Volume Watch thresholds):** 30% drop over 14 days; no-fill days by pattern (settings); tune after 2 pilot weeks.

---

## Tech Debt & Deferred Minor Findings
*Documented per Van Vliet quality standard.*
- None currently.

---

## Blocked Items
- None.
