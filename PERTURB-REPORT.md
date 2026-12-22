# Perturb report: the checks that answer "clean" without looking (2026-12-21)

Branch `showcase/2026-12-21-second-audit`, cut from main at 7511f40. A
showcase to mine, not to merge.

## 1. The goal

Find what the Symplecticator gets wrong that the November 25 self-audit
could not see, fix what the evidence supports, and keep the checks that
found it.

### The finding in one sentence

The config's own rule is "Unreadable is UNKNOWN, never a pass"
(`verification-before-completion`), and seven of its own checks broke it:
with an input missing, malformed or denied, they printed the clean answer.

### What was wrong, worst first

Each was reproduced by a run before it was changed.

1. **A review that says NOT CLEARED read as cleared.** Ground truth took any
   line of the form `Review: <anything> at <head sha>` as a clearance, so
   `Review: NOT CLEARED, 2 majors, at <sha>` printed `cleared at head`, the
   words a merge waits for. So did the template's own unfilled
   `Review: <reviewer> at <sha>`. The one thing in the way was a rule in
   prose. No pull request in this repository was misread by it: I read the
   Review lines of all 24.
2. **Following `/grade` turned a leaked run into a clean one.** Step 8 scores
   a run again without repeating its leak count. The script then stored 0
   leaks and no tokens: a run flagged with 2 leaks went from "left out of
   the means" to recall 1.00.
3. **Recall was 1.00 because nobody records escapes.** The cost log holds no
   escape record at all, so the Recall column showed 1.00 for four review
   steps. The same log shows 7 of the 14 majors that clearing reviews found
   came after a pull request's first clearing round.
4. **Work in a git stash was invisible.** Ground truth ended "complete" with
   half a day's work only in a stash.
5. **A misread ledger heading lost its ruling and gave its number away.**
   `### L3 (<date>): ...`, `## L4, <date>`, `## L5` and
   `**L6 (<date>)...**` were not read as entries, `check` passed, `next`
   handed out L3 again, and `move` carried L3's text into the settled file
   inside L2. Two rulings that each supersede the other also passed.
6. **The grader's other checks passed on nothing.** `leaks` with no list of
   later commits, no examples folder or an empty transcript said
   `leaks: 0`; an empty report scored as a review that found nothing;
   `handoff` accepted a ground truth that was cut short or had a failed
   probe; `--since 2026-9-1` silently showed no rows.
7. **The mistake log misses what it is for.** Run on this session, it showed
   0 admissions after I had made two in chat. Two causes: its pattern lacked
   the words, and the messages are not in the transcript file at all. It
   also left out every answer given on a question card: 347 answered cards in
   the 150 recent transcripts I swept.

### What the cost log says about the pipeline

Totals from the maintainer's log on 2026-12-21, by the owner's leave: 153
live runs, 2026-11-28 to 2026-12-12, 19.27M tokens. One maintainer, two
weeks, no control: these are signs, not measurements of worth.

- **Building is 17% of the tokens.** Everything else (drafting, critique,
  folding, review, simplify) is 4.7 tokens for each one spent on
  implementers.
- **The critique costs about double what the gate quotes.** 16 executing
  critiques took 4.36M tokens; the 14 runs that folded their findings took
  4.24M more. Together that is 45% of the log. The folds were logged as
  `other`, though the README put folding under `draft`, so `similar`
  could not quote them under either name.
- **The cap of three does not hold for critiques, and the late passes were
  not idle.** 5 of the 16 were pass 4 or later. They found 10 of the 19
  high-severity findings (blocker, major, high or high-medium). Either the
  cap is wrong or the plans were not ready; I cannot tell which from the
  log, because a pass number may span revisions.
- **Simplify is the weakest buy on record.** 8 passes and 4 sub-agents, 1.2M
  tokens, 3 findings recorded as applied. Only 1 of the 8 passes recorded
  its findings at all, so this may be a gap in the records.
- **The records are thinner than the review needs.** 21 of 85 review-type
  runs carry no findings, and 6 of 153 runs name their effort.

### Smaller things found and left alone

- Ground truth asks GitHub for 30 open pull requests and does not say when
  there are more.
- A rebase stopped half way shows as a detached worktree "merged into
  main" plus a branch that is LOCAL ONLY; nothing says a rebase is open.
- The grader drops the words of a finding written in a heading, so a
  report in that style scores no hits. `/grade`'s brief asks for another
  style.
- Recall counts simplify's `applied` and `rejected` as findings. It will
  matter once an escape is logged.
- `skills/build/SKILL.md` went from 1,524 words (2026-10-14) to 4,690
  (2026-11-28). By a rough pattern match, 21 asides about one past build
  hold about 384 of them; the skill's own examples files are where it says
  such things belong.
- **The maintainer's install is behind this repository.** Its source file
  names c3314b9 (2026-11-24). Of the files in `skills/`, `scripts/` and
  `commands/`, 13 differ and 7 are missing, `/grade` and the mistake log
  among them. Some differences may be deliberate. Nothing in the
  pipeline reports this.

