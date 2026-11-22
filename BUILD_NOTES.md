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
| `src/controllers/fill.controller.js` lookup `catch` | Rule 3 (observability) | An oversized-session error is shown to the user but not logged. | Log a `warn` line with the size and sticker number in phase C0, when the logger exists. |
| `package.json` `lint` script | Rule 7 / NFR | `node --check` only checks its first file. | Replaced by ESLint in phase C0. |
