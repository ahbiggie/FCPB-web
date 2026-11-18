# Fuel Customer Insight & Fleet Loyalty Build Plan (PRD v1.3)

This plan maps every phase to its architectural layers, planned commits, and acceptance criteria / test IDs as required by `BUILD_PROMPT.md` and `PRD.md`.

---

## Phase 1: Foundation, Authentication & Security Baseline

### Layer L1 (Schema)
- **Commit:** `feat(db): add station, staff user, refresh token, station settings, and audit log tables`
- **Scope:** Migrations, Sequelize models (`Station`, `StaffUser`, `RefreshToken`, `StationSetting`, `AuditLog`), associations, rollback migrations.
- **Covers:** F1-AC1, F1-AC2, F12-AC1, F12-AC2

### Layer L2 (Domain)
- **Commit:** `feat(auth): add auth service, token generation, password hashing, and login rate limiting`
- **Scope:** Services for authentication, bcrypt password hashing (cost ≥ 10), JWT access token (15m), refresh token rotation & revocation (7d), lockout logic (5 failed attempts in 15m -> 15m lockout), unit tests.
- **Covers:** F1-AC1, F1-AC2, F1-AC4

### Layer L3 (Interface)
- **Commit:** `feat(api): mount /api/v1 routes, auth controller, role middleware, and health check`
- **Scope:** Express router under `/api/v1`, auth middleware (`authenticate`, `requireRole`), `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`, `GET /health`, integration tests.
- **Covers:** F1-AC2, F1-AC3, F1-AC4, GET /health

### Layer L4 (Contract & Docs)
- **Commit:** `docs(api): document phase 1 openapi spec and update build notes`
- **Scope:** `docs/openapi.yaml` auth endpoints, README update, CI linting & test runner configuration.
- **Covers:** PRD Section 8, Phase 1 DoD

---

## Phase 2: Accounts, Fleet Onboarding & Station Infrastructure

### Layer L1 (Schema)
- **Commit:** `feat(db): add fleet accounts, vehicles, driver migration, station prices, pumps, and tanks`
- **Scope:** Additive migrations for `FleetAccount`, `Vehicle`, `VehicleDriver`, `Otp`, `StationPrice`, `Pump`, `Tank`, `PumpAttendant`; repurpose `Customer` to `Driver` preserving rows; reversible down migrations.
- **Covers:** F2-AC1, F2-AC6, F2-AC7, F5-AC1, F5-AC2, PRD Section 7

### Layer L2 (Domain)
- **Commit:** `feat(fleets): add fleet onboarding, otp verification, consent, and pricing services`
- **Scope:** Phone E.164 normalization, 6-digit OTP engine (10m expiry, max 5 attempts, max 3 sends/hr), NDPA consent recording, truck/tanker capacity validation (1–60,000L), price/cost history service, unit tests.
- **Covers:** F2-AC1, F2-AC2, F2-AC3, F2-AC4, F2-AC5, F2-AC6, F2-AC7, F5-AC1, F5-AC2

### Layer L3 (Interface)
- **Commit:** `feat(api): add fleet onboarding, pricing, pump, and tank controllers and routes`
- **Scope:** `POST /fleets`, `GET /fleets`, `GET/PATCH /fleets/:id`, `POST /fleets/:id/otp/send`, `POST /fleets/:id/otp/verify`, `POST /fleets/:id/consent`, `POST /fleets/:id/vehicles`, `POST /fleets/:id/drivers`, `GET/PUT /station/prices`, `PUT /station/costs` (Admin only), `GET/POST /pumps`, `GET/POST /tanks`, `GET/POST /attendants`, integration tests.
- **Covers:** F2-AC1..F2-AC7, F5-AC1..F5-AC3

### Layer L4 (Contract & Docs)
- **Commit:** `docs(api): update openapi spec for fleets, prices, and station assets`
- **Scope:** `docs/openapi.yaml`, `docs/BUILD_NOTES.md` updates.
- **Covers:** Phase 2 DoD

---

## Phase 3: Stickers, Lookup Sessions & Offline Cache

### Layer L1 (Schema)
- **Commit:** `feat(db): add stickers and lookup sessions tables with partial indexes`
- **Scope:** Migrations for `Sticker` (number unique, optional token, partial unique on active vehicle) and `LookupSession` (UUID, expiresAt, plateConfirmFailures, userAgent).
- **Covers:** F3-AC1, F3-AC3, F3-AC5, F4-AC1, F4-AC3

