# Fuel Customer Insight & Fleet Loyalty Build Plan (PRD v1.4)

This plan maps every phase to its architectural layers, planned commits, and acceptance criteria / test IDs as required by `BUILD_PROMPT.md` and `PRD.md` (PRD v1.4, 19 November 2026).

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
- **Scope:** Additive migrations for `FleetAccount` (`ownerType`, `operatingPattern`, NDPA consent, no odometer), `Vehicle` (`usageCategory`, `tankCapacityLitres`, no odometer), `VehicleDriver`, `Otp`, `StationPrice`, `Pump`, `Tank`, `PumpAttendant`; repurpose `Customer` to `Driver` preserving rows; reversible down migrations.
- **Covers:** F2-AC1, F2-AC6, F2-AC7, F5-AC1, F5-AC2, D2, D23, PRD Section 7

### Layer L2 (Domain)
- **Commit:** `feat(fleets): add fleet onboarding, otp verification, consent, and pricing services`
- **Scope:** Phone E.164 normalization, 6-digit OTP engine (10m expiry, max 5 attempts, max 3 sends/hr), NDPA consent recording, truck/tanker capacity validation (1–60,000L), pure domain function `poolLevelFor(fleet, vehicle)` (D2, ADR-005), complete removal of odometer inputs (D23), price/cost history service, unit tests.
- **Covers:** F2-AC1, F2-AC2, F2-AC3, F2-AC4, F2-AC5, F2-AC6, F2-AC7, F5-AC1, F5-AC2, D2, D23

### Layer L3 (Interface)
- **Commit:** `feat(api): add fleet onboarding, pricing, pump, and tank controllers and routes`
- **Scope:** `POST /fleets`, `GET /fleets`, `GET/PATCH /fleets/:id`, `POST /fleets/:id/otp/send`, `POST /fleets/:id/otp/verify`, `POST /fleets/:id/consent`, `POST /fleets/:id/vehicles`, `POST /fleets/:id/drivers`, `GET/PUT /station/prices`, `PUT /station/costs` (Admin only), `GET/POST /pumps`, `GET/POST /tanks`, `GET/POST /attendants`, integration tests.
- **Covers:** F2-AC1..F2-AC7, F5-AC1..F5-AC3, D2, D23

### Layer L4 (Contract & Docs)
- **Commit:** `docs(api): update openapi spec for fleets, prices, and station assets`
- **Scope:** `docs/openapi.yaml`, `docs/BUILD_NOTES.md` updates.
- **Covers:** Phase 2 DoD

---

## Phase 3: Stickers, Lookup Sessions & Offline Cache

### Layer L1 (Schema)
- **Commit:** `feat(db): add stickers and lookup sessions tables with partial indexes`
- **Scope:** Migrations for `Sticker` (number unique forever, optional QR token, partial unique on active vehicle) and `LookupSession` (UUID, expiresAt, plateConfirmFailures, userAgent).
- **Covers:** F3-AC1, F3-AC3, F3-AC5, F4-AC1, F4-AC3, D21

### Layer L2 (Domain)
- **Commit:** `feat(stickers): add sticker inventory management and lookup session service`
- **Scope:** Sequential batch generator (e.g. 001–050), vehicle binding, lost/void status transitions, 3-digit zero-padding formatters, lookup session lifecycle (10m TTL, single-use, rate limit 20/min/user), plateConfirm matcher (last 3 chars alphanumeric case-insensitive, 3-attempt lockout), unit tests.
- **Covers:** F3-AC1, F3-AC2, F3-AC3, F3-AC4, F3-AC5, F4-AC1, F4-AC3, D18, D22, T18, T19

### Layer L3 (Interface)
- **Commit:** `feat(api): add sticker inventory, lookup session, and offline cache endpoints`
- **Scope:** `POST /stickers/ranges`, `GET /stickers`, `POST /stickers/:number/bind`, `PATCH /stickers/:number/status`, `GET /lookup/:stickerNumber`, `GET /lookup/qr/:token`, `GET /offline/sticker-cache` (ETag, no phone numbers), integration tests.
- **Covers:** F3-AC1..F3-AC5, F4-AC1, F4-AC3, F15-AC1, D18, D21, D22, T18, T19

