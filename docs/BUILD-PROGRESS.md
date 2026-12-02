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
| T4 | done (merged 81b46ba) | e979447 | integration verify green (grade 24/24); review approved, 3 important spec gaps + minors to batch |
| T5 | running (pipelined on e979447) | | |
| T6 | todo | | |
| T7 | todo | | |
| T8 | todo | | |
| T9 | todo | | |
| floor-9 batch | todo | | |

## Agents

Spawned: 10 (probe; T1 to T4 impl and review; T5 impl). Resumed: 0.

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
