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
| T2 | running (pipelined on b4cf9bd) | | |
| T3 | todo | | |
| T4 | todo | | |
| T5 | todo | | |
| T6 | todo | | |
| T7 | todo | | |
| T8 | todo | | |
| T9 | todo | | |
| floor-9 batch | todo | | |

## Agents

Spawned: 4 (probe, T1 impl, T1 review, T2 impl). Resumed: 0.

## Rulings (Claude)

- The draft PR targets `plan/grading`, so its diff is the build alone;
  why: PR 18 is open and merges first; cost if wrong: one base retarget
  after PR 18 merges.
- T1 mutant "a fence joins a finding across a heading": its pattern
  `after = -1;` also matches the declaration; applied to the heading-branch
  line; why: the only reading where the mutant means what its name says;
  cost if wrong: one mutant measured on the wrong line.
