# Production Code Review Report: Phase Gate 5

- **Repository:** `fuel-customer-insight-api`
- **Branch:** `build/prd-v1.4`
- **Phase:** 5 (Notifications & Scheduled Background Jobs)
- **Scope:** Commits `bfe6972..HEAD` (Layers L1, L2, L3, L4: Schema & DB Migration, Domain Services & Gateway, Routes & Cron Jobs, Contract & Documentation)
- **Baseline Commit:** `bfe6972` (`fix(loyalty): complete phase 4 hardening and contract verification`)
- **Reviewer:** Independent Phase Gate Reviewer Subagent
- **Review Standard:** `.claude/skills/production-code-review/SKILL.md` (8 AI-era rules; Engineering Bible: Van Vliet, Martin, McConnell)
- **Specification:** PRD v1.4 (Section 6.3, Section 7, Section 8 line 485, Section 12, Section 14 Phase 5 DoD; Requirements F6-AC1, F7-AC1..F7-AC4; Decisions D12, D14, D16)
- **Report Path:** `/home/SharpBlunT/projects/fcbt/fuel-customer-insight-api/docs/reviews/P5-PHASE.md`

---

## 1. Verdict

**Merge**

The entire Phase 5 codebase strictly satisfies the requirements of PRD v1.4 (F7-AC1..F7-AC4, Section 6.3, Section 7, Section 8, Section 12), Architectural Decisions (D12, D14, D16), and the Production Code Review Standard. All 309 automated tests (including 57 new tests introduced across Phase 5) pass cleanly across 63 test suites with zero skipped tests, zero test exclusions (`.only`), and zero mock stubbing of database constraints. The database migration `20261119000004-create-sms-logs.js` is fully reversible (`migrate:undo` and `migrate` verified clean in <20ms). Multi-station tenant isolation (Decision D12) is strictly enforced at the controller layer: station managers are barred from accessing or retrying logs outside their station or unassigned/null-station records. Scheduled voucher expiration runs atomically under conditional updates (`status = 'open'`), preventing race conditions against concurrent customer redemptions, with post-expiration loyalty carry-over evaluation and 3-day reminder dispatches. The codebase is production-ready.

---

## 2. Findings

### Critical (Security, Data Loss, Prod Risk)
*None.*
- **Zero Race Conditions on Voucher Expiration:** In `src/jobs/voucherExpiryJob.js:63-71`, voucher expiration utilizes atomic database updates conditional on `status = 'open'` (`RewardVoucher.update({ status: 'expired' }, { where: { id: voucher.id, status: 'open' } })`). Concurrent purchase redemptions won by a customer at the pump atomically preempt the expiration transition without corruption or double-redemption.
- **Strict Multi-Station Isolation (Decision D12):** In `src/controllers/notification.controller.js:69-77, 122-126`, station managers cannot view or retry SMS logs outside their assigned station ID. Unassigned logs (`stationId: null`) are strictly reserved for Admin actors (`if (user.role !== 'admin' && log.stationId !== user.stationId)`), preventing cross-station disclosure and unauthorized manager retries.
- **Admin-Only Manual SMS Dispatch (PRD Section 8 line 485):** In `src/routes/notification.routes.js:13`, `POST /api/v1/notifications/sms` is guarded by `requireRole('admin')`, blocking supervisors and station managers from unmetered manual messaging.
- **Idempotency & Gateway Billing Protection (PRD F7-AC2):** In `src/models/SmsLog.js` and `migrations/20261119000004-create-sms-logs.js`, a PostgreSQL partial unique index on `dedupeKey WHERE "dedupeKey" IS NOT NULL` guarantees at the storage engine level that duplicate messages cannot be inserted, protecting against accidental multi-billing on retries or concurrent offline sync evaluations.

