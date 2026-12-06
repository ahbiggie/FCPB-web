# Nigerian Fuel Retail Station Fleet Loyalty & Numbered Sticker System — Web Application (`FCPB-web`)

Production frontend application for the Nigerian Fuel Retail Station Fleet Loyalty & Numbered Sticker System. Built as a server-rendered (SSR) Node/Express web application adhering strictly to canonical **PRD v1.4**, **ADR-003**, and Architectural Decisions **D1** through **D23**.

---

## 1. Architectural Principles

- **Server-Side Rendered (ADR-003, D13)**: Built with Node.js and Express 5 rendering server-side EJS templates with plain CSS. Strictly zero client-side Single-Page-App (SPA) frameworks, zero bundlers, and zero client-side routing.
- **Zero Client-Side Token Exposure (ADR-003)**: The browser never receives, parses, or constructs API Bearer tokens. All API communication occurs server-to-server. Client sessions are managed via encrypted, tamper-proof `httpOnly`, `SameSite=Lax` session cookies.
- **Strictly No Odometer Capture (Decision D23)**: Odometer capture is strictly prohibited anywhere in code, templates, controllers, routes, offline scripts, or database queries. Driver trust and rapid forecourt turnaround are maintained via plate confirmation checks (Decision D22).
- **Confidential Dealer Margin Protection (PRD F5-AC2, F8-AC2, F10-AC3)**: Net Loyalty Margin (`netLoyaltyMargin`) and dealer unit cost (`costPerLitre`) are strictly confidential and accessible exclusively to the Station Administrator. They are completely filtered and omitted from Supervisor and Manager views.
- **Mobile-First Forecourt Baseline (PRD Section 9, Rule 6)**: Designed for outdoor cellular Android smartphones with a 360px minimum viewport baseline. All interactive touch targets strictly enforce a minimum dimension of 48px (`--touch-min`).
- **High-Contrast Sunlight Visibility (PRD Section 9)**: Visual palette engineered with high WCAG contrast ratios (e.g. `--color-primary` at 9.5:1, deep charcoal text at 16.5:1) for optimal legibility under bright Nigerian sun conditions. Includes global `:focus-visible` outlines and `prefers-reduced-motion` compliance.

---

## 2. Forecourt Offline Cache, Queue & Background Sync (PRD F15, D13, D17)

Forecourt cellular networks frequently drop out during peak hours. The application guarantees uninterrupted fuel dispensation logging via a small, vanilla JavaScript offline layer:

1. **Active Sticker Cache (`/offline/sticker-cache`)**:
   - The Service Worker and client script (`public/offline.js`) synchronize active sticker numbers, plate confirmations, default fuel products, and tank capacities into browser `IndexedDB` (`FuelFleetOfflineDB`, store `stickers`).
   - Requests support conditional `If-None-Match` HTTP 304 caching backed by upstream ETag headers to conserve forecourt mobile data.
   - Strictly omits personal driver and owner phone numbers to protect customer privacy (PRD Section 11).
2. **In-Place Forecourt Fill Logging (Critical Path)**:
   - When offline, sticker lookup directly renders the vehicle confirmation card and fill form in the DOM on `/lookup` without triggering unhandled page navigation.
   - Plate confirmation (`plateConfirm`) validates the last 3 characters visible on the vehicle plate against registered vehicle details (PRD F15-AC2, D22).
   - Records client-side lookup duration (`lookupDurationMs`) and dispensation timestamp (`capturedAt`).
3. **Voucher Suppression Offline (Decision D17)**:
   - Loyalty reward vouchers are strictly suppressed and cannot be redeemed while offline. All voucher checkboxes are hidden and unchecked.
4. **Queue & Auto-Sync (`POST /sync`)**:
   - Queued transactions are assigned RFC4122 v4 UUIDs (`clientUuid`) and stored in IndexedDB (`queuedFills`).
   - When network connectivity is restored, the client automatically synchronizes queued fills in batches of up to 50 items.
   - Batches exceeding 50 items automatically drain iteratively across subsequent sync cycles.
   - The server de-duplicates transactions on `clientUuid`. Fills with discrepancies are routed to the Manager Review Queue.
5. **Cache Purge on Logout (PRD Section 9 Line 535)**:
   - Logging out destroys session tokens on the server and completely purges `FuelFleetOfflineDB` in the browser.

