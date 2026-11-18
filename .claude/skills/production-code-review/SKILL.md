---
name: production-code-review
description: Shaibu's code review standard. Use for every code review, PR review, diff check or "is this ready to merge" request, in any language or stack.
---

# Production Code Review

Review code against the 8 AI-era rules first, then the Engineering Bible (Van Vliet, R.C. Martin, McConnell). Be direct. Report real gaps; don't soften or pad. Skip checks that don't apply.

## Part A: The 8 rules (non-negotiable)

1. **No verification debt.** Every line must be explainable. Flag any line, regex, query or AI-generated block whose behaviour isn't obvious or that the author likely can't explain. Unexplained code = do not merge.
2. **Reuse before writing.** Check whether this logic, helper, type or query already exists in the codebase (search names and core logic). Flag duplicates and point to the existing implementation.
3. **No error masking.** Flag empty catches, catch-and-log-only, swallowed promises, `|| {}` / `?? []` hiding bad states, and retries with no limit. Errors must either recover to a real, documented default or fail loudly.
4. **Every input is an attack.** Trace each input: where it comes from, where it ends up, what happens with deliberately wrong data. Includes data from your own internal services, DB, queues and third-party APIs. Require validation at boundaries, parameterized queries (no string-built SQL), output encoding, authz checks, no secrets/PII in logs or errors.
5. **Reproduce before fixing.** For bug fixes, require a failing test that triggers the bug, then the fix, then the test going red to green. No test = fix is unverified.
6. **Contain the blast radius.** Assume the change will break something. Check: is it behind a feature flag, can it roll out gradually, can it be rolled back, are migrations reversible, does failure stay local? AI tools must not have direct prod access.
7. **Write down the why.** Magic numbers, timeouts, retries, workarounds, deprecated packages and unusual choices need a comment or ADR explaining why (e.g. why 45s, why this old package).
8. **Vet every new package.** For any new dependency: is it needed (rule 2), maintained, widely used, correctly spelled (typosquatting), free of install scripts doing odd things, and with a compatible licence? Is the version pinned / lockfile updated?

## Part B: Engineering Bible checks

**Van Vliet (quality and lifecycle)**
- Change traces to a requirement or ticket; acceptance criteria are met.
- Non-functional requirements (performance, security, reliability) are respected and testable.
- Verification happens now: tests exist at the right level (unit, integration) for what changed.
- Configuration management: small, focused commit/PR with a clear message; no unrelated changes bundled.
- Maintainability: a new team member could understand and use this without asking.
- Concurrency and shared state are safe (no race conditions).
- Known technical debt is ticketed and documented, not hidden.

**R.C. Martin (design)**
- SOLID: one reason to change (SRP); extend without editing stable code (OCP); subtypes honour contracts (LSP); small focused interfaces (ISP); depend on abstractions, not concrete details (DIP).
- Design smells: rigidity, fragility, immobility, viscosity, needless complexity, needless repetition, opacity.
- Presentation, business logic and data access aren't mixed.
- Clean tests: fast, independent, repeatable, readable.

**McConnell (construction)**
- Names say what things are/do; no vague names (`data`, `temp`, `handle2`).
- Routines are short, do one thing, have few parameters, no hidden side effects.
- Variables: narrow scope, single purpose, initialised close to use.
- Defensive programming: assertions for impossible states; validate at boundaries, trust inside.
- Error handling is consistent across the codebase (one strategy, not mixed).
- Complexity: shallow nesting, no N+1 queries, no unbounded loops on user-sized input.
- Comments explain intent, not restate code.

## Output format

1. **Verdict** (one line): Merge / Fix first / Block.
2. **Findings**, grouped by severity: Critical (security, data loss, prod risk) → Major (correctness, design) → Minor (naming, style). For each: file/line, what's wrong, which rule (e.g. "Rule 3" or "Martin: SRP"), and the concrete fix.
3. **Questions** the author must answer before merge (rule 1 and rule 7 gaps).
4. **What's done well** (max 2 lines, only if true).

Keep it concise. No generic advice that isn't tied to a line of the code under review.
