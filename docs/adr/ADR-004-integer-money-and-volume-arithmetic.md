# ADR-004: Money and Volume Handled in Integer Kobo and Centilitres

## Status
Accepted

## Context
Standard IEEE-754 floating-point numbers in JavaScript cause precision leakage, cumulative rounding drift (e.g. `0.1 + 0.2 !== 0.3`), and non-deterministic discrepancies across gross amounts, unit prices, discounts, and daily pump reconciliation. Fuel reconciliation and accounting require audit-level precision.

## Decision
All financial calculations inside the application core are executed strictly in integer kobo (1 NGN = 100 kobo), and fuel volumes are handled in integer centilitres (1 Litre = 100 centilitres). Conversions from external inputs occur at the system boundaries. Half-up rounding occurs exactly once at final formatting or database persistence as `DECIMAL(14,2)` and `DECIMAL(10,2)`.

## Consequences
- Guaranteed zero rounding drift across purchases, discounts, ledger entries, and daily pump/tank balance calculations.
- Pure arithmetic operations are fast and do not require heavy external arbitrary-precision dependencies.
- Clear separation of concerns: input validation and decimal parsing at the boundary, pure integer arithmetic in domain services.
