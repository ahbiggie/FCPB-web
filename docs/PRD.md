# Fleet Loyalty & Sticker Scan System — PRD

| Field | Value |
|---|---|
| Product | fuel-customer-insight-api v2: fleet loyalty, numbered stickers, prospects |
| Repository | github.com/ahbiggie/fuel-customer-insight-api |
| Owner | Shaibu Lawal Yusuf (Abiggie), CTO |
| Version / date | v1.5, 22 November 2026 |
| Status | Approved for build by coding agent. Human review after build |
| Pilot | One company, one or more stations, commercial fleet accounts, 8 weeks |

### Changes in v1.5

From first browser testing and operator feedback (22 November):

- **Loyalty becomes campaigns** (F18): ₦ off per litre, % off the fill, or free litres at a milestone, each with dates. Managers run campaigns for their own station within Admin limits; Admin runs network-wide ones. The old fixed AGO/PMS rules become a seeded network campaign.
- **One discount per fill** (D8): the system applies the single discount worth the most in naira.
- **One company, several stations** (D12, F19): Admin adds stations. Fleets, stickers and loyalty progress are network-wide; prices, pumps, staff and campaigns are per station.
- **Daily discount value** (F10): the Manager sees total ₦ discount given each day, by type and campaign.
- **Less friction:** daily readings (F13) and vehicle tank capacity are optional and off by default (D15, D27).
- **No emoji anywhere** (D26): SVG icons with text labels in the web app; plain text in SMS.
- Frontend stays server-rendered EJS (D13).

### Changes in v1.4

Owner edits of 19 November, made consistent across the whole document:

- **Per-vehicle pooling** for commercial road-transport and haulage vehicles of company fleets. Individual-owned fleets and all other vehicles pool at fleet level (D2).
- **Odometer removed completely** (D23): no field, no setting, no screen step.
- **Daily readings streamlined** (D15): one closing meter reading per pump; opening is pre-filled; tank dips optional. Missing readings are informational, never critical. POS stays out of scope (D24).
- **Weekly fleet owner SMS removed** (D16). Replaced by a P0 Volume Watch dashboard and manager outreach logged per fleet (F14). Old F16 lapsed list merged into F14.

### Changes in v1.3

- **Web app is server-rendered HTML and CSS** in its own repo, with one small vanilla JavaScript file only for the offline queue (D13). No React, no build step.
- The web server keeps the login session in an httpOnly cookie and calls the API server-to-server. The browser never holds API tokens.

### Changes in v1.2

Batch 1 stickers are already printed with a **number only (001–050), no QR code**. The supervisor types the sticker number instead of scanning:

- Sticker number replaces the QR token as the vehicle identifier (D21). QR support stays optional for future batches.
- A **lookup session** replaces the scan session; time from lookup to submit is still measured by the server (D18).
- Supervisor must confirm the **last 3 characters of the plate** on every fill (D22). This catches mistyped numbers and moved stickers.
- The public domain is no longer a printing blocker for batch 1.

### Changes in v1.1

Added after an external review, to prove ROI to stakeholders, reduce forecourt friction and collect clean data for the AI roadmap:

- Daily pump meter and tank dip readings, with reconciliation and a pre-pilot baseline (F13; streamlined in v1.4).
- Cost per litre and net loyalty margin reporting (F5, F8, F10).
- Weekly fleet owner SMS statement, now P0 (F14; removed in v1.4). Minimal offline queue, now P0 (F15).
- Scan sessions (server-measured scan-to-submit time, and no fill without a real scan), pump attendant, odometer (removed in v1.4), tank capacity caps.
- Prospect activity log, fleet operating pattern, NDPA 2023 consent at onboarding.
- Not adopted: GPS capture at scan (the jerrycan fraud happens at the station, so location adds friction without catching it).

## 0. Instructions for the coding agent

Read this whole document before writing code. It is the source of truth. Where the existing code disagrees with it, this document wins.

1. **Build in the phase order in Section 14.** Finish each phase, with its tests passing, before starting the next. Commit at the end of each phase with a clear message.
2. **Do not change a Decision (Section 2).** If a decision blocks you, leave a `// DECISION-CONFLICT:` comment, take the most conservative path, and list it in `BUILD_NOTES.md`.
3. **Open questions (Section 18):** implement the stated default, mark it with `// OPEN-Q:` and keep it configurable.
4. **Acceptance criteria are tests.** Every `AC` line in Section 5 must map to at least one automated test.
5. **Reuse first.** Extend the existing Express app, Sequelize models, migrations, `validate` middleware, error handler and Termii util. Do not create a parallel structure.
6. **No error masking.** Never swallow an error with an empty catch or a bare `console.error`. Failures are logged with context and surfaced (HTTP error, failed-job record, or flag).
7. **Inputs are attacks.** Validate every request body, param and query. Never trust IDs, prices or amounts sent by the client. The server computes all money and litres.
8. **Vet every new package** before adding it: active maintenance, weekly downloads, licence, known vulnerabilities (`npm audit`). Record each new dependency and why in `BUILD_NOTES.md`.
9. **Write down the why.** Non-obvious logic (loyalty engine, locking, money maths) gets a short comment explaining why, not what.
10. **Small blast radius.** Each phase is one focused set of changes. Migrations are additive; never edit an already-run migration.
11. At the end, produce `BUILD_NOTES.md`: what was built, deviations, open-question defaults used, new packages, known gaps, and how to run it.

## 1. Overview

### 1.1 Problem

The station is losing volume. Sales are anonymous, so the station cannot tell who its best customers are, when a fleet stops buying, or why a driver should choose it over the station next door.

### 1.2 Goal

Win commercial fleet accounts and keep them as known, tracked, rewarded regulars. Every fill by an onboarded vehicle is logged against its account, and loyalty rewards (free litres) give fleets and individual vehicle operators a clear reason to return.

### 1.3 Solution summary

- Each onboarded vehicle gets a branded, tamper-evident sticker with a unique printed number (batch 1: 001–050).
- A logged-in Station Supervisor or Manager types the sticker number. A page shows read-only vehicle, company and driver details. The supervisor confirms the plate and enters litres (plus product, pump and attendant).
- Litres pool **per vehicle** for commercial road-transport and haulage vehicles of company fleets, and **per fleet** for individual-owned fleets and all other vehicles, per product over a rolling 12 months. Milestones issue free-litre vouchers.
- Driver and fleet owner get an SMS for every fill, which acts as an anti-fraud audit.
- Managers run time-bound loyalty campaigns (₦ off per litre, % off, or free litres at a milestone) and see the naira value of discounts given each day.
- One company can run several stations; a vehicle’s litres count wherever in the network it fills.
- Management sees top customers by volume and works a pipeline of prospective fleets.
- Stations that switch on daily meter readings can reconcile fleet litres against what the pumps dispensed and compare volume with a pre-pilot baseline.
- Managers watch a Volume Watch dashboard and call fleet owners when volume drops; fills keep working through network drops.

### 1.4 North-star metric

Share of the station’s monthly litres sold to onboarded fleet accounts (fleet litres ÷ pump meter throughput), alongside total station volume vs the pre-pilot baseline and net loyalty margin after voucher cost.

## 2. Decisions (fixed, do not change)