## 2. Tour, in reading order

1. **`scripts/ground-truth.sh`**: `def review` (a last line that denies its
   own clearance is `Review line unreadable`) and the stash line.
   **`scripts/build-stop-gate.sh`** holds the same words; its suite runs
   both on the same bodies, so they cannot drift.
2. **`scripts/grade.mjs`**: `score` keeps what a rescore does not repeat and
   stores null for a leak check that never ran; `table` shows such runs as
   unchecked and leaves them out of the means; `leaks` and `handoff` refuse
   when they could not look.
3. **`scripts/costs.mjs`**: Recall waits for a first escape; `laterRounds`
   counts what a first clearing round read past; `fold` is a step.
4. **`scripts/ledger.mjs`**: `strayId` (a heading written as an entry and not
   read as one), the loop check, and `next` counting stray numbers.
5. **`scripts/mistakes.mjs`**: two more ways of admitting a mistake, answers
   from question cards, and a warning that a zero is not proof.
6. **The five suites beside them.** Every fix has a test, and every test was
   shown able to fail (section 3).
7. **Prose brought into line**: `README.md` (nine cost steps),
   `commands/grade.md`, `commands/handoff.md`, `commands/reflect.md`,
   `skills/build/SKILL.md`, `skills/writing-plans/SKILL.md`.

## 3. Verify at the head

The twelve commands of CLAUDE.md's Verify bullet, on Windows 11, Git Bash,
node 24.14.1, run by a scratch script five at a time:

```
verify at 7511f40, 15 uncommitted path(s), 2026-12-21 20:28
== ground-truth: exit 0 (287 s) all checks passed, 0 skipped
== guard-oracle: exit 0 (203 s) tests 4 pass 4 fail 0 skipped 0
== perturb-guard: exit 0 (130 s) tests 24 pass 24 fail 0 skipped 0
== grade: exit 0 (118 s) tests 56 pass 56 fail 0 skipped 0
== ledger: exit 0 (74 s) tests 59 pass 59 fail 0 skipped 0
== commit-scan: exit 0 (43 s) commit-scan.test.sh: all passed
== costs: exit 0 (28 s) tests 42 pass 42 fail 0 skipped 0
== build-stop-gate: exit 0 (17 s) all checks passed, 0 skipped
== mistakes: exit 0 (2 s) tests 12 pass 12 fail 0 skipped 0
== perturb-hook: exit 0 (2 s) perturb-hook.test.sh: all passed, 0 skipped
== self-audit-test: exit 0 (1 s) tests 27 pass 27 fail 0 skipped 0
== self-audit: exit 0 (0 s) self-audit: all checks passed
== all: green
```

The tree committed as 3f5b32a differs from that one in three files:
`scripts/mistakes.mjs`, its suite and `commands/reflect.md`. After that change I
ran again the suites that read them: mistakes (13 of 13), the audit's suite
(27 of 27), the audit (all passed), and grade (56 of 56), which reads the
command files. The head adds only this report; the audit ran again with it
in place and passed.

Beside the verify:

- Baseline at 7511f40, same runner, in a scratch clone: all twelve green.
- Mutants, one at a time, against the new tests in the changed suite (not
  the full suite): 42 made, 41 killed on the first run. The survivor (a
  review series known only by its plan) got a case and is now killed. The
  shell fixes had no mutants; their probes were run before and after.
- The stricter ledger check, run on the eight ledgers found on this
  machine (about 15,000 lines): no false alarm.
- The wider admission pattern, on 150 recent transcripts (5,191 messages):
  34 matches became 44, and I read the ten new ones as real corrections.

Not verified:

- CI, Linux and macOS: the workflow runs on pull requests and on main only.
- `/grade` end to end: no graded run was made, and no agent was spawned.
- That the harness leaves mid-turn messages out of transcripts in general:
  seen in this one session.
- The list of denying words is a list. A line such as "Review: do merge
  only after fixes at <sha>" still reads as cleared.

## 4. Rulings (Claude), as logged

1. Ruling (Claude): the branch is cut in the session's own worktree; why: it
   is already a worktree of this repository, clean and level with main; cost
   if wrong: none found.
2. Ruling (Claude): a denied review line prints the existing `Review line
   unreadable`, not a new verdict; why: `/handoff` already says what to do
   with it, and no reader learns a new word; cost if wrong: a reader must
   open the body to see that it was denied.
3. Ruling (Claude): "not" anywhere before "at" denies the clearance, so
   "fresh context (not the author)" is refused too; why: a wrong refusal
   costs one look, a wrong clearance costs a merge; cost if wrong: that
   look.
4. Ruling (Claude): a stray heading is one that ends at its number or goes
   on to a date; why: "### L3 and L4 compared" is ordinary prose, and a FAIL
   stops a handoff; cost if wrong: a stray with neither is still missed.
5. Ruling (Claude): the later-rounds figure treats a run with no round, pull
   request or plan as a first round; why: the figure is then a floor; cost
   if wrong: it reads low.
