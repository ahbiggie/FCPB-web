# Fuel Customer Insight & Fleet Loyalty Build Notes (PRD v1.3)

## Overview
Tracking build execution, review records, package vetting, trade-offs, and technical debt across build phases.

---

## Step 0: Reconnaissance and Plan
- **Branch:** `build/prd-v1.3` initialized in both `fuel-customer-insight-api` and `FCPB-web`.
- **Specs & Reviews Standard:** `docs/PRD.md` and `.claude/skills/production-code-review/SKILL.md` placed in both repositories.
- **Architectural Decision Records:**
  - `ADR-001`: Loyalty progress is derived, not stored as a running total.
  - `ADR-002`: Lookup sessions and plate confirmation replace QR scanning.
  - `ADR-003`: The web app is a server-rendered frontend that calls the API server-to-server.
  - `ADR-004`: Money is handled in integer kobo and integer centilitres.
- **Trade-Offs & Decisions:** Detailed in `docs/decision.md` across 7 key architectural trade-offs.
- **Build Plan:** Detailed layer-by-layer mapping in `docs/BUILD_PLAN.md` covering all acceptance criteria F1–F16 and tests T1–T19 across Phases 1–9.
- **Review Questions Answered:**
  - *Q1 (Phase 8 seed vs interface split):* Confirmed. Pilot seed data generation is partitioned strictly under `Layer L1 (Schema/Seed)` to maintain single-responsibility and stay below the 400-line commit threshold. Express security headers and rate limiters are partitioned under `Layer L3 (Interface)`.
  - *Q2 (Phase 9 schema requirements):* Confirmed. F16 (lapsed fleets) relies entirely on `Layer L2 (Domain)` aggregations over existing `FleetAccount` and `Purchase` models and calls existing `notificationService` (F7) without new database migrations.

---

## Vetted Packages Log
*(Rule 8: needed, maintained, widely used, correctly spelled, compatible licence, pinned in lockfile)*

| Package | Version | Purpose | Why standard library was insufficient | Vetted Date |
|---|---|---|---|---|
| (Baseline) | | | | |

---

## Open-Q Defaults Used
- **Q1 (Supervisors per shift / queue speed):** Designed for single supervisor flow per pump cluster; measured by server-side lookup sessions.
- **Q2 (Domain & hosting):** Number-only stickers decoupled from public web domain; `APP_BASE_URL` read from env.
- **Q3 (Free voucher litres earning rewards):** Explicitly non-qualifying (`paidLitres = litres - discountLitres`).
- **Q4 (Void reversing issued vouchers):** Issued vouchers are not clawed back; purchase void is flagged in audit trail.
- **Q5 (NDPA consent wording):** Placeholder versioned text configurable via `StationSetting`.
- **Q6 (Tank variance tolerance):** 0.5% default configured in `StationSetting`.

---

## Tech Debt & Deferred Minor Findings
*Documented per Van Vliet quality standard.*
- None currently.

---

## Blocked Items
- None.

---

# PRD v1.5 change (branch `build/prd-v1.5`)

The v1.4 build history lives in `docs/BUILD_NOTES.md` and in this file above. v1.5 work is recorded below.

**Branch policy.** The v1.4 build ended up on `main`. From v1.5 on this is deliberate: all work goes on `build/prd-v1.5`, and nothing is committed to `main` directly.

## Review history of the docs commit

BLOCKED: v1.5 docs — attempt 1 of `docs: PRD v1.5 and ADR-006 to ADR-008` ended on Fix first after 3 review rounds (a paragraph inside the deviations table cut DEV-4 out of it); tried 3 rounds of fixes; needed a fresh review cycle on the corrected docs.

Resolution: the paragraph was moved below the table and the docs went through a fresh review cycle (attempt 2) with a new reviewer. This note is committed in the attempt 2 commit and was reviewed with it, not as a separate note-only commit, because the note and the fix touch the same file. That is an accepted exception to BUILD_PROMPT Section 10. Both attempts, with every round and the final verdict, are in `docs/reviews/V15-DOCS-01.md`.

## v1.5 baseline

Measured on `main` (3505a2f) before any v1.5 change.

