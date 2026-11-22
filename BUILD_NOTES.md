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
| `src/controllers/fill.controller.js` lookup `catch` | Rule 3 (observability) | An oversized-session error is shown to the user but not logged. | Log a `warn` line with the size and sticker number in phase C0, when the logger exists. |
| `package.json` `lint` script | Rule 7 / NFR | `node --check` only checks its first file. | Replaced by ESLint in phase C0. |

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