| ID | Decision |
|---|---|
| D1 | Only a Station **Supervisor or Manager** looks up stickers and logs fills. Customers and drivers never log their own volume. Pump attendants have no account in v1. |
| D2 | **Target customers are commercial fleet accounts.** Pooling is decided per vehicle: a **commercial road-transport or haulage vehicle in a company-owned fleet pools on its own** (vehicle level). Vehicles in an **individual-owned fleet**, and all **other vehicles**, pool at **fleet level**. |
| D3 | **Loyalty is campaign-based** (F18). Three reward types: **₦ off per litre**, **% off the fill**, and **free litres at a milestone** (voucher). Each campaign has a product (PMS, AGO or both), a start and an end date (milestone campaigns may run with no end date). |
| D4 | **Seeded default:** two network-wide milestone campaigns, AGO every 1,000 L → 5 L free and PMS every 500 L → 5 L free, running with no end date. Admin can edit, pause or end them. |
| D5 | A milestone voucher is **litres off** the next fill of the same product. ₦-per-litre and % campaigns apply automatically to each qualifying fill during their dates; nothing is issued. |
| D6 | **AGO and PMS never combine.** Progress, vouchers and redemption are tracked per product. |
| D7 | **Rolling 12-month window:** only litres purchased in the last 12 months count toward the next voucher. |
| D8 | **One discount per fill.** A fill gets either one voucher or one campaign discount, never two. If several apply, the system picks the one worth the most in naira (a voucher wins a tie, because it expires). An unused voucher stays open. Max one open voucher per pooling entity per product. |
| D9 | If a fill is smaller than the voucher, the **unused voucher litres are forfeited**. |
| D10 | **No negotiated prices.** Fleets pay the station pump price, less the single discount from D8. |
| D11 | Lookup page shows **read-only vehicle, company and driver** details. Only plate confirmation, litres, product, pump, attendant and driver selection are entered. |
| D12 | **One company, several stations.** Admin adds stations (F19). Fleets, vehicles, stickers and loyalty progress are **network-wide**: litres count wherever the vehicle fills. Prices, costs, pumps, tanks, attendants, staff, readings and station campaigns are **per station**. A discount’s cost is reported against the station that gave it. Multiple companies are out of scope. |
| D13 | **Web app = separate repo, server-rendered HTML + CSS** (Node/Express rendering templates, plain HTML forms). The only browser JavaScript allowed is one small vanilla file (plus a service worker) for the offline queue and sticker cache (F15). No frontend framework, no bundler. |
| D14 | Voucher validity is **30 days** (configurable). Reminder SMS 3 days before expiry. |
| D15 | **Daily meter readings are optional per station and off by default** (`readingsEnabled`). When on: one closing meter reading per pump per day, opening pre-filled, tank dips optional, never blocking sales. When off: the daily close screen is hidden and reconciliation and loyalty share show “not tracked”. |
| D16 | **No weekly or monthly statement SMS to fleet owners.** Managers monitor volume drops on the Volume Watch dashboard and contact owners directly (F14). Per-fill receipts and voucher SMS stay. |
| D17 | **Offline fills are allowed but get no discount**: no voucher and no campaign discount is applied offline, and the customer pays pump price. The server re-runs every check on sync; failures go to a Manager review queue. Their litres still count toward milestones. |
| D18 | Every online fill must reference a **lookup session** created when the logged-in staff member opens that sticker number. Lookup-to-submit time is measured by the server. |
| D19 | Onboarding records the fleet owner’s **consent under the Nigeria Data Protection Act 2023** (data use and SMS). No consent, no activation. |
| D20 | **No GPS capture** in v1. |
| D21 | **Stickers carry a printed number, not a QR code** (batch 1: 001–050). Numbers are unique forever and never reused; later batches continue the sequence (051…). The system must also accept QR tokens for future batches, but they are optional. |
| D22 | On every fill the supervisor types the **last 3 characters of the vehicle plate**. A mismatch blocks the fill. Numbers are easy to mistype or guess, so this is the identity check. |
| D23 | **No odometer capture** anywhere in v1. It adds a forecourt step that is not needed. |
| D24 | **POS is out of scope.** POS terminals handle payment only; all volume comes from logged fills and pump meter readings. |
| D25 | **Campaign permissions:** Managers create ₦-per-litre and % campaigns for **their own station only**, within Admin limits (`maxNairaPerLitre`, `maxPercent` per station). Admin creates any type, for one station or the whole network. Milestone (free-litre) campaigns are **network-wide only**, because milestone progress is network-wide. |
| D26 | **No emoji** in the web app, templates, seed data or SMS. The web app uses an inline SVG icon set (MIT-licensed, vendored, no CDN), always beside a text label. SMS stay plain GSM-7 text: one emoji turns an SMS into Unicode and cuts a page from 160 to 70 characters, doubling cost. |
| D27 | **Tank capacity is optional** on every vehicle. If set, the litre cap is capacity × 1.05; if not, the vehicle-type cap applies (Section 7, VehicleCap). |

## 3. Users, roles and permissions

| Role | Description | Access |
|---|---|---|
| Supervisor | Onboards fleets, vehicles, drivers. Looks up sticker numbers and logs fills. Works prospects. | Web login |
| Manager | Everything a Supervisor does at their station, plus prices, voids, overrides, reports, and ₦/% campaigns for their own station. | Web login |
| Admin (Owner) | Everything at every station, plus adding stations, staff accounts, network and milestone campaigns, discount limits, sticker ranges, audit log. | Web login |
| Fleet owner | Owns a fleet account. Receives fill alerts and voucher alerts; contacted by the Manager when volume drops. | SMS only (no login in v1) |
| Driver | Drives a stickered vehicle. Receives an SMS receipt per fill. | SMS only (no login) |
| Pump attendant | Physically dispenses. Selected from a list on every fill; never logs in. | None (record only) |

### 3.1 Permission matrix

| Action | Supervisor | Manager | Admin |
|---|---|---|---|
| Onboard fleet / vehicle / driver; bind sticker | Yes | Yes | Yes |
| Look up sticker and log fill; apply voucher | Yes | Yes | Yes |
| Override duplicate-fill or litre cap | No | Yes | Yes |
| Void a purchase | No | Yes | Yes |
| Create / update prospects | Yes | Yes | Yes |
| View top customers, daily summary, Volume Watch | Own station | Yes | Yes |
| Log a fleet contact (outreach) | Yes | Yes | Yes |
| Update pump prices | No | Yes | Yes |
| Enter daily pump meter readings and tank dips | No | Yes | Yes |
| Review offline/flagged fills (approve or reject) | No | Yes | Yes |
| Set cost per litre; view net margin | No | No | Yes |
| Manage pumps and pump attendants list | No | Yes | Yes |
| Create ₦/% campaigns for own station (within limits) | No | Yes | Yes |
| Create network or milestone campaigns; set discount limits; voucher expiry | No | No | Yes |
| Add or edit stations; switch readings on or off per station | No | No | Yes |
| View all stations and network totals | No | No | Yes |
| Register sticker number ranges; void stickers | No | Yes (void) | Yes |
| Manage staff accounts; view audit log | No | No | Yes |

## 4. Core user flows

### 4.1 Fleet onboarding (KYC)

1. Supervisor opens **New Fleet Account**, or converts a prospect (form pre-filled).
2. Enters company: company name, owner/manager name, owner phone, number of vehicles, products used (PMS/AGO), operating pattern (daily / weekdays / haulage trips / irregular), and **owner type** (company or individual).
3. System sends an OTP by SMS to the owner phone. Supervisor enters it. Account cannot be activated until verified.
4. Owner gives **NDPA consent** (data use and SMS): supervisor reads the short notice and ticks the box; system stores time, staff member and notice version. No consent, no activation.
5. Adds vehicles: plate (required, unique), type (car / bus / truck / tanker / other), make, colour, **usage category** (commercial road transport / haulage / other), default product, optional tank capacity in litres, optional photo. The screen shows whether the vehicle will pool on its own or with the fleet (D2).
6. Adds drivers: name, phone, assigned vehicle(s). A driver may be added later.
7. For each vehicle, supervisor types the number of a pre-printed unassigned sticker; system binds it to that vehicle. Sticker is fixed on the vehicle (windscreen for cars and buses; near the fuel tank or lower door for trucks and tankers).
8. Welcome SMS goes to the owner explaining the reward and per-fill alerts.

### 4.2 Lookup-to-log (target: under 20 seconds)

1. Supervisor taps **Log fill** in the web app and types the sticker number on a numeric keypad (e.g. 023).
2. Unknown, unassigned, lost or void number → clear message, no data shown. Unauthenticated users never see customer data.
3. The lookup opens a **lookup session** on the server (start time recorded) and returns its id with the card.
4. Read-only card shows: **Vehicle** (plate in large type, make, colour, type, tank capacity), **Company** (fleet name, progress per product, open voucher), **Driver** (default driver name and phone; picker for other registered drivers of that fleet).
5. Supervisor types the **last 3 characters of the plate** shown on the vehicle (must match), then enters litres (required), confirms product (defaults to vehicle), picks pump number and **pump attendant** (both required).
6. If a discount applies (an open voucher or an active campaign), the page shows the **single best discount** in naira and applies it (D8). Nothing to choose.
7. Submit with the lookup session id. Server validates, computes amounts and lookup-to-submit time, records the purchase, redeems the voucher if applied, re-evaluates loyalty and queues SMS.
8. Success screen shows litres, amount charged, voucher used, new progress. Driver and owner receive an SMS receipt.

**When offline:** the card loads from the cached sticker list, the voucher toggle is hidden, and the fill is queued on the phone and synced automatically when the network returns (F15).

### 4.3 Voucher lifecycle

Progress and vouchers belong to the vehicle’s **pooling entity** (D2): a vehicle-level voucher can only be redeemed by that vehicle; a fleet-level voucher by any fleet-level vehicle of that fleet. Issued when progress crosses a milestone and no open voucher exists for that product → reminder SMS 3 days before expiry → redeemed on a fill, or expired by the daily job. After redemption or expiry the engine re-evaluates and may issue the next voucher immediately (carried-over litres).

### 4.4 Prospect pipeline

Supervisor records a target fleet (with industry segment and route corridor) → logs every touchpoint as an activity (call, visit, SMS, meeting) with its outcome → moves it through stages New → Contacted → Interested → Onboarded or Lost → sets next follow-up dates → converts it to a fleet account in one action, which links the two records.

### 4.5 Daily close (Manager, only when readings are on)

At day end the Manager enters each pump’s **closing meter reading** (opening is pre-filled from the previous day). Tank dips and truck receipts can be added if available. The system reconciles them against logged fleet fills (F13) and shows the daily summary (F10).

