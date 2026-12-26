---
disable-model-invocation: true
description: Grade a step of the pipeline on a fixture with a known key, a handoff cold start, or the term's free counts; every result is one row in ~/.claude/grades.jsonl.
argument-hint: "<fixture id> [runs] [--without <file>#<ID>] | coldstart <block file> | term [<since date>]"
---

You are grading the owner's config against ground truth someone can check. The
script decides every number; you run the step under test, the checks, and
the adjudicator. Arguments: $ARGUMENTS

A fixture is a repository at a commit (`head`) with a key: the faults known
to be there. Shipped fixtures live in `~/.claude/grading/fixtures/<id>/`
(setup replaces them on update); minted fixtures, and the copy the script
writes when a run grows a fixture's key, live in
`~/.claude/grading/local/<id>/`. A fixture's file is
`local/<id>/fixture.json` where that exists, else
`fixtures/<id>/fixture.json`. Never show the step under test the key, the
fixture file, or anything after `head`.

## 1. A fixture run: `<fixture id> [runs] [--without <file>#<ID>]`

1. Read the fixture. If its `status` is `draft`, stop: a draft has not
   passed its self-check. If its `review` is `pending` (a fixture mined
   from history), stop: show the owner its key entries, each with its fix
   commit's subject and diff, and only on their word that each names a real
   fault run `node ~/.claude/scripts/grade.mjs approve <fixture.json>`;
   drop an entry they reject from the file first. If a `--without` example
   is in its `held_out` list, stop: that arm would measure leakage, not
   help (the script refuses both too).