### Layer L4 (Contract & Docs)
- **Commit:** `docs(api): update openapi spec for sticker inventory and lookup endpoints`
- **Scope:** `docs/openapi.yaml`, `docs/BUILD_NOTES.md` updates.
- **Covers:** Phase 3 DoD

---

## Phase 4: Fills, Purchases & Loyalty Engine

### Layer L1 (Schema)
- **Commit:** `feat(db): add loyalty rules, reward vouchers, and purchases extension tables`
- **Scope:** Tables `LoyaltyRule` (seeds: AGO 1000/5/30/12, PMS 500/5/30/12), `RewardVoucher` (`poolLevel`, partial unique indexes for vehicle-level and fleet-level open vouchers), extend `Purchase` (`poolLevel` snapshot, `attendantId`, `unitCost`, `lookupSessionId`, `lookupDurationMs`, `deviceUserAgent`, offline sync fields, void fields, no odometer).
- **Covers:** F4-AC2, F4-AC7, F4-AC8, F6-AC2, F6-AC3, D2, D8, D23, ADR-005

### Layer L2 (Domain)
- **Commit:** `feat(loyalty): implement transactional purchase logging and derived loyalty engine`
- **Scope:** Transactional fill logging (AC9), vehicle litre cap (`tankCapacityLitres * 1.05` or type cap), 30-minute duplicate block, voucher redemption with remainder forfeit (D9), pure integer kobo/centilitres math (ADR-004), derived progress query (`SUM(paidLitres) - threshold * vouchersInWindow`), row locking on `Vehicle` or `FleetAccount` depending on `poolLevel`, purchase void logic (F11), unit tests covering full test cases T1–T24 (including T20–T24 pooling scenarios).
- **Covers:** F4-AC2..F4-AC9, F5-AC3, F6-AC1..F6-AC4, F11-AC1..F11-AC3, D2..D10, T1–T24, ADR-001, ADR-004, ADR-005

### Layer L3 (Interface)
- **Commit:** `feat(api): add purchase creation, sync batch, review queue, and void endpoints`
- **Scope:** `POST /purchases`, `POST /purchases/sync` (batch max 50 offline fills, de-dupe `clientUuid`), `GET /purchases/review`, `POST /purchases/:id/review` (approve/reject with reason), `GET /purchases` (filtered query), `POST /purchases/:id/void` (manager reason, audits), integration tests.
- **Covers:** F4-AC2..F4-AC10, F11-AC1..F11-AC3, F15-AC3..F15-AC6, D17

### Layer L4 (Contract & Docs)
- **Commit:** `docs(api): update openapi spec for fills, purchases, and loyalty vouchers`
- **Scope:** `docs/openapi.yaml`, `docs/BUILD_NOTES.md` updates.
- **Covers:** Phase 4 DoD

---

## Phase 5: Notifications & Scheduled Background Jobs

### Layer L1 (Schema)
- **Commit:** `feat(db): add sms logs table with retry and deduplication constraints`
- **Scope:** Table `SmsLog` (recipient, template, body, status, attempts, providerResponse, dedupeKey unique).
- **Covers:** F7-AC2

### Layer L2 (Domain)
- **Commit:** `feat(notifications): add notification service, termii gateway, and templates`
- **Scope:** Notification gateway wrapping Termii client, `SMS_DRY_RUN` toggle, 160-char template engine (OTP, welcome, fill receipt to driver and owner, voucher earned to driver and/or owner, expiry reminder, expired), exponential backoff retry (up to 3 attempts), unit tests.
- **Covers:** F7-AC1, F7-AC2, F7-AC3, F7-AC4, D16

### Layer L3 (Interface & Jobs)
- **Commit:** `feat(jobs): add daily voucher expiration and reminder cron job`
- **Scope:** Daily cron scheduled at 00:05 Africa/Lagos: marks expired vouchers, queues reminder SMS 3 days prior to expiration (dedupeKey `reminder:voucherId`), re-evaluates carried-over litres; `POST /notifications/sms` (Admin only) integration tests.
- **Covers:** F6-AC1, F7-AC1, F7-AC2, D14, PRD Section 12