| Check | Result |
|---|---|
| `npm test` | **Broken**: reported `# tests 0`. Same single-quoted glob problem as the API repo on Windows. |
| `node --test "tests/**/*.test.js"` | 169 tests, 169 pass, 0 fail |
| Uncommitted browser-test fixes found on `main` | Two real bugs from the first browser test, with 3 tests (2 go red without the fix, 1 is a regression guard). Committed as a reviewed `fix` before v1.5 work. |

Bugs fixed in the baseline `fix(web)` commit:

1. **Session cookie over 4 KB after a lookup.** `cookie-session` stores the session in a signed cookie; the fill controller stored whole API payloads (pumps with nested tanks, attendants with timestamps), so browsers silently dropped the cookie and the user was logged out mid-fill. Now only the fields the fill form needs are stored (`toSessionCard`, `toSessionStationData`).
2. **Background fetch hijacked the post-login redirect.** `public/offline.js` fetches `/offline/sticker-cache` with `Accept: */*` on the login page; `requireAuth` treated it as a page and saved it as the return URL, so users landed on JSON after login. `wantsHtml()` now only treats `text/html` requests (or no `Accept` header) as pages.
3. `npm test` glob fixed as in the API repo. After: 172 tests, all pass.

Review round 1 (Fix first) findings fixed before commit:

- `wantsHtml()` moved to `src/utils/requestType.js` and used at every HTML-or-JSON branch (`requireAuth`, `requireRole`, CSRF, 404, error handler), so a background fetch always gets JSON. New test: an attendant's `Accept: */*` fetch of `/offline/sticker-cache` gets a 403 JSON response (red before, green after).
- `assertSessionFitsCookie()` (`src/utils/sessionBudget.js`, 3800-byte budget) checks the candidate session before the lookup card is stored. An oversized card now shows an error and keeps the user logged in, instead of the browser silently dropping the cookie. Tests: a 10-driver card fits; a 200-driver card fails visibly and the session survives (red before, green after).
- `"engines": { "node": ">=22" }`: `node --test` expands the test glob itself only from Node 21.
- Answered: the PRD sets no maximum drivers per vehicle, so drivers are not truncated (the guard catches the extreme case). Queued offline fills stay queued on a 401: `public/offline.js` only removes items when the sync response is `ok`.

## v1.5 tech debt (deferred Minor findings)

| Where | Rule | Finding | Plan |
|---|---|---|---|
| ADR-007 item 3 (old `Campaign` migration) | Rule 1 | The migration must state the `createdBy` it uses and that migrated ended rows bypass the F18-AC2 checks. | Settled in the C2 L1 migration. |
| `BUILD_NOTES.md` and `docs/BUILD_NOTES.md` | Van Vliet: configuration management | Two notes files per repo; the root one is canonical from v1.5. | Merge the v1.4 history into the root file after the v1.5 build. |
| ~~`src/controllers/fill.controller.js` lookup `catch`~~ | Rule 3 (observability) | An oversized-session error was shown but not logged. | **Resolved in C0** (`warn` line with the size and sticker number). |
| ~~`package.json` `lint` script~~ | Rule 7 / NFR | `node --check` only checked its first file. | **Resolved in C0** (ESLint). |
| `tests/integration/loggingC0.test.js` | Martin: clean tests | Without a browser harness, the DEBUG-guard check is a text heuristic (a console call must sit within 2 lines of `DEBUG`), and the sync-status check reads `offline.js` source instead of running it. | Replace both with behaviour tests if a headless-browser harness is added. |
| ~~`manager`, `settings`, `prospect` controllers and `offline.controller`~~ | PRD Section 0 item 6 | API 5xx errors caught and rendered as an error page write no log line. | **Resolved in C5 W4 / C6** (`handleApiFailure` + `logger.warn` with `requestId` across all controllers). |
| ~~`src/services/apiClient.js`~~ | PRD Section 11 (request id) | The web does not forward `req.id` as `X-Request-Id` to the API. | **Resolved in C5 W1 / W4 / C6** (`apiRequestOptions(req)` forwards `X-Request-Id` on every API call including auth, health, and stationContext). |
| `eslint.config.js` (both repos) | n/a | Lint checks parse errors and `no-console: error` (the C0 requirement); `js.configs.recommended` would churn pre-existing untouched v1.4 files. | Formally deferred to post-v1.5 cleanup; `no-console: error` remains enforced on all server code. |
| `public/offline.js` + `public/sw.js` | PRD Section 11 (total browser JS < 15 kb) | `public/offline.js` alone is under 15,000 bytes (guarded by test), while `offline.js` + `sw.js` together are ~18 KB (pre-existing from v1.4). | Open item for PRD owner confirmation: confirm whether the service worker counts toward the 15 KB page JS budget. |

