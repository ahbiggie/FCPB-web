# ADR-005: Loyalty Pooling Level Determined by poolLevelFor() and Snapshotted on Purchase

## Status
Accepted

## Context
Commercial fleets operating at fuel retail stations have distinct operational and incentive structures. High-mileage commercial road-transport and heavy haulage vehicles (such as interstate buses, articulated trucks, and tankers) operate under individual driver accountability or vehicle-specific cost centers where pooling across the entire company fleet would obscure vehicle-level tracking or cause disputes. In contrast, individual-owned small fleets (e.g. taxi or delivery syndicates) and general company support vehicles (e.g. staff pool cars, utility pick-ups) require shared fleet-level volume accumulation to reach milestone voucher thresholds.

## Decision
Loyalty volume accumulation and reward voucher issuance will pool either at the vehicle level or at the fleet level, strictly governed by fixed decision D2:
1. Commercial road-transport and haulage vehicles belonging to company-owned fleets pool per vehicle (`poolLevel = 'vehicle'`).
2. Vehicles in individual-owned fleets, and all other vehicles (utility cars, staff buses, etc.) in company fleets, pool at the fleet level (`poolLevel = 'fleet'`).
3. The pooling entity is computed dynamically by a single canonical pure domain function, `poolLevelFor(fleet, vehicle)`. The level is never stored manually on vehicle records.
4. Each purchase record snapshots its evaluated `poolLevel` at the time of the fill (`Purchase.poolLevel`). Any future changes to a fleet's owner type or vehicle's usage category apply strictly to new purchases and never alter historical transaction snapshots or move accumulated litres.
5. Reward vouchers and row locks bind directly to the evaluated pooling entity: a vehicle-level voucher can only be redeemed by that specific vehicle, whereas a fleet-level voucher can be redeemed by any fleet-level vehicle in that fleet account.

## Consequences
- Prevents cross-vehicle voucher confusion and fraud in commercial haulage and road-transport operations while providing small fleets achievable milestone thresholds.
- Snapshotting on purchase guarantees historical auditability and eliminates complex retroactive reconciliation when vehicle categories or fleet ownership types are updated.
- Progress calculations, voucher uniqueness constraints, and concurrency locks cleanly shard by entity (`vehicleId` or `fleetAccountId`).