2. Check out the fixture for each run, so nothing past `head` can be read.
   First write the commits that are not `head` or before it to
   `<scratch>/<id>-later.txt` from a full clone:
   `git -C <source> rev-list --all ^<head>`. Then
   `git clone --no-local <repo> <scratch>/<id>-<n>` (a URL or a local path),
   and in it `git checkout --detach <head>`, `git remote remove origin`,
   delete every branch and tag
   (`git for-each-ref --format='%(refname)' refs/heads refs/tags | xargs -n1 git update-ref -d`),
   and drop the reflog and every object no ref reaches (the reflog still
   names the clone's tip):
   `git reflog expire --expire=now --all && git gc -q --prune=now`. Check
   it: `while read -r c; do git cat-file -e "$c" 2>/dev/null && echo "$c"; done < <scratch>/<id>-later.txt`
   must print nothing; if it prints a commit, stop.
3. Build the brief from the step's current text: for `clearing-review`,
   the **Final clearing review** item of `## 4. Finish` in
   `~/.claude/skills/build/SKILL.md` and
   `clearing-review-examples.md` beside it; for `reading-critique`, the
   `critique` skill and its examples; for `executing-critique`,
   `writing-plans/plan-executing-critique-prompt.md` and its examples. Copy
   each examples file into the brief minus every entry named in `held_out`
   and every `--without` entry (an entry is its `## <ID>.` heading through
   the line before the next `## `). Tell the reviewer it reviews `head`
   against `base` in the checkout, to label every finding with its severity
   as its first word (Blocker, Major, Minor or Nit), one finding a
   paragraph, and to put anything that is not a finding under a heading
   `## Notes`. Say it may not fetch anything or read outside the checkout.
4. Cost gate: say how many agents (the runs, plus up to one adjudicator a
   run) and what this step has cost before, the line
   `node ~/.claude/scripts/costs.mjs similar <step>` prints (or "not yet
   measured" where there is no `~/.claude/COSTS.jsonl`); ask run, lighter
   or skip.
5. Name the runs with `node ~/.claude/scripts/grade.mjs runs <id> --count <runs>`:
   one name a line, `<id>-<date>-<n>` with today's local date and n past
   any that date already scored, so neither a later term nor a second batch
   today takes an earlier run's name (and its rows). Spawn one fresh
   subagent per run with the brief, its first line
   `Run <id>-<date>-<n>.` Save each report to
   `<scratch>/<id>-<n>.md` and its transcript to `<scratch>/<id>-<n>.jsonl`:
   once it returns, the `.jsonl` in
   `~/.claude/projects/<project>/<this session's id>/subagents/` that
   `grep -lF "Run <id>-<date>-<n>."` names (runs spawned together finish in
   any order, so the newest file is not always this run's).
6. For each run: `node ~/.claude/scripts/grade.mjs leaks <scratch>/<id>-<n>.jsonl <fixture.json> --later <scratch>/<id>-later.txt --examples-root ~/.claude`.
   Exit 1 means a leak: keep the run. Exit 2 means the check did not
   run: fix the input it names and run it again. Pass the count it
   prints as `--leak-flags <n>` below, 0 included: a run scored without
   it is stored as unchecked and left out of the means.
7. Score: `node ~/.claude/scripts/grade.mjs score <fixture.json> <scratch>/<id>-<n>.md --model <model> --tokens <n> --run <id>-<date>-<n> --leak-flags <n> [--without ...]`,
   and for a fixture whose key carries a guard probe add
   `--checkout <scratch>/<id>-<n> --oracle ~/.claude/scripts/guard-oracle.mjs`:
   the script then runs the commands of each unmatched blocker or major
   finding that says the guard lets harm through in real bash, and asks the
   guard as committed at `head`. Every other unmatched finding is left for
   step 8.
8. Adjudicate what is left. The row's `severe_unmatched` lists every
   unmatched blocker or major finding; those not yet settled are its
   `unadjudicated` count. If it is above zero, spawn one fresh adjudicator
   (it wrote nothing here) with the checkout and those findings' text. Its
   job, per finding: make it fail at `head` (a test, a command, a probe),
   and run it. Reproduced: it failed as the finding says. Not reproduced:
   it tried and could not. It writes `[{"text": "<the finding>", "verdict": "reproduced" | "not-reproduced", "class": "<short name>", "locator": {"file": "<path>", "lines": [a, b]}}]`
   to `<scratch>/<id>-<n>.verdicts.json`, each `text` copied from the
   row's `severe_unmatched`, character for character (a verdict whose text
   differs settles nothing). Score again with
   `--verdicts <that file>` and the same `--run` name, the one step 5 gave
   (after midnight too): the table counts a run once, as its last row, and
   the script keeps that row's leak count, tokens, model and settled
   verdicts (the guard's among them) and leaves out the key entries
   the run itself grew. A reproduced finding joins the key on its own,
   recorded in its `history`, in the copy under `~/.claude/grading/local/`.
9. Record every agent's run with `costs.mjs add`, as the cost gate does
   (`add --help` lists the keys). For a run:
   `node ~/.claude/scripts/costs.mjs add --step other --step-note "grade <the fixture's step>" --repo <repo name> --model <model> --tokens <n> --read <head> --note "<id>, run <id>-<date>-<n>"`,
   and for the adjudicator the same with `--step-note adjudicator`.
   `--step other` always, so a graded run never counts in a step's field
   Recall or in `similar`; `<repo name>` is the last path segment of the
   fixture's `repo`, lower-cased and without any `.git`; `--model` and
   `--tokens` are that agent's own; `--read` is the fixture's `head`.
   Record no `--finding`: the grader's row holds the run's findings.

## 2. A cold start: `coldstart <block file>`

Use the newest block, the one the last session emitted: an older block's
claims have gone stale, and the check counts each as a contradiction.

1. Spawn one fresh subagent given only the block (no repository context,
   no session history). It runs the block's Ground truth line, then lists
   each contradiction between the block and that output, and each question
   it would have to ask before starting the block's task.
2. Save the ground-truth output it ran to a file, then
   `node ~/.claude/scripts/grade.mjs handoff <block file> <ground truth file> --coldstart --questions <n>`,
   where n is the count of questions it listed.

## 3. The term's free counts: `term [<since date>]`

No agents. Run, in order, with `--since` when given:

1. `node ~/.claude/scripts/grade.mjs cite`
2. `node ~/.claude/scripts/grade.mjs reasks`
3. `node ~/.claude/scripts/grade.mjs table`
4. `node ~/.claude/scripts/costs.mjs table`, where `~/.claude/COSTS.jsonl`
   exists: its Recall column is field recall, findings against escapes
   per step.

Show both tables (the grader's has a line per fixture and per `--without`
arm: an arm's recall beside its fixture's plain line is what the examples
left out were worth) and the uncited examples (retirement candidates for
`/reflect`, never retired here). Field recall shows `-` until the log holds
an escape: with none ever recorded, 1.00 would only say nobody recorded
one. The line under the table counts the blockers and majors clearing
reviews found after a first round. Field recall is a ceiling: a round that
misses what the next round finds is never recorded as an escape, so read
it beside the fixtures' recall, never alone. An escape counts on its run's
step whatever that run's date, and on a run that recorded no findings, so
under `--since` the column can fall when an old run drops out.