## v1.5 deviations and PRD conflicts (for the PRD owner)

These are recorded in ADR-006, ADR-007 and ADR-008. Each needs the owner to confirm or to issue a PRD erratum.

| # | PRD text | What the build does | Why |
|---|---|---|---|
| DEV-1 | Section 8: for non-Admin roles, "any `stationId` sent is ignored" | A Manager or Supervisor naming another station gets **403**; their own station id is accepted | F19-AC3 and T34 require 403. Failing loudly exposes bugs and probes (ADR-007 item 7). Plan: documented on every station-scoped route in `docs/openapi.yaml` (C1 L4); the web app sends `stationId` only for Admin, with a test (C5). |
| DEV-2 | F7-AC3: SMS "amounts shown as ₦" | SMS show `NGN 1,250.00` | `DECISION-CONFLICT`: "₦" is not GSM-7, and D26 (a fixed decision) requires GSM-7 SMS (ADR-008 item 3). |
| DEV-3 (erratum, not a deviation) | Section 9: "MIT-licensed set such as Lucide" | Tabler Icons (MIT), which meets D26 | The example is wrong: Lucide is ISC-licensed (ADR-008 item 2). |
| DEV-4 | Section 9 Fill row, the Section 4.2 offline note ("voucher toggle") and F15-AC2 ("the voucher option is hidden") | No toggle or voucher option; the server picks the discount | F4-AC2 and Section 6.5 (ADR-006 item 5). |
| DEV-5 | Section 7: migrate old `Campaign` rows "into LoyaltyCampaign as ended campaigns" | Only `discount_percent` rows migrate (as ended network `percent_off`, product `both`). `discount_flat`, `bonus_points` and `free_item` rows stay only in the read-only old table. | No `LoyaltyCampaign` type means the same thing; inventing one would misreport history. No purchase or voucher references the old table (ADR-007 item 3). |
| DEV-6 | F19-AC3: "every read and write is filtered by the staff member's station" | Only station-owned resources are scoped; fleets, vehicles, drivers, stickers, progress and vouchers are shared | Read together with D12 and F19-AC4, which make those entities network-wide (ADR-007 items 1, 2 and 6). |

**Canonical notes file.** From v1.5 on, this root `BUILD_NOTES.md` is the canonical build notes file. `docs/BUILD_NOTES.md` holds the rest of the v1.4 history and is frozen; merging the two is listed in the v1.5 tech debt.

## Phase C0: logging clean-up (web)

- **One logger:** `src/utils/logger.js`, the same code as the API repo's (the repos share no package, so the copy is deliberate and the header says to keep them in step). One JSON line per entry, `LOG_LEVEL` (default `info`; `warn` under `NODE_ENV=test` or `node --test`), secrets redacted, phones cut to the last 4 digits. `src/middleware/requestContext.js` adds `req.id` / `X-Request-Id`, and one line per request when `LOG_HTTP=true` (no bodies, no query strings).
- **Quiet by default:** server start prints one `info` line, and the dotenv banner is silenced. The web app has no SQL.
- **console.\* replaced in server code:** `server.js` (5 calls), `app.js`, the auth, fleet and home controllers, and `routes/index.js`. Before: 11 calls. After: 0.
- **Catch-and-log-only cases resolved:**

| Where | After |
|---|---|
| `auth.controller` logout revocation | (a) The local session is always cleared, so the user is logged out of this browser; an unrevoked API refresh token expires on its own (7 days, F1-AC2). Logged as `warn`. |
| `fleet.controller` prospect prefill | (a) The wizard opens blank and shows "Could not load the prospect details. Please enter them below." Logged as `warn`. |
| `home.controller` manager badges | (a) Each badge shows "unavailable" instead of a misleading 0, and the page still loads. The old test that asserted 0 was changed to assert "unavailable". |
| `routes/index.js` `/health` | (a) `apiConnected: false` is the documented answer. Logged as `warn`. |
| `app.js` error handler | `logger.error` with `requestId`, method, path and user id. |
| `fill.controller` oversized session (deferred Minor from V15-BASE-01) | `warn` line with the size and sticker number. |