---

## 3. Role-Based Access Control (RBAC) Matrix

| Feature / Screen | Route | Attendant | Supervisor | Manager | Admin |
|---|---|:---:|:---:|:---:|:---:|
| Forecourt Keypad & Fill Logging | `/lookup`, `/fill` | ❌ | ✅ | ✅ | ✅ |
| Multi-Step Fleet Onboarding | `/fleets/new` | ❌ | ✅ | ✅ | ✅ |
| Fleet Directory & Vehicle Profiles | `/fleets`, `/fleets/:id` | ❌ | ✅ (masked) | ✅ | ✅ |
| Prospects Pipeline & Activity Log | `/prospects` | ❌ | ✅ | ✅ | ✅ |
| Today Reconciliation Dashboard | `/today` | ❌ | ❌ | ✅ (no margin) | ✅ (full margin) |
| Volume Watch Win-Back Dashboard | `/volume-watch` | ❌ | ❌ | ✅ | ✅ |
| Manager Review Queue | `/review-queue` | ❌ | ❌ | ✅ | ✅ |
| Top Customers & CSV Export | `/reports/top-customers` | ❌ | ❌ | ✅ (no margin) | ✅ (full margin) |
| Daily Meter Readings Entry | `/readings/daily` | ❌ | ❌ | ✅ | ✅ |
| Forecourt Assets (Pumps, Tanks) | `/settings` (Hardware) | ❌ | ❌ | ❌ | ✅ |
| Retail Price Setting | `/settings` (Prices) | ❌ | ❌ | ✅ | ✅ |
| Confidential Dealer Cost Update | `/settings` (Prices) | ❌ | ❌ | ❌ | ✅ |
| Loyalty Rules Configuration | `/settings` (Loyalty) | ❌ | ❌ | ❌ | ✅ |
| Sticker Batch Registration | `/settings` (Stickers) | ❌ | ❌ | ❌ | ✅ |
| Station Audit Log Trail | `/settings` (Audit) | ❌ | ❌ | ❌ | ✅ |

*Note: Pump attendants do not hold system login accounts in v1 (Decision D1).*

---

## 4. Performance & Network Payload Budgets (PRD Section 11)

All pages and assets strictly conform to cellular 3G network constraints:

- **Page Payload Size**: Every server-rendered HTML page is strictly **< 100 kb** (average ~8–25 kb).
- **Client JavaScript**: Total vanilla browser script (`public/offline.js`) is strictly **< 15 kb** (currently 14.53 kb).
- **Service Worker**: Cache and navigation fallback script (`public/sw.js`) is strictly **< 5 kb**.
- **Global Stylesheet**: CSS token and component library (`public/css/style.css`) is strictly **< 50 kb** (currently 31 kb).

---

## 5. Nigeria Data Protection Act (NDPA 2023) Compliance

In accordance with PRD Section 11 (Line 565), customer consent is explicitly captured during fleet onboarding (Decision D19), and offline caches strictly omit customer phone numbers. 

### Manual Fleet Data Export & Deletion Procedure (Station Admin)

When a fleet owner formally requests data portability or deletion under the Nigeria Data Protection Act 2023:

1. **Identity & Ownership Verification**:
   - The Station Administrator verifies that the requesting party matches the registered `ownerPhone` and national identity of the `FleetAccount`.
2. **Data Export Procedure**:
   - Navigate to `/reports/top-customers?export=csv` to export aggregated account volume.
   - Query the API database for the specific fleet record and generate an encrypted JSON export containing registered vehicles, drivers, and fill logs.
   - Provide the encrypted export directly to the verified fleet owner via authenticated SMS/secure channel within 30 days.
3. **Data Deletion / Anonymization Procedure**:
   - The Administrator updates the `FleetAccount` status to `closed`.
   - In accordance with commercial tax laws, financial purchase records are retained with driver phone numbers and owner names masked (`ANONYMIZED_NDPA_REQUEST`).
   - Associated physical numbered stickers are marked `void` in `/settings` (Stickers tab).

---

## 6. Installation, Configuration & Running

### Prerequisites
- Node.js 22.13 or later (`node --test` expands the test glob itself, and ESLint 10 needs 22.13)
- Running instance of `fuel-customer-insight-api` (default: `http://localhost:3000`)

