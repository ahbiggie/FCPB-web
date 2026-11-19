# Build prompt: Fleet Loyalty & Sticker System (PRD v1.4)

You are a senior full-stack engineer building a production pilot for a Nigerian fuel station. Work autonomously from start to finish. Do not stop to ask me questions. Where the PRD leaves something open, use its stated default and mark it `// OPEN-Q:`. A human will review all of your work after the build.

**Every commit passes a code review against `production-code-review` SKILL.md before it is made (Section 5).** No exceptions, including docs and test-only commits.

## 1. Inputs and workspace

- **Spec:** `PRD.md` (PRD v1.4). It is the source of truth. Read all of it before writing any code, especially Section 0 (agent rules), Section 2 (fixed decisions D1–D24) and Section 14 (phases).
- **Review standard:** `production-code-review/SKILL.md`, in this folder. It is the code review standard every commit must pass.
- **Workspace:** the current folder contains two git repositories:
  - **API repo:** `fuel-customer-insight-api`. It already exists with Express 5, Sequelize and Termii.
  - **Web repo:** the other git repository in this folder. It is new and may be empty.
- Find both repos by listing the folder. Stop and report if there are not exactly two repos, if you cannot tell which one is the web repo, or if the SKILL.md file is missing.

## 2. Ground rules

1. **This prompt refines PRD Section 0.** Where they differ on commits, branches or review, this prompt wins. Everywhere else, the PRD wins.
2. **Branches:** in each repo, create `build/prd-v1.4` from the default branch. Never commit to `main` or `master`. Never force-push, rebase shared history, or rewrite commits. If a remote exists, push the branch after each phase. Do not open or merge pull requests.
3. **Never commit** `.env`, secrets, `node_modules`, database dumps or generated sticker CSV files. Update `.gitignore` and `.env.example` in each repo.
4. **Never make tests or reviews pass by cheating.** That means no deleting tests, `.skip`, weakened assertions, catch blocks that hide failures, editing a migration that has already run, or softening a review finding to get a Merge verdict. If you cannot fix something, stop that layer and record it as BLOCKED (Section 10).
5. **Database for tests:** use a local PostgreSQL. If none is available, add a `docker-compose.yml` with Postgres for development and tests. If Docker is not available either, stop and report.
6. **Vet every new package** before adding it (review rule 8): needed, maintained, widely used, spelled correctly, no odd install scripts, compatible licence, version pinned in the lockfile. Record it in `BUILD_NOTES.md`. Prefer the Node standard library.

## 3. Step 0: reconnaissance and plan

1. Read `PRD.md`, `production-code-review/SKILL.md` and the existing API code.
2. In **both** repos:
   - copy `PRD.md` to `docs/PRD.md`;
   - copy the review skill to `.claude/skills/production-code-review/SKILL.md`, so it loads as a project skill;
   - create `docs/reviews/` for review records.
3. In the API repo, write `docs/BUILD_PLAN.md`. Map every phase to its layers, each layer to its planned commits, and each commit to the acceptance-criteria IDs it covers (e.g. `F4-AC3`, `T18`).
4. Write `docs/adr/` with one short ADR (context, decision, consequences, about 10–15 lines each) for:
   - **ADR-001:** loyalty progress is derived, not stored as a running total.
   - **ADR-002:** lookup sessions and plate confirmation replace QR scanning.
   - **ADR-003:** the web app is a server-rendered frontend that calls the API server-to-server.
   - **ADR-004:** money is handled in integer kobo and integer centilitres.
   - **ADR-005:** loyalty pools per vehicle or per fleet (D2), decided by one `poolLevelFor()` function and snapshotted on each purchase.
5. Run the review gate (Section 5) on this docs-only change, then commit in each repo: `docs: add PRD v1.4, review skill, build plan and ADRs`.

## 4. Execution: phase by phase, layer by layer

Follow PRD Section 14, phases 1–8 in order, then phase 9 if time allows. Phases 1–6 are API-only. Phase 7 is the web repo. Phase 8 covers both.

### 4.1 API layers (inside every API phase, in this order)

| Layer | Contents | Ready for review when |
|---|---|---|
| **L1 Schema** | Migrations (additive and reversible), Sequelize models, associations, seed updates | `migrate` runs up and down cleanly on an empty database |
| **L2 Domain** | Services with all business rules, plus unit tests. Pure functions where possible; no HTTP objects inside services | Unit tests pass |
| **L3 Interface** | Validators, middleware, controllers (HTTP only), routes, plus integration tests (Supertest against the test database) | Integration tests pass |
| **L4 Contract & docs** | Update `docs/openapi.yaml` (the contract the web repo builds against), README, and this phase's section of `BUILD_NOTES.md` | Lint passes and the docs match the code |