- **Browser files:** `offline.js` and `sw.js` call `console.warn` only behind a `DEBUG` flag that is off by default. `localStorage fcpb.debug=1` turns it on for both: `offline.js` then registers `sw.js?debug=1`. Every swallowed browser error has a comment giving its default. A failed sync shows in a `#sync-status` region under the header and on the login page: "Sync failed..." or, on a 401 or 403, "Sync paused: please refresh or log in again". Queued fills stay on the phone either way.
- **offline.js budget:** the new code took it past 15 kb. No minifier is allowed (D13), so this one file now uses 2-space indentation (14.2 kb); use `git diff -w` to see the real change. A test guards the size.
- **Lint:** ESLint 10.14.0 (`eslint.config.js`) with `no-console: error` and an override that allows console in `public/` only. A test also checks that every console call in `public/` sits behind `DEBUG`.
- **Tests (+13; suite 175 → 188, all pass, lint clean):** `tests/unit/logger.test.js` (6, shared with the API). `tests/integration/loggingC0.test.js` (6): one-line dev boot; `X-Request-Id` (a caller UUID is kept, anything else replaced); a request line only when `LOG_HTTP` is on, with no query string and no body; the offline.js size budget (15,000 bytes); console only behind DEBUG; the sync-status region on the login page and in the header. `fleetWizard.test.js` (+1): the prospect-prefill failure shows its note. `fill.test.js`: the oversized-session `warn` line is asserted (sticker and size, no driver phones). Home badge test updated to "unavailable".
- **Review round 1 changes:** `createApp({ logHttp, httpLog })` makes request logging testable. `sw.js` debug follows `offline.js` (it is registered with `?debug=1` when `fcpb.debug=1`). A 403 on sync (a stale CSRF token after the session expired) shows "Sync paused: please refresh or log in again", like a 401.
- **Two commits.** The `offline.js` re-indent is its own whitespace-only commit (listed in `.git-blame-ignore-revs`), so `git blame` skips it and the C0 commit shows only real changes.

### Packages (rule 8)

| Package | Version | Change | Vetting |
|---|---|---|---|
| `eslint` | 10.14.0 (exact, devDependency) | added | Same vetting as the API repo: MIT, OpenJS Foundation, published 2026-10-30 (more than 2 weeks old), no install scripts, needs Node `^22.13`, so `engines` is `>=22.13`. |

---

## v1.5 (Phases C5–C6 Summary)

### Phase C5: Web UI, Multi-Station Context, Campaigns, and Zero Emoji
- **Batch W1 (`fc166df`, review `V15-C5-W1-01.md` — Merge after 3 rounds):**
  - Extended `ApiClient` for v1.5 stations, staff, campaigns, `GET /station`, win-back SMS, `encodeURIComponent` on all path params, and `X-Request-Id` forwarding.
  - Added `src/utils/stationContext.js` (`parsePositiveIntId`, `adminStationQuery` enforcing DEV-1 so non-Admin never sends `?stationId=`, `apiRequestOptions`, `clearStationSessionState`, `clearExpiredSession`, hardened CWE-601 `safeLocalRedirect` reused in auth middleware & controller).
  - Added `src/middleware/stationContext.js` (30s per-instance station cache with stale-miss refresh & invalidation, 2s timeout ceiling, explicit role branching with zero upstream calls for Supervisor/unknown roles, `401` session clearing, `403`/`5xx` `logger.warn`) and `POST /station-context` validating station existence.
  - Suite: 188 -> 200 tests passing, lint clean.
- **Batch W2 (`449fec1`, review `V15-C5-W2-01.md` — Merge after 2 rounds):**
  - Vendored `public/icons.svg` with full MIT License notice + Tabler Icons v3 provenance containing only the 34 used `<symbol>` icons (zero unused symbols, `aria-hidden="true"` and text labels everywhere).
  - Bumped `public/sw.js` cache to `fcpb-forecourt-v3` precaching `/icons.svg` and serving `.svg` cache-first; removed every emoji across `src/`, `views/`, `public/`, and `tests/`.
  - Added `tests/unit/noEmoji.test.js` enforcing zero emoji across all text files, MIT licence header, `aria-hidden="true"` on every sprite reference, and zero unused `<symbol>` icons.
  - Suite: 200 -> 204 tests passing, lint clean.
