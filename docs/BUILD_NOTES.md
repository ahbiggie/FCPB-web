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

## Vetted Packages Log
*(Rule 8: needed, maintained, widely used, correctly spelled, compatible licence, pinned in lockfile)*

| Package | Version | Purpose | Why standard library was insufficient | Vetted Date |
|---|---|---|---|---|
| `bcryptjs` | 2.4.3 | Password hashing with cost ≥ 10 per PRD F1-AC1 | PRD explicitly mandates bcrypt compatibility; pure JS avoids native build issues | 2026-11-18 |
| `jsonwebtoken` | 9.0.2 | JWT generation & verification for 15-minute access tokens (F1-AC2) | Industry standard RFC 7519 implementation with robust expiry & signature checks | 2026-11-18 |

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
