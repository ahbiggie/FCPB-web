# V15-DOCS-01: PRD v1.5 and ADR-006 to ADR-008 (both repos)

**Reviewer:** independent reviewer sub-agent (did not write the docs)
**Standard:** `production-code-review/SKILL.md` (rules 1 and 7, Van Vliet traceability and configuration management, accuracy against PRD v1.5)
**Scope:** `docs/PRD.md` (v1.5, byte-identical to the source), ADR-006, ADR-007, ADR-008 and the `BUILD_NOTES.md` deviations table. The ADRs are identical in both repos.

## Attempt 1

### Round 1: Fix first
- Major: ADR-007 scoped "every read and write", which contradicts network-wide fleets (D12, F19-AC4). ADR-008 called Lucide MIT (it is ISC). ADR-008 ignored non-GSM-7 characters in inserted names. ADR-006 did not supersede the PRD's "voucher toggle" wording.
- Minor: context wording; "unbounded" stacking cost; F18-AC2 limits and the final tie-break were missing; D26 was over-extended to logs and commit messages; T34 was cited instead of the C1 per-route rule; Admin behaviour without `?stationId=` was undefined.
- Judged: NGN in SMS (correct, needs F7-AC3 named, DECISION-CONFLICT); 403 for a foreign `stationId` (correct, needs owner sign-off).

### Round 2: Fix first
- Changes: network-wide vs station-owned split; Tabler Icons (MIT); `toGsm7()`; supersession notes; deviations table DEV-1 to DEV-4 in BUILD_NOTES.
- Major: the station-owned list included FleetContact and SmsLog without saying how their station is found, ignored F17-AC2, and left fleet purchase history undefined.
- Minor: DEV-3 is an erratum; `toGsm7` accent and extension-table rules; the DEV-1 follow-up work was untracked; there are two BUILD_NOTES files.

### Round 3: Fix first, so treated as **Block** (BUILD_PROMPT Section 5)
- Changes: item 2 says how each station is set, the F17-AC2 rule and fleet history; DEV-3 relabelled; `toGsm7` precise; DEV-1 Plan; root BUILD_NOTES declared canonical, with a tech-debt row.
- Major: the "Canonical notes file" paragraph sat between DEV-3 and DEV-4, which cut DEV-4 out of the Markdown table.
- Minor: who sees SMS logs with no station; the v1.4 `stationId` fallbacks must move.
- Outcome: **not committed.** Recorded as BLOCKED in BUILD_NOTES ("Review history of the docs commit").

## Attempt 2 (fresh review cycle, new reviewer)

Changes before attempt 2: the paragraph moved below the table; the ADR-007 item 2 clause for SMS logs with no station and for the fallbacks.

### Round 1: Fix first
- Major: the old `Campaign` rows cannot all map to `LoyaltyCampaign` types. ADR-008 banned emoji in fixtures while requiring an emoji test input. This record ended on a dangling "see below".
- Minor: F15-AC2 missing from the superseded wording; F19-AC3 narrowed without saying so; the station-owned list was incomplete (baseline, prospect activities, audit log); `voucher.stationId` does not exist; Volume Watch ownership was ambiguous; BUILD_NOTES wording on the frozen v1.4 history; the BLOCKED note format; the third tie-break was not marked as an addition.
- Questions: how Admin writes fit F4-AC6 and F2-AC4; bundling the BLOCKED note.

### Changes between rounds
- ADR-007 item 3: only `discount_percent` migrates, and the others stay in the read-only old table (DEV-5). Item 2: the full station-owned list, the audit log, the missing `voucher.stationId`, Volume Watch by `homeStationId`. Item 6: the F19-AC3 reading (DEV-6) and Admin writes using the header-switcher station, never the body.
- ADR-008 item 1: emoji test inputs use code-point escapes; the fixture rule is labelled a build rule beyond D26.
- ADR-006: F15-AC2 added; the third tie-break marked as an addition.
- BUILD_NOTES: DEV-4 extended, DEV-5 and DEV-6 added, the BLOCKED line in the prescribed format, the bundling exception stated, "holds the rest of the v1.4 history".

### Round 2
**Merge.** No Critical or Major findings. All attempt 2 round 1 findings were resolved; both questions are answered in the docs.
- Minor (deferred to phase C2, where the migration is written): say which `createdBy` the migrated campaigns get, and that ended rows from the migration bypass the F18-AC2 checks (a v1.4 percent may exceed 20). Listed in Tech debt.

**Final: Merge on attempt 2, round 2** (attempt 1 blocked after 3 rounds).