- **Batch W3 (`3ee700e`, review `V15-C5-W3-01.md` — Merge after 2 rounds):**
  - Added Admin header station switcher (`views/partials/header.ejs`) with query-preserving `returnTo` and Campaigns/Stations/Staff navigation links.
  - Built Admin Stations (`D15` `readingsEnabled: false` default, never delete, cache invalidation) and Admin Staff pages (`PATCH /staff/:id` honoring API whitelist without `phone`, never echoing/sending blank password).
  - Built Manager/Admin Campaigns UI (`/campaigns`, `/campaigns/new`, `/campaigns/:id`, `/campaigns/:id/edit`) supporting `naira_per_litre`, `percent_off`, and network `milestone_free_litres`, enforcing DEV-1 scoping, authoritative server-side status load for F18-AC5 field locks, and F18-AC6 performance summary.
  - Extracted `src/utils/dates.js` (Africa/Lagos date helpers) and `src/utils/controllerHelpers.js` (`cleanString`, `handleApiFailure`).
  - Suite: 204 -> 211 tests passing, lint clean.
- **Batch W4 (`f8502fb`, review `V15-C5-W4-01.md` — Merge after 2 rounds):**
  - Updated Today page (`/today`) to render the **Discount Value Card FIRST** (`F10-AC1b`, matching exact API `discountCard` schema), Admin Network **Stations Side-by-Side** table (`F17-AC1`), readings-off gating (`F13-AC0`: hides readings buttons/flags and shows `Not tracked`), and strict non-Admin stripping of confidential dealer costs/margins (`F5-AC2`).
  - Removed `applyVoucher` from the fill form, controller, and `public/offline.js` (`ADR-006` / `DEV-4` / `Q8`), replacing it with a read-only server-owned Automatic Discount Preview bounded within the 3,800-byte cookie-session budget and dynamic voucher litre receipt labels.
  - Made `tankCapacityLitres` optional for all vehicle types including trucks and tankers (`D27` / `F2-AC6`).
  - Wired `stationsFilledAt` (via shared null-safe `formatStationsList`) onto Top Customers (HTML & CSV with RFC-4180 quote-aware non-Admin `Net Margin` stripping and CWE-1236 neutralization) and Volume Watch (`F17-AC2`).
  - Wired `adminStationQuery`, `apiRequestOptions`, and `handleApiFailure` across `fill`, `fleet`, `home`, `manager`, `offline`, `prospect`, `report`, and `settings` controllers.
  - Note on `/settings?tab=loyalty`: kept intentionally as an Admin backwards-compatibility bridge backed by the network milestone `LoyaltyCampaign`, with direct navigation to `/campaigns`.
  - Suite: 211 -> 217 tests passing, lint clean.

### Phase C6: Full v1.5 Phase Review & Regression (`751b3d4`, review `V15-PHASE.md` — Merge after 2 rounds)
- Independent full-branch review (`git diff main..HEAD`) caught and drove fixes for:
  - Wholesale `req.session` replacement on login + full `clearExpiredSession` cleanup (preventing shared-device PII/OTP carryover across logins).
  - Offline fill card `Tank: Not recorded` fallback (`D27`) and removal of hardcoded `stationId: 1` from offline queued fill payloads (`ADR-007`).
  - Unified `isAdminInNetworkView(req)` guards across station-scoped Settings tabs (`prices`, `forecourt`, `loyalty`), Prospects, Fleet onboarding Step 1, and Volume Watch contact logging (keeping network-wide Stickers & Audit Log accessible in Network View).
  - `X-Request-Id` forwarding and 5xx warning logging in `auth.controller.js`, plus `401` redirect handling in `home.controller.js` under a warm 30s `stationContext` cache.
  - Dynamic `voucherIssued.litresOff` on fill receipt banners, Africa/Lagos default dates on Prospects and Volume vs Baseline, and 2-decimal precision on milestone campaign labels.
- **Final Verification (`FCPB-web`):** `npm run lint` (`no-console` ESLint) 0 errors; `npm test` **219/219 pass (0 fail, 36 suites)** — up from 169 baseline (+50 tests); `public/offline.js` < 15,000 bytes; `noEmoji.test.js` green.

---