### 4.6 Volume Watch and outreach

Each morning the Manager opens Volume Watch, sees fleets and vehicles whose volume dropped or who have not filled for longer than usual, calls the owner, and logs the outcome as a fleet contact (F14).

### 4.7 Running a campaign

Manager opens Campaigns → New → picks ₦ off per litre or % off, the product, the value and the dates → the form shows the station’s Admin limit and rejects anything above it → saves as Draft or Active. Admin does the same for any station or the whole network, and also runs milestone (free-litre) campaigns. Ended campaigns stay visible with their totals.

### 4.8 Adding a station

Admin opens Stations → Add → enters name, address, PMS and AGO price, pumps, attendants, discount limits and whether daily readings are on → creates the station’s Manager and Supervisor accounts. The station can log fills immediately; existing fleets and stickers work there at once.

## 5. Functional requirements and acceptance criteria

Priority: **P0** = required for pilot. **P1** = build after P0 if time allows. **P2** = later.

#### F1. Staff authentication and roles (P0)

- AC1: Staff log in with phone + password. Passwords hashed (bcrypt, cost ≥ 10).
- AC2: Auth uses a short-lived access token (15 min) and an httpOnly refresh cookie (7 days). Logout revokes the refresh token.
- AC3: Every route except login, refresh and health requires auth. Role checks follow Section 3.1; violations return 403.
- AC4: 5 failed logins in 15 min lock the account for 15 min.

#### F2. Fleet account onboarding (P0)

- AC1: Creating a fleet requires company name, owner name, owner phone. Phones normalised to E.164 (+234…).
- AC2: OTP is 6 digits, valid 10 min, max 5 attempts, max 3 sends per hour per phone. Fleet status stays `pending` until verified, then `active`.
- AC3: Duplicate owner phone across fleets → 409. Duplicate plate across vehicles → 409.
- AC4: `onboardedBy` and `stationId` are set from the logged-in user, never from the request body.
- AC5: Activation requires both a verified phone and a recorded NDPA consent (time, staff, notice version).
- AC6: `tankCapacityLitres` is optional for every vehicle type (1–60,000 when given) (D27).
- AC7: Fleet stores `operatingPattern` and `ownerType` (company, individual). Vehicle stores `usageCategory` (road_transport, haulage, other). The pooling level is computed by one function, `poolLevelFor(vehicle)` (D2), never stored by hand; changes of owner type or category are audited and apply to new purchases only.

#### F3. Sticker inventory (P0)

- AC1: Admin registers a printed batch by number range (e.g. 1–50). Each sticker gets `stickerNumber` (integer, unique forever) and status `unassigned`. A range overlapping existing numbers → 409.
- AC2: Numbers display zero-padded to 3 digits (023), widening automatically past 999. Lookup accepts the number with or without leading zeros.
- AC3: Binding requires an `unassigned` sticker and an active vehicle with no active sticker. Stores `boundBy`, `boundAt`.
- AC4: Manager can mark a sticker `lost` or `void`; a new sticker can then be bound to that vehicle. The old number stops working and is never reused.
- AC5: Optional for future batches: a sticker may also carry a QR `token` (22-char base62 from `crypto.randomBytes`). If present, `GET /lookup/qr/:token` behaves exactly like a number lookup. Not needed for batch 1.

#### F4. Sticker lookup and fill logging (P0)

- AC1: `GET /lookup/:stickerNumber` returns the read-only card (D11) and creates a **LookupSession** (staff, sticker, startedAt, user agent). Unknown, unassigned, lost or void number → 404 with a clear message; no data leaked. Max 20 lookups per minute per staff user (stops number guessing).
- AC2: Online purchase request carries only: lookupSessionId, plateConfirm (3 characters), driverId (optional), product, litres, pumpNumber, attendantId, overrideReason (optional), clientUuid. The server picks and applies the discount (Section 6.5); the client never sends one. Unit price and unit cost are taken from the station’s current price for that product.
- AC3: A lookup session is single-use, belongs to the logged-in staff member and expires after 10 minutes. Missing, used or expired session → 422. `plateConfirm` must equal the last 3 alphanumeric characters of the plate (case-insensitive) or → 422; 3 failures on one session close it and are audited. Server stores `lookupDurationMs = submittedAt − startedAt`.
- AC4: Litre cap = `tankCapacityLitres × 1.05` when the vehicle has a capacity, else the vehicle-type cap (D27). Over cap → 422 unless a Manager supplies an override reason.
- AC5: Same vehicle logged again within 30 min → 409 unless a Manager overrides with a reason.
- AC6: Pump number must be an active pump for that product at the staff member’s station. Attendant must be active at that station. `stationId` comes from the logged-in staff member, never the request.
- AC7: Each purchase snapshots its `poolLevel` (vehicle or fleet) at the time of the fill, so later category changes never move past litres between entities.
- AC8: Purchase stores `deviceUserAgent` from the request.
- AC9: Purchase, discount selection, voucher redemption, loyalty evaluation, lookup-session consumption and audit record are written in **one database transaction**.
- AC10: SMS sending happens after commit and never blocks or rolls back a sale. Failures are stored and retried (F7).

#### F5. Station price and cost setting (P0)

- AC1: Manager sets PMS and AGO price per litre for their own station (Admin for any station). Every change is stored in a price history table with who and when.
- AC2: Admin sets **cost per litre** (landed/transfer cost) per product, stored in the same history. Only Admin can read cost values.
- AC3: A purchase stores the unit price and unit cost used at the time. Changing price or cost never alters old purchases.

#### F6. Loyalty engine (P0)

- AC1: Implements Section 6 exactly, including no stacking, rolling window, carry-over and forfeit.
- AC2: Milestone threshold, voucher litres and expiry come from the active network milestone campaign for that product (F18), seeded per D4 and D14. If no milestone campaign is active, litres still count but no voucher is issued.
- AC3: Concurrent fills for the same pooling entity never issue two open vouchers for the same product (DB constraint + row lock on the Vehicle or FleetAccount row).
- AC4: Unit tests cover every case in Section 6.4.

#### F7. SMS notifications (Termii) (P0)

- AC1: Messages: OTP, welcome, fill receipt (driver and owner), voucher earned, voucher expiry reminder, voucher expired. Voucher SMS go to the driver of a vehicle-level voucher and to the fleet owner in all cases.
- AC2: Every SMS is written to an `SmsLog` (recipient, template, status, provider response, attempts). Failed sends retry up to 3 times with backoff.
- AC3: Templates live in one module. Max 160 characters each. Amounts shown as ₦ with thousands separators.
- AC4: An env flag `SMS_DRY_RUN=true` logs instead of sending (used in tests and local dev).

#### F8. Top customers report (P0)

- AC1: Ranks fleets (default) or vehicles by litres for 7 / 30 / 90 days, filterable by product.
- AC2: Columns: rank, name/plate, litres, spend (₦), fills, last fill date, change vs previous equal period (%). Admin also sees **net margin (₦)** per row.
- AC3: Excludes voided and rejected purchases. Export to CSV.

#### F9. Prospects pipeline and activity log (P0)

- AC1: Fields: company, contact name, phone, fleet size, est. monthly litres, product(s), **industry segment** (logistics, haulage, passenger transport, construction, agriculture, other), **route corridor** (free text, e.g. Kaduna–Abuja), stage, assigned staff, next follow-up date.
- AC2: Stages: New, Contacted, Interested, Onboarded, Lost. Lost requires a reason.
- AC3: Every touchpoint is a **ProspectActivity** (type: call, visit, SMS, meeting, other; outcome; note; createdBy; createdAt). Append-only. Stage changes create an activity automatically.
- AC4: List view with filter by stage and “follow-ups due today/overdue”.
- AC5: Convert action creates a fleet pre-filled from the prospect, sets stage Onboarded and links `convertedFleetId`. A prospect can only be converted once.

#### F10. Daily summary (P0)

- AC1: For a given date (Africa/Lagos day) and station: litres by product, fills, fleets onboarded, vouchers issued / redeemed / expired with litres, overrides used, offline fills pending review.
- AC1b: **Discount value card (Manager and Admin):** total ₦ discount given that day at that station, split by type (voucher, ₦ per litre, %) and by campaign, with litres affected and number of fills. Shown first on the Today page. Admin also sees the network total and each station side by side.
- AC2: When readings are on (F13), shows **loyalty share % = fleet litres ÷ pump throughput** per product; otherwise “not tracked”.
- AC3: Admin view adds **net loyalty margin** = Σ fleet netAmount − Σ(fleet litres × unitCost), and discount cost at cost price.
- AC4: Shows the reconciliation flags from F13 when readings are on.

#### F11. Purchase void (correction) (P0)

- AC1: Manager voids a purchase with a reason. The original is marked voided and a void record is kept; nothing is deleted.
- AC2: If the voided purchase redeemed a voucher, the voucher returns to `open` (if not expired). Loyalty is re-evaluated.
- AC3: Vouchers already issued are not clawed back; the void is flagged in the audit log for review.