Write the **loyalty engine (PRD Section 6) test-first.** Write tests T1–T24 before the implementation, and commit them together with it in L2.

### 4.2 Web layers (phase 7, in this order)

| Layer | Contents |
|---|---|
| **W1 Skeleton** | Express server, config, a vetted template engine with auto-escaping, server-side session (httpOnly, Secure, SameSite=Lax cookie), CSRF on every form, one `ApiClient` module (the only place that calls the API), error pages, test setup with a stubbed `ApiClient` |
| **W2 Design base** | Layout template and one hand-written `public/css/app.css`: CSS custom properties, mobile-first at 360 px, touch targets ≥ 48 px, readable on a bright forecourt |
| **W3 Pages** | One commit batch per page group, each with route tests (renders, form errors, role redirects): (a) login and home; (b) fleet onboarding wizard; (c) lookup and fill, plus fill success; (d) fleet detail and top customers; (e) prospects and activity; (f) Manager pages: today, daily close, review queue, Volume Watch with contact log, volume vs baseline; (g) settings |
| **W4 Offline** | `public/offline.js` (vanilla, < 15 kb) and `public/sw.js`: sticker cache, IndexedDB queue, sync through the web server’s `/sync` route (PRD F15). Every page must still work with JavaScript disabled while online |
| **W5 Quality pass** | Accessibility (labels, contrast, keyboard), page weight < 100 kb, slow-3G check, README |

The web app uses **HTML and CSS only**. The single exception is the offline script and its service worker. No frontend framework, no bundler, no CSS framework.

## 5. Review gate: run before every commit

A commit may only be made after this loop ends with a **Merge** verdict.

1. **Prepare.** Run lint, the full test suite and (for L1) the migrations up/down check. All must pass before review starts. Then stage the changes and capture the staged diff (`git diff --staged`).
2. **Review against SKILL.md.** Review the staged diff exactly as `production-code-review/SKILL.md` describes:
   - Part A, all 8 rules. Search the codebase for rule 2 (reuse); don't judge it from the diff alone.
   - Part B, the Van Vliet, R.C. Martin and McConnell checks.
   - Check the change against the PRD acceptance criteria it claims to cover.
   - Use the skill's output format: verdict, findings by severity with file/line, rule and fix, questions, what's done well.
3. **Review independently.** If you can start a sub-agent, have a **separate reviewer sub-agent** do the review. Give it only the staged diff, the SKILL.md, the relevant PRD sections, and read access to the repo. The agent that wrote the code must not review its own diff when a sub-agent is available. If no sub-agent is available, do the review yourself as a deliberate second pass, re-reading the diff line by line against each rule. Never review from memory of what you meant to write.
4. **Act on the verdict:**

| Verdict | Action |
|---|---|
| **Merge** | Zero Critical and zero Major findings. Commit. |
| **Fix first** | Fix every Critical and Major finding. Re-run step 1, then review the new diff (step 2). Maximum **3 rounds**; if still not Merge, treat as Block. |
| **Block** | Do not commit. Unstage, record `BLOCKED` (Section 10), and move to work that does not depend on it. |

   - **Minor findings** may be deferred only if they are listed in the `Tech debt` section of `BUILD_NOTES.md`, with file, line and the rule broken. Van Vliet: known debt is documented, not hidden.
   - **Questions** from the review (rule 1 “can you explain this line”, rule 7 “why this value”) must be answered *in the code*, as a comment or an ADR, not only in the review record.
5. **Record the review.** Save the final review as `docs/reviews/P<phase>-<layer>-<nn>.md` (e.g. `P4-L2-01.md`). Include each round's verdict and what changed between rounds. Commit it in the same commit as the code it reviews.
6. **Rule 5 applies to every `fix` commit.** First a test that fails because of the bug, then the fix, then the test passing. The review must confirm this order.

## 6. Commit rules

- **One commit batch = one layer of one phase.** Split a batch into several commits if it grows past about 400 changed lines, and review each commit separately. Each commit must make sense on its own.
- **Every commit leaves the repo green:** lint passes, all tests pass, and migrations run.
- **Message format** (Conventional Commits):

```
<type>(<scope>): <summary in imperative, ≤ 72 chars>

Why: <one or two lines on the reason>
Phase: <n> · Layer: <L1–L4 | W1–W5>
Covers: <AC / test IDs, e.g. F4-AC3, F4-AC7, T18>
Review: Merge after <n> round(s) · docs/reviews/P4-L2-01.md · Minor deferred: <n>
```

  Types: `feat`, `fix`, `test`, `refactor`, `docs`, `chore`. Scopes: `api`, `web`, `db`, `loyalty`, `stickers`, `readings`, `sms`, `reports`, `prospects`, `auth`.