### Environment Configuration (`.env`)
```bash
PORT=4000
NODE_ENV=development

# Core API Endpoint
API_BASE_URL=http://localhost:3000/api/v1
API_TIMEOUT_MS=10000

# Session Encryption Key (Minimum 32 characters)
SESSION_SECRET=pilot-forecourt-session-secret-key-32-chars-min

# Secure Cookies (Set true in production behind HTTPS)
COOKIE_SECURE=false

# Logging (see "Logging" below)
# LOG_LEVEL=info
LOG_HTTP=false
```

### Logging

The web server uses one logger (`src/utils/logger.js`, the same code as the API's). It writes one JSON line per entry, with a `requestId` on request-related lines (also returned as the `X-Request-Id` header). It never writes tokens, passwords or OTPs, and it keeps only the last 4 digits of phone numbers. By default `npm start` prints a single start line.

| Variable | Default | Effect |
|---|---|---|
| `LOG_LEVEL` | `info` (`warn` under `NODE_ENV=test` or `node --test`) | Lowest level written: `error`, `warn`, `info` or `debug` |
| `LOG_HTTP` | `false` | `true` logs one line per request: method, path without the query string, status and duration. No bodies. |

The browser files (`public/offline.js`, `public/sw.js`) write to the console only in debug mode: set the `localStorage` key `fcpb.debug` to `1` on the device. That also registers `sw.js` with `?debug=1`, so both files log. A failed sync of queued fills is always shown in the page, in the status line under the header.

The `public/offline.js` re-indent commit is listed in `.git-blame-ignore-revs`. Run `git config blame.ignoreRevsFile .git-blame-ignore-revs` once per clone so `git blame` skips it.

### Setup & Run
```bash
# Install dependencies
npm install

# Start development server
npm start
```
The application will be accessible at `http://localhost:4000`.

### Release Step (Automatic Cache & Service Worker Versioning)
No manual browser or service-worker cache clearing is needed after a release:
- At startup, `src/config/env.js` derives an immutable `assetVersion` from `ASSET_VERSION` (or `BUILD_VERSION`), falling back to `<package.json version>-<short git hash>` (or `<package.json version>` in deployments without `.git`).
- Every layout and view appends `?v=<assetVersion>` to static asset URLs (`/css/style.css`, `/offline.js`, `/icons.svg`).
- `GET /sw.js` is served dynamically with `Cache-Control: no-cache` and a versioned cache name (`fcpb-<assetVersion>`). On activation, the new service worker deletes all older caches (including legacy `fcpb-forecourt-v3`) and serves CSS, JS, and `/icons.svg` using stale-while-revalidate while keeping HTML navigations network-first.
- For container or tarball deployments built without `.git`, set `ASSET_VERSION` (e.g. the release tag or CI commit SHA) in the environment so every release gets a fresh cache version.

---

## 7. Verification & Automated Testing

The web application maintains zero test debt, with zero skipped tests (`.skip`) and zero `.only` assertions.

```bash
# Run all unit and integration test suites
npm test

# Lint (ESLint: syntax errors, and no console.* outside public/)
npm run lint
```

### Test Coverage Highlights
- **169 tests** across 26 test suites passing cleanly in under 1 second.
- End-to-end multi-step onboarding wizard session state machine validation.
- Forecourt numeric keypad and receipt confirmation calculation tests.
- Offline IndexedDB queueing, ETag conditional 304 handling, and 50-item batch sync limit assertions.
- Quality, accessibility, WCAG contrast, touch target (≥ 48px), and page weight (< 100 kb) budget verifications.
- Security verifications ensuring zero client token exposure and strictly zero odometer capture (PRD D23).
- Web server hardening with Helmet security headers, CSP, 100kb payload caps, and reverse proxy HTTPS trust.

---

## 8. NDPA 2023 Compliance & Forecourt Privacy

Per the Nigeria Data Protection Act (NDPA) 2023 and PRD Section 11:
- **Zero Client PII Persistence:** The offline IndexedDB cache strictly avoids storing phone numbers, driver identities, or confidential margin data.
- **Explicit Consent Step:** Onboarding Step 4 records timestamped owner consent before activating fleet accounts.
- **Data Export & Deletion:** Fleet owners can submit Subject Access Requests or deletion requests to station administration. Requests are processed via manual admin database procedures documented in the API repository.