#### F12. Audit log (P0)

- AC1: Records login, fleet/vehicle/driver create and edit, consent, sticker bind/void, purchase create/void/review, override, price and cost change, rule change, readings entry and edit, voucher issue/redeem/expire.
- AC2: Stores actor, action, entity, before/after JSON, IP, timestamp. Append-only.

#### F13. Daily meter readings, reconciliation and baseline (optional module) (P0)

- AC0: Only active at stations with `readingsEnabled` (default false, set by Admin). When off, no readings screen, no reminders, no flags, and reports show “not tracked”.
- AC1: Manager enters each pump’s **closing meter reading** per day. The opening reading is **pre-filled** from the previous day’s closing (editable only with a reason, audited). Tank opening dip, closing dip and receipts are **optional**. Edits after entry are audited.
- AC2: Pump throughput = closing − opening meter. A closing reading lower than opening → 422 unless flagged as a meter reset with a reason.
- AC3: **Pump check:** for each pump and day with a reading, if logged fleet litres on that pump > its throughput → raise a `FLEET_EXCEEDS_PUMP` flag (possible fabricated fills).
- AC4: **Tank check** (only when tank readings were entered): per product, if |(opening dip + receipts − closing dip) − total pump throughput| > tolerance (default 0.5%, configurable) → raise a `TANK_VARIANCE` flag.
- AC5: **Non-blocking:** readings never block sales or reports. A day without readings shows loyalty share and reconciliation as “not available” for that day; it is not an error or a critical flag. POS data is not used (D24).
- AC6: **Baseline:** Admin imports at least 8 weeks of pre-pilot daily pump throughput by product from CSV, marked `isBaseline`. A **daily notes** field records market events (competitor stock-out, scarcity, price change).
- AC7: **Volume vs baseline report:** weekly litres per product during the pilot vs the baseline weekly average, with daily notes alongside. Weeks with missing readings are marked.
- AC8: Note for reviewers: this reconciliation detects **over-logging** (fleet litres higher than dispensed). It cannot detect under-logging, because non-fleet sales are anonymous. It only works on days with readings.

#### F14. Volume Watch and proactive manager outreach (P0)

- AC1: No weekly or monthly statement SMS is sent to fleet owners (D16).
- AC2: **Volume Watch** dashboard lists pooling entities (vehicles and fleets) that need attention: (a) litres in the last 14 days down ≥ 30% vs their previous 28-day daily average, or (b) no fill for longer than their pattern allows (daily 3 days, weekdays 5, haulage trips 14, irregular 21) or 2× their median gap, whichever is larger. Thresholds are settings.
- AC3: Each row shows fleet, vehicle (if vehicle-level), owner phone, last fill, litres trend, open voucher, and the last contact.
- AC4: Manager logs every outreach as a **FleetContact** (type: call, visit, SMS, other; outcome; note; follow-up date). Append-only. A contacted row drops off the list until its follow-up date or a new trigger.
- AC5: Home screen shows the count of Volume Watch rows not contacted within 48 hours.

#### F15. Minimal offline queue (web app, vanilla JS) (P0)

- AC1: The web app’s offline script caches an **active sticker list**: sticker number, plate, vehicle type, tank capacity, default product, fleet name, pool level, driver names (no phone numbers). Refreshed at login and every 24 hours.
- AC2: When offline, the typed sticker number is looked up in the cache and the plate confirmation is checked on the device. The fill form works but the **voucher option is hidden** (D17). The client records `capturedAt` and its own lookup duration.
- AC3: Queued fills are stored in IndexedDB with `clientUuid` and synced automatically when online via `POST /purchases/sync`. Queue max age 24 hours; older items need Manager action.
- AC4: On sync the server runs every check from F4 (except lookup session; plate confirmation is re-checked). Passing fills are saved with `source = offline_sync` and SMS is sent then. Failing fills are saved with `reviewStatus = pending_review` and do not count for loyalty until a Manager approves them.
- AC5: `purchasedAt = capturedAt` if it is in the past 24 hours and not in the future; otherwise server time and a review flag.
- AC6: Server de-duplicates on `clientUuid`. Sync responses report per-item result.

#### F16. Win-back SMS from Volume Watch (P1)

- AC1: From a Volume Watch row, the Manager can send a templated win-back SMS (logged in SmsLog and as a FleetContact). Only on a Manager’s action; never automatic.

#### F17. Multi-station reporting (P0)

- AC1: Every report (F8, F10, F13, F14) takes a station filter. Managers and Supervisors only see their own station; Admin sees any station or the network total.
- AC2: Top customers (F8) and Volume Watch (F14) count a fleet’s litres across all stations; each row shows the stations it filled at.

#### F18. Loyalty campaigns (P0)

- AC1: Campaign fields: name, scope (station or network), stationId (station scope), product (PMS, AGO, both), rewardType (naira_per_litre, percent_off, milestone_free_litres), value (₦/L, % or voucher litres), thresholdLitres (milestone only), voucherExpiryDays (milestone only, default 30), minLitresPerFill (optional), startAt, endAt (required except milestone), status (draft, active, paused, ended), createdBy.
- AC2: Permissions per D25. A Manager campaign above the station’s `maxNairaPerLitre` or `maxPercent` → 422 with the limit in the message. Percent max 20; ₦/L must be below the current pump price.
- AC3: A campaign applies to a fill when: status active, fill time within startAt–endAt (Africa/Lagos), product matches, scope matches the fill’s station (network covers all), litres ≥ minLitresPerFill.
- AC4: Only one active milestone campaign per product at a time (network). Overlapping ₦/% campaigns are allowed; D8 picks the best per fill.
- AC5: Editing value, product or scope of an active campaign is not allowed: end it and create a new one, so every fill’s discount traces to fixed terms. Name, end date (extend or shorten) and status can change, audited.
- AC6: Each campaign page shows fills, litres and total ₦ discount so far, by station.
- AC7: Every purchase stores `campaignId`, `discountType` and `discountAmount`, so all reports group by campaign.

#### F19. Station management (P0)

- AC1: Admin adds and edits stations: name, address, timezone, PMS/AGO price and cost, pumps, tanks, attendants, `readingsEnabled`, `maxNairaPerLitre`, `maxPercent`.
- AC2: Admin creates staff for a station. Managers and Supervisors belong to exactly one station; Admin belongs to none and picks a station from a switcher in the header.
- AC3: **Station scoping is enforced in the API**, not just hidden in the web app: every read and write is filtered by the staff member’s station. A Manager requesting another station’s data → 403. Tests cover every route.
- AC4: Fleets, vehicles, drivers and stickers are shared across stations. `homeStationId` on a fleet records where it was onboarded (for Volume Watch ownership); any station can serve it.
- AC5: A station can be deactivated (no new fills or logins) but never deleted; its history stays in reports.

## 6. Loyalty engine specification

### 6.1 Definitions

- **Qualifying litres:** litres actually paid for on non-voided purchases that are not pending review or rejected (`paidLitres = litres − discountLitres`). Free voucher litres never earn new rewards.
- **Pooling entity:** the vehicle (when the purchase’s `poolLevel` = vehicle) or the fleet account (`poolLevel` = fleet), per D2. Progress, vouchers and locks always use the entity.
- **Window:** purchases with `purchasedAt > now − 12 months` (Africa/Lagos).
- **Threshold and voucher litres:** from the active network milestone campaign for the product (seeded AGO 1,000 L → 5 L, PMS 500 L → 5 L).
- **Network-wide:** progress counts purchases at every station (D12). Litres discounted by a ₦ or % campaign are paid litres and count fully.

### 6.2 Progress calculation (derived, never stored as a running total)

```
entity = poolLevel == vehicle ? vehicle : fleetAccount
windowLitres(entity, product)     = SUM(paidLitres) of valid, non-pending purchases
                                    in window with the same poolLevel and entity id
vouchersInWindow(entity, product) = COUNT(vouchers for entity issued in window, any status)
progress = windowLitres - threshold * vouchersInWindow
if progress < 0 then progress = 0
```

Why derived: a stored counter drifts when purchases are voided or the window rolls forward. The query is cheap at pilot volume. Add indexes on `(vehicleId, poolLevel, product, purchasedAt)` and `(fleetAccountId, poolLevel, product, purchasedAt)`.

### 6.3 Algorithm

**evaluate(entity, product)** runs inside the purchase transaction, after redemption, and from the daily job:

```
lock entity row (SELECT ... FOR UPDATE on Vehicle or FleetAccount)
if an OPEN voucher exists for (entity, product): return       // D8: no stacking
progress = computeProgress(entity, product)
if progress >= threshold:
    create voucher { poolLevel, vehicleId|fleetAccountId, litresOff: 5,
                     qualifyingLitres: threshold,
                     status: OPEN, expiresAt: now + expiryDays }
    queue SMS "voucher earned"
// issue at most ONE voucher per evaluation; surplus carries over
```

**redeem(purchase, voucher)**, inside the purchase transaction:

