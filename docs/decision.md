# Architecture & Engineering Decision Trade-offs (PRD v1.4)

This document details the architectural decisions, trade-offs evaluated, and engineering specifications for the Fleet Customer Insight & Forecourt Loyalty System (PRD v1.4, 19 November 2026, edited by CTO Shaibu Lawal Yusuf). It consolidates the Architecture Decision Records (`docs/adr/`) and provides the definitive rationale for all fixed decisions (D1–D24).

---

## Part 1: Architecture Decision Records (ADR-001 – ADR-005)

### ADR-001: Derived Loyalty Progress vs. Stored Running Accumulators
- **Decision Reference:** ADR-001, PRD Section 6.2, D1
- **Alternatives Considered:**
  1. *Stored Counter:* Storing `currentPoints` or `totalSpend` as mutable fields on the customer/fleet record.
  2. *Derived Aggregation (Selected):* Dynamically computing progress via SQL aggregation over valid, non-pending, non-voided transactions within the rolling 12-month window (`SUM(paidLitres) - threshold * vouchersInWindow`) under a row-level database lock.
- **Trade-off Analysis:**
  - *Read Latency vs. Data Integrity:* Stored counters offer O(1) reads but suffer from severe synchronization drift during purchase voids (F11), offline sync adjustments (F15), and rolling 12-month window expiry (D7).
  - *Resolution:* Derived calculation guarantees 100% ACID consistency and auditability. The query is fast at pilot volume (<300 ms p95) and indexed via `(fleetAccountId, poolLevel, product, purchasedAt)` and `(vehicleId, poolLevel, product, purchasedAt)`.

### ADR-002: Numbered Sticker + Plate Confirmation vs. Optical QR Scanning
- **Decision Reference:** ADR-002, PRD Section 5 F3/F4, D11, D18, D21, D22
- **Alternatives Considered:**
  1. *Mandatory QR Code Scanning:* Requiring the supervisor to scan an encrypted QR code using the device camera.
  2. *Numbered Sticker + Plate Confirmation (Selected):* Using printed sequential numbers (001–050) accompanied by server-issued single-use `LookupSession` (10m TTL) and mandatory entry of the vehicle's last 3 plate characters (`plateConfirm`).
- **Trade-off Analysis:**
  - *Operator Convenience vs. Hardware / Environmental Reliability:* Optical camera scanning outdoors fails frequently under direct sunlight, camera lens grime, and poor focus on budget smartphones. Batch 1 stickers were already printed without QR codes.
  - *Security vs. Typing Overhead:* Entering sticker numbers alone creates risk of number guessing. Requiring the last 3 plate characters with a 3-attempt lockout eliminates guessing while unblocking immediate pilot rollout. QR tokens remain an optional future channel (D21).

### ADR-003: Server-Rendered HTML/CSS vs. Client-Side Single Page Application (SPA)
- **Decision Reference:** ADR-003, PRD Section 9, D13
- **Alternatives Considered:**
  1. *Client-side SPA (React / Vue / Next.js):* Complex client framework with rich client-side interactivity.
  2. *Server-Side Rendered (SSR) Express + Semantic HTML/CSS (Selected):* Node/Express server rendering templates, using standard HTML forms, and maintaining sessions via httpOnly cookies. Client-side JS is limited to `<15kb` exclusively for the offline sync queue (F15).
- **Trade-off Analysis:**
  - *Dynamic UI Polish vs. Forecourt Robustness & 3G Speed:* SPAs introduce large JavaScript bundles (>1MB), slow parse/render times on low-end 360px Android devices, and complex client-side token storage security risks.
  - *Resolution:* Server rendering delivers sub-100kb pages, works reliably on slow 3G networks, runs with JS disabled when online, and prevents API token leakage to browser memory.

### ADR-004: Integer Kobo & Centilitres vs. Floating-Point Arithmetic
- **Decision Reference:** ADR-004, PRD Section 6.3
- **Alternatives Considered:**
  1. *Standard IEEE-754 Floats:* Native JavaScript floating point arithmetic (`grossAmount = litres * unitPrice`).
  2. *Integer Kobo & Centilitres (Selected):* Pure integer arithmetic in business services (1 NGN = 100 kobo, 1 Litre = 100 centilitres), converting at the system boundaries and storing as `DECIMAL(14,2)` and `DECIMAL(10,2)` in PostgreSQL.
- **Trade-off Analysis:**
  - *Code Brevity vs. Auditable Precision:* Native floats introduce precision drift (`0.1 + 0.2 = 0.30000000000000004`), which causes ledger discrepancies in financial audits and fuel reconciliation.
  - *Resolution:* Integer arithmetic ensures exact determinism, zero rounding creep across discounts and tax, and full compliance with financial audit checks.