## v1.6 Platform Super Admin Panel (`build/platform-admin`, Phases S6–S8)

- **Docs Addendum (`9b7198a`, review `V16-DOCS-01.md` — Merge in 1 round):** Added `docs/PRD-addendum-v1.6.md` covering D28–D35 and PA1–PA7.
- **Batch W1 (`8b20487`, review `V16-S6-W1-01.md` — Merge in 2 rounds):** Added all 26 `ApiClient.platform.*` methods (incl. `X-Platform-View: readonly` on `getStationView` and `Accept: text/csv` on `exportAuditCsv`) plus `verifySuperAdminOtp`/`changePassword`; 2-step SMS OTP login (`/login/otp`) and forced temporary-password change (`/change-password`); D30 15m idle / 8h absolute timeouts; D31 `/platform/reauth`; distinct deep-indigo (`#1e1b4b`) zero-JS Platform layout with `"Platform"` badge.
- **Batch W2 (`35aec6e`, review `V16-S6-W2-01.md` — Merge in 2 rounds):** Built Network Overview & Live Fills Feed (`/platform`), Stations & Health (`/platform/stations`), strictly Read-Only Station View (`/platform/stations/:id/view`, zero operational POST forms, 403 `READ_ONLY_VIEW`), and Users & Access (`/platform/users`, `/new`, `/:id` with encrypted single-render temporary password + 2m TTL, PA2-AC4 self-guard, and `Cache-Control: no-store` on all `/platform/*` routes).
- **Batch W3 (`a0c8fcf`, review `V16-S6-W3-01.md` — Merge in 2 rounds):** Built System Health & Monitoring (`/platform/health`, SMS delivery & retry, offline sync aging, 24h CSS-only 5xx bar chart & list, read-only non-secret config), Security (`/platform/security`, risk signals with audit drill-down links, 30d login activity, audit search & hardened CSV export proxy with 30s timeout), and Platform Settings (`/platform/settings`, PA7 + D31 re-auth & reason).
- **Phase S8 Full Phase Review & Hardening (review `V16-PHASE.md` — Merge in 2 rounds):**
  - Verified 28/28 cross-repo API contract parity against `fuel-customer-insight-api` live routes/services/OpenAPI.
  - Branched `views/error.ejs` for `superadmin` / `/platform*` errors to render the zero-JS Platform layout (never loading `/offline.js` or green forecourt nav); gated `views/partials/header.ejs` nav with `user.role !== 'superadmin'`.
  - Role-scoped post-login `returnTo` (`safePlatformReturnTo` for `superadmin`; blocked `/platform*` for non-superadmin) and cleared `session.returnTo` in `clearExpiredSession`.
  - Isolated `listStations` failures on `/platform/users` and `/platform/users/:id` via `Promise.allSettled` so user profile & one-time temporary passwords always remain usable; added `Cache-Control: no-store` on `/login/otp` and `/change-password`; prevented 401 `REAUTH_REQUIRED` redirect loops on `POST /platform/reauth`.
- **v1.6 `OPEN-Q` Defaults (Web):**
  - D30 idle timeout vs D34 60s `<meta http-equiv="refresh">`: Overview and Health read-only dashboards refresh every 60s; the 15-minute API JWT expiry and 8-hour absolute session ceiling remain strict upper bounds.
  - No refresh-cookie proxy in `FCPB-web`: active Super Admin sessions re-authenticate when the 15m API JWT expires (configurable via API `JWT_ACCESS_EXPIRY`).
- **Final Verification (`FCPB-web` v1.6):** `npm run lint` (`no-console` ESLint) **0 errors**; `node --test --test-concurrency=4 "tests/**/*.test.js"` **235/235 pass (0 fail, 39 suites)** — up from 219 v1.5 baseline (+16 new integration test suites/cases covering PA1–PA7); `noEmoji.test.js` green; zero `<script>` or inline JS handlers on `/platform/*`.

---

## v1.6.1 (`fix/platform-v1.6.1` — Super Admin Station Creation, Stale CSS & Panel Readability)