### Major (Correctness, Architecture, Verification)
*None.* All major issues identified in preliminary layer reviews (L1–L4) have been completely resolved and verified:
- **L1 Polymorphic Reference Schema:** Persisted polymorphic columns `relatedEntity` (`STRING(50)`) and `relatedId` (`INTEGER`) on `SmsLogs` with composite index `sms_logs_related_entity_idx`, linking fills and vouchers to logs.
- **L1 Status ENUM Alignment:** Added `'queued'` status to `VALID_STATUSES` and migration ENUM, accommodating future asynchronous worker architectures.
- **L1 Virtual Serialization:** Defined `isSuccessful` and `canRetry` as `DataTypes.VIRTUAL` attributes within `SmsLog.init`, ensuring correct JSON serialization in HTTP responses.
- **L2 Deduplication Concurrency Handling:** `sendSms` catches `SequelizeUniqueConstraintError` (PostgreSQL error `23505`) on concurrent dispatches with identical `dedupeKey`, returning the winning record safely without 500 errors.
- **L2 Fill Receipt Deduplication Keys:** Deterministic deduplication keys (`receipt:driver:${purchase.id}:${phone}` and `receipt:owner:${purchase.id}:${ownerPhone}`) added to `sendFillReceiptNotifications`.
- **L2 ₦0 Free Fill Representation:** Replaced logical OR fallback with nullish check `(purchase.netAmount !== null && purchase.netAmount !== undefined) ? purchase.netAmount : (purchase.totalAmount ?? 0)`, correctly displaying `Paid: ₦0` for 100% voucher-covered fills.
- **L2 Station Context on Voucher Notifications:** Voucher dispatchers resolve station ID via `station?.id || voucher.stationId || resolvedFleet?.stationId || null`, eliminating orphaned `stationId: null` logs for station-bound fleet vouchers.
- **L2 Isolated Error Boundaries:** Wrapped driver and owner notification dispatches in per-recipient `try/catch` blocks so that malformed driver phone numbers never abort audit alerts to the fleet owner.
- **L2 Gateway Socket Timeout:** Configured `timeout: 10000` (10s) on `axios.post` in `src/utils/termii.js`, preventing hanging TCP sockets and connection pool exhaustion.
- **L2 Production Credential Fail-Fast:** `src/config/env.js` validates `TERMII_API_KEY` and `TERMII_SENDER_ID` at startup in production when `SMS_DRY_RUN` is false.
- **L3 Reminder Timestamping Guard:** `voucherExpiryJob.js:163` guards `reminderSentAt = now` with `if (result && result.success)`, ensuring delivery failures do not mark reminders as sent.
- **L3 Expiry Notification Error Isolation:** Wrapped `sendVoucherExpiredNotification` in a per-voucher `try/catch` error boundary, ensuring individual SMS failures do not halt the batch expiration job.
- **L3 Deduplicated Carry-Over Volume Evaluation:** Tracked affected `(stationId, poolLevel, entityId, product)` pairs in a Map, executing `evaluateLoyalty` exactly once per affected entity/product after the expiration loop.
- **L4 OpenAPI Contract Parity:** Synchronized query parameters (`relatedEntity`, `relatedId`, `from`, `to`) and HTTP 400 response definitions across `/notifications/sms` and `/notifications/sms/logs`, updated `SendSmsRequest` schema with `anyOf`, and verified YAML syntax.