### Layer L2 (Domain)
- **Commit:** `feat(stickers): add sticker inventory management and lookup session service`
- **Scope:** Sequential batch generator (e.g. 001–050), vehicle binding, lost/void status transitions, 3-digit zero-padding formatters, lookup session lifecycle (10m TTL, single-use, rate limit 20/min/user), plateConfirm matcher (last 3 chars alphanumeric case-insensitive, 3-attempt lockout), unit tests.
- **Covers:** F3-AC1, F3-AC2, F3-AC3, F3-AC4, F3-AC5, F4-AC1, F4-AC3, T18, T19

### Layer L3 (Interface)
- **Commit:** `feat(api): add sticker inventory, lookup session, and offline cache endpoints`
- **Scope:** `POST /stickers/ranges`, `GET /stickers`, `POST /stickers/:number/bind`, `PATCH /stickers/:number/status`, `GET /lookup/:stickerNumber`, `GET /lookup/qr/:token`, `GET /offline/sticker-cache` (ETag, no phone numbers), integration tests.
- **Covers:** F3-AC1..F3-AC5, F4-AC1, F4-AC3, F15-AC1, T18, T19

### Layer L4 (Contract & Docs)
- **Commit:** `docs(api): update openapi spec for sticker inventory and lookup endpoints`
- **Scope:** `docs/openapi.yaml`, `docs/BUILD_NOTES.md`.
- **Covers:** Phase 3 DoD

---

## Phase 4: Fills, Loyalty Engine, Voids & Offline Sync

### Layer L1 (Schema)
- **Commit:** `feat(db): extend purchases and add loyalty rules, reward vouchers, and vehicle caps`
- **Scope:** Extended `Purchase` table (telemetry fields, integer kobo/centilitres columns, source, clientUuid, reviewStatus), `LoyaltyRule`, `RewardVoucher` (partial unique index on open voucher per fleet/product), `VehicleCap`.
- **Covers:** F4-AC2, F4-AC8, F6-AC2, F6-AC3, PRD Section 6 & 7

### Layer L2 (Domain)
- **Commit:** `feat(loyalty): implement test-first loyalty engine, fill validation, and purchase voiding`
- **Scope:** Test-first suite covering T1–T19; derived progress engine (`windowLitres - threshold * vouchers`), voucher issuance, single open voucher constraint, single voucher redemption with forfeit rule, litre cap validation (tankCapacity * 1.05 or VehicleCap), 30m duplicate check, odometer validation, purchase void with voucher restoration, offline sync re-validation engine.
- **Covers:** F4-AC2..F4-AC9, F6-AC1..F6-AC4, F11-AC1..F11-AC3, F15-AC4..F15-AC6, T1..T19

### Layer L3 (Interface)
- **Commit:** `feat(api): add fill logging, purchase void, offline sync, and review queue endpoints`
- **Scope:** `POST /purchases` (transactional), `POST /purchases/sync` (batch up to 50, per-item status), `GET /purchases/review`, `POST /purchases/:id/review` (approve/reject), `POST /purchases/:id/void`, `GET /purchases`, integration tests.
- **Covers:** F4-AC2..F4-AC10, F11-AC1..F11-AC3, F15-AC3..F15-AC6, T15, T16, T17

### Layer L4 (Contract & Docs)
- **Commit:** `docs(api): update openapi spec for purchase and loyalty endpoints`
- **Scope:** `docs/openapi.yaml`, `docs/BUILD_NOTES.md`.
- **Covers:** Phase 4 DoD

---

## Phase 5: Notifications, SMS Service & Scheduled Jobs

### Layer L1 (Schema)
- **Commit:** `feat(db): add sms log table with deduplication key`
- **Scope:** Migration for `SmsLog` (recipient, template, body, status, attempts, providerResponse JSON, dedupeKey unique).
- **Covers:** F7-AC2, F14-AC4

### Layer L2 (Domain)
- **Commit:** `feat(notifications): add notification service, templates, retry queue, and scheduled jobs`
- **Scope:** Single template module (OTP, welcome, receipt, voucher earned, voucher reminder, voucher expired, weekly statement ≤306 chars), Termii wrapper with exponential backoff (up to 3 retries), `SMS_DRY_RUN` support, daily voucher expiry/reminder job (00:05 Lagos), weekly fleet statement job (Monday 07:00 Lagos) with idempotency key, unit tests.
- **Covers:** F7-AC1, F7-AC2, F7-AC3, F7-AC4, F14-AC1, F14-AC2, F14-AC3, F14-AC4, T9

### Layer L3 (Interface)
- **Commit:** `feat(api): add notification triggers and administrative sms endpoints`
- **Scope:** Post-commit async SMS dispatch integration in fill logging, `POST /notifications/sms` (Admin only), job trigger hooks for automated tests, integration tests.
- **Covers:** F4-AC10, F7-AC1..F7-AC4, F14-AC1..F14-AC4

