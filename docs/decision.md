# Architecture & Engineering Decision Trade-offs

This document details the trade-offs evaluated and accepted for the Fleet Customer Insight & Forecourt Loyalty System (PRD v1.3). It complements the Architecture Decision Records (`docs/adr/`) and adheres to the Van Vliet engineering quality standards.

---

## 1. Derived Loyalty Progress vs. Stored Running Accumulators
- **Decision Reference:** ADR-001, PRD Section 6.2
- **Alternatives Considered:**
  1. *Stored Counter:* Storing `currentPoints` or `totalSpend` as mutable fields on the customer/fleet record.
  2. *Derived Aggregation (Selected):* Dynamically computing progress via SQL aggregation over valid, non-pending, non-voided transactions within the rolling 12-month window (`SUM(paidLitres) - threshold * vouchersInWindow`).
- **Trade-off Analysis:**
  - *Read Latency vs. Data Integrity:* Stored counters offer O(1) reads but suffer from severe synchronization drift during purchase voids (F11), offline sync adjustments (F15), and moving 12-month window rollovers.
  - *Resolution:* Derived calculation guarantees 100% ACID consistency and auditability. The query is fast at pilot volume (<300 ms p95) and optimized via composite index `(fleetAccountId, product, purchasedAt)`.

---

## 2. Numbered Sticker + Plate Confirmation vs. Optical QR Scanning
- **Alternatives Considered:**
  1. *Mandatory QR Code Scanning:* Requiring the supervisor to scan an encrypted QR code using the device camera.
  2. *Numbered Sticker + Plate Confirmation (Selected):* Using printed sequential numbers (001–050) accompanied by server-issued single-use `LookupSession` (10m TTL) and mandatory entry of the vehicle's last 3 plate characters (`plateConfirm`).
- **Trade-off Analysis:**
  - *Operator Convenience vs. Hardware / Environmental Reliability:* Optical camera scanning outdoors fails frequently under direct sunlight, camera lens grime, and poor camera focus on low-end smartphones. Furthermore, Batch 1 stickers were already printed without QR codes.
  - *Security vs. Typing Overhead:* Entering sticker numbers alone creates risk of number guessing. Requiring the last 3 plate characters with a 3-attempt lockout eliminates guessing while unblocking immediate pilot rollout without camera dependency.

---

## 3. Server-Rendered HTML/CSS vs. Client-Side Single Page Application (SPA)
- **Decision Reference:** ADR-003, PRD Section 9, D13
- **Alternatives Considered:**
  1. *Client-side SPA (React / Vue / Next.js):* Complex client framework with rich client-side interactivity.
  2. *Server-Side Rendered (SSR) Express + Semantic HTML/CSS (Selected):* Node/Express server rendering templates, using standard HTML forms, and maintaining sessions via httpOnly cookies. Client-side JS is limited to `<15kb` exclusively for the offline sync queue.
- **Trade-off Analysis:**
  - *Dynamic UI Polish vs. Forecourt Robustness & 3G Speed:* SPAs introduce large JavaScript bundles (>1MB), slow parse/render times on low-end 360px Android devices, and complex client-side token storage security risks.
  - *Resolution:* Server rendering delivers sub-100kb pages, works reliably on slow 3G networks, runs with JS disabled when online, and prevents API token leakage to browser memory.

---

## 4. Integer Kobo & Centilitres vs. Floating-Point Arithmetic
- **Decision Reference:** ADR-004, PRD Section 6.3
- **Alternatives Considered:**
  1. *Standard IEEE-754 Floats:* Native JavaScript floating point arithmetic (`grossAmount = litres * unitPrice`).
  2. *Integer Kobo & Centilitres (Selected):* Pure integer arithmetic in business services (1 NGN = 100 kobo, 1 Litre = 100 centilitres), converting at the system boundaries and storing as `DECIMAL(14,2)` and `DECIMAL(10,2)` in PostgreSQL.
- **Trade-off Analysis:**
  - *Code Brevity vs. Auditable Precision:* Native floats introduce precision drift (`0.1 + 0.2 = 0.30000000000000004`), which causes ledger discrepancies in financial audits and fuel reconciliation.
  - *Resolution:* Integer arithmetic ensures exact determinism, zero rounding creep across discounts and tax, and full compliance with financial audit checks.

---

## 5. Dual-Accountability (Supervisor + Attendant) vs. GPS Location Capture
- **Decision Reference:** PRD D20, Section 10
- **Alternatives Considered:**
  1. *GPS Coordinate Capture:* Capturing device GPS latitude/longitude upon scan submission.
  2. *Dual-Accountability Logging (Selected):* Logging both the authenticated supervisor and the assigned pump attendant for every fill, combined with vehicle tank capacity caps.
- **Trade-off Analysis:**
  - *Geo-Fencing vs. Forecourt Reality:* Collusion and jerrycan fraud occur physically on the station forecourt where GPS coords are valid. GPS checks add forecourt friction, battery drain, and browser permission failures without preventing on-site fraud.
  - *Resolution:* Dual-person attribution requires collusion of two independent staff members, while litre caps (`tankCapacityLitres * 1.05`) prevent logging excess volume into unverified containers.

---

## 6. Offline Fills: Litre Accumulation Only vs. Offline Voucher Redemption
- **Decision Reference:** PRD D17, F15
- **Alternatives Considered:**
  1. *Offline Voucher Redemption:* Permitting supervisors to apply discount vouchers while disconnected from the network.
  2. *Offline Litre Accumulation Only (Selected):* Hiding the voucher redemption option entirely when offline. Offline fills record litres and queue in IndexedDB for server-side validation on sync.
- **Trade-off Analysis:**
  - *Offline Feature Parity vs. Double-Spend Fraud:* Enabling offline redemption invites race conditions and double-spending across multiple disconnected supervisor devices.
  - *Resolution:* Restricting offline fills to volume accumulation preserves forecourt operations during network outages while ensuring vouchers are only redeemed against authoritative, real-time database locks.

---

## 7. In-Process Cron Scheduler vs. Distributed Message Queue Architecture
- **Decision Reference:** PRD Section 12
- **Alternatives Considered:**
  1. *Distributed Worker Queues (BullMQ / RabbitMQ / Redis):* Separate worker tier for scheduled tasks and retries.
  2. *In-Process Scheduled Tasks with Database Idempotency (Selected):* Using `node-cron` with transactional database deduplication keys (`SmsLog.dedupeKey`).
- **Trade-off Analysis:**
  - *Horizontal Scalability vs. Single-Station Simplicity:* Distributed queues introduce extra operational dependencies (Redis instances, queue monitors) that are unnecessary overhead for an 8-week single-station pilot.
  - *Resolution:* In-process scheduling with idempotent unique database constraints provides high reliability with zero additional infrastructure points of failure.
