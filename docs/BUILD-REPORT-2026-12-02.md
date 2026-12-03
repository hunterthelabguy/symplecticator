# Build report: grading plan, overnight, 2026-12-02

Plan `docs/grading-plan.md`, integration branch `build/grading` cut from
`plan/grading` at e7fcbdc, draft PR 23, first against `plan/grading`,
retargeted to `main`. Options
taken at preflight: pipelining, the floor-9 batch, and plan test gaps to
the batch. Nothing was parked. Nothing was merged to a base branch and
nothing was force-pushed.

## Tasks landed

| Task | Task commit | Landed as | Verify after merge |
|---|---|---|---|
| T1 | b4cf9bd | merge 28e28e3 | green |
| T2 | 0ac6fe9 | merge ee6a293 | green (grade 17/17) |
| T3 | e55f209 | merge 61dd9ac | green (grade 19/19) |
| T4 | e979447 | merge 81b46ba | green at c7a8e9d (grade 24/24), after a void first run |
| T5 | 60b1602 | replay 185f74c, merge 2c68983 | green at 7902550 (grade 35/35) |
| T6 | 3a4ed5e | replay 757bd62, merge 3dfcedb | green at 9434abc (grade 37/37) |
| T7 | e6126cf | replay, merge 803e8c7 | green (costs 40, grade 39) |
| T8 | d3df4c7 | replay, merge 966b218 | green |
| T9 | 3497ad1 | replay a75b40b, merge e9637f1 | green (grade 40, costs 40) |
| floor-9 batch | 62ebac2, f04a318 | merge 632f6e0 | green (grade 52/52) |

Reviews: T1, T2, T3, T4, T6, T7 and T9 approved; T5 and T8 needs fixes,
routed to the batch under the plan-test-gap option. The batch review
said needs fixes (a branch name before "!" or "?" not read; the line-wrap
rule unpinned; six minor survivors); one fix round, which first added a
kept seeded generator test for the handoff parser's sentence and branch
tokenizing, then fixed; the re-check approved with 17 of 17 mutants
killed.

## Final verify

At 632f6e0 (the batch merge; later commits touch only `docs/`):
ground-truth, build-stop-gate, ledger, commit-scan, perturb-guard,
perturb-hook, guard-oracle, costs (40 pass) and grade (52 pass) suites
green, audit suite green, `node audit/self-audit.mjs` with no FAIL line.
The script printed `VERIFY-GREEN 632f6e0`.

## Rulings (Claude)

Listed in `docs/BUILD-PROGRESS.md`. Beyond those:
- The batch implementer dropped "," and ";" from the handoff branch
  terminator class as dead (State splits clauses at them first); why: the
  reviewer measured 0 differing verdicts over 6000 generated blocks and
  3,257,436 short strings; cost if wrong: none found.
- The first batch commit's body keeps pasted lines over 72 columns (up to
  105); why: the commit form limits the subject, and a rewrap means a
  rebuilt branch; cost if wrong: a cosmetic body.

## Left for the owner

- Handoff check widenings the spec does not list: contractions, waiting
  phrases beyond the listed forms, a branch merged into another read as
  the subject, `name@sha` with no spaces.
- A wrapped State line that starts with a branch name reads as a new
  item (the spec has no line rule).
- The colon form (`- feat-c: pushed`) is never checked, before and after
  this build.
- A `Repo:` line naming no branch is now no contradiction (it was one).
- perturbRow matches a branch with no left boundary: `my-showcase/s`
  counts for `showcase/s`.
- T9's docs note, as its review left it.

## Unverified

- The plan's "After merge" steps (install, minting private fixtures, the
  first term run) are the owner's and were not run.
- CI on Linux and macOS for the final head: read from PR 23's checks,
  not run here.

## Clearing review

Not cleared at 020befb. Major: 17 of the controller's progress-commit
subjects (`Build: Tn ...`) carry plan task labels, which the skill bars
from the code repo's history; rewording them needs a branch rewrite and
a force-push, which this run never does, so it is the owner's call. Two
minors (this report's CLAUDE.md sentence; the PR body's perturbRow
sentence) fixed after it. The review was a low-effort pass: correctness
against the plan was spot-checked, not read in full. The PR stays
uncleared.

## Findings for the /build skill

- The controller's own progress commits used task labels in subjects;
  the skill bars them in merge and implementer subjects, and should say
  the same for progress commits.

- Shared scratch folder: subagents wrote into the controller's
  scratchpad; one replaced the controller's verify script and voided a
  post-merge verify. Fix: each agent gets its own scratch folder in its
  brief, and the controller verifies from a private folder.
- Two agents stalled on the stream watchdog and were resumed; resuming
  worked both times.

## Proposed edits after merge

- This build added `node --test scripts/grade.test.mjs` to the repo's
  CLAUDE.md verify list and its CI sentence; no further edits proposed.

## Retro line

Simplify: 1 pass, clean (slop list S1 to S6; the plan has no non-goals
section). Findings proposed 1 / accepted 0 / rejected 1 (`localDate`'s
unused default parameter: removing it only moves `new Date()`).