### Layer L4 (Contract & Docs)
- **Commit:** `docs(api): update openapi spec for notification service and jobs`
- **Scope:** `docs/openapi.yaml`, `docs/BUILD_NOTES.md`.
- **Covers:** Phase 5 DoD

---

## Phase 6: Forecourt Readings, Reconciliation, Reports & Prospects

### Layer L1 (Schema)
- **Commit:** `feat(db): add pump readings, tank readings, baseline throughput, flags, and prospects`
- **Scope:** Migrations for `PumpReading`, `TankReading`, `DailyStationNote`, `BaselineThroughput`, `ReconciliationFlag`, `Prospect`, `ProspectActivity`.
- **Covers:** F9-AC1, F9-AC3, F12-AC1, F12-AC2, F13-AC1, F13-AC4, F13-AC6

### Layer L2 (Domain)
- **Commit:** `feat(reconciliation): add meter/dip reconciliation engine, prospect pipeline, and reports services`
- **Scope:** Daily pump throughput calculation, `FLEET_EXCEEDS_PUMP` flag detector, `TANK_VARIANCE` detector (0.5% tolerance), pre-pilot baseline CSV parser, prospect state transitions (New -> Contacted -> Interested -> Onboarded/Lost) with append-only activity log, prospect-to-fleet conversion, top customers aggregator (7/30/90 days with margin for Admin), daily summary aggregator (loyalty share %, net loyalty margin), unit tests.
- **Covers:** F8-AC1..F8-AC3, F9-AC1..F9-AC5, F10-AC1..F10-AC4, F12-AC1..F12-AC2, F13-AC1..F13-AC8

### Layer L3 (Interface)
- **Commit:** `feat(api): add readings, reconciliation, prospects, and report endpoints`
- **Scope:** `POST /readings/daily`, `GET /readings`, `PATCH /readings/:type/:id`, `POST /readings/baseline/import`, `GET/POST /daily-notes`, `GET /reconciliation`, `PATCH /reconciliation/flags/:id`, `GET /reports/top-customers`, `GET /reports/daily`, `GET /reports/volume-vs-baseline`, `GET/POST /prospects`, `PATCH /prospects/:id`, `POST /prospects/:id/convert`, `GET/POST /prospects/:id/activities`, `GET /audit-logs`, integration tests.
- **Covers:** F8-AC1..F8-AC3, F9-AC1..F9-AC5, F10-AC1..F10-AC4, F12-AC1..F12-AC2, F13-AC1..F13-AC8

### Layer L4 (Contract & Docs)
- **Commit:** `docs(api): update openapi spec for readings, reports, and prospects`
- **Scope:** Complete `docs/openapi.yaml`, update `docs/BUILD_NOTES.md`.
- **Covers:** Phase 6 DoD

---

## Phase 7: Web Application (FCPB-web Repository)

### Layer W1 (Skeleton)
- **Commit:** `feat(web): initialize express web server, session auth, csrf, and ApiClient`
- **Scope:** Express server, template engine with auto-escaping, server-side session in httpOnly Secure cookie, CSRF middleware on forms, centralized `ApiClient` communicating server-to-server with API, test setup with stubbed `ApiClient`.
- **Phase:** 7 · Layer: W1
- **Covers:** D13, PRD Section 9, W1

### Layer W2 (Design Base)
- **Commit:** `feat(web): add forecourt layout template and mobile-first css stylesheet`
- **Scope:** Semantic HTML layout, `public/css/app.css` (custom properties, 360px mobile-first, touch targets ≥ 48px, high-contrast outdoor theme), header/navigation.
- **Phase:** 7 · Layer: W2
- **Covers:** PRD Section 9, W2

### Layer W3 (Pages)
- **Commit Batch 1:** `feat(web): add login, logout, and home dashboard pages`
  - Scope: Login, Home with badges ("readings missing", "fills to review", offline count), route tests.
  - Phase: 7 · Layer: W3
  - Covers: PRD Section 9
- **Commit Batch 2:** `feat(web): add multi-step fleet onboarding wizard`
  - Scope: Company info -> OTP verification -> NDPA consent -> Vehicle & Tank capacity -> Driver creation -> Sticker binding.
  - Phase: 7 · Layer: W3
  - Covers: F2-AC1..F2-AC7, F3-AC3
- **Commit Batch 3:** `feat(web): add sticker lookup, fill logging, and receipt success screens`
  - Scope: Large keypad sticker lookup, plate-confirm check, fill logging form (computed preview), fill success with progress bars.
  - Phase: 7 · Layer: W3
  - Covers: F4-AC1..F4-AC4, D11, D22