```
lock voucher row; require status OPEN, same entity as the purchase, same product, expiresAt > now
discountLitres = MIN(voucher.litresOff, purchase.litres)   // D9: remainder forfeited
paidLitres     = purchase.litres - discountLitres
grossAmount    = purchase.litres * unitPrice
discountAmount = discountLitres * unitPrice
netAmount      = grossAmount - discountAmount
voucher.status = REDEEMED; voucher.redeemedOnPurchaseId = purchase.id
then evaluate(entity, product)   // may issue the next voucher at once
```

### 6.5 Discount selection at a fill (D8)

```
candidates = []
if open voucher for (entity, product): candidates += voucher
    value = MIN(litresOff, litres) * unitPrice
for each active naira_per_litre / percent_off campaign matching (F18 AC3):
    naira_per_litre: value = litres * campaign.value
    percent_off:     value = grossAmount * campaign.value / 100
best = max value; tie -> voucher first, then earliest-ending campaign
apply best only; store discountType, campaignId | voucherId, discountAmount
netAmount = grossAmount - discountAmount   (never below 0)
```

The discount is chosen and calculated by the server inside the purchase transaction. The fill screen shows the preview the server returned with the lookup; the stored purchase is the truth.

**Offline-synced fills** (F15) never get a discount. They call evaluate() when saved as valid, or when a Manager approves them from review.

**Daily job (00:05 Africa/Lagos):** expire OPEN vouchers past `expiresAt` (SMS), send 3-day reminders, then evaluate each affected entity/product.

> **Money rule:** never use JavaScript floats for money. Store DECIMAL in PostgreSQL; compute in integer kobo and integer centilitres (or a decimal library), round half-up to the kobo once at the end.

### 6.4 Required test cases

| # | Scenario | Expected |
|---|---|---|
| T1 | PMS fleet buys 499 L | No voucher; progress 499 |
| T2 | Then buys 1 L more | One PMS voucher (5 L), progress 0 |
| T3 | Fleet buys 1,200 L PMS in one fill, no open voucher | One voucher only; progress 700 (carry-over) |
| T4 | Open PMS voucher exists, fleet buys another 600 L | No second voucher (no stacking) |
| T5 | T4 then redeems voucher on a 40 L fill | Charged 35 L; voucher redeemed; next voucher issued immediately |
| T6 | Voucher applied to a 3 L fill | discountLitres 3, paid 0 L, remaining 2 L forfeited |
| T7 | AGO 900 L + PMS 600 L | One PMS voucher; no AGO voucher (never combine) |
| T8 | Litres bought 13 months ago | Not counted in progress |
| T9 | Voucher not used in 30 days | Expired by daily job; then re-evaluated |
| T10 | PMS voucher applied to an AGO fill | Rejected (422) |
| T11 | Two simultaneous fills cross the threshold | Exactly one open voucher |
| T12 | Purchase that redeemed a voucher is voided | Voucher back to OPEN if not expired; progress recalculated |
| T13 | Free voucher litres | Not counted as qualifying litres |
| T14 | Truck with tankCapacityLitres 200 logs 215 L | Rejected 422 (cap 210 L) unless Manager override |
| T15 | Offline fill synced; same vehicle already filled 10 min earlier | Saved as pending_review; no loyalty effect until approved |
| T16 | Offline fill approved by Manager | Counts toward progress; may issue voucher; SMS sent |
| T17 | Purchase posted with an already-used lookup session | Rejected 422 |
| T18 | Sticker 023 looked up, plate ends KD7 but supervisor types KD1 | Rejected 422; third failure closes the session and is audited |
| T19 | Lookup of number 0023, 23 and 023 | Same sticker in all three cases |
| T20 | Company fleet, two haulage trucks: truck A 600 L PMS, truck B 400 L PMS | Voucher for truck A only; truck B progress 400 (no fleet pooling) |
| T21 | Individual-owned fleet, two haulage trucks: 300 L + 250 L PMS | One fleet-level PMS voucher (pooled 550 L), progress 50 |
| T22 | Truck B tries to redeem truck A’s vehicle-level voucher | Rejected 422 |
| T23 | Company fleet with a haulage truck and an “other” car | Truck pools alone; car pools at fleet level; neither counts toward the other |
| T24 | Vehicle changes from “other” to haulage mid-window | Past purchases keep their snapshot poolLevel; new purchases pool at vehicle level from zero |
| T25 | Station A runs ₦20/L PMS campaign; same vehicle fills 50 L at station B | No discount at B |
| T26 | Network ₦10/L campaign; fills at A and B | Applied at both; each station reports its own discount |
| T27 | Network ₦10/L and station ₦20/L both active on a 50 L fill | Station ₦20/L applied (₦1,000); only one discount |
| T28 | Open 5 L PMS voucher (₦5,000 at ₦1,000/L) and ₦20/L campaign on a 100 L fill (₦2,000) | Voucher applied; campaign not applied |
| T29 | Same as T28 on a 300 L fill (campaign ₦6,000) | Campaign applied; voucher stays open |
| T30 | Manager creates ₦50/L campaign; station limit ₦30/L | Rejected 422 |
| T31 | Vehicle fills 300 L PMS at A and 200 L at B | One voucher (network progress 500 L) |
| T32 | Voucher earned at A, redeemed at B | Discount cost appears in B’s daily discount card |
| T33 | Campaign ended yesterday | Not applied today |
| T34 | Manager at A requests B’s daily summary via API | 403 |

## 7. Data model

PostgreSQL via Sequelize. Keep existing integer primary keys. All tables have `createdAt` and `updatedAt`. Money is `DECIMAL(14,2)`, litres `DECIMAL(10,2)`. New tables via new migrations only.

