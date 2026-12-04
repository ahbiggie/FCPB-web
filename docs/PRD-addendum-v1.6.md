# Change prompt v1.6: Platform Super Admin panel

You are continuing the build in this folder. v1.5 is complete on `build/prd-v1.5` in both repos (`fuel-customer-insight-api`, `FCPB-web`). Add a **Platform Super Admin** role and a **/platform panel** to manage and monitor the whole app across all stations. Work autonomously; do not stop to ask questions. Where something is open, use the default stated here and mark it `// OPEN-Q:`.

## 1. Inputs and rules

- `PRD.md` (v1.5) is still the source of truth for everything this prompt does not change. This prompt is the spec for v1.6. Copy it into both repos as `docs/PRD-addendum-v1.6.md` in your first commit.
- `BUILD_PROMPT.md` still applies **unchanged** for: ground rules (Section 2), **the review gate against `production-code-review/SKILL.md` before every commit** (Section 5), commit rules (Section 6), Van Vliet principles (Section 7), the cross-repo contract (Section 8), phase gates (Section 9) and blockers (Section 10).
- **Branches:** in each repo, create `build/platform-admin` from the head of `build/prd-v1.5`. Never commit to `main`.
- Logging, phone-number and icon rules from v1.5 still apply: one logger and no `console.*`, local phone format, SVG icons and no emoji.
- **Reuse first (rule 2).** Admin already has Stations and Staff pages and endpoints, the AuditLog, SmsLog, health route, `stationScope` middleware, `Otp` service and `normalizePhone()`. Extend them; do not build parallel versions.

## 2. Decisions (add to the PRD as D28–D35)

| ID | Decision |
|---|---|
| D28 | New role **`superadmin`**, above `admin`. It is the platform owner and operates the whole app. `admin` stays the company and station owner, with the same rights as in v1.5. Multiple companies remain **out of scope**; the panel is built so a company layer can be added later. |
| D29 | **No sign-up, no seed, no API path creates the first Super Admin.** It is created only by a CLI script: `npm run superadmin:create`, which prompts for name, phone and password, refuses if run with `NODE_ENV=test`, and writes an audit entry. Only a Super Admin can create or remove another Super Admin. The last active Super Admin cannot be deactivated or demoted. |
| D30 | **Stronger login for Super Admin:** password plus an **SMS OTP second step**, reusing the `Otp` service and Termii. Idle session timeout of 15 minutes and absolute timeout of 8 hours. Admin and staff logins are unchanged. |
| D31 | **Sensitive actions need re-entering the password** (re-auth valid for 5 minutes) **and a written reason** (min 10 characters). The actions are: change role or station, reset password, force logout, deactivate or reactivate a user or station, create or remove a Super Admin, and change platform settings. The reason is stored in the AuditLog entry. |
| D32 | **No “log in as” (impersonation).** The Super Admin sees any station through a **read-only station view**. Doing an operational task at a station (logging fills, readings, campaigns) is not part of the panel. |
| D33 | **Station scoping:** Super Admin bypasses station scoping in exactly one place, `stationScope` middleware. A test proves every station-scoped route works for `superadmin` with an explicit `stationId` and still returns 403 across stations for other roles. |
| D34 | The panel is **server-rendered EJS at `/platform`** in `FCPB-web`, with its own layout. It has a visibly different header colour and the label “Platform” so it is never confused with a station screen. **No browser JavaScript**: the dashboards refresh with `<meta http-equiv="refresh" content="60">`, and filters use plain GET forms. |
| D35 | Monitoring data the system does not record yet (job runs, server errors) gets **two new append-only tables**, `JobRun` and `ErrorEvent`, kept for 90 days by a daily clean-up job. No external monitoring service in this version. |

## 3. Features and acceptance criteria

