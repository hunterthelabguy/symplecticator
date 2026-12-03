# Build progress: grading plan (overnight)

Integration branch `build/grading`, cut from `plan/grading` at e7fcbdc
(main 5399806 contained). Options taken at preflight: pipelining (a), the
floor-9 batch (b), and plan test gaps to the batch (c).

Preflight: base verify green (all nine suites, audit suite green, self-audit
no FAIL line). Subagent premise: a subagent spawned from an ordinary session
quoted the charter's first line, so T8 step 3 stands as written.

## Tasks

| Task | State | Commit | Verify |
|---|---|---|---|
| T1 | done (merged 28e28e3) | b4cf9bd | integration verify green; review approved, 3 important + 5 minor plan-test gaps to batch |
| T2 | done (merged ee6a293) | 0ac6fe9 | integration verify green (grade 17/17); review approved, 5 minor plan-test gaps to batch |
| T3 | done (merged 61dd9ac) | e55f209 | integration verify green (grade 19/19); review approved, recall figures re-measured true, 6 minor gaps to batch |
| T4 | done (merged 81b46ba) | e979447 | verify rerun green at c7a8e9d (grade 24/24) after a void first run (grade 24/24); review approved, 3 important spec gaps + minors to batch |
| T5 | done (merged 2c68983, replayed as 185f74c) | 60b1602 | verify green at 7902550 (grade 35/35); 2 important plan-test gaps to batch |
| T6 | done (merged 3dfcedb, replayed as 757bd62) | 3a4ed5e | verify green at 9434abc (grade 37/37); review approved (thin: no own mutants) |
| T7 | done (merged 803e8c7, replayed) | e6126cf | integration verify green (costs 40, grade 39); review approved, 2 minors to batch |
| T8 | done (merged 966b218, replayed) | d3df4c7 | verify green at 966b218; step 9 --repo defect + test gap to batch |
| T9 | done (merged e9637f1, replayed) | 3497ad1 | review approved |
| floor-9 batch | done (merged 632f6e0) | 62ebac2, f04a318 | verify green at 632f6e0 (grade 52/52); review needs fixes, one fix round with a kept generator test, re-check approved; 4 items left for the owner |

## Finish

Simplify pass 1 clean at b21f95d; loop ends. Report: docs/BUILD-REPORT-2026-12-02.md. Clearing review: not cleared at 020befb (plan labels in progress-commit subjects; force-push is the owner's call). Run ended; PR uncleared.

## Agents

Spawned: 23 (probe; T1 to T9 impl and review; batch impl and review; simplify pass 1; clearing review). Resumed: 4 (T4 review, T5 impl, after stalls; batch impl and review, fix round).

## Rulings (Claude)

- The draft PR targets `plan/grading`, so its diff is the build alone;
  why: PR 18 is open and merges first; cost if wrong: one base retarget
  after PR 18 merges.
- T1 mutant "a fence joins a finding across a heading": its pattern
  `after = -1;` also matches the declaration; applied to the heading-branch
  line; why: the only reading where the mutant means what its name says;
  cost if wrong: one mutant measured on the wrong line.
- T2 red step printed one extra error line the plan does not quote
  (`grade: unknown option --checkout`), with the same five tests failing;
  why: a rendering of the same failure, not a different test or value;
  cost if wrong: none, the green step and mutants pin the behaviour.
- The handoff check is new parsing code with no base parser, so the
  old-against-new comparison over generated inputs does not apply; the
  task reviewer instead runs a header-line generator against true blocks;
  why: there is no old behaviour to compare; cost if wrong: a class of
  true blocks called false escapes to the clearing review.

## Findings for the /build skill
- Shared scratch folder: subagents wrote into the controller's scratchpad;
  T5's implementer replaced the controller's `verify.sh`, so the post-merge
  verify at 81b46ba died at line 11 and proved nothing. The T2 (ee6a293) and
  T3 (61dd9ac) runs read to the end, each printing `VERIFY-GREEN <sha>`; T1's
  first run stopped at a grep and its remaining checks were run by hand.
  The controller now verifies from a private `ctl/` folder. Fix for the
  skill: give each agent its own scratch folder in its brief.
- T5 landed by replay (185f74c: 60b1602's tree, author and date, parent
  e979447) with two body sentences corrected from the reviewer's lines;
  why: the body was wider than the code (draft names, the --days default);
  cost if wrong: none to the tree. T6, built on 60b1602, lands the same way
  onto 185f74c.
- T5 review said "Needs fixes" for two plan-test gaps; under option (c)
  they wait for the floor-9 batch rather than a fix round.
- The batch takes three spec-gap code fixes (handoff sentence ends, State
  per line, one contradiction per unreadable Repo: line), the step 9
  `--repo` fix and the branch prefix match, test first; the batch
  implementer writes its own generator for the old-vs-new comparison and
  the batch reviewer brings the T4 reviewer's, so two generators written
  apart; why: each fix meets a spec sentence the plan's code missed;
  cost if wrong: a reverted batch commit.
- Items that widen the handoff check beyond the forms the spec lists
  (contractions, other waiting phrases, a branch merged into another,
  `name@sha`) are left for the owner.