| Model | Fields and constraints |
|---|---|
| Station (new) | id, name, address, timezone (default Africa/Lagos), isActive, **readingsEnabled** BOOLEAN DEFAULT false, **maxNairaPerLitre** DECIMAL, **maxPercent** DECIMAL |
| StationPrice (new) | id, stationId FK, product ENUM(PMS, AGO), pricePerLitre, **costPerLitre** (Admin-only read), effectiveFrom, setBy FK StaffUser. Current price/cost = latest row per product. |
| StaffUser (new) | id, stationId FK NULL (NULL only for admin), fullName, phone UNIQUE, passwordHash, role ENUM(supervisor, manager, admin), isActive, failedLoginCount, lockedUntil |
| RefreshToken (new) | id, staffUserId FK, tokenHash, expiresAt, revokedAt |
| Pump (new) | id, stationId FK, pumpNumber, product, tankId FK, isActive. Unique (stationId, pumpNumber). |
| Tank (new) | id, stationId FK, name, product, capacityLitres, isActive |
| PumpAttendant (new) | id, stationId FK, fullName, phone NULL, isActive. No login. |
| PumpReading (new) | id, stationId, pumpId FK, date, openingMeter, openingPrefilled BOOLEAN, openingEditReason NULL, closingMeter, throughputLitres, isMeterReset, resetReason NULL, isBaseline BOOLEAN, enteredBy FK. Unique (pumpId, date). |
| TankReading (new) | id, stationId, tankId FK, date, openingDipLitres, closingDipLitres, receiptsLitres DEFAULT 0, enteredBy FK. Unique (tankId, date). |
| DailyStationNote (new) | id, stationId, date, product NULL, note (e.g. competitor stock-out, scarcity), createdBy |
| BaselineThroughput (new) | id, stationId, date, product, throughputLitres, source (csv import). Used when pre-pilot readings exist only as totals per product. |
| ReconciliationFlag (new) | id, stationId, date, type ENUM(FLEET_EXCEEDS_PUMP, TANK_VARIANCE), pumpId NULL, tankId NULL, product, expected, actual, status ENUM(open, explained), explanation, resolvedBy |
| FleetAccount (new) | id, **homeStationId FK** (network-wide account), companyName, ownerName, ownerPhone UNIQUE, phoneVerifiedAt, status ENUM(pending, active, suspended), vehicleCountDeclared, productsUsed ARRAY, **operatingPattern** ENUM(daily, weekdays, haulage_trips, irregular), **ownerType** ENUM(company, individual), **consentAt, consentBy FK, consentVersion**, onboardedBy FK, prospectId FK NULL |
| Vehicle (new) | id, fleetAccountId FK, plateNumber UNIQUE (uppercase, no spaces), vehicleType ENUM(car, bus, truck, tanker, other), **usageCategory** ENUM(road_transport, haulage, other), make, colour, defaultProduct, **tankCapacityLitres NULL (optional, D27)**, photoUrl NULL, isActive |
| Customer → Driver (repurposed) | Rename table to Drivers via migration. Fields: id, fleetAccountId FK, fullName, phone, isActive. Remove totalSpend and tier (rewards live on the fleet). Keep data via migration, do not drop rows. |
| VehicleDriver (new) | vehicleId FK, driverId FK, isDefault BOOLEAN. Unique (vehicleId, driverId). |
| Sticker (new) | id, stickerNumber INTEGER UNIQUE, token UNIQUE NULL (future QR batches), batchLabel, status ENUM(unassigned, active, lost, void), vehicleId FK NULL, boundBy FK NULL, boundAt NULL. Partial unique index: one active sticker per vehicle. |
| LookupSession (new) | id UUID, stickerId FK, staffUserId FK, startedAt, consumedAt NULL, expiresAt, plateConfirmFailures DEFAULT 0, userAgent |
| Purchase (extended) | id, stationId, fleetAccountId, vehicleId, driverId NULL, loggedBy FK StaffUser, **attendantId FK**, product, litres, unitPrice, **unitCost**, grossAmount, discountLitres DEFAULT 0, discountAmount DEFAULT 0, netAmount, paidLitres, pumpId FK, **poolLevel ENUM(vehicle, fleet)** (snapshot), **discountType ENUM(none, voucher, naira_per_litre, percent_off), campaignId NULL**, voucherId NULL, overrideReason NULL, **lookupSessionId NULL, lookupDurationMs NULL, deviceUserAgent**, **source ENUM(online, offline_sync), capturedAt NULL, syncedAt NULL, reviewStatus ENUM(none, pending_review, approved, rejected), reviewReason, reviewedBy**, clientUuid UNIQUE NULL, status ENUM(valid, voided), voidedBy, voidReason, voidedAt, purchasedAt. Indexes (vehicleId, poolLevel, product, purchasedAt), (fleetAccountId, poolLevel, product, purchasedAt), (pumpId, purchasedAt). |
| LoyaltyCampaign (replaces LoyaltyRule and the old Campaign model) | id, name, scope ENUM(station, network), stationId NULL, product ENUM(PMS, AGO, both), rewardType ENUM(naira_per_litre, percent_off, milestone_free_litres), value, thresholdLitres NULL, voucherExpiryDays NULL, minLitresPerFill NULL, startAt, endAt NULL, status ENUM(draft, active, paused, ended), createdBy, windowMonths (milestone, default 12). Partial unique index: one active milestone campaign per product. Seed per D4. |
| RewardVoucher (new) | id, **campaignId FK**, **issuedAtStationId, redeemedAtStationId NULL**, **poolLevel ENUM(vehicle, fleet)**, fleetAccountId FK, **vehicleId FK NULL (set when poolLevel = vehicle)**, product, litresOff, qualifyingLitres, status ENUM(open, redeemed, expired), issuedAt, expiresAt, redeemedOnPurchaseId NULL, nairaValueAtRedemption NULL, reminderSentAt NULL. **Two partial unique indexes: (vehicleId, product) WHERE status = 'open' AND poolLevel = 'vehicle'; (fleetAccountId, product) WHERE status = 'open' AND poolLevel = 'fleet'.** |
| Prospect (new) | id, stationId, companyName, contactName, phone, fleetSize, estMonthlyLitres, products ARRAY, **industrySegment** ENUM(logistics, haulage, passenger_transport, construction, agriculture, other), **corridor** NULL, stage ENUM(new, contacted, interested, onboarded, lost), lostReason, assignedTo FK, nextFollowUpAt, convertedFleetId FK NULL UNIQUE |
| FleetContact (new) | id, fleetAccountId FK, vehicleId FK NULL, type ENUM(call, visit, sms, other), trigger ENUM(volume_drop, no_fill, other), outcome, note, followUpAt NULL, createdBy FK, createdAt. Append-only. |
| ProspectActivity (new) | id, prospectId FK, type ENUM(call, visit, sms, meeting, stage_change, other), outcome, note, createdBy FK, createdAt. Append-only. |
| Otp (new) | id, phone, codeHash, purpose, expiresAt, attempts, consumedAt |
| SmsLog (new) | id, recipient, template, body, status ENUM(queued, sent, failed), attempts, providerResponse JSON, relatedEntity, relatedId, dedupeKey UNIQUE NULL (e.g. reminder:voucherId) |
| AuditLog (new) | id, actorId, action, entity, entityId, before JSON, after JSON, ip, createdAt |
| VehicleCap (new, config) | vehicleType, maxLitresPerFill. Seed: car 80, bus 150, truck 400, tanker 600, other 100. Used whenever tankCapacityLitres is not set (D27). |
| StationSetting (new, config) | tankVarianceTolerancePct (0.5), volumeDropPct (30), volumeDropWindowDays (14), noFillDaysByPattern (3/5/14/21), duplicateFillMinutes (30), tankCapTolerancePct (5), offlineMaxAgeHours (24), consentNoticeVersion |
| Campaign (existing) | Migrate any rows into LoyaltyCampaign as ended campaigns, then retire the old table in a later release (keep it read-only in v1.5). |

## 8. API specification

All routes under `/api/v1`. JSON responses keep the existing shape `{ success, data | message, errors? }`. Validation with express-validator via the existing `validate` middleware. Pagination: `?page=&limit=` (max 100). Admin may pass `?stationId=` on station-scoped routes; for other roles the station always comes from the session and any `stationId` sent is ignored.

| Method & path | Role | Purpose |
|---|---|---|
| POST /auth/login | Public | Phone + password → access token, refresh cookie |
| POST /auth/refresh · POST /auth/logout · GET /auth/me | Auth | Session handling |
| GET/POST /staff · PATCH /staff/:id | Admin | Manage staff |
| GET /station · PUT /station/prices | Any / Manager | Own station info; set PMS/AGO prices |
| GET/POST /stations · PATCH /stations/:id | Admin | Add, edit, deactivate stations (F19) |
| GET/POST /campaigns · PATCH /campaigns/:id · GET /campaigns/:id/summary | Manager+ (scoped per D25) | Loyalty campaigns (F18) |
| PUT /station/costs | Admin | Set cost per litre (F5) |
| GET/POST /pumps · /tanks · /attendants (+ PATCH /:id) | Manager+ | Pumps, tanks, attendant list |
| GET /station/settings · PUT /station/settings | Admin | Tolerances, limits, consent notice version |
| POST /fleets · GET /fleets · GET/PATCH /fleets/:id | Supervisor+ | Fleet accounts (list supports search by name/phone/plate) |
| POST /fleets/:id/otp/send · POST /fleets/:id/otp/verify | Supervisor+ | Owner phone verification |
| POST /fleets/:id/consent | Supervisor+ | Record NDPA consent (notice version from settings) |
| POST /fleets/:id/vehicles · PATCH /vehicles/:id | Supervisor+ | Vehicles |
| POST /fleets/:id/drivers · PATCH /drivers/:id | Supervisor+ | Drivers and vehicle links |
| GET /fleets/:id/vouchers · GET /fleets/:id/purchases | Supervisor+ | History |
| POST /stickers/ranges · GET /stickers?status= | Admin / Manager+ | Register a printed number range; list stickers |
| POST /stickers/:number/bind · PATCH /stickers/:number/status | Supervisor+ / Manager+ | Bind to vehicle; mark lost/void |
| GET /lookup/:stickerNumber · GET /lookup/qr/:token | Supervisor+ | Read-only card + progress + open voucher; creates and returns lookupSessionId (QR route for future batches) |
| GET /offline/sticker-cache | Supervisor+ | Minimal active sticker list for F15 (ETag, no phone numbers) |
| POST /purchases | Supervisor+ | Log fill online (Section 6) |
| POST /purchases/sync | Supervisor+ | Batch of offline fills (max 50); per-item result |
| GET /purchases/review · POST /purchases/:id/review | Manager+ | Pending-review queue; approve or reject with reason |
| GET /purchases | Manager+ | List with filters (date, product, fleet, staff) |
| POST /purchases/:id/void | Manager+ | Void with reason |
| GET /reports/top-customers?period=&product=&groupBy= | Supervisor+ | F8 |
| GET /reports/daily?date= | Manager+ | F10 |
| POST /readings/daily · GET /readings?date= · PATCH /readings/:type/:id | Manager+ | Pump and tank readings (F13) |
| POST /readings/baseline/import | Admin | CSV import of pre-pilot throughput |
| GET/POST /daily-notes | Manager+ | Market event notes |
| GET /reconciliation?date= · PATCH /reconciliation/flags/:id | Manager+ | Flags; explain with a note |
| GET /reports/volume-vs-baseline?from=&to= | Manager+ | F13 AC7 |
| GET /reports/volume-watch | Manager+ | F14 rows needing attention |
| GET/POST /fleets/:id/contacts | Supervisor+ | Fleet outreach log (F14) |
| POST /fleets/:id/win-back-sms | Manager+ | F16 (P1) |
| GET/POST /prospects · PATCH /prospects/:id · POST /prospects/:id/convert | Supervisor+ | F9 |
| GET/POST /prospects/:id/activities | Supervisor+ | Append-only activity log |
| GET/PUT /loyalty-rules | Admin | Rules |
| GET /audit-logs | Admin | Audit trail |
| GET /health | Public | Liveness (DB ping) |

