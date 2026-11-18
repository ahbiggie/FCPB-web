# ADR-001: Loyalty Progress is Derived, Not Stored

## Status
Accepted

## Context
In v1, customer rewards and volume were tracked via stored running counters (`Customer.totalSpend`). In commercial fleet operations, purchases can be voided (F11), offline fills may sync late or undergo supervisor review, and the loyalty reward window rolls continuously over a 12-month period (D7). Storing mutable running totals introduces counter drift, concurrency anomalies, and difficult rollback logic during voids.

## Decision
Loyalty progress will be derived on demand rather than stored as a running accumulator. Progress is computed by querying valid, non-pending, non-voided purchases within the rolling 12-month window (`SUM(paidLitres) - threshold * vouchersInWindow`) under a row lock on `FleetAccount`.

## Consequences
- Eliminates accumulator drift and synchronization bugs during purchase voids or retroactive adjustments.
- Query overhead is negligible at pilot scale and optimized via composite index `(fleetAccountId, product, purchasedAt)`.
- Progress calculation is deterministic, transparent, and verifiable against raw purchase history.
