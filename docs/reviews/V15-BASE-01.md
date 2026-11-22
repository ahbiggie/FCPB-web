# V15-BASE-01: baseline fix before PRD v1.5 (web)

**Reviewer:** independent reviewer sub-agent (did not write the code)
**Standard:** `production-code-review/SKILL.md`
**Scope:** `fix(web)`: session cookie size, background-fetch auth handling, `npm test` glob

## Round 1: Fix first
- Major 1 (Rule 2, McConnell: one strategy): `wantsHtml()` was used only in `requireAuth`. `requireRole`, CSRF and the 404 and error handlers still used `req.accepts('html')`, which is true for `*/*`.
- Major 2 (Rule 4, NFR): the trimmed session card was still unbounded in drivers, so the cookie could silently overflow again.
- Minor: `text/html` regex edge cases undocumented; a magic 3500 in the test; `toSessionStationData` signature; the receipt fields not named; no `engines` field for the Node 21+ glob.
- Questions: the maximum drivers per vehicle; behaviour when a sync fetch gets a 401.

## Changes between rounds
- `wantsHtml` moved to `src/utils/requestType.js` and used at all six sites. Test: an attendant's `*/*` fetch gets a 403 JSON response (red, then green).
- `src/utils/sessionBudget.js`: `assertSessionFitsCookie` runs on a copy of the session before it is assigned. Tests: a 10-driver card fits; a 200-driver card fails visibly and the session survives (red with a header overflow, then green).
- Docblocks, comment, `engines`. Questions answered in code and in BUILD_NOTES.

## Round 2: Merge
- Critical: none. Major: none.
- Minor 1: dead re-export of `wantsHtml` in auth.js. **Fixed.**
- Minor 2: the oversized-session error is shown to the user but not logged. **Deferred to phase C0** (the web logger is added there). Listed in Tech debt.
- Minor 3: why 500 rather than 422. **Fixed** (comment).
- Minor 4: the `json()` test helper was duplicated. **Fixed** (file scope).
- Minor 5: a literal 3800 in the test. **Fixed** (imports `SESSION_COOKIE_BUDGET_BYTES`).

Full suite after the Minor fixes: 175/175 pass.