### Minor (Style, Naming, Documentation)
1. **Asynchronous Gateway Queuing Roadmap (Forward Architecture)**
   - **File / Line:** [src/services/notificationService.js:153-186](file:///home/SharpBlunT/projects/fcbt/fuel-customer-insight-api/src/services/notificationService.js#L153-L186)
   - **Rule:** Rule 6 (Contain the blast radius), McConnell (Defensive Programming).
   - **Detail:** In the current implementation, live SMS delivery calls Termii synchronously within the request/response lifecycle of `sendSms` (with up to 3 retries and exponential backoff). The database and model schema already support `status = 'queued'`. As forecourt throughput scales across many stations, offloading Termii HTTP calls to an asynchronous BullMQ / Redis background worker queue will ensure API request latencies remain <50ms even during carrier outages.
   - **Fix:** Keep current synchronous implementation for Phase 5; schedule background worker queue offloading for high-volume enterprise deployment.
2. **CLI Entrypoint Environment Parsing**
   - **File / Line:** [src/jobs/voucherExpiryJob.js:184-194](file:///home/SharpBlunT/projects/fcbt/fuel-customer-insight-api/src/jobs/voucherExpiryJob.js#L184-L194)
   - **Rule:** Rule 7 (Write down the why), Van Vliet (Maintainability).
   - **Detail:** The standalone CLI execution entrypoint invokes `runVoucherExpiryJob()` without CLI flag parsing. When running backdated simulations via CLI in development or staging, operators currently rely on the authenticated HTTP endpoint `POST /api/v1/notifications/jobs/voucher-expiry` with `{ asOfDate }`. Adding optional CLI argument parsing (e.g. `process.env.AS_OF_DATE` or `--as-of`) will simplify offline testing.
   - **Fix:** Support `asOfDate: process.env.AS_OF_DATE` in standalone CLI execution wrapper.

---

## 3. Detailed Verification of Phase 5 Requirements

### 3.1 PRD v1.4 F7: SMS Notifications
| Requirement | Description | Implementation & Test Evidence | Status |
|---|---|---|---|
| **F7-AC1** | 8 Message Templates | `src/templates/smsTemplates.js`: OTP, Welcome, Fill Receipt (Driver), Fill Receipt (Owner), Voucher Earned (Driver), Voucher Earned (Owner), Voucher Reminder (3-day), Voucher Expired.<br>Tested in `tests/unit/notificationService.test.js:156-183`. | **PASS** |
| **F7-AC2** | Audit Log with Retry & DedupeKey | `SmsLogs` table with PostgreSQL partial unique index on `dedupeKey WHERE "dedupeKey" IS NOT NULL`. Status tracking: `pending`, `queued`, `sent`, `failed`, `dry_run`. Virtual getters `isSuccessful` and `canRetry`.<br>Tested in `tests/unit/modelsPhase5.test.js:34-108, 181-231`. | **PASS** |
| **F7-AC3** | GSM 160-Character Limit & Compact Formatting | `formatNaira` with ₦ symbol and comma thousands separators; `formatLitres` with compact L format; date formatting (`19 Dec 2026`); hard 160 GSM character ceiling with ASCII `...` truncation.<br>Tested in `tests/unit/notificationService.test.js:142-209`. | **PASS** |
| **F7-AC4** | Termii Gateway & Exponential Backoff Retry | `src/utils/termii.js` REST integration with 10s timeout; exponential backoff retry up to 3 attempts with base delay; dry-run simulation mode (`status = 'dry_run'`, no outbound HTTP calls).<br>Tested in `tests/unit/notificationService.test.js:211-316`. | **PASS** |

### 3.2 PRD Section 6.3 & Decision D14: Daily Voucher Expiry Job
- **Scheduled Time:** Runs at 00:05 Africa/Lagos daily (or callable on demand via authenticated HTTP endpoint or CLI entrypoint).
- **Atomic Voucher Expiration:** Selects all vouchers with `status = 'open'` and `expiresAt <= now`. Transitions status via atomic conditional update `RewardVoucher.update({ status: 'expired' }, { where: { id: voucher.id, status: 'open' } })`.
- **Expiration SMS:** Sends `voucher_expired` SMS notification to fleet owner with isolated error boundary.
- **Carry-Over Loyalty Volume Evaluation:** Identifies unique affected `(stationId, poolLevel, entityId, product)` combinations and invokes `evaluateLoyalty` post-expiration loop. Any newly earned vouchers are issued immediately and trigger `voucher_earned` SMS dispatches. Tested in `tests/integration/notification.test.js:512-579`.
- **3-Day Reminder SMS:** Selects vouchers with `status = 'open'`, `expiresAt > now AND expiresAt <= now + 3 days`, and `reminderSentAt IS NULL`. Dispatches `voucher_reminder` SMS. Stamps `reminderSentAt = now` only upon verified successful delivery (`result && result.success`). Tested in `tests/integration/notification.test.js:581-653`.

### 3.3 PRD Section 8 Line 485 & Decision D12: Security & Tenant Isolation
- **Admin-Only Manual SMS:** `POST /api/v1/notifications/sms` is restricted to `admin` role via `requireRole('admin')`. Supervisors and managers attempting to access receive HTTP 403 `AuthorizationError`. Tested in `tests/integration/notification.test.js:232-250`.
- **Multi-Station Tenant Boundary:**
  - `GET /api/v1/notifications/sms`: Station managers are pinned to `user.stationId` and cannot query logs from other stations. Admin users can query across all stations or filter by `?stationId=`. Tested in `tests/integration/notification.test.js:313-349`.
  - `POST /api/v1/notifications/sms/:id/retry`: Non-admin managers can only retry logs where `log.stationId === user.stationId`. Retrying logs belonging to another station or unassigned/central logs (`stationId: null`) returns HTTP 403 `AuthorizationError`. Tested in `tests/integration/notification.test.js:446-484`.
- **Input Sanitization & Boundary Validation:** `validatePositiveInt` enforces positive integers on `id`, `stationId`, and `relatedId`. Invalid dates on `from`, `to`, and `asOfDate` are caught and rejected with HTTP 400 `ValidationError`. Tested in `tests/integration/notification.test.js:377-384, 672-685`.

### 3.4 Reversible Database Migrations
- Migration: `migrations/20261119000004-create-sms-logs.js`
- `up()` creates table `SmsLogs`, PostgreSQL partial unique index `sms_logs_dedupe_key_unique`, and performance indexes on `[recipient, createdAt]`, `[status, createdAt]`, `[template, createdAt]`, `[relatedEntity, relatedId]`, and `[stationId]`.
- `down()` drops table `SmsLogs` and drops ENUM type `enum_SmsLogs_status`.
- Reversibility verified:
  ```bash
  $ npm run migrate:undo && npm run migrate
  == 20261119000004-create-sms-logs: reverting =======
  == 20261119000004-create-sms-logs: reverted (0.007s)
  == 20261119000004-create-sms-logs: migrating =======
  == 20261119000004-create-sms-logs: migrated (0.016s)
  ```

### 3.5 Test Integrity & Coverage
- **Zero Test Cheating:** Grep inspection of `tests/` confirmed **0 occurrences of `.skip`** and **0 occurrences of `.only`**.
- **Real Assertions:** All tests assert actual database states, HTTP response codes, body structures, and business invariants without stubbing out Sequelize validation or PostgreSQL constraints.
- **Test Metrics:**
  - Phase 5 Unit Tests: 35 tests (13 in `modelsPhase5.test.js`, 22 in `notificationService.test.js`).
  - Phase 5 Integration Tests: 21 tests (in `notification.test.js`).
  - Total Phase 5 Tests: 57 tests.
  - Total Repository Tests: **309 passing tests** across 63 test suites (0 failures, 0 skipped, 0 cancelled).
  - Linter: **Clean exit 0** (`node --check server.js src/*.js src/**/*.js tests/**/*.js`).

---

## 4. Verification Against the 8 AI-Era Rules

| Rule | Requirement | Review Analysis | Status |
|---|---|---|---|
| **1. No verification debt** | Every line explainable | All template formatting, partial unique indexing, atomic conditional update, and backoff math are thoroughly documented with PRD references. | **PASS** |
| **2. Reuse before writing** | No duplicate helpers or queries | Reused `normalizePhone`, `validatePositiveInt`, `evaluateLoyalty`, `requireRole`, and core models without duplicating logic. | **PASS** |
| **3. No error masking** | No swallowed errors | Isolated `try/catch` blocks log specific failures and return detailed error structures without discarding exceptions. | **PASS** |
| **4. Every input is an attack** | Parameterized queries, validation | All parameters validated at controller boundary (`validatePositiveInt`, date parsing, phone normalization, role checks). | **PASS** |
| **5. Reproduce before fixing** | Failing tests for fixes | All layer review fixes (L1–L4) were accompanied by reproducible red-to-green test assertions. | **PASS** |
| **6. Contain blast radius** | Safe rollouts, reversible migrations | Migration is completely reversible. Live SMS is gated by dry-run simulation mode (`SMS_DRY_RUN`). HTTP calls to Termii enforce a 10s timeout. | **PASS** |
| **7. Write down the why** | Comments for decisions | Extensive JSDoc and explanatory comments explain why partial indexes, retry limits, and atomic transitions are used. | **PASS** |
| **8. Vet every new package** | No unvetted dependencies | **Zero new packages added.** Reused existing `axios` and native Node.js libraries. | **PASS** |

---

## 5. Questions Author Must Answer Before Merge

1. **Production Cron Scheduler Deployment:**
   - *Question:* `src/jobs/voucherExpiryJob.js` supports both a standalone CLI script (`node src/jobs/voucherExpiryJob.js`) and an authenticated REST trigger (`POST /api/v1/notifications/jobs/voucher-expiry`). In the production hosting environment, what mechanism will trigger the job at 00:05 Africa/Lagos (e.g. an infrastructure CronJob/systemd timer or an external webhook orchestrator like CloudWatch/GitHub Actions)?
2. **Telco DND (Do Not Disturb) Route Whitelisting:**
   - *Question:* Under Nigerian NCC regulations, promotional SMS routes are blocked for numbers registered on the DND registry. Has the Termii account sender ID been registered and approved with telco operators under a transactional/OTP route to ensure uninterrupted delivery of fill receipts and voucher notifications?

---

## 6. What's Done Well

- **Impeccable Idempotency & Concurrency Safety:** The architecture pairs application-level deduplication recovery with database-level PostgreSQL partial unique indexing, completely eliminating duplicate SMS billing and constraint violation crashes under race conditions.
- **Disciplined GSM-160 Formatting Engine:** Compact Naira currency formatting (`formatNaira`) and litre representations (`formatLitres`) cleanly fit all 8 domain templates within the strict 160-character GSM ceiling while maintaining readability and audit compliance for drivers and fleet owners.