### Layer L4 (Contract & Docs)
- **Commit:** `docs(api): update openapi spec for notifications and update build notes`
- **Scope:** `docs/openapi.yaml`, `docs/BUILD_NOTES.md` updates.
- **Covers:** Phase 5 DoD

---

## Phase 6: Readings, Volume Watch, Reports & Prospects

### Layer L1 (Schema)
- **Commit:** `feat(db): add daily readings, station notes, baseline, reconciliation flags, and prospects tables`
- **Scope:** Tables `PumpReading` (closingMeter, prefilled opening, throughputLitres, isBaseline), `TankReading` (optional opening/closing dips, receipts), `DailyStationNote`, `BaselineThroughput`, `ReconciliationFlag`, `Prospect`, `ProspectActivity`, `FleetContact` (volume drop / no-fill outreach).
- **Covers:** F9-AC1, F9-AC3, F13-AC1, F13-AC6, F14-AC4, D15, D16

### Layer L2 (Domain)
- **Commit:** `feat(reports): implement daily reconciliation, volume watch engine, and prospect pipeline`
- **Scope:** Streamlined daily readings reconciliation (pump throughput = closing - opening, `FLEET_EXCEEDS_PUMP` check, optional tank dip check `TANK_VARIANCE`), non-blocking reconciliation reporting (D15), Volume Watch detection engine (volume drop ≥ 30% over 14d, pattern gap exceedance; F14-AC2), Top customers ranking (7/30/90 days spend, litres, margin for Admin; F8), daily summary aggregator (F10), prospect conversion to fleet (F9-AC5), unit tests.
- **Covers:** F8-AC1..F8-AC3, F9-AC1..F9-AC5, F10-AC1..F10-AC4, F13-AC1..F13-AC8, F14-AC1..F14-AC5, D15, D16

### Layer L3 (Interface)
- **Commit:** `feat(api): add readings, reconciliation, volume watch, reports, and prospects endpoints`
- **Scope:** `POST /readings/daily`, `GET /readings`, `PATCH /readings/:type/:id`, `POST /readings/baseline/import`, `GET/POST /daily-notes`, `GET /reconciliation`, `PATCH /reconciliation/flags/:id`, `GET /reports/volume-vs-baseline`, `GET /reports/volume-watch`, `GET/POST /fleets/:id/contacts`, `GET /reports/top-customers`, `GET /reports/daily`, `GET/POST /prospects`, `PATCH /prospects/:id`, `POST /prospects/:id/convert`, `GET/POST /prospects/:id/activities`, `GET/PUT /loyalty-rules`, `GET /audit-logs`, integration tests.
- **Covers:** F8..F10, F12..F14, D15, D16

### Layer L4 (Contract & Docs)
- **Commit:** `docs(api): update openapi spec for readings, volume watch, reports, and prospects`
- **Scope:** `docs/openapi.yaml`, `docs/BUILD_NOTES.md` updates.
- **Covers:** Phase 6 DoD

---

## Phase 7: Web Application (FCPB-web Repo)

### Layer W1 (Scaffolding & Auth Client)
- **Commit:** `feat(web): scaffold server-rendered express app, session cookies, and api client`
- **Scope:** Node/Express server in web repo, template engine with auto-escaping, session management via httpOnly Secure cookie, server-to-server `ApiClient` calling API `/api/v1`, CSRF middleware, route tests.
- **Phase:** 7 · Layer: W1
- **Covers:** PRD Section 9, D13, ADR-003, W1

### Layer W2 (Layout & Mobile CSS)
- **Commit:** `feat(web): add mobile-first css stylesheet and base template`
- **Scope:** Semantic HTML layout, CSS custom properties, responsive 360px layout, touch targets ≥ 48px, accessible form styling, header, navigation.
- **Phase:** 7 · Layer: W2
- **Covers:** PRD Section 9, W2