### ADR-005: Loyalty Pooling Level Determined by poolLevelFor() and Snapshotted on Purchase
- **Decision Reference:** ADR-005, PRD Section 5 F2-AC7, Section 6.1, Section 7, D2
- **Alternatives Considered:**
  1. *Fleet-Only Pooling:* All vehicles belonging to a fleet pool volume together.
  2. *Vehicle-Only Pooling:* Every vehicle accumulates volume independently.
  3. *Dynamic Hybrid Pooling with Purchase Snapshot (Selected):* Pure function `poolLevelFor(fleet, vehicle)` determines pooling level based on fleet ownership and vehicle usage category. Each purchase snapshots `poolLevel` at the time of fill.
- **Trade-off Analysis:**
  - *Commercial Accountability vs. Incentive Alignment:* High-mileage commercial road transport and heavy haulage vehicles of corporate fleets need individual vehicle-level accountability to prevent driver disputes and volume misallocation. Conversely, individual-owned fleets and general company utility vehicles require shared volume to achieve milestone vouchers.
  - *Resolution:* Corporate road transport/haulage vehicles pool per vehicle (`poolLevel = 'vehicle'`). Individual fleets and all other vehicles pool at fleet level (`poolLevel = 'fleet'`). Snapshotting on purchase (`Purchase.poolLevel`) guarantees historical audit integrity even if vehicle categories or fleet ownership types change later.

---

## Part 2: Comprehensive Decisions Catalog (D1 – D24)