### PA1 Role, auth and guardrails (P0)
- AC1: `superadmin` added to the `StaffUser.role` enum through a new migration with a working `down`. `stationId` must be NULL for `superadmin`.
- AC2: The CLI bootstrap works as described in D29, with tests for the refusal cases.
- AC3: Login for a Super Admin returns `otp_required`. A second call with the OTP completes it. Wrong OTP 5 times → locked for 15 minutes. All of this is audited.
- AC4: The `requireRole('superadmin')` guard is applied to every `/api/v1/platform/*` route. Admin and below get 403, and there is a test per route.
- AC5: `requireReauth` middleware enforces D31. A missing or expired re-auth → 401 with code `REAUTH_REQUIRED`. A missing reason → 422.
- AC6: Session timeouts per D30, tested with an injectable clock.

### PA2 Users and access (P0)
- AC1: List all staff across stations with filters (role, station, status, locked) and search (name, phone in any local format). Columns: name, phone (local format), role, station, status, last login, failed logins, locked until.
- AC2: Create staff for any station and any role, `superadmin` included (D29 rules apply).
- AC3: Sensitive actions (D31):
  - **Change role or station.** A Manager or Supervisor must end up with exactly one station.
  - **Deactivate or reactivate.**
  - **Reset password.** Generates a one-time temporary password, sent by SMS and shown once. The user must change it at next login.
  - **Force logout.** Revokes all refresh tokens.
  - **Unlock.** Clears the lockout.
- AC4: A user cannot deactivate, demote or force-logout themselves.
- AC5: Every action writes an AuditLog entry with actor, target, before/after, reason and IP.

### PA3 Stations (P0)
- AC1: Reuse the Admin station endpoints. The Super Admin can additionally deactivate or reactivate a station (D31), which blocks new fills and logins there. History stays.
- AC2: A station list with a health status per station:
  - **Green:** a fill in the last 2 hours of opening time.
  - **Amber:** no fill for 2–6 hours, or a review queue older than 24 hours, or readings overdue where readings are on.
  - **Red:** no fill for over 6 hours, or the station is inactive.
  - Thresholds are platform settings. Opening hours default to 06:00–22:00 Africa/Lagos.

### PA4 Operations across stations (P0)
- AC1: **Network overview** for today, 7 days or 30 days: litres by product, fills, ₦ discount by type, active stations, active fleets, vouchers issued and redeemed, offline fills pending review, open reconciliation flags, Volume Watch rows not contacted in 48 hours. Each figure is shown per station and as a network total.
- AC2: **Read-only station view** (D32): that station’s Today page, recent fills, review queue, readings status, campaigns and Volume Watch. Every action button is hidden, and the API rejects writes from this view.
- AC3: **Live fills feed:** the latest 50 fills across the network (station, time, sticker, plate, litres, discount, staff) with filters. Refreshes with the page.

### PA5 System health (P0)
- AC1: Extend `GET /health` into `GET /api/v1/platform/health`, which returns:
  - API uptime, version and git commit;
  - Node version;
  - DB connection and query latency;
  - latest migration name;
  - pending migrations (should be none).
  
  The public `/health` stays minimal.
- AC2: **JobRun** records every scheduled job run (name, startedAt, finishedAt, status, summary JSON, error message). `voucherExpiryJob` and the new clean-up job write to it. The panel shows the last run per job, failures in the last 7 days, and a “job overdue” warning if a daily job has not run in 26 hours.
- AC3: **SMS:** sent, failed and queued counts for today and 7 days, the failure rate, and the 20 latest failures with reason. A Retry button re-queues a failed SMS (audited, no re-auth needed).
- AC4: **Offline sync:** pending-review count per station and the age of the oldest item.
- AC5: **ErrorEvent:** the `errorHandler` writes one row per 5xx response (requestId, route, method, status, error name, message, stationId, staffUserId, time). It never stores bodies, tokens, passwords, OTPs or full phone numbers. The panel shows the error rate per hour over 24 hours (as a plain HTML table or CSS bars) and the latest 50 errors. Writing an ErrorEvent must never throw; if it fails, it logs through the logger.
- AC6: **Config view:** read-only list of non-secret settings and feature flags (`LOG_LEVEL`, `SMS_DRY_RUN`, `readingsEnabled` per station, limits). Secrets are never shown, not even masked.