6. Ruling (Claude): a held-out example missing from an examples file that
   exists is a note, a missing file a refusal; why: examples are retired on
   purpose, and a wrong folder is an error; cost if wrong: a renamed
   example's leak goes unseen, with a note.
7. Ruling (Claude): `handoff` against an INCOMPLETE ground truth still
   writes its row, unchanged in form, prints what was not checked and exits
   1; why: a row format change was not among those approved; cost if wrong:
   the row alone does not show it.
8. Ruling (Claude): question-card answers appear under "What the user said",
   and `mistakes show` warns that a zero is not proof; why: `/reflect` puts
   the user's corrections second only to Claude's own mistakes; cost if
   wrong: a longer list, still capped at 15 lines.
9. Ruling (Claude): old fold records stay as they are; why: the log is the
   owner's private file; cost if wrong: `similar fold` says "not yet
   measured" until the next fold, or until they are superseded by hand.
10. Ruling (Claude): the mutants ran against the new tests, not each on the
    full suite as `/build` asks; why: a mutant a new test kills is killed on
    the full suite too, and the survivors were what I was after; cost if
    wrong: I cannot say any new test is the sole killer of its mutant.

Two slips of mine, for the record. I rewrote the verify runner while I
believed a baseline was using it; that baseline had in fact never started,
because a stray `cat` in my command was waiting for input. And I first put
the folds down as simply unnamed, when the README had already given them a
step.

## 5. Mineable pieces

Estimates are orders of magnitude. Time is what mining takes.

| Piece | Cost | Complexity | Time | Risk | Payoff |
|---|---|---|---|---|---|
| Denied review lines (`ground-truth.sh`, `build-stop-gate.sh`, both suites) | none | 5 lines, 16 cases | minutes | low: errs toward refusing | high: the merge gate no longer clears on "NOT CLEARED" |
| Rescore keeps the leak count; unchecked is not clean (`grade.mjs`, `grade.md`) | none | about 60 lines, 4 tests | under an hour | low: no grade rows exist yet | high before the first graded run, since bad rows cannot be told apart later |
| Recall waits for an escape; later rounds counted (`costs.mjs`) | one line in the table | about 30 lines, 2 tests | minutes | low | high for the term review: it stops a perfect score nobody earned |
| Step `fold` (`costs.mjs`, README, writing-plans) | one more step to name | 1 line and prose | minutes | low: old records stay valid | medium to high: the gate can quote the other half of a critique |
| Stray headings and loops (`ledger.mjs`) | none | about 45 lines, 3 tests | under an hour | low: no false alarm on eight ledgers | medium: a lost ruling and a reused number are both silent today |
| Stash line (`ground-truth.sh`) | one line where a stash exists | 6 lines, 3 checks | minutes | low | medium |
| Mistake log (`mistakes.mjs`, `reflect.md`) | a few more lines read | about 10 lines, 1 test | minutes | low | medium: rulings given on cards become visible to `/reflect` |
| `/setup-config update` on the maintainer's machine (not on this branch) | none | none | under an hour | medium: 13 files differ, some perhaps on purpose | high: nothing merged since November 24 works there until it is installed |

## 6. Conjugate bets

1. **Blindfold every checker.** Generator: draw the boundary. The assumption
   it breaks: a checker's test is that it finds a planted fault. All seven
   faults above sit in scripts whose suites plant faults well and never take
   the evidence away. One harness would run each checker with each of its
   inputs missing, empty and cut short, and fail if any answer reads as
   clean. The invariant: no input removed ever turns an answer cleaner.
   About a day and 150 lines, with no agent tokens. I did by hand here what
   it would do on every pull request.
2. **Two reviewers, once, and count the overlap.** Generator: borrow a field
   (capture and recapture, as ecologists count fish). The assumption it
   breaks: a miss can be known only if someone later logs an escape, which
   has happened zero times. Send two fresh clearing reviews to the same head
   without either seeing the other. If they find n1 and n2 faults with m in
   common, about n1 x n2 / m exist, and the rest is what both missed. One
   extra review is about 135,000 tokens at the log's median. Two runs of one
   model share blind spots, so the count is a floor; using two different
   models would raise it. A few such pairs would say more about recall than
   the column has.

The premise I would examine: that more passes make up for weaker evidence.
The log shows heavy spending on fresh readers, while the figures meant to
say whether those readers work were 1.00 by default.

## 7. Count

Rulings asked of the owner: 3; made by Claude: 10

1. At preflight, to the go question naming the branch and asking for leave
   to use cost aggregates: "Go, aggregates allowed" (option text
   Claude-drafted).
2. On what the scripts print: "Refuse negated reviews", "Show stashes",
   "Honest Recall column", "Ledger check is stricter", all four offered
   (option text Claude-drafted).
3. On file formats and wording: "New cost step 'fold'", "Grader: unchecked
   is not clean", "Matching skill text", all three offered (option text
   Claude-drafted).

These rule on what the showcase holds, not on landing any of it.