| ID | Title | Summary & Rule | Architectural Rationale & Trade-offs |
|---|---|---|---|
| **D1** | Role-Gated Forecourt Operations | Only Station Supervisor or Manager looks up stickers and logs fills. Pump attendants have no account in v1. Customers/drivers never log volume. | Concentrates forecourt accountability on salaried supervisory staff. Avoids credential distribution to high-turnover attendants while maintaining dual-accountability (supervisor logs attendant ID). |
| **D2** | Hybrid Loyalty Pooling Level | Commercial road-transport and haulage vehicles in company-owned fleets pool per vehicle. Individual-owned fleets and all other vehicles pool at fleet level. Determined by `poolLevelFor(fleet, vehicle)`. | Aligns incentives with fleet operational reality. Haulage and commercial transit drivers track vehicle-specific milestones; small and individual operators reach thresholds via combined fleet volume. (ADR-005) |
| **D3** | AGO Loyalty Milestone | Every 1,000 L of AGO earns 0.5% as free litres = **5 L AGO voucher**. | Conservative margin-safe reward rate for high-volume commercial diesel accounts. Seeded into `LoyaltyRule`. |
| **D4** | PMS Loyalty Milestone | Every 500 L of PMS earns 1% as free litres = **5 L PMS voucher**. | Calibrated threshold rewarding regular commercial petrol buyers (taxis, delivery buses) while preserving retail fuel margin. |
| **D5** | Litres-Off Reward Unit | Vouchers grant **free litres off** the next fill of the same product, never cash, naira discounts, or percentages. | Anchors loyalty in product consumption, directly stimulating return forecourt volume. Simplifies forecourt math and avoids retail price volatility distortions. |
| **D6** | Strict Product Segregation | AGO and PMS never combine. Qualifying litres, progress, milestones, vouchers, and redemption are strictly tracked per product. | Diesel and petrol operate on distinct margins, cost structures, and tankage. Cross-product pooling would complicate accounting and erode margins. |
| **D7** | Rolling 12-Month Qualifying Window | Only litres purchased in the preceding 12 months (Africa/Lagos timezone) count toward milestone vouchers. | Prevents indefinite liabilities on station books while rewarding sustained customer loyalty. Handled dynamically via SQL range filtering without data loss. |
| **D8** | Single Open Voucher & No Stacking | Maximum one voucher redeemed per fill; maximum one OPEN voucher per pooling entity per product at any given time. | Eliminates forecourt stacking abuse and caps promotional liability per fill. Enforced via database partial unique indexes and row-level locking. |
| **D9** | Remainder Forfeiture on Low Fills | If a fill volume is smaller than the voucher (e.g. 3 L fill with a 5 L voucher), unused voucher litres are forfeited (`discountLitres = MIN(voucher.litresOff, purchase.litres)`). | Discourages micro-fills solely to extract discount value and avoids tracking fractional voucher remainder balances. |
| **D10** | Standard Pump Pricing (No Negotiated Rates) | Fleets pay the standard posted station retail price. Vouchers are the exclusive discount mechanism. | Eliminates forecourt price bargaining, reduces price fraud risk, and standardizes accounting. |
| **D11** | Read-Only Forecourt Lookup Display | Lookup screen displays read-only vehicle, company, and driver cards. Supervisor enters only plate confirmation, litres, product, pump, attendant, and driver selection. | Minimizes supervisor cognitive load and typing errors during peak forecourt traffic; protects core fleet configuration from accidental edits. |
| **D12** | Station-Scoped Multi-Tenant Readiness | Pilot runs on a single station, but every station-scoped table carries mandatory `stationId` FK. | Guarantees zero schema refactoring when scaling to multi-station networks while maintaining immediate pilot data isolation. |
| **D13** | Server-Rendered HTML/CSS Frontend | Web frontend is a standalone Node/Express SSR application. Browser JS is strictly limited to `<15kb` for offline sync (F15). No SPA frameworks or bundlers. | Maximizes reliability and rendering speed on low-cost Android phones over 3G forecourt cellular connections; eliminates client token leakage. (ADR-003) |
| **D14** | 30-Day Voucher Expiry & Reminders | Vouchers expire after 30 days (configurable). Automated SMS reminders sent 3 days prior to expiration. | Creates urgency for return visits. Nightly cron job handles expiration and triggers immediate re-evaluation of carry-over litres. |
| **D15** | Streamlined Daily Readings & Non-Blocking Reconciliation | Manager enters one closing meter reading per pump per day; opening is pre-filled from prior close. Tank dips and receipts are optional. Missing readings never block sales or reports. | Eliminates forecourt logging bottlenecks. Avoids halting commercial operations if a manager is delayed entering dip readings. Days without readings are reported as "not available". |
| **D16** | Proactive Volume Watch vs. Weekly SMS | Automated weekly/monthly fleet owner summary SMS is removed. Managers monitor volume drops on the Volume Watch dashboard (F14) and conduct direct outreach. | Replaces passive, expensive SMS broadcasts with actionable, relationship-driven manager sales outreach when volume drops ≥ 30% or exceeds pattern gaps. Transaction receipts and voucher SMS remain. |
| **D17** | No Offline Voucher Redemption | Fills may be recorded offline during network outages, but discount vouchers can never be redeemed offline. | Eliminates offline double-spend exploits and concurrency race conditions across disconnected devices. Offline fills only accumulate volume upon sync. |
| **D18** | Mandatory Lookup Sessions | Every online fill must reference an active, single-use `LookupSession` initiated when viewing the sticker. Server measures lookup duration (`submittedAt - startedAt`). | Enforces that supervisor physically inspects the vehicle before filling; captures forecourt operational speed telemetry for fraud detection and ergonomics tuning. |
| **D19** | NDPA 2023 Consent Gate | Onboarding requires explicit fleet owner consent under the Nigeria Data Protection Act 2023 (data processing and SMS). Status remains `pending` until verified. | Ensures full legal and regulatory compliance under Nigerian privacy laws before any promotional or transactional messaging occurs. |
| **D20** | No Forecourt GPS Capture | GPS coordinates are not captured during lookup or fill submission. | Jerrycan and collusion fraud occur physically at the station where GPS would pass; GPS permissions create high failure rates on budget mobile browsers and drain battery without adding security. |
| **D21** | Sequential Numbered Stickers (Batch 1: 001–050) | Physical stickers bear human-readable numbers, not QR codes. Numbers are permanent and unique. QR token lookup is supported as an optional future channel. | Unblocks immediate pilot launch using pre-printed inventory without dependence on custom domain registration or camera hardware. (ADR-002) |
| **D22** | Three-Character Plate Confirmation | Supervisor must type the last 3 alphanumeric characters of the physical plate on every fill. 3 failed attempts lock the lookup session. | Provides two-factor physical verification preventing supervisor number guessing or typing transposed sticker numbers. |
| **D23** | Complete Removal of Odometer Tracking | No odometer fields (`odometerRequired`, `lastOdometerKm`), no odometer prompt on fill logging, no odometer screen step. | Forecourt observation proved odometer reading causes severe queuing delays, dirty/broken dashboard odometers, and driver friction with zero loyalty benefit. Completely excised across DB, domain, UI, and tests. |
| **D24** | Exclusion of POS Hardware Integration | POS hardware and electronic payment terminals are completely out of scope. Payment occurs via existing station channels; volume is tracked via app fills and pump meters. | Avoids complex, proprietary POS terminal protocol reverse-engineering and hardware vendor dependencies. Keeps pilot lightweight and non-intrusive. |