Existing routes (`/customers`, `/purchases`, `/analytics`, `/campaigns`, `/notifications/sms`) move under `/api/v1`, go behind auth, and are updated or retired to match this spec. `POST /notifications/sms` becomes Admin-only.

### 8.1 Example: log a fill

```
POST /api/v1/purchases
{ "lookupSessionId": "7c0d...", "plateConfirm": "KD7", "product": "AGO",
  "litres": 60, "pumpNumber": 3,
  "attendantId": 4, "driverId": 12,
  "clientUuid": "b1e2..." }

201 { "success": true, "data": {
  "purchaseId": 881, "litres": 60, "discountLitres": 5, "paidLitres": 55,
  "unitPrice": "1250.00", "grossAmount": "75000.00", "discountAmount": "6250.00",
  "netAmount": "68750.00", "progress": { "AGO": { "litres": 340, "threshold": 1000 } },
  "discountType": "voucher", "campaignId": 1,
  "lookupDurationMs": 14200, "voucherIssued": null } }
```

## 9. Web app (server-rendered HTML + CSS)

Lives in the **separate web repo**. A small Node/Express server renders HTML pages from templates and handles plain HTML form posts. It talks to the API **server-to-server** over HTTP; it never touches the database. Mobile-first for a 360 px wide Android phone. Large touch targets (≥ 48 px). Works on slow 3G.

- **HTML + CSS only** for every page. Forms use standard `<form method="post">`; validation errors re-render the page with messages. Use semantic HTML and native inputs (`inputmode="numeric"` for keypads).
- **One vanilla JS file** (`public/offline.js`, target < 15 kb) plus `public/sw.js` service worker, used only for F15 and an online/offline indicator. Every page must still work with JavaScript disabled while online.
- Templates: one small, vetted server-side template engine (e.g. EJS or Nunjucks) with auto-escaping on. No client-side framework, no bundler, no CSS framework; one hand-written stylesheet with CSS custom properties.
- **Auth:** the web server logs in to the API on the user’s behalf and stores the API tokens in a server-side session. The browser only gets an httpOnly, Secure, SameSite=Lax session cookie. CSRF token on every form.
- The web repo has its own tests: route tests for each page (renders, form errors, role redirects) using a stubbed API client.

| Screen | Contents |
|---|---|
| Login | Phone + password. Remembers last phone. |
| Home | Big Log fill button; online/offline indicator and queued-fill count; quick links: New Fleet, Prospects, Top Customers, Today. Manager sees “fills to review” and “Volume Watch: not contacted” badges. |
| Lookup | Large numeric keypad for the sticker number; recent lookups list. QR camera scan only if a future batch has QR codes. |
| Fill | Read-only vehicle (plate large), plate-confirm field (3 characters), company, driver card; driver picker; litres (numeric keypad), product, pump, attendant (remembers last per pump); voucher toggle (hidden offline); computed totals preview; Submit. |
| Fill success | Receipt summary; progress bars per product; “Next fill”. |
| New fleet wizard | Company (incl. operating pattern, owner type) → OTP → NDPA consent → vehicles (usage category, tank capacity, pooling shown) → drivers → bind stickers (type number) → done. |
| Fleet detail | Vehicles, drivers, stickers, progress, vouchers, recent fills. |
| Prospects | List with stage filter and due follow-ups; detail with activity timeline and “log activity”; Convert. |
| Top customers | Period and product filters; fleet/vehicle toggle; CSV export. |
| Today (Manager) | **Discount value card first** (₦ total, by type and campaign); then daily summary, loyalty share (if readings on), reconciliation flags, overrides, voids. |
| Campaigns (Manager/Admin) | List (active, draft, ended) with totals; create/edit form showing the station limit; campaign detail with fills, litres and ₦ discount by station. |
| Stations (Admin) | List, add, edit, deactivate; per-station settings. Header station switcher for Admin on every page. |
| Daily close (Manager) | One closing meter field per pump (opening pre-filled and shown); optional tank dips and receipts; daily note. |
| Volume Watch (Manager) | Rows needing attention (F14) with call link, last contact and a “log contact” form; uncontacted-48h count. |
| Review queue (Manager) | Offline and flagged fills with the failed check; approve or reject with reason. |
| Volume vs baseline (Manager/Admin) | Weekly litres per product vs baseline, with daily notes. Admin sees net margin. |
| Settings (Manager/Admin) | Prices, costs (Admin), discount limits (Admin), voucher expiry, vehicle caps, pumps, tanks, attendants, readings on/off (Admin), tolerances, staff, sticker ranges, baseline import, audit log. |

- API base URL from env (`API_BASE_URL`). The API client is one module; pages never call fetch/axios directly.
- Show the plate first and largest on the Fill screen: matching it to the car in front of the supervisor is the identity check.
- Never compute money in the client for anything stored. The preview is display-only; the server response is the truth.
- Express serves the built client in production, or deploy separately; document whichever is chosen.
- **Icons, not emoji (D26):** one vendored SVG sprite (`public/icons.svg`, MIT-licensed set such as Lucide, only the icons used) referenced with `<svg><use href>`; `aria-hidden="true"` on icons, a visible text label on every button and link. A test fails the build if any template, seed or SMS template contains an emoji.
- Offline: the service worker caches the Log-fill page and CSS; `offline.js` keeps the sticker cache and fill queue in IndexedDB and syncs via the web server’s `/sync` route, which forwards to `POST /api/v1/purchases/sync` (F15). Clear both on logout.

## 10. Security and anti-fraud

- **Sticker numbers are guessable by design**, so they are worthless without a staff login, and lookups are rate-limited (20/min per user).
- **Auth on everything** except login, refresh, health.
- **Station scoping in the API** (F19 AC3): staff can only read and write their own station’s data; Admin picks a station explicitly.
- **Discount guardrails:** Admin limits per station cap Manager campaigns; the server chooses and calculates every discount; campaign terms cannot change once active.
- **SMS receipt to driver and fleet owner on every fill.** The fleet owner is the auditor; this is also the main selling point (fuel-theft visibility).
- **Litre caps from tank capacity** (fallback: vehicle type) and **30-minute duplicate block**, both overridable only by a Manager with a reason (audited).
- **Lookup sessions + plate confirmation** (D18, D22): no online fill without a fresh lookup by the same staff member and a matching plate.
- **Tamper-evident sticker material**: a sticker cannot be peeled from one vehicle and moved to another in one piece.
- **Two-person record:** every fill names the logged-in supervisor and the pump attendant, so faking a fill needs collusion of two people.
- **Daily reconciliation** (F13) flags fleet litres higher than a pump dispensed.
- **Offline fills** never redeem vouchers and are fully re-checked on sync (D17).
- **Append-only audit log**; purchases are voided, never deleted.
- Rate limits: login 5/15 min per phone; OTP 3 sends/hour per phone; API 120 req/min per user.
- Helmet security headers, strict CORS to the web app origin (or no CORS at all, since the web server calls the API server-to-server), request body limit 100 kb.
- Secrets only in env vars; `.env.example` updated with every new variable. Never log access tokens, passwords, OTP codes.
- Parameterised queries only (Sequelize); no raw string-built SQL.

## 11. Non-functional requirements

| Area | Requirement |
|---|---|
| Performance | Sticker lookup p95 < 300 ms; purchase POST p95 < 500 ms (excluding SMS) at pilot load |
| Network | Usable on 3G; each page < 100 kb including CSS; total browser JS < 15 kb |
| Time | All day boundaries and jobs in Africa/Lagos. Store timestamps in UTC |
| Locale | Currency NGN (₦, 2 dp, thousands separator). Litres 2 dp. Phones E.164 +234 |
| Availability | If SMS provider is down, sales continue; SMS queued and retried |
| Data | Daily PostgreSQL backup; restore tested once before pilot |
| Logging | Structured JSON logs (request id, user id); no PII beyond phone last 4 digits |
| Privacy (NDPA 2023) | Consent recorded before activation (D19). Collect only listed fields. Offline cache holds no phone numbers. Fleet data export and deletion on owner request is handled manually by Admin in v1 (document the procedure in README). |

## 12. Tech stack and repository conventions

| Layer | Choice |
|---|---|
| Runtime | Node.js LTS, ES modules (existing `"type": "module"`) |
| API | Express 5 (existing), express-validator (existing), morgan (existing), cors (existing) |
| DB | PostgreSQL + Sequelize 6 + sequelize-cli migrations/seeders (existing) |
| SMS | Termii via existing `src/utils/termii.js`, wrapped by a new notification service with queue/retry |
| Auth | bcrypt + JWT (vet packages per Section 0) |
| Jobs | node-cron (or equivalent) in-process for the pilot |
| Web app | Separate repo: Node/Express + server-side templates + plain CSS; one vanilla JS file for offline |
| Tests | Jest (or Vitest) + Supertest against a dedicated test database |
| Lint | ESLint + Prettier; CI runs lint and tests (GitHub Actions) |

Folder additions: `src/services/` (loyalty, notification, sticker, report), `src/middlewares/auth.js`, `src/jobs/`, `tests/`. The web app lives in its own repo. Business logic goes in API services, not controllers, and never in the web app.