### Commits & Review Gate
- **`12f9789` (Bug 1 — Merge after 2 rounds):** Versioned every static asset URL (`/css/style.css?v=<assetVersion>`, `/offline.js?v=<assetVersion>`, and all 148 `/icons.svg?v=<assetVersion>#<id>` sprite refs across all 35 EJS views) using startup-derived `assetVersion` (`src/utils/assetVersion.js`, `src/config/env.js`, bumped `package.json` to `1.6.1`, documented `ASSET_VERSION` in `.env.example` and Release step in `README.md`). Served `GET /sw.js` dynamically from Express before `express.static` with `Cache-Control: no-cache` and versioned `CACHE_NAME = 'fcpb-<assetVersion>'` (`src/utils/serviceWorker.js`), switched CSS/JS/SVG caching to `CACHE_NAME`-scoped stale-while-revalidate with `QuotaExceededError` isolation, enforced same-origin + D34 `/platform*`, `/login/otp`, `/change-password`, and `Cache-Control: no-store` bypasses, and added VM-based Service Worker eviction/SWR/security tests (`tests/integration/serviceWorkerVersioning.test.js`).
- **`9b3d904` (Bug 2 — Merge after 2 rounds):** Added byte-identical `src/utils/roles.js` (`roleSatisfies`, `isAdminOrAbove`, `isManagerOrAbove`) matching `fuel-customer-insight-api/src/utils/roles.js`; delegated admin/manager role-hierarchy checks across `requireRole`, `loadUser`, `stationContext`, `header.ejs` (station switcher), and controllers (`settings`, `campaigns`, `manager`, `report`, `fill` via `stationContext`, `fleet`, `home`) to `src/utils/roles.js` while keeping `superadmin`-only D31 and forecourt-nav guards explicit; added `GET /platform/stations/new`, `POST /platform/stations`, and `GET/POST /platform/stations/:id/edit` reusing `adminController` and shared `views/partials/station-form-fields.ejs` (with PMS/AGO retail prices, no D31 re-auth on create or non-status edits, unchanged prices skipped on edit to avoid duplicate audit rows, and post-create `"Add staff for this station"` link preselecting `/platform/users/new?stationId=<id>`); protected Super Admin from forced logout on `401 REAUTH_REQUIRED` in `controllerHelpers.js` and redirected `/staff/:id/edit` to `/platform/users/:id`; added full RBAC + end-to-end flow tests (`tests/integration/superadminStationsBug2.test.js`).
- **`4f35ca4` (Bug 3 — Merge after 2 rounds):** Styled `.btn-secondary` as primary-colour border & text on white (9.36:1 green / 11.42:1 indigo WCAG AAA contrast), replaced every non-header `.btn-outline` across all 16 body templates, and added an automated test forbidding `.btn-outline` outside header partials. Widened `.platform-main` (plus header/nav containers) to `100%` from `768px` and `max-width: 1200px` from `1024px`, enabled cell wrapping with `overflow-x: visible` and `.platform-code-mono` `overflow-wrap: anywhere` from `768px` up. Consolidated single view helpers in `src/utils/dates.js` and `src/utils/platformHelpers.js` (`formatLagosDateTime` -> `22 Nov, 15:35`, `formatNaira` -> `₦1,250.00`, `formatDurationHours` -> `9 days 8 hrs` / `over 1 year`, `formatDurationSeconds`, `formatDiscountType`, `formatHealthReason`, `summarizeHealthReason` with strict `toFiniteNumber` Rule 3/4 guards). Replaced `NGN`, `V: / N/L: / %:`, and `Iss / Red` across Overview, Stations, Station View, Users, Health, Security, and Settings, and paired every `RED`/`AMBER`/`GREEN` badge with a plain-language reason caption (`tests/integration/platformReadabilityBug3.test.js`).
- **Minor Fixed-Clock Check (API `403b566`):** Verified via deterministic fixed-clock unit tests in `fuel-customer-insight-api/tests/unit/stationHealthClock.test.js` that the `224.68h` opening-hours elapsed and `8959.7h` review-queue age values observed in browser testing are mathematically exact for the static historical dates (`2025-10-01`..`2026-11-19`) in `seeders/20261120000001-pilot-baseline-seeder.js`; Bug 3 renders them in plain language (`9 days 8 hrs`, `over 1 year`).