### PA6 Security and audit (P0)
- AC1: **Audit search:** filter by actor, action, entity, station and date range, with pagination and CSV export (export itself audited). Max 10,000 rows per export.
- AC2: **Login activity:** successful and failed logins, lockouts and OTP failures per user and per station for the last 30 days.
- AC3: **Risk signals**, each a rule over existing data with its threshold in platform settings:
  - staff with more than 3 overrides in a day;
  - more than 5 plate-confirm failures in a day;
  - voids above 2% of a station’s fills in a week;
  - fills outside opening hours;
  - more than 10 failed logins on one account in a day.
  
  Each signal links to the matching audit entries. Signals only show; they never block anything.

### PA7 Platform settings (P1)
- AC1: Editable with re-auth and reason (D31): station health thresholds, opening hours, risk-signal thresholds, ErrorEvent and JobRun retention (default 90 days).
- AC2: Every change is audited with before and after values.

## 4. API and web

- **API:** all new routes under `/api/v1/platform/...`. Document them in `docs/openapi.yaml`. Business rules live in services: `platformUserService`, `platformHealthService`, `platformOpsService`, `riskSignalService`. Aggregate queries must use indexes; add any that are needed in migrations. Dashboard queries p95 < 800 ms on seeded data.
- **Web (`FCPB-web`):** routes under `/platform`, with `views/platform/` using its own layout partial. Pages:
  - Overview
  - Stations (list and read-only station view)
  - Users
  - Health (jobs, SMS, offline, errors, config)
  - Security (audit search, logins, risk signals)
  - Settings
  - Re-auth page
  - OTP step at login

  The panel follows the same 360 px mobile-first CSS, works fully without JavaScript, and has a test per page for render, form errors and role redirects.

## 5. Phases (one reviewed commit batch per layer, as in BUILD_PROMPT)

| Phase | Scope | Done when |
|---|---|---|
| **S1 Role & auth** | Migration, CLI bootstrap, OTP step, timeouts, `requireRole`, `requireReauth`, `stationScope` bypass (PA1, D28–D33) | Role, OTP, re-auth and scoping tests pass; Admin and staff behaviour unchanged |
| **S2 Instrumentation** | `JobRun`, `ErrorEvent`, clean-up job, extended platform health (PA5 AC1, AC2, AC5) | Jobs and 5xx errors are recorded; a failing ErrorEvent write never breaks a request |
| **S3 Users & stations** | PA2, PA3 | Every sensitive action enforces re-auth and reason and is audited; the last-Super-Admin rule is tested |
| **S4 Operations** | PA4 | Overview totals match a hand-checked seeded day |
| **S5 Health & security** | PA5 AC3, AC4, AC6; PA6 | Risk signals fire on seeded cases; CSV export works and is audited |
| **S6 Web panel** | All `/platform` pages | Full flow works with JS off at 360 px; no emoji; `no-console` lint clean |
| **S7 Settings (P1)** | PA7 | Per its ACs |
| **S8 Regression** | Full suite in both repos, a phase review over `git diff build/prd-v1.5..HEAD`, `BUILD_NOTES.md` v1.6 section | All gates green |

## 6. Security checklist (each item is a Critical finding if missing)

- Every `/platform` API route has a role test (403 for `admin` and below).
- Every D31 action has re-auth and reason tests.
- No secret, token, OTP or full phone number is stored in ErrorEvent, AuditLog, JobRun or logs.
- The read-only station view cannot write: test one write route from it.
- Seeds create no Super Admin. `superadmin:create` refuses in the test environment.
- Super Admin OTP and lockout are rate-limited per phone and per IP.

## 7. Final report

Append `## v1.6 final report` to `BUILD_NOTES.md` in the API repo. Include:

- Commits per repo with their review rounds.
- Test totals.
- Deviations and `OPEN-Q` defaults.
- How to create the first Super Admin.
- A manual test script:
  1. Create a Super Admin with the CLI.
  2. Log in with the OTP.
  3. Open the network overview.
  4. Open a station’s read-only view.
  5. Reset a supervisor’s password (re-auth and reason).
  6. Force-logout a manager.
  7. Try to deactivate the last Super Admin (must fail).
  8. Trigger a job failure and see it on the Health page.
  9. Cause a 5xx and see it in the errors list.
  10. Find all of these actions in audit search.
  11. Export the audit log as CSV.