## 13. Current repo: gap assessment

| Area | Status | Action |
|---|---|---|
| Express structure, routes/controllers/models | Good | Keep and extend |
| Migrations and seeders | Good | Add new migrations; update demo seed for fleets |
| Termii SMS util | Works, no retry or log | Wrap in notification service (F7) |
| Authentication | Missing on all routes | F1 first; nothing ships without it |
| Purchase creation | Not transactional; customer totals updated after create; SMS awaited inline; receipt failure only logged with console.error | Rewrite per F4/Section 6; SMS via F7 with logging and retry |
| Customer.totalSpend / tier | Stored totals that can drift | Remove; rewards move to fleet, progress derived |
| Station / staff / fleet concepts | Missing | Add per Section 7 |
| Tests | `npm test` exits with error; README mentions `tests/`, `services/`, `docs/` that do not exist | Add tests and folders; fix README |
| Frontend | None | Build the web app in the web repo (Section 9) |

## 14. Build phases and definition of done

| Phase | Scope | Done when |
|---|---|---|
| 1. Foundation | Test setup, lint, CI; Station, StaffUser, RefreshToken, StationSetting; F1 auth + roles; protect existing routes; /api/v1 prefix; AuditLog base | Auth tests pass; every non-public route returns 401 without a token |
| 2. Accounts & station | FleetAccount (pattern, owner type, consent), Vehicle (usage category, tank capacity), `poolLevelFor()`, Driver migration, VehicleDriver, Otp; F2; StationPrice with cost; F5; Pump, Tank, PumpAttendant | Onboarding API complete with OTP and consent; duplicate checks tested |
| 3. Stickers & lookup | Sticker (number + optional token), LookupSession; F3 ranges, bind, void; GET /lookup/:stickerNumber with plate confirmation; offline sticker cache endpoint | Lookup-session and plate-confirm tests pass incl. lost/void/unknown/expired and T18–T19 |
| 4. Fills & loyalty | Purchase changes incl. telemetry fields; LoyaltyCampaign, RewardVoucher; F4, F6, F11; caps, duplicate block, overrides; POST /purchases/sync and review queue (F15 server side) | All Section 6.4 tests pass incl. concurrency T11, offline T15–T16 and pooling T20–T24 |
| 5. Notifications & jobs | SmsLog, notification service, templates, retry; daily expiry/reminder job; F7 | Dry-run SMS logged for every event; job tests pass |
| 6. Readings, reports & prospects | PumpReading, TankReading, DailyStationNote, BaselineThroughput, ReconciliationFlag; F13; F14 Volume Watch + FleetContact; F8, F9 with ProspectActivity, F10, F12 | Reconciliation and report numbers verified against seeded data |
| 7. Web app | Web repo: server, session auth against the API, all P0 pages in Section 9, CSS, offline.js + service worker (F15 client side) | Full flow works on a 360 px phone: login → onboard → bind → look up number → fill → voucher; every page works with JS off; a fill made in airplane mode syncs correctly |
| 8. Hardening | Rate limits, helmet, CORS, seed demo data, README, BUILD_NOTES.md | npm audit has no high/critical; README run steps work from clean clone |
| 9. P1 (if time) | F16 win-back SMS | Per its ACs |

### 14.2 v1.5 change phases (on top of the v1.4 build)

| Phase | Scope | Done when |
|---|---|---|
| C1. Multi-station foundation | Station fields, staff station rules, homeStationId, station scoping middleware and tests for every route; F19 API | T34 and a scoping test per route pass; existing tests still pass |
| C2. Campaigns | LoyaltyCampaign model and migration from LoyaltyRule/Campaign; seed D4; F18; discount selection (6.5); network-wide progress; voucher station fields | T1–T34 pass |
| C3. Optional modules | readingsEnabled gate for F13; tank capacity optional (D27); remove any “required” paths | Readings-off station runs a full day with no readings prompts; truck saves without capacity |
| C4. Reports | Discount value card (F10 AC1b); station filters (F17); campaign summaries | Card totals match a hand-checked seeded day |
| C5. Web | Stations, campaigns, station switcher, Today card, SVG icon sprite, emoji removal sweep (templates, seeds, SMS) | Emoji test passes; all pages work with JS off; 360 px layout checked |
| C6. Regression | Full suite, phase review, BUILD_NOTES v1.5 section | All gates green |

### 14.1 Global definition of done

- All P0 acceptance criteria have passing automated tests; CI green.
- Migrations run up and down cleanly on an empty database.
- Seed script creates: 1 station, 4 pumps, 2 tanks, 4 attendants, 1 admin, 1 manager, 2 supervisors, 5 fleets (3 company, 2 individual-owned; mixed haulage, road transport and other vehicles), 20 vehicles, 30 drivers, stickers 001–100, 300 purchases over 14 months, 60 days of readings, 8 weeks of baseline, prices and costs, rules, 10 prospects with activities.
- `BUILD_NOTES.md` complete (Section 0, item 11).

## 15. Success metrics (8-week pilot)

| Metric | Target |
|---|---|
| Fleet accounts onboarded | 20 (about 200 vehicles) |
| Prospect → onboarded conversion | ≥ 30% |
| Loyalty share of station litres | ≥ 25% by week 8 |
| Fleets with a fill in each of the last 4 weeks | ≥ 70% |
| Lookup-to-submit time | ≤ 20 seconds median |
| Discount cost as % of loyalty revenue | Within each campaign’s planned budget; reviewed weekly per station |
| Net loyalty margin (₦, Admin) | Positive every week; trend reported weekly |
| Total station volume vs pre-pilot baseline (F13) | Up, after accounting for noted market events; this is the real test |
| Days with closing meter readings (stations with readings on) | ≥ 90% |
| Volume Watch rows contacted within 48 hours | 100% |
| Open reconciliation flags older than 3 days | 0 |
| Fills logged offline that end in review | < 5% |

## 16. Out of scope (v1)

- Multiple companies (multi-tenant); customer or fleet-owner login/app; WhatsApp bot
- Campaigns targeted at specific fleets or vehicles; stacking discounts
- POS data of any kind (D24), pump controller or ATG integration
- Payment processing (cash, card, transfer handled as today)
- Points marketplace, tiers, negotiated pricing
- NFC tags; multi-station rollout (data model ready only)
- GPS capture at lookup (D20); odometer capture (D23); weekly or monthly fleet owner statement SMS (D16); fleet-owner self-service data export
- Any AI feature (Section 17); do not build in v1

## 17. AI roadmap (v1.5+, do not build now)

Listed so the data model does not block them later. AI may flag and draft; it never blocks a sale, issues a voucher or sends a message without a person confirming.

| # | Capability | Phase | Needs first |
|---|---|---|---|
| A1 | Plate recognition at lookup: photo of the plate replaces typed plate confirmation and flags a moved sticker | v1.5 | Vision/OCR service. v1 collects: lookupDurationMs, plate-confirm failures, deviceUserAgent, vehicle photos |
| A2 | Plain-language weekly summary for the station owner and manager (WhatsApp/SMS) | v1.5 | F8, F10, F14 reports; LLM API |
| A3 | Fill anomaly detection per vehicle, supervisor and attendant | v1 rules → v2 learned | v1 collects: tankCapacityLitres, attendantId, pumpId, lookupDurationMs |
| A4 | Fleet churn early warning | v1 rules (F14 Volume Watch) → v2 learned | v1 collects: operatingPattern, fill history, FleetContact outcomes |
| A5 | Prospect scoring and outreach drafts (English, Hausa, Pidgin) | v2 | v1 collects: ProspectActivity, industrySegment, corridor |
| A6 | AGO/PMS demand and stock-out forecasting | v2+ | v1 collects: PumpReading, TankReading, baseline, daily notes |

## 18. Open questions (implement default, flag with OPEN-Q)

| # | Question | Default to implement |
|---|---|---|
| Q1 | How many supervisors per shift? Will typing the number and plate slow the queue at peak? | Design for one; lookup-to-submit time is measured by lookup sessions |
| Q2 | Domain and hosting for the web app | Not a printing blocker for number-only stickers. Read `APP_BASE_URL` from env; needed before the pilot goes live |
| Q3 | Should free voucher litres count toward the next reward? | No (Section 6.1) |
| Q4 | Should a void reverse an already-issued voucher? | No; flag in audit log (F11 AC3) |
| Q5 | Exact wording of the NDPA consent notice | Placeholder text in settings, versioned; owner to approve before pilot |
| Q6 | Tank variance tolerance | 0.5% per product per day (setting) |
| Q8 | Should a supervisor be able to skip the discount (e.g. customer wants to save a voucher)? | No; the best discount always applies (D8) |
| Q9 | Default Manager discount limits for a new station | ₦20 per litre, 2%; Admin adjusts per station |
| Q7 | Volume Watch thresholds | 30% drop over 14 days; no-fill days by pattern (settings); tune after 2 pilot weeks |