### Layer W3 (Pages)
- **Commit Batch 1:** `feat(web): add login, logout, and home dashboard pages`
  - Scope: Login, Home with badges ("Volume Watch: not contacted", "fills to review", offline count), route tests.
  - Covers: PRD Section 9, F14-AC5
- **Commit Batch 2:** `feat(web): add multi-step fleet onboarding wizard`
  - Scope: Company info (`ownerType`, `operatingPattern`) -> OTP verification -> NDPA consent -> Vehicle (`usageCategory`, `tankCapacityLitres`, computed `poolLevel` displayed, no odometer) -> Driver creation -> Sticker binding.
  - Covers: F2-AC1..F2-AC7, F3-AC3, D2, D23
- **Commit Batch 3:** `feat(web): add sticker lookup, fill logging, and receipt success screens`
  - Scope: Large keypad sticker lookup, plate-confirm check, fill logging form (computed preview, no odometer), fill success with progress bars.
  - Covers: F4-AC1..F4-AC4, D11, D18, D22, D23
- **Commit Batch 4:** `feat(web): add fleet detail and top customers reports pages`
  - Scope: Fleet vehicle/driver list, loyalty history, top customer ranking table with CSV export.
  - Covers: F8-AC1..F8-AC3
- **Commit Batch 5:** `feat(web): add prospects pipeline and activity logging screens`
  - Scope: Prospect board, stage filter, activity timeline, convert-to-fleet action.
  - Covers: F9-AC1..F9-AC5
- **Commit Batch 6:** `feat(web): add manager daily close, review queue, today, and volume watch screens`
  - Scope: Today summary, streamlined daily meter entry form with pre-filled opening, Volume Watch dashboard with outreach contact logging modal (F14), review queue approval/rejection, volume vs baseline view.
  - Covers: F10-AC1..F10-AC4, F13-AC1..F13-AC7, F14-AC1..F14-AC5, F15-AC4, D15, D16
- **Commit Batch 7:** `feat(web): add station settings and administration screens`
  - Scope: Price/cost controls, loyalty rules, pump/tank list, sticker batch generator, audit trail.
  - Covers: F5-AC1, F5-AC2, F12-AC1

### Layer W4 (Offline Queue & Service Worker)
- **Commit:** `feat(web): implement vanilla offline sticker cache and indexeddb sync queue`
- **Scope:** `public/offline.js` (< 15kb) and `public/sw.js`; offline sticker lookup, client-side plate confirmation, voucher hiding offline (D17), IndexedDB fill queue, automatic sync via `/sync` proxy route; verified with JS disabled while online.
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
- **Scope:** Comprehensive seeder per PRD Section 14.1 (1 station, 4 pumps, 2 tanks, 4 attendants, 4 staff, 5 fleets [3 company, 2 individual-owned; mixed haulage, road transport, other vehicles], 20 vehicles, 30 drivers, stickers 001–100, 300 historical purchases over 14 months, 60 days of readings, 8 weeks of baseline throughput, prices and costs, 10 prospects).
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

## Phase 9: P1 Win-Back SMS from Volume Watch

### Layer L2 (Domain)
- **Commit:** `feat(fleets): add win-back sms trigger and contact logging for volume watch rows`
- **Scope:** Manager-triggered win-back SMS dispatched to fleet owner from Volume Watch row (logged in `SmsLog` and `FleetContact`). Never automatic (D16, F16-AC1).
- **Phase:** 9 · Layer: L2
- **Covers:** F16-AC1

### Layer L3 (Interface)
- **Commit:** `feat(api): add win-back sms endpoint for volume watch`
- **Scope:** `POST /fleets/:id/win-back-sms` (Manager only), integration tests.
- **Phase:** 9 · Layer: L3
- **Covers:** F16-AC1

### Layer L4 (Contract & Docs)
- **Commit:** `docs(api): update openapi spec for win-back sms`
- **Scope:** Update `docs/openapi.yaml`, README, and `docs/BUILD_NOTES.md`.
- **Phase:** 9 · Layer: L4
- **Covers:** Phase 9 DoD