- **Commit Batch 4:** `feat(web): add fleet detail and top customers reports pages`
  - Scope: Fleet vehicle/driver list, loyalty history, top customer ranking table with CSV export.
  - Phase: 7 · Layer: W3
  - Covers: F8-AC1..F8-AC3
- **Commit Batch 5:** `feat(web): add prospects pipeline and activity logging screens`
  - Scope: Prospect board, stage filter, activity timeline, convert-to-fleet action.
  - Phase: 7 · Layer: W3
  - Covers: F9-AC1..F9-AC5
- **Commit Batch 6:** `feat(web): add manager daily close, review queue, today, and volume reports`
  - Scope: Today summary, daily meter/dip entry form with carryover, review queue approval/rejection, volume vs baseline view.
  - Phase: 7 · Layer: W3
  - Covers: F10-AC1..F10-AC4, F13-AC1..F13-AC7, F15-AC4
- **Commit Batch 7:** `feat(web): add station settings and administration screens`
  - Scope: Price/cost controls, loyalty rules, pump/tank list, sticker batch generator, audit trail.
  - Phase: 7 · Layer: W3
  - Covers: F5-AC1, F5-AC2, F12-AC1

### Layer W4 (Offline Queue & Service Worker)
- **Commit:** `feat(web): implement vanilla offline sticker cache and indexeddb sync queue`
- **Scope:** `public/offline.js` (< 15kb) and `public/sw.js`; offline sticker lookup, client-side plate confirmation, voucher hiding offline, IndexedDB fill queue, automatic sync via `/sync` proxy route; verified with JS disabled while online.
- **Phase:** 7 · Layer: W4
- **Covers:** D17, F15-AC1..F15-AC6, W4

### Layer W5 (Quality Pass)
- **Commit:** `chore(web): accessibility audit, page weight verification, and web documentation`
- **Scope:** WCAG contrast checks, aria labels, page payload verification (< 100kb), slow-3G audit, web README.
- **Phase:** 7 · Layer: W5
- **Covers:** PRD Section 11, W5

---

## Phase 8: Hardening, Full Seed Data & Pilot Readiness

### API Layer L1 (Seed & Data Baseline)
- **Commit:** `feat(db): add comprehensive pilot seeder with 14-month history and baseline readings`
- **Scope:** Comprehensive seeder per PRD Section 14.1 (1 station, 4 pumps, 2 tanks, 4 attendants, 4 staff, 5 fleets, 20 vehicles, 30 drivers, stickers 001–100, 300 historical purchases over 14 months, 60 days of readings, 8 weeks of baseline throughput, prices and costs, 10 prospects).
- **Phase:** 8 · Layer: L1
- **Covers:** PRD Section 14.1

### API Layer L3 (Interface Security & Limits)
- **Commit:** `feat(api): add helmet, cors, rate limiters, and payload limits`
- **Scope:** Helmet security headers, Express body limit (100kb), rate limiters (login 5/15 min, OTP 3/hr, API 120/min), CORS policy, integration tests.
- **Phase:** 8 · Layer: L3
- **Covers:** PRD Section 10

### Web Layer W5 (Quality & Hardening)
- **Commit:** `chore(web): harden web server security and finalize deployment configuration`
- **Scope:** Helmet, CSP headers, production session configuration, clean setup verification.
- **Phase:** 8 · Layer: W5
- **Covers:** PRD Section 10, PRD Section 14.1

---

## Phase 9: P1 Lapsed Fleets & Win-Back

*(Note: Relies on existing schema models; no L1 schema migration required).*

### Layer L2 (Domain)
- **Commit:** `feat(fleets): add lapsed fleet detection engine by operating pattern and median gap`
- **Scope:** Domain service querying fleets with last fill > N days (daily 3, weekdays 5, haulage trips 14, irregular 21) or > 2× median fill interval; win-back SMS template integration; unit tests.
- **Phase:** 9 · Layer: L2
- **Covers:** F16-AC1

### Layer L3 (Interface)
- **Commit:** `feat(api): add lapsed fleets query and win-back sms trigger endpoints`
- **Scope:** `GET /reports/lapsed?days=`, `POST /fleets/:id/win-back` (Manager only), integration tests.
- **Phase:** 9 · Layer: L3
- **Covers:** F16-AC1, F16-AC2

### Layer L4 (Contract & Docs)
- **Commit:** `docs(api): update openapi spec for lapsed fleets and win-back`
- **Scope:** Update `docs/openapi.yaml`, README, and `docs/BUILD_NOTES.md`.
- **Phase:** 9 · Layer: L4
- **Covers:** Phase 9 DoD