### Before & After Screenshots Described in Words
1. **Stale Cache & Styling (Platform Header & Overview, Desktop 1568 px):**
   - *Before:* A returning browser holding `fcpb-forecourt-v3` loaded the old 1,486-line v1.5 `style.css` without `.platform-*` rules; the platform header/nav rendered unstyled and body action buttons (`Refresh Health`, `7 Days`, `30 Days`, `Read-Only View`) were invisible white text on white background.
   - *After:* On the very first reload (without manual cache clearing), `?v=1.6.1-<sha>` bypasses `fcpb-forecourt-v3` and `/sw.js` (`Cache-Control: no-cache`) installs `fcpb-1.6.1-<sha>` and evicts `fcpb-forecourt-v3`. The deep-indigo (`#1e1b4b`) header/nav renders immediately, and every body secondary button displays crisp indigo border and text on white (`#312e81` on `#ffffff`).
2. **Platform Overview (`/platform`, Desktop 1366 px / 1568 px):**
   - *Before:* Content sat in a narrow ~660 px column leaving wide empty margins; the Per-Station Breakdown and Live Fills tables scrolled horizontally; totals showed `NGN 2,000.00`, cramped `V: 1,250.00 · N/L: 500.00 · %: 250.00`, `Vouchers (Iss / Red)`, `naira_per_litre`, and wrapped `2026-11-22 15:35 WAT` timestamps.
   - *After:* Content expands to `1200 px` with tables fitting cleanly without horizontal page scrolling; discounts display as `₦2,000.00` with three stacked labelled lines (`Vouchers ₦1,250.00`, `Per-litre ₦500.00`, `Percent ₦250.00`), vouchers read `Issued / Redeemed`, live fill discount types read `Per-litre` / `Percent` / `Voucher`, and dates sit cleanly on one line as `22 Nov, 15:35`.
3. **Stations & Health (`/platform/stations`, Desktop 1366 px & Station Create Flow):**
   - *Before:* No **Add Station** or **Edit** buttons existed on `/platform/stations` (and visiting `/stations/new` returned 403 for Super Admin). The narrow table hid Health Signals and Actions off-screen, showed bare `red` pills without inline text explanation, and displayed raw decimals `224.68h` and `8959.7h`.
   - *After:* **Add Station** (primary button) and **Refresh Health** (secondary indigo button) sit in the page header; creating a station at `/platform/stations/new` (zero-JS platform layout with name, address, PMS/AGO prices, limits, `readingsEnabled`) redirects to `/platform/stations` with a green confirmation banner containing **Add staff for this station** (preselecting the new station on `/platform/users/new?stationId=<id>`). Every station row fits at 1366 px with **Read-Only View** and **Edit** buttons clearly visible, health badges paired with plain-language captions (`RED` + `No fill for 9 days 8 hrs`), elapsed opening time shown as `9 days 8 hrs`, and Health Signals wrapping cleanly with `over 1 year` instead of `8959.7h`.
4. **System Health, Security, Users & Settings (`/platform/health`, `/security`, `/users`, `/settings`):**
   - *Before:* White-on-white `Refresh Now`, `Inspect Audit`, `7/30/90 Days`, `Export CSV`, `Reset`, `Previous`/`Next`, and `Cancel` buttons; raw `8959.7 h` oldest pending age and raw second uptime; narrow 660 px tables.
   - *After:* All body secondary controls use crisp high-contrast `.btn-secondary`; `Oldest Pending Age` shows `over 1 year`, `API Uptime` shows plain-language days/hours, station limits show `₦20.00`, all timestamps show compact `22 Nov, 15:35`, and tables wrap cleanly at `768 px+` while staying usable at `360 px`.

### Verification (`FCPB-web` v1.6.1)
- `npm test`: **251/251 pass (0 fail, 42 suites)** — +16 over the v1.6 Phase S8 baseline (`235` at `812c51d`): 15 new v1.6.1 tests across `serviceWorkerVersioning.test.js` (8), `superadminStationsBug2.test.js` (3), and `platformReadabilityBug3.test.js` (4), plus 1 dry-run OTP banner test from `3bb269a`.
- `npm run lint` (`no-console` ESLint): **0 errors**.
- Asset budgets (measured at `4f35ca4` in binary KiB, matching `tests/integration/quality.test.js` `/ 1024`): `public/sw.js` **4,490 bytes (4.38 KiB)** (< 5 KiB), `public/css/style.css` **44,379 bytes (43.34 KiB)** (< 50 KiB), `public/offline.js` **14,508 bytes (14.17 KiB)** (< 15 KiB).



