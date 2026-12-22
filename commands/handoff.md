---
disable-model-invocation: true
description: End-of-session ship. Reflect, verify, commit in the charter's commit form, land through the repo's gate, then emit a copy-paste handoff block.
argument-hint: "[optional next-task hint, 'skip ship', or 'human']"
---

You are closing out a session. Run the whole tail in order: reflect, verify, land,
handoff. Optional hint: $ARGUMENTS

Never invent work, rulings, or findings. If the session is not done (verify red, a PR
open and unmerged), say so and stop rather than ship a half-pass.

## 0. Read the repo's contract

Read the repo's `CLAUDE.md`. It must supply: the verify command (or the statement that
none exists), the landing rule (PR gate, direct-to-main for ruled docs, or other),
the merge method, the living plan file, and the archival spec file (or the statement
that there is none). A commit-trailer choice is needed only where the repo differs
from the addendum. If any is missing, ask; do not guess.

## 1. Reflect

Run the /reflect routing on this session and apply the findings now (end of session,
so no confirmation round). Skip if nothing was learned, and say so.

Then mint a grading fixture for each escape record this session added to
`~/.claude/COSTS.jsonl` (`costs.mjs add --kind escape`), so the grader learns
from every escape without a ruling. The record's `run` names the run record
that passed the defect, which gives the `step`, the `repo` tag and `read`
(the commit or range the step read). An escape whose `run` is not a record's
id, or whose step the grader does not score (only `clearing-review`,
`reading-critique` and `executing-critique` are scored), mints nothing; say
so in State. Otherwise write a draft `fixture.json` to a scratch folder:
`id` (`esc-<date>-<short name>`), `step` (the run's), `source` (the escape
record's `note`, verbatim), `repo` (the local clone's path), `head` (the
run's `read`, or the end of its range), `base` (the start of that range,
or what the step read against), `held_out` (any example this session wrote
from the same escape, as `<examples file path>#<ID>`), and one `key` entry:
`id`, `class`, `match` (a regex that matches the defect as a reviewer would
name it, and the note's own words), `locator` (`{"file": <path>, "lines":
[a, b]}` at `head`; `[0, 0]` for the whole file), `fix_commit` where there
is one, and `probe` (`{"kind": "test", "file": <the fix's test file>,
"command": <its run command>}`) where the fix added a test. Then run
`node ~/.claude/scripts/grade.mjs mint <draft> --clone <repo>`: it self-checks
the fixture and writes it to `~/.claude/grading/local/`, `ready`, or `draft`
naming what failed (a draft stays out of the table). Name each minted fixture
and its status in the block's State.

## 2. Verify

Run the repo's verify command, including any platform-specific steps its `CLAUDE.md`
documents for this machine. Red means stop and report. If the repo defines none,
say "no verification exists for this repo" and do not imply otherwise. Before any
push, confirm no secrets or third-party personal data are in the change; if unsure,
stop and ask.

If `~/.claude/COSTS.jsonl` exists, run `node ~/.claude/scripts/costs.mjs check`
(on a machine with no Node, skip it and say so). A line it reports is not a
reason to stop: put its failures in the handoff block. A wrong record, or a
line of JSON that is not a valid record, is corrected by a new record that
supersedes the one that stands (`add --supersedes <id>`). A record that
should not exist (a duplicate, or a second superseder) is retracted with
`add --kind void --supersedes <id> --note <why>`, never superseded. A line
`check` says no record can supersede (one with no usable id, or a void it
reports) is deleted by hand, in an editor, then the file is committed.

## 3. Land

1. Branch if the landing rule requires it.
2. Check `git config user.name` and `git config user.email` against the identity
   the addendum names. Any other identity: stop.
3. Commit in the charter's commit form (floor item 4): subject 72 chars or less,
   dense narrative body with the why. Trailer per the addendum's Commit trailer
   line, unless the repo's `CLAUDE.md` says otherwise.

   If the repo has a `LEDGER_INDEX.md`, run the ledger script now, after
   the commit and before the push, in the folder that holds it. First
   `node ~/.claude/scripts/ledger.mjs check`: a FAIL line means stop, fix
   the index, and commit the fix before you push. If `check` exits with
   anything but 0 and prints no FAIL line, stop as for a FAIL line. Then
   `node ~/.claude/scripts/ledger.mjs merged`: when a round's pull request
   has merged, it commits the index by itself on the branch you are on, so
   the push carries it; name the rulings it settled in the handoff block.
   If `merged` exits 2 it changed nothing. Its message says why, most
   often one of these: the index has uncommitted changes, `gh` is missing
   or not signed in, another session holds the lock, or rows name pull
   requests while `pr-repo` is `none`. Put that message in the handoff
   block and go on with the handoff; the rounds stay as they are until
   the next one. If `check`
   reported the ledger over its threshold, offer
   `node ~/.claude/scripts/ledger.mjs move`. Run it only on a yes, on a
   clean tree, and commit the three files it changes together before the
   push.
4. Push via the repo's remote as configured.
5. Before any merge, check the clearing review: the PR body's
   `Review: <reviewer> at <sha>` line must name the PR's head commit. Run the
   ground-truth script on the repo (section 4); it prints the verdict per open
   PR: `cleared at head`, `review STALE`, `Review line unreadable` or
   `no Review line`. Where it cannot (no GitHub, or an UNKNOWN line), compare
   by hand: `gh pr view --json headRefOid,body`, or without GitHub,
   `git rev-parse HEAD`. Unreadable: read the body. Where the line reports a
   clearing review by a context that wrote none of the diff, cleared at the
   head, ask the owner before rewriting it in the form above with
   `gh pr edit` (not a commit), then run the script again; otherwise treat
   it as missing.
   Missing or stale: stop and ask for a fresh clearing review by a context that
   wrote none of the diff (the cost gate applies). A skipped review stays
   marked uncleared in the PR body, and merging it anyway is the owner's
   explicit call for that PR, quoted there.
6. Follow the landing rule exactly: open the PR and watch checks to green. Merge by
   the named method only on the owner's word for that PR, quoted in the PR, on a
   head that is cleared (or carries the merge-anyway call above); a word for one PR
   is not a word for the next. Without it, stop at the ready PR, say so, and list
   the merge under Awaiting owner word. After a merge, sync main. Never merge
   before checks report. Where the rule allows
   direct landing for ruled spec/docs commits, use it only for those. A cleared PR
   may list findings "Left for the owner". After the merge, any the owner has not
   ruled on go into the repo's living plan as open questions, landed by the repo's
   own rule and never on the PR branch before the merge (that commit would void the
   review), or into this handoff's Awaiting owner word where the repo has no living
   plan, so they outlive the PR.
7. Do any cleanup the repo's `CLAUDE.md` attaches to the handoff (for example pruning
   merged local branches), and use its documented recoveries for known landing failures.
   If ground truth lists showcase branches older than 14 days, ask the owner, per
   branch: delete or keep.
8. If the change is user-visible and there is a deploy, confirm it picked the change up.
9. Config sync, only if the addendum says `~/.claude` is a git repo and
   `git -C ~/.claude rev-parse --show-prefix` succeeds and prints an empty line
   (so the repo's top level is `~/.claude` itself, not a parent such as `~`): if
   `git -C ~/.claude status --porcelain` shows changes to tracked files, show
   them, stage only those (`git -C ~/.claude add -u`), commit in the charter's
   commit form (identity check as above), and push to `main` if a remote exists.
   Never add an untracked path without the owner's yes. Why: `~/.claude` also
   holds transcripts (`projects/`), session state and possibly credentials, so a
   whitelist `.gitignore` (ignore everything, then un-ignore only the
   hand-written files) is what keeps them out of history for good.

If the hint says "skip ship", stop after committing and report branch state.

## 4. Emit the handoff (chat, copy-paste, no preamble)

The block is a claim; git and GitHub are the facts. Before writing it, run
`bash ~/.claude/scripts/ground-truth.sh <repo> ...` on every repo this session
touched, and write the header and State from its output, never from memory: a
branch is pushed or merged only where the script says so. Exit 2 means a probe
failed: name the UNKNOWN section in State rather than claim it clean. Anything
it shows on this disk only (LOCAL ONLY, uncommitted, commits not pushed, stashes) that
this session touched is landed now or named in State with its path.

This block is for the next agent, not the owner. It is a fenced block of dense prose
paragraphs, each opening with its label, addressed to the reader as "you" (never "the
owner's word" as if reporting to them). Do not re-summarize the conversation, and do
not use bullet lists or section headings inside the block. Canonical form: six
labelled paragraphs after a three-line header.

    Repo: <name>, <branch> @ <short sha> (pushed and merged)
    Commits: <identity>. Production: <url, if any>
    Ground truth: run `bash ~/.claude/scripts/ground-truth.sh <repo paths>` first;
    report where it contradicts this block before anything else.
    Read first: <files in order, with what each is for; name the newest
    amendment or ruling number; say which file wins where they differ>
    State: <what shipped this session, with concrete counts (items, tests
    added, suites and totals green); the ruling made this session, by
    number, and why; what production or the deliverable now shows, and any
    flags still in force; Rulings asked of the owner: N; made by Claude: M>
    Your task: <the next piece of work, imperative, from the hint or the
    plan's order, with sizing (for example changes per PR), what to draft for
    owner review before it ships, and the constraint that makes it legitimate>
    Awaiting owner word: <each hold or judgment call, as a concrete question,
    that you must not build on until ruled>
    Verify: <the verify command with its parts, platform quirks, and the
    landing recipe compressed to one sentence>
    Watch-items: <standing conventions that bite, semicolon separated: no
    invented data, rulings quoted verbatim, repo-specific ones from
    `CLAUDE.md`>

Rules: numbers are real (counted from the run, not remembered) or omitted; every
ruling is named by its amendment or ledger number; the task states what not to
invent; the task names only work that no Awaiting item blocks (blocked work is
listed under Awaiting, not assigned: one block assigned a build its own Awaiting list
forbade, and the next session spent a question round before it could start); where
the repo has no verify command, the Verify paragraph says so. N counts the rulings
the owner made this session: questions put to the owner that the owner answered; M
counts `Ruling (Claude)` entries logged. For a
session that spans several repos, the header lists each repo and its commit, the
Ground truth line names every repo path (as `~/...`), and the paragraphs stay singular.

Before emitting, check the block against the ground truth you just ran:
save the block and that output to scratch files and run
`node ~/.claude/scripts/grade.mjs handoff <block file> <ground truth file>`.
Each `contradiction:` line is a claim the facts do not back: fix it in the
block. A `not checked:` line is a probe that failed, so no claim it covers is
backed: name it in State. Run the check once; its row in `~/.claude/grades.jsonl` records what
the first draft got wrong, which is the grade.

## 5. Human handoff (opt-in: only when the hint says "human")

The reader is the owner at a later time, or a successor; not an agent. This is a
saved file, not chat. Chat is not durable.

1. Read the repo's `CLAUDE.md` "Human handoff" field. It names the path and
   the landing rule. If the field is missing, ask; never write into a repo
   not cleared to hold the content.
2. Build it from the same reflect pass (step 1) and this session's ledger
   deltas. Content: what was decided and why, the alternatives declined and
   why (declines are kept), what is open, what to check next.
3. Register: role language, plain prose, no agent jargon (no "you" addressed
   to an agent, no repo mechanics), no third-party personal data. Every fact sourced or marked as a placeholder.
4. Show the draft before saving if the destination is a shared or public repo;
   otherwise save, then land it by the repo's own landing rule and report the
   path.
5. It supplements step 4's agent block; it does not replace it.
