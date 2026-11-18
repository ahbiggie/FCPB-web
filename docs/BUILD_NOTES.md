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
