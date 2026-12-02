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
| T5 | in review | 60b1602 | full verify green (implementer), 36/36 mutants named |
| T6 | running (pipelined on 60b1602) | | |
| T7 | todo | | |
| T8 | todo | | |
| T9 | todo | | |
| floor-9 batch | todo | | |

## Agents

Spawned: 12 (probe; T1 to T5 impl and review; T6 impl). Resumed: 2 (T4 review, T5 impl, after stalls).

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