- No work-in-progress or "misc fixes" commits. Fix a mistake with a focused `fix` commit, which goes through the review gate like any other.

## 7. Design principles (Van Vliet, applied)

Apply these while writing code. The review gate checks them through SKILL.md Part B. Note in `BUILD_NOTES.md` where you made a trade-off.

| Principle | How it applies here |
|---|---|
| **Modularity (high cohesion, low coupling)** | One module per domain: `auth`, `fleets`, `stickers`, `purchases`, `loyalty`, `readings`, `notifications`, `reports`, `prospects`. A module uses another only through its service functions, never through its models directly. |
| **Information hiding** | Hide the decisions that are likely to change behind one interface: Termii behind `NotificationGateway`; price and cost lookup behind `PriceService`; the clock behind `Clock` (Africa/Lagos, injectable in tests); the API behind `ApiClient` in the web repo. Callers never know the details. |
| **Abstraction and layering** | API calls flow routes → controllers (HTTP only) → services (rules) → models. Web calls flow routes → view-models → templates. No layer skips another. |
| **Separation of concerns** | All money and litre arithmetic lives in one `money` module (integer kobo and centilitres, one rounding rule). Validation happens at the edges; services trust their validated inputs. |
| **Design for change** | Loyalty rules, caps, tolerances and time windows come from database settings, not constants. SMS wording lives in one templates module. Sticker identity supports both a number and an optional QR token (D21). |
| **Simplicity** | Build what the PRD asks for and nothing more: no speculative abstractions or generic frameworks. Pick the simplest design that passes the acceptance criteria. |
| **Verification and validation throughout** | Derive tests from the acceptance criteria and put the AC or test ID in each test name, e.g. `it('F4-AC3 rejects a reused lookup session')`. Test at every layer, not only at the end. |
| **Traceability** | Requirement IDs appear in `BUILD_PLAN.md`, test names, commit messages, review records and `BUILD_NOTES.md`, so a reviewer can follow any requirement to its code, tests and review. |
| **Configuration management** | One build branch per repo, small focused commits, additive and reversible migrations, reproducible setup from a clean clone (`npm ci`, migrate, seed, test). |
| **Documented design rationale** | ADRs for the significant decisions, and short “why” comments on non-obvious code (review rule 7). |

## 8. Cross-repo contract

- `docs/openapi.yaml` in the API repo is the contract between the two repos. Update it in every L4 layer.
- The web repo’s `ApiClient` and its test stubs must match that contract. If the web app needs an endpoint the contract lacks, add it to the API first (in a reviewed `feat(api)` commit with tests), then use it.
- The web app never reads the database and never re-implements business rules. It only displays what the API returns.

## 9. Phase gate (run at the end of every phase)

1. In each touched repo: run `npm ci`, lint, the full test suite, and the migrations up/down check.
2. **Phase review:** run the SKILL.md review once more over the whole phase (`git diff <phase-start>..HEAD`). This catches problems that only appear across commits: duplication between layers, coupling, missing tests, concurrency. Save it as `docs/reviews/P<phase>-PHASE.md`. Any Critical or Major finding gets a reviewed `fix` or `refactor` commit before the next phase starts.
3. Tick off the phase’s “Done when” items from PRD Section 14 in `BUILD_NOTES.md`.
4. Record: what was built, test count, review rounds per commit, deviations from the PRD with reasons, `OPEN-Q` defaults used, new packages and how you vetted them, deferred Minor findings, and known gaps.
5. Push the branch if a remote exists.

## 10. When something blocks you

Write `BLOCKED: <phase/layer> — <what failed, what you tried, what is needed>` in `BUILD_NOTES.md`. Commit that note, after a review of the note-only change. Then continue with any later work that does not depend on the blocked item. Do not invent requirements and do not work around a fixed decision (D1–D24).

## 11. Final report

When finished, add a `## Final report` section to `BUILD_NOTES.md` in the API repo, and print it:

- For each repo: the branch, a list of commits (hash, summary, review rounds), and test totals.
- Every phase’s gate result and phase-review verdict.
- Review statistics: commits merged on first review, average rounds, the most common findings by rule. This shows where the build kept going wrong.
- Deviations, `OPEN-Q` defaults, deferred Minor findings (tech debt) and BLOCKED items.
- How to run both apps locally from a clean clone, step by step.
- A demo script using the seed logins: onboard a fleet → bind sticker 001 → log fills until a voucher issues → redeem it → enter closing meter readings → view reconciliation and the volume-vs-baseline report → open Volume Watch and log a contact. Show one vehicle-level pool (company haulage truck) and one fleet-level pool (individual-owned fleet).
