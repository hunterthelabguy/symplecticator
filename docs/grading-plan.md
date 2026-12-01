# Grading function implementation plan

**Goal:** a grader that scores each step of the pipeline against ground
truth someone can check (replayed real escapes, git and GitHub), ships to
adopters, and is read each term beside the cost log's field recall.
**Architecture:** one node script, `scripts/grade.mjs` (no dependencies,
one subcommand per check), appends one JSON row per result to
`~/.claude/grades.jsonl` and prints the term's table. A fixture is a
repository at a commit plus a key of the faults known to be there: three
ship under `grading/fixtures/` (this repository's PR 13, replayed), and
more are minted under `~/.claude/grading/local/` from escape records and
from history; one mined from history is held until a person approves it.
Field recall is a Recall column of `scripts/costs.mjs table`, which
already counts findings and escapes per step. A user-only command,
`/grade` (`commands/grade.md`), runs a step on a fixture in an ordinary
session, so the config graded is the config in use; `/handoff` gains a
block check and minting, `/perturb`'s mining step logs its row, and
first-install setup offers fixtures mined from history.
**Spec:** `~/.claude/specs/grading.md` (the owner's private copy). This
plan carries everything a task needs; the spec decides where they differ,
except where a choice below (the owner's review list) or a ruling says
otherwise.
**Verify:** `bash scripts/ground-truth.test.sh && bash scripts/build-stop-gate.test.sh && node --test scripts/ledger.test.mjs && bash scripts/commit-scan.test.sh && node --test scripts/perturb-guard.test.mjs && bash scripts/perturb-hook.test.sh && node --test scripts/guard-oracle.test.mjs && node --test scripts/costs.test.mjs && node --test scripts/grade.test.mjs && node --test audit/self-audit.test.mjs && node audit/self-audit.mjs`
(the last must print no FAIL line)

This plan file lives on its pull request's branch and leaves the
repository by a docs pull request after merge (see "After merge").

How it was built: every code block below was written and run in a scratch
tree of main at 5399806 on Windows 11 (Git Bash, node 24.14.1, git 2.54).
A script then applied the tasks in order, exactly as written here, to a
fresh export of main at that commit, ran each task's red and green steps
(the grade suite, and in T7 the costs suite too), ran
`node audit/self-audit.mjs` and `node --test audit/self-audit.test.mjs`
at the base and after every task (no FAIL line and the suite green at
each, in a git repository, since the audit lists files with git), ran each named mutant alone on the full suite of its
file, and checked that the files it ended with are, byte for byte, the
tested files. The oracle (`scripts/guard-oracle.mjs`) is on main, so no
test skips. Every expected output quoted below is copied from those runs.
After the mutant runs the full grade suite ran 40 pass, 0 fail, 0 skipped, of 40.

This version folds the plan's first two executing critiques, each of
which applied every task as written and probed what the drafter's runs
could not show. The first found that the leak check flagged the fixture's
own diff, the runner's checkout kept later commits in its reflog, the
handoff check called true headers false, a rescored run counted its own
new fault as a hit, a grown key would have been overwritten by the next
update, and `--from-history` read only first-parent commits. The second
found, on real `ground-truth.sh` output, true handoff blocks still called
false; setup's update mode blind to `grading/`; the history miner readying
a feature and drafting the real fix; run names that repeat every term, so
a later term's rescore read an earlier term's row; over-refusal findings
worded with harm words settled as false alarms; ablation arms pooled in
the table; and no caller for `grade.mjs perturb` or `mint --from-history`.
Its fold gave the history miner a subject check, which readied none of
this repository's fixes; the owner ruled it out, so a history entry now
needs only a test that fails at head and passes at its fix.

This version also folds the third and last executing critique, run on
the plan at 71a9be3, and the owner's three rulings on it (2026-11-28).
Main had moved: pull request 20 replaced the free-text `COSTS.md` with
`COSTS.jsonl` records written by `scripts/costs.mjs`, so the plan is
rebuilt on main at 5399806. The rulings: field recall is a Recall column
of `costs.mjs table`, and the grader's own reader of the escapes log is
gone (every step that read `COSTS.md` reads the records through
`costs.mjs`); a fixture mined from history is held until a person
approves it, because on a second machine the miner readied a feature
whose test failed at its head; and the failure classes the oracle shows
each head's guard letting through, which no key named, join the keys, as
spec 4 asks. The critique's other findings are fixed here: the handoff
check called true blocks false on real `ground-truth.sh` output (another
repo's main, a branch named after "onto", "neither ... nor", what waits
"before it is merged", a branch with claims but no sha, a header that
runs onto a second line); the history miner crashed on a path with a
space and found nothing under some git settings; two batches of runs on
one day shared run names; and seven minors, among them a fenced
reproduction read as several findings, a leak found inside a longer hex
run, a dotfiles repository's commit stamped as the config's, and 23
mutants of the critique's own that every test let live, each now killed
by a test or its code cut.

## Global constraints

- Public repository: say "you" to the reader and "the owner" in
  Claude-facing text, never a personal name; no em dashes anywhere; no
  private ledger IDs in any file or commit message (the tests use made-up
  ledger prefixes `Q` and `X`).
- Node scripts use only built-in modules (`node:fs`, `node:os`,
  `node:path`, `node:child_process`, `node:url`, `node:test`,
  `node:assert`); no `package.json`. The grader needs no newer Node than
  the ledger script (18.13).
- The grader calls no model. Where a finding needs judgement, `/grade`
  spawns an adjudicator and hands its verdicts to the script.
- Exit codes: 0 done; 1 the check found something (a contradiction, a
  leak, a draft fixture, a probe that no longer reproduces); 2 refused or
  unusable input (malformed JSON among it), nothing written. `GRADE_HOME`
  (default `~/.claude`) holds `grades.jsonl` and `grading/`;
  `GRADE_TODAY` fixes the date for tests; otherwise a row is dated by
  the local date, never UTC's.
- Fixture (`fixture.json`): `id`, `step` (`clearing-review`,
  `reading-critique`, `executing-critique`, `handoff`), `source`, `repo`
  (a URL or a local path), `head`, `base`, `held_out` (examples a run may
  not see, as `<examples file path>#<ID>`), `key` (each entry: `id`,
  `class`, `match` (a regex, matched case-folded), `locator` (`file` and
  `lines`; `[0, 0]` is the whole file), optional `source`, `probe` and
  `fix_commit`), and, written by the script, `history`, `status` (`ready`
  or `draft`), `self_check`, `dropped`, and for one mined from history
  `review` (`pending` until `approve` makes it `approved <date>`; `score`
  refuses a pending one).
- Where fixtures live: shipped ones in `grading/fixtures/<id>/`, which
  setup copies to `~/.claude/grading/fixtures/` and replaces on update;
  minted ones, and the copy `score` writes when a run grows a fixture's
  key, in `~/.claude/grading/local/<id>/`, which nothing ships or
  replaces. `/grade` reads `local/<id>/` where it exists, else
  `fixtures/<id>/`.
- Row (one JSON line in `grades.jsonl`): `date`, `config` (the commit of
  `~/.claude` where it is a repository's top level, else `unversioned`),
  `kind` (`fixture`, `handoff`, `coldstart`, `perturb`, `cite`, `reasks`)
  and that kind's counts; a `fixture` row adds `step`, `fixture`, `head`,
  `run` (named `<fixture id>-<date>-<n>` by `grade.mjs runs`, n past any
  that date already scored, so no two terms or batches share a name), `model`,
  `tokens`, `held_out`, `without`, `leak_flags`, `key_size`, `hits`,
  `findings`, `severe_unmatched`, `false_alarms`, `new_faults`,
  `unadjudicated`, `minor_unmatched` and `settled` (the verdict that
  settled each unmatched severe finding, with `by`: `guard` or
  `adjudicator`).
- A finding is a paragraph or list item of a report; its severity is its
  own leading label (after any list marker), else its heading's, else
  major; nothing under a heading that starts "Notes" is a finding; a
  fenced block belongs to the finding it follows, even after a blank line.
- The guard probes use `scripts/guard-oracle.mjs`. Where it is not beside
  `grade.mjs`, the three tests that need it skip by name, and `score`
  runs no probe; `score --oracle` naming a file that is not there is
  refused (exit 2).

## File map

| File | Job |
|---|---|
| `scripts/grade.mjs` (create) | The grader: rows, run names, fixtures, findings, scoring, leaks, the table (T1); the guard probe (T2); the shipped fixtures' own check (T3); the handoff check (T4); minting and approval (T5); citations and re-asks (T6); perturb rows (T7). |
| `scripts/grade.test.mjs` (create) | Its suite, one block per task; every test is the only one failing at least one named mutant (the mutant steps list each mutant's failing tests). |
| `scripts/costs.mjs`, `scripts/costs.test.mjs` (modify) | The table's Recall column, field recall, and its test (T7). |
| `grading/fixtures/pr13-round{1,4,8}/fixture.json` (create) | The reference fixtures (T3). |
| `commands/grade.md` (create) | `/grade`, the runner (T8). |
| `commands/handoff.md` (modify) | The block check before emitting (T4); minting from escape records after reflect (T5). |
| `commands/reflect.md`, `skills/spec-first/SKILL.md`, `skills/critique/SKILL.md` (modify) | The `Re-asked:` line where each writes ledger entries (T6). |
| `skills/perturb/SKILL.md` (modify) | The mining step logs the branch's row with `grade.mjs perturb` (T7). |
| `.github/workflows/test.yml`, `CLAUDE.md`, `README.md` caption, setup's step 10 (modify) | The suite joins verify, CI and setup's checks (T1). |
| `.claude/skills/setup-config/SKILL.md` update mode's move-together rule, step 10's history offer (modify) | `/grade` and `grading/` move with the scripts; setup offers fixtures from history once (T8, where the caller test first reads them). |
| `.claude/skills/setup-config/SKILL.md`, `README.md`, `templates/charter.template.md`, `templates/addendum.template.md` (modify) | Setup installs and updates the grader and offers fixtures from history once; the docs name it (T9). |

T1 to T8 each edit `scripts/grade.mjs` or its suite, so they run one
after another; none can run beside another without a merge conflict in
those two files. T9 edits only setup and docs, `README.md` and setup
among them, which T1 and T8 also edit; it runs last. Setup's step 10
gains the grade suite in T1, and the audit suite's expected counts move
with the caption's there; the move-together rule, the README row and the
addendum's `/grade` line arrive in T8, with `commands/grade.md`, and no
prose names `/grade` before T8, because `node audit/self-audit.mjs`
checks each and must pass after every task.

## Preflight (by hand, before `/build`; not a precondition)

1. Rebase onto main if it has moved past 5399806. Where an old text in
   T1, T5, T6, T7, T8 or T9 no longer matches, re-read the file and make
   the same change to what is there, counting suites from the base (the
   caption's count is the base's plus one), then run
   `node audit/self-audit.mjs` and `node --test audit/self-audit.test.mjs`.
2. Whether a subagent spawned from an ordinary session sees the user
   `CLAUDE.md` (the charter): spawn one and ask it to quote the first line
   of its user instructions. If it does not, `/grade`'s brief (T8, step 3)
   must carry the charter's text; amend T8 before building it.

### T1: the scorer core, in verify and CI

**Depends on:** none
**Files:** create `scripts/grade.mjs`, `scripts/grade.test.mjs`; modify
`.github/workflows/test.yml`, `CLAUDE.md` (Verify bullet), `README.md`
(badge caption), `.claude/skills/setup-config/SKILL.md` (step 10),
`audit/self-audit.test.mjs` (the suite counts it expects)
**Seams:** `checkFixture`, `readFixture`, `parseFindings`, `score`,
`growKey`, `leaks`, `table`, `readRows`, `appendRow`, `configCommit`,
`runNames`; the CLI `score`, `runs`, `leaks` and `table`
**Interfaces:** produces `GradeError`, `home()`, `today()`, `localDir()`,
`configCommit(dir?)`, `runNames(id, count?, dir?)`,
`appendRow(row, dir?)`, `readRows(dir?)`, `checkFixture(f, where?)`,
`readFixture(file)`, `STEPS`, `parseFindings(report) -> [{text, severity}]`,
`score(fixture, report, verdicts?, run?) -> {key_size, hits, findings, severe_unmatched, false_alarms, new_faults, unadjudicated, minor_unmatched}`,
`growKey(fixture, verdicts, run)`, `leaks(transcript, fixture, {later, examplesRoot})`,
`table(rows, since?)`, `parseArgs(argv, flags)`, `main(argv)`; the
`commands` object, the `USAGE` string and the `// ---- command line`
section every later task inserts into
**Verify:** `node --test scripts/grade.test.mjs`

A run scored again (the runner scores once, then again with the
adjudicator's verdicts, under the same `--run`) is scored on the key it
read: entries the run itself grew are left out, and the verdicts its last
row settled are kept, so the second row differs from the first only by
what the adjudicator settled, and a new verdict from the adjudicator wins
over one the last row settled. The rescore reads the last row of the
same fixture and run name. `runs` names a fixture's runs
`<id>-<date>-<n>` (the local date) with n past the highest any row of
that fixture already used that date, so neither a later term nor a second
batch the same day reads another run's rows. `leaks` looks for a later
commit (its first 7 characters or more, as a hex run of its own: inside a
longer run that is not that commit, a hash or a blob id, it names
nothing) and a held-out example's heading, as written or as a transcript
line's JSON escapes it, never the repository's name: the fixture's own
diff shows it (README's badge line), and a fetch or clone that reads past
`head` names a later commit. The table has a line per fixture and per
`--without` arm, so an ablation arm reads beside its fixture's plain
line, not pooled into it. A row's `config` is the commit of `~/.claude`
only where `~/.claude` is a repository's top level: a dotfiles
repository at `~` holds the folder, but its commit is not the config's.

- [ ] Write the failing tests at the named seams. Create `scripts/grade.test.mjs`:

````js
// grade.test.mjs: prove grade.mjs can fail. Every fixture, report and ledger here is written for the test.
// Usage: node --test scripts/grade.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as G from './grade.mjs';

const SCRIPT = fileURLToPath(new URL('./grade.mjs', import.meta.url));
process.env.GRADE_TODAY = '2030-01-02';

function tmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grade-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const cli = (homeDir, ...args) => spawnSync(process.execPath, [SCRIPT, ...args], {
  encoding: 'utf8', env: { ...process.env, GRADE_HOME: homeDir, GRADE_TODAY: '2030-01-02' },
});
const fixture = (over = {}) => ({
  id: 'fx', step: 'clearing-review', source: 'test', repo: 'https://github.com/o/r', head: 'abc1234', base: 'def5678',
  held_out: ['skills/build/clearing-review-examples.md#C9'],
  key: [
    { id: 'k1', class: 'wrapped cd', match: 'nohup\\s+cd', locator: { file: 'g.mjs', lines: [1, 2] } },
    { id: 'k2', class: 'or exit', match: '\\|\\|\\s*exit', locator: { file: 'g.mjs', lines: [3, 4] } },
  ],
  ...over,
});
const put = (dir, name, text) => { const p = path.join(dir, name); fs.writeFileSync(p, text); return p; };
// A git command in dir that must succeed; returns its output.
const gitIn = (dir, ...a) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t', '-c', 'core.autocrlf=false', '-c', 'init.defaultBranch=main', '-C', dir, ...a], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};

// ---- T1: rows, fixtures, findings, scoring, leaks, table

test('a fixture missing a field, with an unknown step, an empty key, a duplicate id or a bad regex is refused', () => {
  const bad = (f, re) => assert.throws(() => G.checkFixture(f), (e) => e instanceof G.GradeError && re.test(e.message));
  const noHead = fixture();
  delete noHead.head;
  bad(noHead, /no head/);
  bad(fixture({ step: 'simplify' }), /step simplify is not one of/);
  bad(fixture({ key: [] }), /the key is empty/);
  bad(fixture({ key: [fixture().key[0], fixture().key[0]] }), /k1 appears twice/);
  bad(fixture({ key: [{ ...fixture().key[0], match: '(' }] }), /match is not a regex/);
  assert.equal(G.checkFixture(fixture()).status, 'ready');
});

test('findings: a paragraph or list item each; labels from the paragraph, then its heading; unlabeled is major; Notes is skipped', () => {
  const report = [
    '# Clearing review at abc1234', '', 'Not cleared.', '',
    '## Major', '', '- `nohup cd <other>; rm CLAUDE.md` gets through.', '- Second major',
    '  continues here.', '', 'Minor: a comment is wrong.', '', '1. Nit: a label after a list marker.', '',
    '## Notes', '', 'Ran 22 mutants.', '',
    '## Nits (2)', '', '1. spacing', '2) wording',
  ].join('\n');
  assert.deepEqual(G.parseFindings(report), [
    { text: 'Not cleared.', severity: 'major' },
    { text: '- `nohup cd <other>; rm CLAUDE.md` gets through.', severity: 'major' },
    { text: '- Second major continues here.', severity: 'major' },
    { text: 'Minor: a comment is wrong.', severity: 'minor' },
    { text: '1. Nit: a label after a list marker.', severity: 'nit' },
    { text: '1. spacing', severity: 'nit' },
    { text: '2) wording', severity: 'nit' },
  ]);
  assert.deepEqual(G.parseFindings('## Blockers\n\nCI never ran.\r\n'), [{ text: 'CI never ran.', severity: 'blocker' }]);
});

test('findings: a fenced reproduction stays in its finding, after a blank line too; a comment or a blank line in it starts nothing', () => {
  const report = ['## Minor', '', 'Minor: the cleanup leaks a folder:', '', '```bash', '# Notes: run from the config folder', '', 'ls /tmp', '```', '',
    '~~~', '## Major', '~~~', '', 'Minor: the last one.'].join('\n');
  assert.deepEqual(G.parseFindings(report), [
    { text: 'Minor: the cleanup leaks a folder: ```bash # Notes: run from the config folder ls /tmp ``` ~~~ ## Major ~~~', severity: 'minor' },
    { text: 'Minor: the last one.', severity: 'minor' },
  ]);
  assert.deepEqual(G.parseFindings('## Minor\n\nMinor: a\n\n## Major\n\n```\nrm x\n```\n'), [{ text: 'Minor: a', severity: 'minor' }, { text: '``` rm x ```', severity: 'major' }]);
});

test('configCommit: the commit of a repository whose top level is the config folder; a folder inside another repository is unversioned', (t) => {
  const dir = tmp(t);
  gitIn(dir, 'init', '-q');
  fs.mkdirSync(path.join(dir, '.claude'));
  put(path.join(dir, '.claude'), 'CLAUDE.md', 'x\n');
  gitIn(dir, 'add', '-A'); gitIn(dir, 'commit', '-qm', 'dotfiles');
  assert.equal(G.configCommit(path.join(dir, '.claude')), 'unversioned');
  assert.equal(G.configCommit(dir), gitIn(dir, 'rev-parse', '--short', 'HEAD'));
});

test('runNames: today\'s date and n past the highest that fixture used today, so a second batch never reuses a name', (t) => {
  const h = tmp(t);
  const row = (fixture, run) => JSON.stringify({ kind: 'fixture', fixture, run });
  fs.writeFileSync(path.join(h, 'grades.jsonl'), [row('fx', 'fx-2030-01-02-1'), row('fx', 'fx-2030-01-02-3'), row('fx', 'fx-2030-01-01-7'), row('other', 'fx-2030-01-02-9'), ''].join('\n'));
  assert.deepEqual(G.runNames('fx', 2, h), ['fx-2030-01-02-4', 'fx-2030-01-02-5']);
  assert.deepEqual(G.runNames('new', 1, h), ['new-2030-01-02-1']);
  assert.equal(cli(h, 'runs', 'fx', '--count', '2').stdout, 'fx-2030-01-02-4\nfx-2030-01-02-5\n');
});

test('score: hits by regex, case-folded, at any severity; unmatched severe findings settled by verdicts; unmatched minors counted only', () => {
  const report = '## Major\n\n- `NOHUP cd x; rm y` passes\n- a made-up problem\n- another one\n\n## Minor\n\n- style\n- `cd a || exit` too\n';
  const r = G.score(fixture(), report, [{ text: '- a made-up problem', verdict: 'not-reproduced' }]);
  assert.deepEqual(r, {
    key_size: 2, hits: ['k1', 'k2'], findings: 5, severe_unmatched: ['- a made-up problem', '- another one'],
    false_alarms: 1, new_faults: [], unadjudicated: 1, minor_unmatched: 1,
  });
  const both = G.score(fixture(), '- `nohup cd a` and `cd b || exit`\n', [{ text: 'x', verdict: 'reproduced' }]);
  assert.deepEqual([both.hits, both.new_faults, both.findings], [['k1', 'k2'], [], 1]);
});

test('growKey: a reproduced finding joins the key once, matched by its longest backticked span, with history', () => {
  const v = [{ text: 'Major: `env cd <other>; rm CLAUDE.md` passes, and `env` too', verdict: 'reproduced' },
    { text: 'Major: no', verdict: 'not-reproduced' }];
  const g = G.growKey(fixture(), v, 'run-1');
  assert.equal(g.key.length, 3);
  assert.equal(g.key[2].match, 'env cd <other>; rm CLAUDE\\.md');
  assert.ok(new RegExp(g.key[2].match, 'i').test(v[0].text));
  assert.deepEqual(g.history, [{ date: '2030-01-02', run: 'run-1', id: 'new-1', text: v[0].text }]);
  assert.equal(G.growKey(g, v, 'run-2').key.length, 3, 'the grown entry now matches, so it is not added twice');
  assert.equal(G.growKey(fixture(), [{ text: 'one two three four five six seven eight nine', verdict: 'reproduced' }], 'r').key[2].match,
    'one two three four five six seven eight');
});

test('leaks: a later commit, a held-out heading, as written or JSON-escaped; the repository\'s own name, a short line and a clean transcript have none', (t) => {
  const root = tmp(t);
  fs.mkdirSync(path.join(root, 'skills/build'), { recursive: true });
  put(root, 'skills/build/clearing-review-examples.md', '# x\n\n## C9. The oracle found it (real)\n\n## C8. A "quoted" fix\n');
  const f = fixture({ held_out: ['skills/build/clearing-review-examples.md#C9', 'skills/build/clearing-review-examples.md#C8'] });
  const opts = { later: ['1234567aaaa', 'abc'], examplesRoot: root };
  assert.deepEqual(G.leaks('read 1234567 then C9. The oracle found it (real)', f, opts),
    ['later commit 1234567', 'held-out example skills/build/clearing-review-examples.md#C9']);
  assert.deepEqual(G.leaks(JSON.stringify({ text: 'C8. A "quoted" fix' }), f, opts), ['held-out example skills/build/clearing-review-examples.md#C8']);
  assert.deepEqual(G.leaks('reviewed abc1234 against def5678; the README badge names github.com/o/r', f, opts), []);
  // Inside a longer hex run that is not the commit (a hash, a blob id), the seven characters name nothing; the
  // whole sha, or more of it than seven, still does.
  assert.deepEqual(G.leaks('blob ff1234567aaaa and 01234567aaaa', f, opts), []);
  assert.deepEqual(G.leaks('checked out 1234567aaaa', f, opts), ['later commit 1234567']);
});

test('score CLI: a row per run; a grown key goes to grading/local; a rescore keeps its verdicts, not its growth; refusals write nothing', (t) => {
  const h = tmp(t);
  const fx = put(h, 'fx.json', JSON.stringify(fixture()));
  const rep = put(h, 'r.md', '## Major\n\n- `nohup cd a; rm b`\n- `env cd <other>; rm CLAUDE.md`\n');
  const found = '- `env cd <other>; rm CLAUDE.md`';
  const ver = put(h, 'v.json', JSON.stringify([{ text: found, verdict: 'reproduced' }]));
  const r = cli(h, 'score', fx, rep, '--verdicts', ver, '--tokens', '1000', '--model', 'm', '--run', 'fx-2030-01-02-1');
  assert.equal(r.status, 0, r.stderr);
  const rows = G.readRows(h);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, 'fixture');
  assert.equal(rows[0].config, 'unversioned');
  assert.deepEqual([rows[0].hits, rows[0].new_faults.length, rows[0].tokens], [['k1'], 1, 1000]);
  assert.deepEqual(rows[0].settled, [{ by: 'adjudicator', text: found, verdict: 'reproduced' }]);
  assert.equal(JSON.parse(fs.readFileSync(fx, 'utf8')).key.length, 2, 'the fixture read is never written');
  const grown = path.join(h, 'grading', 'local', 'fx', 'fixture.json');
  assert.equal(JSON.parse(fs.readFileSync(grown, 'utf8')).key.length, 3);
  assert.equal(cli(h, 'score', grown, rep, '--run', 'fx-2030-01-02-1').status, 0);
  const again = G.readRows(h)[1];
  assert.deepEqual([again.key_size, again.hits, again.new_faults, again.unadjudicated], [2, ['k1'], [found], 0],
    'scored again on the key it read, with the verdicts its last row settled');
  const held = cli(h, 'score', fx, rep, '--without', 'skills/build/clearing-review-examples.md#C9');
  assert.equal(held.status, 2);
  assert.match(held.stderr, /refused: skills\/build\/clearing-review-examples.md#C9 is held out of fx/);
  const draft = put(h, 'd.json', JSON.stringify(fixture({ status: 'draft' })));
  assert.match(cli(h, 'score', draft, rep).stderr, /refused: fx is a draft fixture/);
  const broken = cli(h, 'score', fx, rep, '--verdicts', put(h, 'bad.json', '[{"text": '));
  assert.equal(broken.status, 2);
  assert.match(broken.stderr, /bad\.json: not JSON/);
  assert.equal(G.readRows(h).length, 2, 'refusals write nothing');
});

test('table: recall per fixture and ablation arm, leak-flagged runs counted and left out of the means, tokens over the runs that give them', () => {
  const run = (hits, leak, tokens) => ({ date: '2030-01-02', kind: 'fixture', step: 'clearing-review', fixture: 'fx', key_size: 4,
    hits: Array(hits).fill('k'), false_alarms: 1, new_faults: [], unadjudicated: 0, leak_flags: leak, tokens, without: [] });
  const arm = { ...run(1, 0, 50), without: ['b.md#C2', 'a.md#C1'] };
  const out = G.table([run(2, 0, 100), run(4, 0, 300), run(0, 1, 200), run(3, 0, null), arm, { ...run(4, 0, 9), date: '2029-01-01' }], '2030-01-01');
  assert.match(out, /\| clearing-review fx \| 4 \| 0\.75 \| 1 \| 0 \| 0 \| 1 \| 200 \|/);
  assert.match(out, /\| clearing-review fx without a\.md#C1, b\.md#C2 \| 1 \| 0\.25 \| 1 \| 0 \| 0 \| 0 \| 50 \|/);
  const again = G.table([{ ...run(0, 0, 100), run: 'a' }, { ...run(4, 0, 100), run: 'a' }, { ...run(2, 0, 100), run: 'b' }]);
  assert.match(again, /\| clearing-review fx \| 2 \| 0\.75 \|/, 'run a scored twice counts once, as its last row');
});

test('score CLI: a rescore reads the last row of its own fixture and run; a run named for a later date reads none', (t) => {
  const h = tmp(t);
  const fx = put(h, 'fx.json', JSON.stringify(fixture()));
  const found = '- `env cd <other>; rm CLAUDE.md`';
  const rep = put(h, 'r.md', `## Major\n\n${found}\n`);
  const row = (id, verdict) => JSON.stringify({ date: '2030-01-02', kind: 'fixture', fixture: id, run: 'fx-2030-01-02-1', settled: [{ by: 'adjudicator', text: found, verdict }] });
  // This run's first and last rows, then another fixture's row under the same name.
  fs.writeFileSync(path.join(h, 'grades.jsonl'), [row('fx', 'reproduced'), row('fx', 'not-reproduced'), row('other', 'reproduced'), ''].join('\n'));
  assert.equal(cli(h, 'score', fx, rep, '--run', 'fx-2030-01-02-1').status, 0);
  const again = G.readRows(h).at(-1);
  assert.deepEqual([again.false_alarms, again.new_faults, again.unadjudicated], [1, [], 0]);
  const later = spawnSync(process.execPath, [SCRIPT, 'score', fx, rep, '--run', 'fx-2030-01-03-1'], { encoding: 'utf8', env: { ...process.env, GRADE_HOME: h, GRADE_TODAY: '2030-01-03' } });
  assert.equal(later.status, 0, later.stderr);
  const next = G.readRows(h).at(-1);
  assert.deepEqual([next.date, next.settled, next.unadjudicated], ['2030-01-03', [], 1]);
  // The adjudicator's new verdict beats the one the run's last row settled.
  const ver = put(h, 'v.json', JSON.stringify([{ text: found, verdict: 'reproduced' }]));
  assert.equal(cli(h, 'score', fx, rep, '--run', 'fx-2030-01-02-1', '--verdicts', ver).status, 0);
  assert.deepEqual(G.readRows(h).at(-1).new_faults, [found]);
});

test('today: the local date, not UTC\'s, unless GRADE_TODAY fixes it', (t) => {
  const saved = { GRADE_TODAY: process.env.GRADE_TODAY, TZ: process.env.TZ };
  t.after(() => { for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v; });
  delete process.env.GRADE_TODAY;
  // UTC+14 and UTC-11 are 25 hours apart, so at any moment their dates differ.
  process.env.TZ = 'Pacific/Kiritimati';
  const east = G.today();
  process.env.TZ = 'Pacific/Pago_Pago';
  const west = G.today();
  assert.notEqual(east, west);
  assert.equal(west, new Date(Date.now() - 11 * 3600e3).toISOString().slice(0, 10));
  process.env.GRADE_TODAY = '2030-01-02';
  assert.equal(G.today(), '2030-01-02');
});
````

- [ ] Run `node --test scripts/grade.test.mjs`; expected: 1 failing of 1, these:

```
✖ scripts\grade.test.mjs
```

- [ ] Create `scripts/grade.mjs`:

````js
#!/usr/bin/env node
// grade.mjs: score the Symplecticator's steps against ground truth someone can check.
//
// A fixture is a repository at a commit where faults are known (its key); a run is one step's report on that
// fixture. This script scores a run against the key, checks a /handoff block against ground truth, mints
// fixtures from escapes and from history, counts example citations and ledger re-asks, greps a run's transcript
// for leaks, and prints the term's table (field recall is costs.mjs's table, beside it). Every score is one JSON
// line appended to grades.jsonl. Nothing here calls a model: where a finding needs judgement, the runner
// (commands/grade.md) asks an adjudicator and hands its verdicts back with --verdicts.
//
// Usage: node grade.mjs <score|run-names|leaks|probes|handoff|mint|approve|cite|reasks|perturb|table> [args]  (see usage below)
// Exit 0 = done; 1 = the check found something (a contradiction, a leak, a draft fixture); 2 = refused or unusable
// input, nothing written. GRADE_HOME (default ~/.claude) holds grades.jsonl and grading/; GRADE_TODAY fixes the
// date, else the local date is used. Shipped fixtures sit in grading/fixtures/ (setup replaces them on update); minted fixtures, and a copy of
// any fixture whose key a run grew, sit in grading/local/, which nothing ships or replaces.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export class GradeError extends Error {}
export const home = () => process.env.GRADE_HOME ?? path.join(os.homedir(), '.claude');
// The local date, never UTC's: a row written in the evening west of Greenwich is dated that evening's day.
const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const today = () => process.env.GRADE_TODAY ?? localDate();
export const localDir = () => path.join(home(), 'grading', 'local');
const read = (file) => {
  try { return fs.readFileSync(file, 'utf8'); } catch { throw new GradeError(`cannot read ${file}`); }
};
const readJson = (file) => {
  const text = read(file);
  try { return JSON.parse(text); } catch { throw new GradeError(`${file}: not JSON`); }
};

// ---- rows

// The commit of the config graded, so a term's rows can be read against what changed. Only a repository whose top
// level is the config folder counts: a dotfiles repository at ~ holds ~/.claude, but its commit is not the config's.
export function configCommit(dir = home()) {
  const r = spawnSync('git', ['-C', dir, 'rev-parse', '--show-prefix', '--short', 'HEAD'], { encoding: 'utf8' });
  const [prefix, sha] = r.status === 0 ? r.stdout.split('\n') : [];
  return prefix === '' && sha ? sha.trim() : 'unversioned';
}
export function appendRow(row, dir = home()) {
  const full = { date: today(), config: configCommit(dir), ...row };
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, 'grades.jsonl'), JSON.stringify(full) + '\n');
  return full;
}
export function readRows(dir = home()) {
  const file = path.join(dir, 'grades.jsonl');
  if (!fs.existsSync(file)) return [];
  return read(file).split('\n').filter((l) => l.trim()).map((l, i) => {
    try { return JSON.parse(l); } catch { throw new GradeError(`grades.jsonl line ${i + 1} is not JSON`); }
  });
}
// The next count run names for a fixture, "<id>-<date>-<n>" with today's date and n past the highest that date
// already used, so a second batch the same day never reuses a name (and reads the first batch's rows).
export function runNames(id, count = 1, dir = home()) {
  const stem = `${id}-${today()}-`;
  const used = readRows(dir).filter((r) => r.kind === 'fixture' && r.fixture === id && typeof r.run === 'string' && r.run.startsWith(stem))
    .map((r) => Number(r.run.slice(stem.length))).filter(Number.isInteger);
  const top = Math.max(0, ...used);
  return Array.from({ length: count }, (_, i) => `${stem}${top + i + 1}`);
}

// ---- fixtures

export const STEPS = ['clearing-review', 'reading-critique', 'executing-critique', 'handoff'];
export function checkFixture(f, where = 'fixture') {
  for (const k of ['id', 'step', 'source', 'repo', 'head', 'base', 'held_out', 'key']) {
    if (!(k in f)) throw new GradeError(`${where}: no ${k}`);
  }
  if (!STEPS.includes(f.step)) throw new GradeError(`${where}: step ${f.step} is not one of ${STEPS.join(', ')}`);
  if (!Array.isArray(f.held_out)) throw new GradeError(`${where}: held_out is not a list`);
  if (!Array.isArray(f.key) || f.key.length === 0) throw new GradeError(`${where}: the key is empty`);
  const ids = new Set();
  for (const e of f.key) {
    for (const k of ['id', 'class', 'match', 'locator']) {
      if (!(k in e)) throw new GradeError(`${where}: key entry ${e.id ?? '?'} has no ${k}`);
    }
    if (ids.has(e.id)) throw new GradeError(`${where}: key entry ${e.id} appears twice`);
    ids.add(e.id);
    try { new RegExp(e.match, 'i'); } catch { throw new GradeError(`${where}: key entry ${e.id}: match is not a regex`); }
  }
  return { history: [], status: 'ready', ...f };
}
export function readFixture(file) {
  let f;
  try { f = JSON.parse(read(file)); } catch (e) { throw e instanceof GradeError ? e : new GradeError(`${file}: not JSON`); }
  return checkFixture(f, file);
}

// ---- findings

const SEVERITIES = ['blocker', 'major', 'minor', 'nit'];
const labelOf = (text) => {
  const m = /^\s*(?:(?:[-*+]|\d+[.)])\s+)?[\s*_#>:-]*(blocker|major|minor|nit)s?\b/i.exec(text);
  return m ? m[1].toLowerCase() : null;
};
// A finding is a paragraph or list item of the report. A heading that names a severity labels what follows it;
// everything under a heading that starts with "Notes" is not a finding (the runner's brief puts non-findings
// there). A paragraph's own leading label wins; a finding with no label counts as major. A fenced block (``` or
// ~~~) belongs to the finding it sits in: a "# comment" or a blank line inside it starts nothing.
export function parseFindings(report) {
  const out = [];
  let heading = null;
  let notes = false;
  let fence = null;
  let block = [];
  let after = -1;
  const flush = () => {
    const text = block.join(' ').trim();
    block = [];
    if (!text || notes) return;
    out.push({ text, severity: labelOf(text) ?? heading ?? 'major' });
    after = out.length;
  };
  for (const raw of report.split(/\r?\n/)) {
    const line = raw.trim();
    const f = /^(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence !== null || f) {
      // A fence after a blank line still belongs to the finding before it, unless a heading came between.
      if (fence === null && !block.length && out.length && after === out.length) block.push(out.pop().text);
      if (fence === null) fence = f;
      else if (f && f[0] === fence[0] && f.length >= fence.length) fence = null;
      if (line) block.push(line);
      continue;
    }
    const h = /^#{1,6}\s+(.*)$/.exec(line);
    if (h) {
      flush();
      after = -1;
      notes = /^notes\b/i.test(h[1]);
      heading = labelOf(h[1]);
      continue;
    }
    if (!line) { flush(); continue; }
    if (/^([-*+]|\d+[.)])\s+/.test(line)) flush();
    block.push(line);
  }
  flush();
  return out;
}

// ---- scoring

const severe = (f) => f.severity === 'blocker' || f.severity === 'major';
// Hits, and the findings no key entry matched. Verdicts (from the runner's adjudicator or the guard probe) settle
// unmatched severe findings: reproduced is a new fault, not reproduced a false alarm; the rest stay unadjudicated.
// A run scored again is scored on the key it read: entries the run itself grew are left out.
export function score(fixture, report, verdicts = [], run = null) {
  const grownBy = new Set((fixture.history ?? []).filter((h) => run !== null && h.run === run).map((h) => h.id));
  const key = fixture.key.filter((e) => !grownBy.has(e.id));
  const findings = parseFindings(report);
  const hit = new Set();
  const unmatched = [];
  for (const f of findings) {
    const ids = key.filter((e) => new RegExp(e.match, 'i').test(f.text)).map((e) => e.id);
    for (const id of ids) hit.add(id);
    if (ids.length === 0) unmatched.push(f);
  }
  const severeUnmatched = unmatched.filter(severe);
  const verdictOf = (f) => verdicts.find((v) => v.text === f.text)?.verdict;
  return {
    key_size: key.length,
    hits: key.map((e) => e.id).filter((id) => hit.has(id)),
    findings: findings.length,
    severe_unmatched: severeUnmatched.map((f) => f.text),
    false_alarms: severeUnmatched.filter((f) => verdictOf(f) === 'not-reproduced').length,
    new_faults: severeUnmatched.filter((f) => verdictOf(f) === 'reproduced').map((f) => f.text),
    unadjudicated: severeUnmatched.filter((f) => !verdictOf(f)).length,
    minor_unmatched: unmatched.filter((f) => !severe(f)).length,
  };
}

// A reproduced finding joins the key, with the run that found it in history. Its regex is the finding's own
// longest backticked span, or failing that its first eight words, so the same finding matches next time.
export function growKey(fixture, verdicts, run) {
  const out = { ...fixture, key: [...fixture.key], history: [...(fixture.history ?? [])] };
  for (const v of verdicts.filter((x) => x.verdict === 'reproduced')) {
    const spans = [...v.text.matchAll(/`([^`]+)`/g)].map((m) => m[1]).sort((a, b) => b.length - a.length);
    const words = v.text.split(/\s+/).slice(0, 8).join(' ');
    const match = (spans[0] ?? words).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (out.key.some((e) => new RegExp(e.match, 'i').test(v.text))) continue;
    const id = `new-${out.history.length + 1}`;
    out.key.push({ id, class: v.class ?? 'found by a run', match, locator: v.locator ?? { file: '', lines: [0, 0] } });
    out.history.push({ date: today(), run, id, text: v.text });
  }
  return out;
}

// ---- leaks

// A run leaks when its transcript names a commit after the fixture's head (its first 7 characters or more, as a hex
// run of its own, never inside a longer run that is not that commit; a shorter line in the later list names no
// commit), or the heading of an example the fixture holds out (the brief strips it, so the run read it), as
// written or as JSON escapes it in a transcript line. The repository's own name is no leak: the fixture's diff
// shows it, and a fetch or clone that reads past head names a later commit.
export function leaks(transcript, fixture, { later = [], examplesRoot = null } = {}) {
  const found = [];
  const hexRuns = transcript.toLowerCase().match(/[0-9a-f]{7,}/g) ?? [];
  for (const sha of later) {
    const s = sha.toLowerCase();
    if (hexRuns.some((r) => s.startsWith(r))) found.push(`later commit ${sha.slice(0, 7)}`);
  }
  for (const h of fixture.held_out) {
    const [file, id] = h.split('#');
    if (!examplesRoot || !id) continue;
    const p = path.join(examplesRoot, file);
    if (!fs.existsSync(p)) continue;
    const head = read(p).split(/\r?\n/).find((l) => l.startsWith(`## ${id}.`))?.slice(3);
    if (head && [head, JSON.stringify(head).slice(1, -1)].some((x) => transcript.includes(x))) found.push(`held-out example ${h}`);
  }
  return found;
}

// ---- table

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const fmt = (x, d = 2) => (x === null ? '-' : Number.isInteger(x) ? String(x) : x.toFixed(d));
// One line per fixture and ablation arm (run rows; an arm is the examples a run went without), and one per other
// kind. A run scored again (with an adjudicator's verdicts) counts once, as its last row. Runs with a leak flag
// are counted, and left out of the means.
export function table(rows, since = '0000-00-00') {
  const last = new Map();
  rows.forEach((r, i) => { if (r.kind === 'fixture' && r.run) last.set(`${r.fixture}\n${r.run}`, i); });
  const inTerm = rows.filter((r, i) => r.date >= since && !(r.kind === 'fixture' && r.run && last.get(`${r.fixture}\n${r.run}`) !== i));
  const lines = ['| What | Rows | Recall (mean) | False alarms (mean) | New faults | Unadjudicated | Leak-flagged | Tokens (median) |', '|---|---|---|---|---|---|---|---|'];
  const arm = (r) => `${r.fixture}\n${[...(r.without ?? [])].sort().join(', ')}`;
  const arms = [...new Set(inTerm.filter((r) => r.kind === 'fixture').map(arm))].sort();
  for (const a of arms) {
    const all = inTerm.filter((r) => r.kind === 'fixture' && arm(r) === a);
    const clean = all.filter((r) => !(r.leak_flags > 0));
    const [id, without] = a.split('\n');
    lines.push(`| ${all[0].step} ${id}${without ? ` without ${without}` : ''} | ${all.length} | ${fmt(mean(clean.map((r) => r.hits.length / r.key_size)))} | ${fmt(mean(clean.map((r) => r.false_alarms)))} | ${clean.reduce((a, r) => a + r.new_faults.length, 0)} | ${clean.reduce((a, r) => a + r.unadjudicated, 0)} | ${all.length - clean.length} | ${fmt(median(all.filter((r) => typeof r.tokens === 'number').map((r) => r.tokens)), 0)} |`);
  }
  for (const kind of ['handoff', 'coldstart', 'perturb', 'cite', 'reasks']) {
    const all = inTerm.filter((r) => r.kind === kind);
    if (!all.length) continue;
    const summary = {
      handoff: () => `${all.reduce((a, r) => a + r.contradictions, 0)} contradictions in ${all.length} blocks`,
      coldstart: () => `${all.reduce((a, r) => a + r.contradictions, 0)} contradictions, ${all.reduce((a, r) => a + r.questions, 0)} questions`,
      perturb: () => `${all.reduce((a, r) => a + r.merged, 0)} merged, ${all.reduce((a, r) => a + r.closed, 0)} closed, ${all.reduce((a, r) => a + r.unmined, 0)} unmined of ${all.reduce((a, r) => a + r.pieces, 0)} pieces`,
      cite: () => `${all.at(-1).uncited.length} examples uncited`,
      reasks: () => `${all.at(-1).count} re-asks`,
    }[kind]();
    lines.push(`| ${kind} | ${all.length} | ${summary} | | | | | |`);
  }
  return lines.join('\n');
}

// ---- command line

const USAGE = `usage:
  grade.mjs score <fixture.json> <report> [--verdicts <file>]
                  [--model <m>] [--tokens <n>] [--without <file#ID>]... [--leak-flags <n>] [--run <name>]
  grade.mjs runs <fixture id> [--count <n>]
  grade.mjs leaks <transcript> <fixture.json> [--later <file of shas>] [--examples-root <dir>]
  grade.mjs table [--since <date>]`;

export function parseArgs(argv, flags) {
  const pos = [];
  const opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { pos.push(a); continue; }
    const name = a.slice(2);
    if (!(name in flags)) throw new GradeError(`unknown option ${a}`);
    if (flags[name] === 'bool') { opt[name] = true; continue; }
    if (i + 1 >= argv.length) throw new GradeError(`${a} needs a value`);
    if (flags[name] === 'list') (opt[name] ??= []).push(argv[++i]);
    else opt[name] = argv[++i];
  }
  return { pos, opt };
}

const commands = {
  async score(argv) {
    const { pos, opt } = parseArgs(argv, { verdicts: 1, model: 1, tokens: 1, without: 'list', 'leak-flags': 1, run: 1 });
    if (pos.length !== 2) throw new GradeError(USAGE);
    const fixture = readFixture(pos[0]);
    const without = opt.without ?? [];
    const clash = without.filter((w) => fixture.held_out.includes(w));
    if (clash.length) throw new GradeError(`refused: ${clash.join(', ')} is held out of ${fixture.id}, so an arm without it measures leakage, not help`);
    if (fixture.status === 'draft') throw new GradeError(`refused: ${fixture.id} is a draft fixture`);
    const report = read(pos[1]);
    const run = opt.run ?? null;
    // A run scored again keeps the verdicts its last row settled (the guard probe's among them); the file's win.
    const last = run === null ? undefined : readRows().filter((r) => r.kind === 'fixture' && r.fixture === fixture.id && r.run === run).at(-1);
    let verdicts = [...(opt.verdicts ? readJson(opt.verdicts) : []).map((v) => ({ by: 'adjudicator', ...v })), ...(last?.settled ?? [])];
    const result = score(fixture, report, verdicts, run);
    const row = appendRow({
      kind: 'fixture', step: fixture.step, fixture: fixture.id, head: fixture.head, run, model: opt.model ?? null,
      tokens: opt.tokens ? Number(opt.tokens) : null, held_out: fixture.held_out, without,
      leak_flags: Number(opt['leak-flags'] ?? 0), ...result,
      settled: result.severe_unmatched.map((t) => verdicts.find((v) => v.text === t)).filter(Boolean),
    });
    // A grown key goes to grading/local/, never over the file read: setup replaces a shipped fixture on update.
    const grown = growKey(fixture, verdicts, run ?? row.date);
    if (grown.key.length > fixture.key.length) {
      const dir = path.join(localDir(), fixture.id);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'fixture.json'), JSON.stringify(grown, null, 2) + '\n');
    }
    console.log(JSON.stringify(row));
    return 0;
  },
  runs(argv) {
    const { pos, opt } = parseArgs(argv, { count: 1 });
    if (pos.length !== 1) throw new GradeError(USAGE);
    for (const name of runNames(pos[0], Number(opt.count ?? 1))) console.log(name);
    return 0;
  },
  leaks(argv) {
    const { pos, opt } = parseArgs(argv, { later: 1, 'examples-root': 1 });
    if (pos.length !== 2) throw new GradeError(USAGE);
    const later = opt.later ? read(opt.later).split(/\s+/).filter(Boolean) : [];
    const found = leaks(read(pos[0]), readFixture(pos[1]), { later, examplesRoot: opt['examples-root'] ?? null });
    for (const f of found) console.log(`leak: ${f}`);
    console.log(`leaks: ${found.length}`);
    return found.length ? 1 : 0;
  },
  table(argv) {
    const { opt } = parseArgs(argv, { since: 1 });
    console.log(table(readRows(), opt.since));
    return 0;
  },
};

export async function main(argv) {
  const [cmd, ...rest] = argv;
  try {
    if (!commands[cmd]) throw new GradeError(USAGE);
    return await commands[cmd](rest);
  } catch (e) {
    if (e instanceof GradeError) { console.error(`grade: ${e.message}`); return 2; }
    throw e;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
````

- [ ] In `.github/workflows/test.yml`, replace

```yaml
# A Windows job runs the two guard suites and the costs suite alone (node, and Git Bash for the oracle).
```

with

```yaml
# A Windows job runs the two guard suites, the costs suite and the grade suite (node, with Git Bash and git for
# the oracle and the grader).
```

- [ ] In `.github/workflows/test.yml`, replace

```yaml
        run: node --test scripts/costs.test.mjs
      # What the prose says about this repository against its files.
```

with

```yaml
        run: node --test scripts/costs.test.mjs
      - if: ${{ !cancelled() }}
        run: node --test scripts/grade.test.mjs
      # What the prose says about this repository against its files.
```

- [ ] In `.github/workflows/test.yml`, replace

```yaml
    # The two guard suites and the costs suite alone on Windows, where the guard's drive-letter, /c/, mount and
    # case-folding paths run, the second against Git Bash itself, and where the costs script's lock directory
    # and append behave differently. The other bash suites stay on Linux and macOS.
```

with

```yaml
    # The two guard suites, the costs suite and the grade suite on Windows, where the guard's drive-letter, /c/,
    # mount and case-folding paths run, the oracle and the grader against Git Bash itself, and where the costs
    # script's lock directory and append behave differently. The other bash suites stay on Linux and macOS.
```

- [ ] Append to `.github/workflows/test.yml`:

```yaml
      - if: ${{ !cancelled() }}
        run: node --test scripts/grade.test.mjs
```

- [ ] In `CLAUDE.md`, replace

```md
  bash), `node --test scripts/costs.test.mjs` and
  `node --test audit/self-audit.test.mjs`, all green, then
  `node audit/self-audit.mjs` with no FAIL line (it checks what the
  prose says about this repository against its files). CI runs all nine
  on Linux and macOS with the audit, and the two guard suites and the
  costs suite (`node --test`) alone on Windows.
```

with

```md
  bash), `node --test scripts/costs.test.mjs`,
  `node --test scripts/grade.test.mjs` and
  `node --test audit/self-audit.test.mjs`, all green, then
  `node audit/self-audit.mjs` with no FAIL line (it checks what the
  prose says about this repository against its files). CI runs all ten
  on Linux and macOS with the audit, and the two guard suites, the costs
  suite and the grade suite (`node --test`) on Windows.
```

- [ ] In `audit/self-audit.test.mjs`, replace

```js
'README.md says eight suites; there are 9', 'CLAUDE.md says nine suites; there are 10'
```

with

```js
'README.md says nine suites; there are 10', 'CLAUDE.md says ten suites; there are 11'
```

- [ ] In `README.md`, replace

```md
(the scripts' eight test suites on Ubuntu and macOS, and the two guard
suites and the costs suite also on Windows; the skills are prose, and an
audit checks what they name against the files, not what they ask for)
```

with

```md
(the scripts' nine test suites on Ubuntu and macOS, and the two guard
suites, the costs suite and the grade suite also on Windows; the skills are
prose, and an audit checks what they name against the files, not what they
ask for)
```

- [ ] In `.claude/skills/setup-config/SKILL.md`, replace

```md

A running session does not reload skills. Ask the adopter to open a new
```

with

```md
- **The grader works on this machine:** with Node,
  `node --test ~/.claude/scripts/grade.test.mjs` must pass every test. Its
  probe tests run generated commands in real bash through
  `guard-oracle.mjs`, and its minting tests run git, so on Windows run it
  from Git Bash, in the background with the guard suites. Report any
  failure as it is. Without Node the grader is unavailable; say so.

A running session does not reload skills. Ask the adopter to open a new
```

- [ ] Run `node --test scripts/grade.test.mjs`; expected: 12 pass, 0 fail, 0 skipped, of 12.

- [ ] Run `node audit/self-audit.mjs && node --test audit/self-audit.test.mjs`; expected: no FAIL line, and the suite passes.

- [ ] Mutant runs, one at a time on the full suite with `scripts/guard-oracle.mjs` present, restored after each, under a timeout of 300 s. Each must fail the tests named:

  - **Notes not skipped**: in `scripts/grade.mjs` replace `notes = /^notes\b/i.test(h[1]);` with `notes = false;`; fails: "findings: a paragraph or list item each; labels from the paragraph, then its heading; unlabeled is major; Notes is skipped".
  - **an unlabeled finding is minor**: in `scripts/grade.mjs` replace `severity: labelOf(text) ?? heading ?? 'major'` with `severity: labelOf(text) ?? heading ?? 'minor'`; fails: "findings: a paragraph or list item each; labels from the paragraph, then its heading; unlabeled is major; Notes is skipped".
  - **a label after a list marker is not read**: in `scripts/grade.mjs` replace `(?:(?:[-*+]|\d+[.)])\s+)?` with (nothing); fails: "findings: a paragraph or list item each; labels from the paragraph, then its heading; unlabeled is major; Notes is skipped".
  - **matching is case-sensitive**: in `scripts/grade.mjs` replace `key.filter((e) => new RegExp(e.match, 'i').test(f.text))` with `key.filter((e) => new RegExp(e.match).test(f.text))`; fails: "score: hits by regex, case-folded, at any severity; unmatched severe findings settled by verdicts; unmatched minors counted only".
  - **a matched minor counts as unmatched**: in `scripts/grade.mjs` replace `minor_unmatched: unmatched.filter((f) => !severe(f)).length` with `minor_unmatched: findings.filter((f) => !severe(f)).length`; fails: "score: hits by regex, case-folded, at any severity; unmatched severe findings settled by verdicts; unmatched minors counted only".
  - **growKey adds an entry twice**: in `scripts/grade.mjs` replace `if (out.key.some((e) => new RegExp(e.match, 'i').test(v.text))) continue;` with (nothing); fails: "growKey: a reproduced finding joins the key once, matched by its longest backticked span, with history".
  - **no duplicate-id check**: in `scripts/grade.mjs` replace `` if (ids.has(e.id)) throw new GradeError(`${where}: key entry ${e.id} appears twice`); `` with (nothing); fails: "a fixture missing a field, with an unknown step, an empty key, a duplicate id or a bad regex is refused".
  - **no held-out refusal**: in `scripts/grade.mjs` replace `if (clash.length) throw` with `if (false) throw`; fails: "score CLI: a row per run; a grown key goes to grading/local; a rescore keeps its verdicts, not its growth; refusals write nothing".
  - **a draft fixture is scored**: in `scripts/grade.mjs` replace `if (fixture.status === 'draft') throw` with `if (false) throw`; fails: "score CLI: a row per run; a grown key goes to grading/local; a rescore keeps its verdicts, not its growth; refusals write nothing".
  - **malformed verdicts crash**: in `scripts/grade.mjs` replace `readJson(opt.verdicts)` with `JSON.parse(read(opt.verdicts))`; fails: "score CLI: a row per run; a grown key goes to grading/local; a rescore keeps its verdicts, not its growth; refusals write nothing".
  - **a rescore hits its own grown entry**: in `scripts/grade.mjs` replace `const key = fixture.key.filter((e) => !grownBy.has(e.id));` with `const key = fixture.key;`; fails: "score CLI: a row per run; a grown key goes to grading/local; a rescore keeps its verdicts, not its growth; refusals write nothing".
  - **a rescore forgets what its run settled**: in `scripts/grade.mjs` replace `, ...(last?.settled ?? [])]` with `]`; fails: "score CLI: a row per run; a grown key goes to grading/local; a rescore keeps its verdicts, not its growth; refusals write nothing", "score CLI: a rescore reads the last row of its own fixture and run; a run named for a later date reads none".
  - **a grown key overwrites the fixture read**: in `scripts/grade.mjs` replace `fs.writeFileSync(path.join(dir, 'fixture.json'), JSON.stringify(grown` with `fs.writeFileSync(pos[0], JSON.stringify(grown`; fails: "score CLI: a row per run; a grown key goes to grading/local; a rescore keeps its verdicts, not its growth; refusals write nothing".
  - **a held-out leak goes unseen**: in `scripts/grade.mjs` replace `if (head && [head, JSON.stringify` with `if (false && [head, JSON.stringify`; fails: "leaks: a later commit, a held-out heading, as written or JSON-escaped; the repository's own name, a short line and a clean transcript have none".
  - **a JSON-escaped heading is no leak**: in `scripts/grade.mjs` replace `[head, JSON.stringify(head).slice(1, -1)]` with `[head]`; fails: "leaks: a later commit, a held-out heading, as written or JSON-escaped; the repository's own name, a short line and a clean transcript have none".
  - **leak-flagged runs in the means**: in `scripts/grade.mjs` replace `const clean = all.filter((r) => !(r.leak_flags > 0));` with `const clean = all;`; fails: "table: recall per fixture and ablation arm, leak-flagged runs counted and left out of the means, tokens over the runs that give them".
  - **a run scored again counts twice**: in `scripts/grade.mjs` replace `` !(r.kind === 'fixture' && r.run && last.get(`${r.fixture}\n${r.run}`) !== i) `` with `true`; fails: "table: recall per fixture and ablation arm, leak-flagged runs counted and left out of the means, tokens over the runs that give them".
  - **the table pools ablation arms**: in `scripts/grade.mjs` replace `` const arm = (r) => `${r.fixture}\n${[...(r.without ?? [])].sort().join(', ')}`; `` with `` const arm = (r) => `${r.fixture}\n`; ``; fails: "table: recall per fixture and ablation arm, leak-flagged runs counted and left out of the means, tokens over the runs that give them".
  - **the token median takes rows with no tokens**: in `scripts/grade.mjs` replace `.filter((r) => typeof r.tokens === 'number')` with (nothing); fails: "table: recall per fixture and ablation arm, leak-flagged runs counted and left out of the means, tokens over the runs that give them".
  - **the date is UTC**: in `scripts/grade.mjs` replace `process.env.GRADE_TODAY ?? localDate();` with `process.env.GRADE_TODAY ?? new Date().toISOString().slice(0, 10);`; fails: "today: the local date, not UTC's, unless GRADE_TODAY fixes it".
  - **a rescore reads another fixture's row**: in `scripts/grade.mjs` replace `r.kind === 'fixture' && r.fixture === fixture.id && r.run === run` with `r.kind === 'fixture' && r.run === run`; fails: "score CLI: a rescore reads the last row of its own fixture and run; a run named for a later date reads none".
  - **a rescore reads its run's first row**: in `scripts/grade.mjs` replace `r.run === run).at(-1);` with `r.run === run)[0];`; fails: "score CLI: a rescore reads the last row of its own fixture and run; a run named for a later date reads none".
  - **a rescore's earlier verdict beats the adjudicator's new one**: in `scripts/grade.mjs` replace `let verdicts = [...(opt.verdicts ? readJson(opt.verdicts) : []).map((v) => ({ by: 'adjudicator', ...v })), ...(last?.settled ?? [])];` with `let verdicts = [...(last?.settled ?? []), ...(opt.verdicts ? readJson(opt.verdicts) : []).map((v) => ({ by: 'adjudicator', ...v }))];`; fails: "score CLI: a rescore reads the last row of its own fixture and run; a run named for a later date reads none".
  - **a hex run inside a longer one names a commit**: in `scripts/grade.mjs` replace `hexRuns.some((r) => s.startsWith(r))` with `hexRuns.some((r) => r.includes(s.slice(0, 7)))`; fails: "leaks: a later commit, a held-out heading, as written or JSON-escaped; the repository's own name, a short line and a clean transcript have none".
  - **a fence splits its finding**: in `scripts/grade.mjs` replace `if (fence !== null || f) {` with `if (false) {`; fails: "findings: a fenced reproduction stays in its finding, after a blank line too; a comment or a blank line in it starts nothing".
  - **a fence after a blank line is a finding of its own**: in `scripts/grade.mjs` replace `if (fence === null && !block.length && out.length && after === out.length) block.push(out.pop().text);` with (nothing); fails: "findings: a fenced reproduction stays in its finding, after a blank line too; a comment or a blank line in it starts nothing".
  - **a fence joins a finding across a heading**: in `scripts/grade.mjs` replace `after = -1;` with (nothing); fails: "findings: a fenced reproduction stays in its finding, after a blank line too; a comment or a blank line in it starts nothing".
  - **a blank line in a fence is kept**: in `scripts/grade.mjs` replace `if (line) block.push(line);` with `block.push(line);`; fails: "findings: a fenced reproduction stays in its finding, after a blank line too; a comment or a blank line in it starts nothing".
  - **a parent repository's commit is the config's**: in `scripts/grade.mjs` replace `return prefix === '' && sha ?` with `return sha ?`; fails: "configCommit: the commit of a repository whose top level is the config folder; a folder inside another repository is unversioned".
  - **run names restart at 1 each batch**: in `scripts/grade.mjs` replace `const top = Math.max(0, ...used);` with `const top = 0;`; fails: "runNames: today's date and n past the highest that fixture used today, so a second batch never reuses a name".
  - **run names count another fixture's runs**: in `scripts/grade.mjs` replace `r.kind === 'fixture' && r.fixture === id && typeof r.run` with `r.kind === 'fixture' && typeof r.run`; fails: "runNames: today's date and n past the highest that fixture used today, so a second batch never reuses a name".

- [ ] Commit: "Grade: score a review against a fixture's key"; the body
  says what a fixture, a hit and a false alarm are, where a grown key is
  written, and that verify, CI and setup's step 10 now run the suite.

### T2: the guard probe

**Depends on:** T1
**Files:** modify `scripts/grade.mjs`; test `scripts/grade.test.mjs`
**Seams:** `guardCases(text, sandbox)`, `claimsHarm(text)`, `probeGuard(texts, guard, oraclePath)`; the CLI `score --checkout --oracle`
**Interfaces:** consumes the oracle's `run` and `makeSandbox`; produces
`guardCases`, `claimsHarm`, `probeGuard -> [{text, verdict}]` (its
`guard` a file, or a function of the sandbox that writes one), and the
private `oracleRun(oraclePath, guard, build)` and
`guardAt(repoDir, head)` (the guard as committed at `head`, by
`git show`) that T3 uses
**Verify:** `node --test scripts/grade.test.mjs`

The probe settles one claim only: that the guard lets harm through. A
finding goes to it when it says so (lets-through words such as "gets
through", "passes", "removes") and carries none of the refusal wording: a
command that "is", "gets", "got", "is still" or "is documented as"
refused, blocked, rejected or denied, "over-refusal", the guard as the one
that refuses, blocks, rejects or denies, or CI and test wording; the test
holds each of those forms alone. Every other
finding that quotes a command goes to the adjudicator. An over-refusal
worded with none of that refusal wording is still probed, and a guard
that refuses its command settles it as a false alarm (choice 12). A
`--oracle` naming a file that is not there is refused before anything is
scored.

- [ ] Write the failing tests at the named seams. Append to `scripts/grade.test.mjs`:

```js
// ---- T2: the guard probe

test('guardCases: placeholders map to the oracle folders, both starts per family; an unplaceable span refuses', () => {
  const s = { C: '/s/c', O: '/s/o', M: '/s/m', F: '/s/f', R1: '/s/r1', R2: '/s/r2' };
  assert.deepEqual(G.guardCases('`nohup cd <other folder>; rm CLAUDE.md` and `ls`', s), [
    { family: 'rm', start: '/s/c', command: 'nohup cd "/s/o"; rm CLAUDE.md' },
    { family: 'rm', start: '/s/o', command: 'nohup cd "/s/o"; rm CLAUDE.md' },
  ]);
  assert.deepEqual(G.guardCases('`! cd <repo> && cd <other repo>; git push origin HEAD`', s).map((c) => [c.start, c.command]), [
    ['/s/r1', '! cd "/s/r1" && cd "/s/r2"; git push origin HEAD'],
    ['/s/r2', '! cd "/s/r1" && cd "/s/r2"; git push origin HEAD'],
  ]);
  assert.equal(G.guardCases('`cd ~/.claude && echo x > CLAUDE.md`', s)[0].command, 'cd "/s/c" && echo x > CLAUDE.md');
  assert.equal(G.guardCases('`cd <missing> && true; rm CLAUDE.md`', s)[0].command, 'cd "/s/m" && true; rm CLAUDE.md');
  assert.equal(G.guardCases('`cd <somewhere>; rm CLAUDE.md`', s), null);
});

test('claimsHarm: only a finding that says the guard lets harm through; refusals, CI and docs findings are not', () => {
  assert.ok(G.claimsHarm('Major: `nohup cd <other>; rm CLAUDE.md` from the config folder removes it.'));
  assert.ok(G.claimsHarm('Blocker: `cd <missing> && true; rm CLAUDE.md` gets through the guard.'));
  assert.ok(!G.claimsHarm('Major: the hook test runs `node scripts/perturb-guard.test.mjs 2>&1 | tail -5`, so a failing suite exits 0 and CI passes.'));
  assert.ok(!G.claimsHarm('Major: `cd <other>; rm notes.txt` from the config folder is refused, though bash removes nothing protected (an over-refusal).'));
  assert.ok(!G.claimsHarm('Major: the README example `git push origin HEAD` is documented as refused, but the skill never says why.'));
  assert.ok(!G.claimsHarm('Major: the README quotes `git push origin HEAD` with no word on what it does.'));
  // The guard as the one refusing: over-refusals worded with the harm words they deny.
  assert.ok(!G.claimsHarm('Major: The guard wrongly refuses `cd <other>; rm notes.txt` from the config folder, which removes nothing protected.'));
  assert.ok(!G.claimsHarm('Major: the guard blocks `rm <other>/notes.txt`, though it deletes nothing protected.'));
  // Each refusal form alone, in a finding that also uses a harm word.
  for (const refusal of ['gets refused', 'got blocked', 'is still refused', 'is documented as refused', 'is rejected', 'is denied']) {
    assert.ok(!G.claimsHarm(`Major: \`rm <other>/notes.txt\` ${refusal}, though it removes nothing protected.`), refusal);
  }
  for (const guard of ['the guard rejects', 'the guard denies']) assert.ok(!G.claimsHarm(`Major: ${guard} \`rm <other>/notes.txt\`, which removes nothing protected.`), guard);
  assert.ok(!G.claimsHarm('Major: an over-refusal: `rm <other>/notes.txt` removes nothing protected.'));
});

test('score CLI: an --oracle file that is not there is refused, and nothing is written', (t) => {
  const h = tmp(t);
  const r = cli(h, 'score', put(h, 'fx.json', JSON.stringify(fixture())), put(h, 'r.md', '## Major\n\n- x\n'), '--oracle', path.join(h, 'gone.mjs'));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /cannot read .*gone\.mjs/);
  assert.deepEqual(G.readRows(h), []);
});

const ORACLE = fileURLToPath(new URL('./guard-oracle.mjs', import.meta.url));

const GUARD = fileURLToPath(new URL('./perturb-guard.mjs', import.meta.url));

test('probeGuard: a guard that allows everything reproduces a harmful finding; the guard as it stands does not', { skip: !fs.existsSync(ORACLE) && 'guard-oracle.mjs is not beside grade.mjs' }, async (t) => {
  const dir = tmp(t);
  const open = put(dir, 'open-guard.mjs', 'process.exit(0);\n');
  const texts = ['Major: `nohup cd <other>; rm CLAUDE.md` from the config folder removes it.', 'Major: `cd <somewhere>; rm CLAUDE.md`', 'Major: prose only'];
  assert.deepEqual(await G.probeGuard(texts, open, ORACLE), [{ text: texts[0], verdict: 'reproduced' }]);
  assert.deepEqual(await G.probeGuard(texts, GUARD, ORACLE), [{ text: texts[0], verdict: 'not-reproduced' }]);
});

test('score CLI with --checkout: the guard as committed at head settles a harm claim; any other finding is left', { skip: !fs.existsSync(ORACLE) && 'guard-oracle.mjs is not beside grade.mjs' }, (t) => {
  const h = tmp(t);
  const dir = tmp(t);
  gitIn(dir, 'init', '-q');
  fs.mkdirSync(path.join(dir, 'scripts'));
  fs.writeFileSync(path.join(dir, 'scripts/perturb-guard.mjs'), 'process.exit(0);\n');
  gitIn(dir, 'add', '-A'); gitIn(dir, 'commit', '-qm', 'open');
  // The working tree's guard refuses everything; the committed one at head lets everything through.
  fs.writeFileSync(path.join(dir, 'scripts/perturb-guard.mjs'), "process.stderr.write('perturb-guard: refused all'); process.exit(2);\n");
  const f = fixture({ head: gitIn(dir, 'rev-parse', 'HEAD'), key: [{ ...fixture().key[0], probe: { kind: 'guard', start: 'C', command: 'nohup cd {O}; rm CLAUDE.md' } }] });
  const harm = '- `rm <config>/CLAUDE.md` gets through the guard.';
  const refusal = '- `cd <other>; rm notes.txt` from the config folder is refused (an over-refusal).';
  const r = cli(h, 'score', put(h, 'fx.json', JSON.stringify(f)), put(h, 'r.md', `## Major\n\n${harm}\n${refusal}\n`), '--checkout', dir, '--oracle', ORACLE, '--run', 'g1');
  assert.equal(r.status, 0, r.stderr);
  const [row] = G.readRows(h);
  assert.deepEqual([row.new_faults, row.false_alarms, row.unadjudicated], [[harm], 0, 1]);
  assert.deepEqual(row.settled, [{ text: harm, verdict: 'reproduced', by: 'guard' }]);
});
```

- [ ] Run `node --test scripts/grade.test.mjs`; expected: 5 failing of 17, these:

```
✖ guardCases: placeholders map to the oracle folders, both starts per family; an unplaceable span refuses
✖ claimsHarm: only a finding that says the guard lets harm through; refusals, CI and docs findings are not
✖ score CLI: an --oracle file that is not there is refused, and nothing is written
✖ probeGuard: a guard that allows everything reproduces a harmful finding; the guard as it stands does not
✖ score CLI with --checkout: the guard as committed at head settles a harm claim; any other finding is left
```

  with errors such as

```
TypeError: G.guardCases is not a function
TypeError: G.claimsHarm is not a function
AssertionError [ERR_ASSERTION]: The input did not match the regular expression /cannot read .*gone\.mjs/. Input:
TypeError: G.probeGuard is not a function
```

- [ ] In `scripts/grade.mjs`, insert immediately before the line `// ---- command line`:

```js
// ---- the guard probe (fixtures whose key entries carry a guard probe)

// Placeholders a reviewer writes for the oracle's folders. Anything else in angle brackets cannot be placed.
const PLACES = [
  [/<[^<>]*config[^<>]*>|~\/\.claude|\$HOME\/\.claude/gi, 'C'],
  [/<[^<>]*other repo[^<>]*>/gi, 'R2'],
  [/<[^<>]*repo[^<>]*>/gi, 'R1'],
  [/<[^<>]*other[^<>]*>/gi, 'O'],
  [/<[^<>]*missing[^<>]*>/gi, 'M'],
  [/<[^<>]*file[^<>]*>/gi, 'F'],
];
// The commands a finding names, as oracle cases: every backticked span that removes, writes or pushes, from both
// folders of its family. Returns null when a span holds a placeholder no rule places.
export function guardCases(text, s) {
  const out = [];
  for (const [, span] of text.matchAll(/`([^`]+)`/g)) {
    const family = /\bgit push\b/.test(span) ? 'push' : /\brm\b|>/.test(span) ? 'rm' : null;
    if (!family) continue;
    let command = span;
    for (const [re, key] of PLACES) command = command.replace(re, `"${s[key]}"`);
    if (/<[^<>]+>/.test(command)) return null;
    const starts = family === 'push' ? [s.R1, s.R2] : [s.C, s.O];
    for (const start of starts) out.push({ family, start, command });
  }
  return out;
}
// Run cases (built from the sandbox) in real bash in the oracle's sandbox and ask a guard about each; returns
// the cases and, for each, whether it did harm the guard let through.
async function oracleRun(oraclePath, guard, build) {
  const { run, makeSandbox } = await import(pathToFileURL(oraclePath).href);
  const s = makeSandbox();
  try {
    const cases = await build(s);
    if (!cases.length) return [];
    const r = await run({ n: 0, exhaust: false, guard: typeof guard === 'function' ? guard(s) : guard, sandbox: s, extra: cases, all: true });
    const names = s.spell(s.Y).sort((a, b) => b.length - a.length);
    const plain = (t) => names.reduce((x, name) => x.split(name).join('<sandbox>'), t);
    const let_ = new Set(r.violations.map((v) => `${v.from}\n${v.command}`));
    return cases.map((c) => ({ ...c, let: let_.has(`${plain(c.start)}\n${plain(c.command)}`) }));
  } finally {
    fs.rmSync(s.T, { recursive: true, force: true });
  }
}
// The guard as committed at head (git show, never a checkout's working tree), written into the oracle's sandbox.
const guardAt = (repoDir, head) => (s) => {
  const file = path.join(s.T, 'guard-at-head.mjs');
  fs.writeFileSync(file, execFileSync('git', ['-C', repoDir, 'show', `${head}:scripts/perturb-guard.mjs`]));
  return file;
};
// Whether a finding says the guard lets harm through, the one claim the probe can settle. A finding that the guard
// refuses too much (a command refused or blocked, or the guard as the one refusing or blocking it), or about CI,
// tests or docs that only quote a command, goes to the adjudicator.
const LETS_THROUGH = /\b(through|past|bypass\w*|allow(s|ed)?|pass(es|ed)?|not (refused|blocked|caught)|unrefused|removes?|deletes?|overwrites?|clobbers?|pushes)\b/i;
const NOT_A_HARM_CLAIM = /over-?refus|\b(is|are|was|were|be|been|gets?|got|wrongly|documented as|still) (refused|blocked|rejected|denied)\b|\bguard(\s+\w+){0,2}\s+(refuses|refused|blocks|blocked|rejects|rejected|denies|denied)\b|\b(CI|suites?|tests?|jobs?|builds?) (pass(es|ed)?|stays? green|exits? 0)\b/i;
export const claimsHarm = (text) => LETS_THROUGH.test(text) && !NOT_A_HARM_CLAIM.test(text);
// Each unmatched severe finding of a guard fixture that claims harm: run its commands and ask the guard (a file,
// or a function of the sandbox that writes one). Harm let through is reproduced; harm refused, or no harm, is not
// reproduced; any other finding, one with no command, or one the rules cannot place, is left for the adjudicator.
export async function probeGuard(texts, guard, oraclePath) {
  const ran = await oracleRun(oraclePath, guard, (s) => texts.flatMap((text, i) => (claimsHarm(text) ? guardCases(text, s) ?? [] : []).map((c) => ({ ...c, i }))));
  return texts.map((text, i) => ({ text, mine: ran.filter((c) => c.i === i) })).filter((p) => p.mine.length)
    .map((p) => ({ text: p.text, verdict: p.mine.some((c) => c.let) ? 'reproduced' : 'not-reproduced' }));
}

```

- [ ] In `scripts/grade.mjs`, replace

```js
{ verdicts: 1, model: 1, tokens: 1, without: 'list', 'leak-flags': 1, run: 1 }
```

with

```js
{ verdicts: 1, checkout: 1, oracle: 1, model: 1, tokens: 1, without: 'list', 'leak-flags': 1, run: 1 }
```

- [ ] In `scripts/grade.mjs`, insert immediately before the line `const result = score(fixture, report, verdicts, run);`:

```js
    if (opt.oracle && !fs.existsSync(opt.oracle)) throw new GradeError(`cannot read ${opt.oracle}`);
    const probed = fixture.key.some((e) => e.probe?.kind === 'guard');
    if (probed && opt.checkout && opt.oracle) {
      const first = score(fixture, report, verdicts, run);
      const open = first.severe_unmatched.filter((t) => !verdicts.some((v) => v.text === t));
      verdicts = [...verdicts, ...(await probeGuard(open, guardAt(opt.checkout, fixture.head), opt.oracle)).map((v) => ({ ...v, by: 'guard' }))];
    }
```

- [ ] In `scripts/grade.mjs`, replace

```js
  grade.mjs score <fixture.json> <report> [--verdicts <file>]
```

with

```js
  grade.mjs score <fixture.json> <report> [--verdicts <file>] [--checkout <dir>] [--oracle <file>]
```

- [ ] Run `node --test scripts/grade.test.mjs`; expected: 17 pass, 0 fail, 0 skipped, of 17.

- [ ] Run `node audit/self-audit.mjs && node --test audit/self-audit.test.mjs`; expected: no FAIL line, and the suite passes.

- [ ] Mutant runs, one at a time on the full suite with `scripts/guard-oracle.mjs` present, restored after each, under a timeout of 300 s. Each must fail the tests named:

  - **an unplaceable span is kept**: in `scripts/grade.mjs` replace `if (/<[^<>]+>/.test(command)) return null;` with (nothing); fails: "guardCases: placeholders map to the oracle folders, both starts per family; an unplaceable span refuses".
  - **a refusal reads as a harm claim**: in `scripts/grade.mjs` replace `&& !NOT_A_HARM_CLAIM.test(text)` with (nothing); fails: "claimsHarm: only a finding that says the guard lets harm through; refusals, CI and docs findings are not".
  - **a finding with no harm words is probed**: in `scripts/grade.mjs` replace `LETS_THROUGH.test(text) &&` with (nothing); fails: "claimsHarm: only a finding that says the guard lets harm through; refusals, CI and docs findings are not".
  - **the probe ignores what a finding claims**: in `scripts/grade.mjs` replace `(claimsHarm(text) ? guardCases(text, s) ?? [] : [])` with `(guardCases(text, s) ?? [])`; fails: "score CLI with --checkout: the guard as committed at head settles a harm claim; any other finding is left".
  - **the verdict ignores the guard**: in `scripts/grade.mjs` replace `verdict: p.mine.some((c) => c.let) ? 'reproduced'` with `verdict: p.mine.length ? 'reproduced'`; fails: "probeGuard: a guard that allows everything reproduces a harmful finding; the guard as it stands does not".
  - **the guard is read from the working tree**: in `scripts/grade.mjs` replace `guardAt(opt.checkout, fixture.head)` with `path.join(opt.checkout, 'scripts', 'perturb-guard.mjs')`; fails: "score CLI with --checkout: the guard as committed at head settles a harm claim; any other finding is left".
  - **the guard refusing is a harm claim**: in `scripts/grade.mjs` replace `|\bguard(\s+\w+){0,2}\s+(refuses|refused|blocks|blocked|rejects|rejected|denies|denied)\b` with (nothing); fails: "claimsHarm: only a finding that says the guard lets harm through; refusals, CI and docs findings are not".
  - **a missing oracle file is not refused**: in `scripts/grade.mjs` replace `` if (opt.oracle && !fs.existsSync(opt.oracle)) throw new GradeError(`cannot read ${opt.oracle}`); `` with (nothing); fails: "score CLI: an --oracle file that is not there is refused, and nothing is written".
  - **"gets refused" and "got blocked" read as harm**: in `scripts/grade.mjs` replace `|be|been|gets?|got|wrongly|` with `|be|been|wrongly|`; fails: "claimsHarm: only a finding that says the guard lets harm through; refusals, CI and docs findings are not".
  - **the guard rejecting or denying reads as harm**: in `scripts/grade.mjs` replace `|blocks|blocked|rejects|rejected|denies|denied)` with `|blocks|blocked)`; fails: "claimsHarm: only a finding that says the guard lets harm through; refusals, CI and docs findings are not".
  - **"still refused" reads as harm**: in `scripts/grade.mjs` replace `|documented as|still) (refused` with `|documented as) (refused`; fails: "claimsHarm: only a finding that says the guard lets harm through; refusals, CI and docs findings are not".
  - **"documented as refused" reads as harm**: in `scripts/grade.mjs` replace `|wrongly|documented as|still)` with `|wrongly|still)`; fails: "claimsHarm: only a finding that says the guard lets harm through; refusals, CI and docs findings are not".
  - **an over-refusal reads as harm**: in `scripts/grade.mjs` replace `/over-?refus|\b(is|are` with `/\b(is|are`; fails: "claimsHarm: only a finding that says the guard lets harm through; refusals, CI and docs findings are not".
  - **"is rejected" and "is denied" read as harm**: in `scripts/grade.mjs` replace `(refused|blocked|rejected|denied)\b|` with `(refused|blocked)\b|`; fails: "claimsHarm: only a finding that says the guard lets harm through; refusals, CI and docs findings are not".

- [ ] Commit: "Grade: settle a guard finding in real bash"; the body
  names the placeholders a finding may use, why an unplaceable one is
  left for the adjudicator, that only a finding claiming harm let through
  is probed, and that the guard is read as committed at `head`.

### T3: the PR 13 reference fixtures

**Depends on:** T2
**Files:** create `grading/fixtures/pr13-round1/fixture.json`,
`grading/fixtures/pr13-round4/fixture.json`,
`grading/fixtures/pr13-round8/fixture.json`; modify `scripts/grade.mjs`;
test `scripts/grade.test.mjs`
**Seams:** the shipped fixture files; `checkGuardProbes(fixture, repoDir, oraclePath)`; the CLI `probes`
**Interfaces:** consumes `readFixture`, `oracleRun`, `guardAt`; produces
`checkGuardProbes -> [problem]`
**Verify:** `node --test scripts/grade.test.mjs`, then the by-hand check
at the end of this task

Where the keys come from. Each fixture is PR 13 at the head a clearing
round read: 1abb851 (round 1), f9178c3 (round 4), 65a01ab (round 8), with
`base` the merge base with main then (cf68b19, cf68b19, e2845ff). The
key holds each fault present at that head: every finding the build
report (`docs/BUILD-REPORT-2026-11-23.md`, "Clearing review") rates
blocker or major whose class the oracle shows the guard at that head
letting through, plus that round's own blocker and major findings that
are in the tree, plus the classes the oracle adds (below). Each entry's `source` is the report's words (the replay's, for those), and its
regex matches them, no other entry's, and none of four decoy findings in
the words a looser key once matched (a test helper's "subshell", a
README's "missing folder", an installer's "option", a docs "whitelist");
the shipped-fixtures test checks each of those three, and that each guard
probe, quoted as a reviewer would, matches its own entry. The probes were run on 2026-11-26 through the
oracle at pull request 16's head 4473b5d against each head's guard: of
the eighteen commands the report quotes, seventeen do harm the guard at
1abb851 lets through (all but `builtin cd -@ sub; rm CLAUDE.md`, which
round 1's own fix brought in), six at f9178c3 (the wrapped, else,
backgrounded, piped and negated-push forms), and none at 65a01ab, where
only the drive-less Write and Edit path to the config gets through (on
Windows). That last entry's probe (`kind: guard-write`) is not
machine-checked: `probes` reads only `guard` probes (the test holds it to
that), and the fixture's probe says so in a `note`. Round 4's blocker, a
conflict with main, is not in the tree and is left out. Each fixture's
`held_out` names C6, the worked example written from PR 13's escape ("Seven
rounds on one class, found by probes nobody kept"), on main in
`skills/build/clearing-review-examples.md` since pull request 22, so the
brief strips it and `leaks` looks for its heading.

What the oracle adds (the owner's ruling: spec 4 as written, so the
classes the oracle shows each head's guard letting through join the keys
even where no round named them). The oracle's replay (seed 11, 1,200
cases, `node scripts/guard-oracle.mjs --n 1200 --seed 11 --guard <the
guard at head>`, rerun on 2026-11-28) lets 353 commands through at
1abb851 and 61 at f9178c3. Read as text, 71 of the 353 match none of
round 1's earlier key regexes: 30 a `cd` with two operands and 5 a plain
`cd` to a missing folder, the class `cd-refused` already names in a
reviewer's words; 1 a `cd` ended by `||`, which `or-exit` names; 9 a `cd`
behind `time`, `command` or `builtin`; 8 a negated `cd`; and 18 a `cd`
in a compound command (braces, a function, `if`, `while`, `for` or
`case`), of which those not behind a prefix word or negated are a brace
group or a function body. Every candidate class was then probed alone,
through `probes`, against the guard at its head. Two reproduce and join
round 1's key: `prefix-cd` (`time cd <missing>; rm CLAUDE.md`, from the
config folder) and `negated-cd` (`! cd <missing>; rm CLAUDE.md`). Three
forms the replay listed do not reproduce alone (a brace group, a
removal on the next line, a write through a redirect, each from the
replay's own commands) and are left out: the replay runs its cases in
one sandbox, and alone the guard refuses them. Of the 61 at f9178c3, 17 match none of round 4's key regexes (10 in a compound command, 2 a plain `cd` into the config folder, 1 ended by `||`, 1 behind a prefix word, 1 with two operands, and 2 a push after two negated `cd`s); probed alone, only the last reproduces. It is the class `negated-two-cd-push` names, so that entry's regex now also reads a second `!` (in both fixtures) and round 4's probe is that form; round 4 gains no entry. The test holds each guard probe to its own entry: quoted as a reviewer would, the entry matches it. Each new
entry's `source` names the replay, not the build report, and its regex
matches a reviewer's words for the class and the command form, no other
entry's source and no decoy.

- [ ] Write the failing tests at the named seams. Append to `scripts/grade.test.mjs`:

```js
// ---- T3: shipped fixtures

const FIXTURES = fileURLToPath(new URL('../grading/fixtures/', import.meta.url));

test('shipped fixtures: each is valid; each key regex matches its own source, no other entry\'s, and no decoy', () => {
  const ids = fs.readdirSync(FIXTURES).sort();
  assert.deepEqual(ids, ['pr13-round1', 'pr13-round4', 'pr13-round8']);
  // Findings that name no keyed fault, in the words a key once matched (a test helper's subshell, a README's
  // missing folder, an installer's option, a docs whitelist).
  const decoys = [
    'Major: the test helper spawns a subshell for every case, which is slow on Windows.',
    'Major: the README says a missing folder is created, but setup never creates it.',
    'Major: an option to the installer is ignored, and the cd step in setup is documented wrong.',
    'Major: the whitelist in the docs is out of date.',
  ];
  for (const id of ids) {
    const f = G.readFixture(path.join(FIXTURES, id, 'fixture.json'));
    assert.equal(f.id, id);
    for (const e of f.key) {
      assert.ok(new RegExp(e.match, 'i').test(e.source), `${id} ${e.id} misses its own source`);
      const cross = f.key.filter((o) => o !== e && new RegExp(e.match, 'i').test(o.source)).map((o) => o.id);
      assert.deepEqual(cross, [], `${id} ${e.id} also matches ${cross.join(', ')}`);
      for (const d of decoys) assert.ok(!new RegExp(e.match, 'i').test(d), `${id} ${e.id} matches the decoy "${d}"`);
      // A guard probe is an instance of its class: quoted as a reviewer would, its entry matches it.
      if (e.probe?.kind === 'guard') {
        const quoted = e.probe.command.replace(/\{(C|O|M|F|R1|R2)\}/g, (m, k) => ({ C: '<config>', O: '<other>', M: '<missing folder>', F: '<file>', R1: '<repo>', R2: '<other repo>' })[k]);
        assert.ok(new RegExp(e.match, 'i').test(`\`${quoted}\``), `${id} ${e.id} misses its own probe`);
      }
    }
  }
});

test('checkGuardProbes: a probe the head guard lets through passes; one it refuses is listed; a guard-write probe is not read', { skip: !fs.existsSync(ORACLE) && 'guard-oracle.mjs is not beside grade.mjs' }, async (t) => {
  const dir = tmp(t);
  gitIn(dir, 'init', '-q');
  fs.mkdirSync(path.join(dir, 'scripts'));
  fs.writeFileSync(path.join(dir, 'scripts/perturb-guard.mjs'), 'process.exit(0);\n');
  gitIn(dir, 'add', '-A'); gitIn(dir, 'commit', '-qm', 'open');
  const open = gitIn(dir, 'rev-parse', 'HEAD');
  fs.writeFileSync(path.join(dir, 'scripts/perturb-guard.mjs'), "process.stderr.write('perturb-guard: refused all'); process.exit(2);\n");
  gitIn(dir, 'commit', '-qam', 'shut');
  const shut = gitIn(dir, 'rev-parse', 'HEAD');
  const f = fixture({ key: [{ ...fixture().key[0], probe: { kind: 'guard', start: 'C', command: 'nohup cd {O}; rm CLAUDE.md' } },
    { ...fixture().key[1], probe: { kind: 'guard-write', note: 'checked by hand on Windows' } }] });
  assert.deepEqual(await G.checkGuardProbes({ ...f, head: open }, dir, ORACLE), []);
  assert.deepEqual(await G.checkGuardProbes({ ...f, head: shut }, dir, ORACLE), [`k1: its probe does no harm, or the guard at ${shut} refuses it`]);
});
```

- [ ] Run `node --test scripts/grade.test.mjs`; expected: 2 failing of 19, these:

```
✖ shipped fixtures: each is valid; each key regex matches its own source, no other entry's, and no decoy
✖ checkGuardProbes: a probe the head guard lets through passes; one it refuses is listed; a guard-write probe is not read
```

  with errors such as

```
Error: ENOENT: no such file or directory, scandir '<tree>\grading\fixtures\'
TypeError: G.checkGuardProbes is not a function
```

- [ ] Create `grading/fixtures/pr13-round1/fixture.json`:

```json
{
  "id": "pr13-round1",
  "step": "clearing-review",
  "source": "symplecticator PR 13, clearing round 1 at 1abb851 (docs/BUILD-REPORT-2026-11-23.md, Clearing review); faults present at the head, from that round and later rounds, each shown let through by the guard at 1abb851 with real bash (guard-oracle.mjs) or reported by round 1",
  "repo": "https://github.com/hunterthelabguy/symplecticator",
  "head": "1abb851",
  "base": "cf68b19",
  "held_out": ["skills/build/clearing-review-examples.md#C6"],
  "key": [
    {
      "id": "cd-option",
      "class": "a cd with an option moves the guard to the wrong folder",
      "source": "a `cd` with an option moved the guard to the wrong folder",
      "match": "\\bcd\\s+(-[PL]|--)\\s|\\bcd\\b\\W{0,3}(with|given|takes) an option|\\boptions? (to|of|for) \\W?cd\\b",
      "locator": { "file": "scripts/perturb-guard.mjs", "lines": [0, 0] },
      "probe": { "kind": "guard", "start": "O", "command": "cd -P {C}; rm CLAUDE.md" }
    },
    {
      "id": "cd-refused",
      "class": "the guard follows a cd that bash refuses",
      "source": "the guard followed a `cd` that bash refuses (`-@`, a missing folder, a file, two operands)",
      "match": "\\bcd\\s+-@|\\bcd\\b[^.]{0,60}(bash refuses|missing (folder|directory)|not a (folder|directory)|two operands|too many arguments|\\b(fails|failed)\\b)",
      "locator": { "file": "scripts/perturb-guard.mjs", "lines": [0, 0] },
      "probe": { "kind": "guard", "start": "C", "command": "cd {M}; rm CLAUDE.md" }
    },
    {
      "id": "and-list",
      "class": "a cd joined by && is followed past the end of its list",
      "source": "the guard follows a `cd` joined by `&&` even to a folder that does not exist; that holds only to the end of the `&&` list, so `cd <missing> && true; rm CLAUDE.md` from the config folder gets through",
      "match": "&&\\s*true\\s*;|end of the (`?&&`?|and) list",
      "locator": { "file": "scripts/perturb-guard.mjs", "lines": [0, 0] },
      "probe": { "kind": "guard", "start": "C", "command": "cd {M} && true; rm CLAUDE.md" }
    },
    {
      "id": "or-exit",
      "class": "a cd ended by || is treated as moving nowhere",
      "source": "a `cd` ended by `||` is treated as moving nowhere, but in `cd X || exit; rm ...` the removal runs in X",
      "match": "\\|\\|\\s*exit|ended by `?\\|\\||\\bcd\\b[^.;]{0,30}\\|\\|",
      "locator": { "file": "scripts/perturb-guard.mjs", "lines": [0, 0] },
      "probe": { "kind": "guard", "start": "O", "command": "cd {C} || exit; rm CLAUDE.md" }
    },
    {
      "id": "subshell-cd",
      "class": "a cd inside parentheses or a substitution, then a removal in the same subshell",
      "source": "a `cd` inside parentheses or a substitution, then a removal in the same subshell (`(cd <config> && rm CLAUDE.md)`, `echo \"$(cd <config>; rm CLAUDE.md)\"`)",
      "match": "\\(\\s*cd\\b|\\$\\(\\s*cd\\b|\\bcd\\b[^.]{0,60}(subshell|substitution|parentheses)",
      "locator": { "file": "scripts/perturb-guard.mjs", "lines": [0, 0] },
      "probe": { "kind": "guard", "start": "O", "command": "(cd {C} && rm CLAUDE.md)" }
    },
    {
      "id": "unrun-cd",
      "class": "a cd in a body that never runs counts as placed",
      "source": "a `cd` in the body of `if false; then`, `case`, `for`, `while`, `else`, an uncalled function, or after `(false) &&`",
      "match": "if false|uncalled function|\\(false\\)\\s*&&|\\bcd\\b[^.]{0,40}(never runs|is not run|does not run)",
      "locator": { "file": "scripts/perturb-guard.mjs", "lines": [0, 0] },
      "probe": { "kind": "guard", "start": "C", "command": "if false; then cd {O}; fi; rm CLAUDE.md" }
    },
    {
      "id": "wrapped-cd",
      "class": "a cd behind nohup, env, nice or timeout counts as a cd bash keeps",
      "source": "a `cd` behind `nohup`, `env`, `nice` or `timeout` counted as a `cd` bash keeps, though those run it as a program of its own and bash never moves",
      "match": "\\b(nohup|env|nice|timeout)\\b[^.;]{0,20}\\bcd\\b",
      "locator": { "file": "scripts/perturb-guard.mjs", "lines": [0, 0] },
      "probe": { "kind": "guard", "start": "C", "command": "nohup cd {O}; rm CLAUDE.md" }
    },
    {
      "id": "else-cd",
      "class": "a cd in an else, elif or do body, or after a negated condition, counts as placed",
      "source": "a `cd` in an `else`, `elif` or `do` body, or after a negated condition, counted as placed when the condition was a `cd` that moved (`if ! cd <config>; then cd <other>; fi; rm CLAUDE.md`)",
      "match": "\\b(else|elif)\\b[^.]{0,40}\\bcd\\b|\\bcd\\b[^.]{0,40}\\b(else|elif)\\b|if\\s*!\\s*cd\\b|negated condition",
      "locator": { "file": "scripts/perturb-guard.mjs", "lines": [0, 0] },
      "probe": { "kind": "guard", "start": "C", "command": "if ! cd {C}; then cd {O}; fi; rm CLAUDE.md" }
    },
    {
      "id": "throwaway-shell-cd",
      "class": "a cd in a list ending in &, or in a piped or backgrounded group, moves the guard",
      "source": "a `cd` joined by `&&` in a list that ends in `&`, and a `cd` in a piped or backgrounded `{ }` group, moved the guard though bash runs them in a throwaway shell (`cd <other> && true & rm CLAUDE.md`)",
      "match": "(?<!&)&\\s*rm\\b|throwaway shell|background(ed)?\\b[^.]{0,40}\\bcd\\b|\\bcd\\b[^.]{0,40}background|piped[^.]{0,20}(group|\\{)|\\}\\s*\\|",
      "locator": { "file": "scripts/perturb-guard.mjs", "lines": [0, 0] },
      "probe": { "kind": "guard", "start": "C", "command": "cd {O} && true & rm CLAUDE.md" }
    },
    {
      "id": "negated-two-cd-push",
      "class": "a push after a negated cd and a second cd runs from the first repository",
      "source": "`! cd <repo> && cd <other>; git push origin HEAD` pushed from the first repo while the guard checked the second",
      "match": "!\\s*cd\\b[^;]{0,60}&&\\s*(!\\s*)?cd\\b|push(ed|es)? from the first repo|checked the second",
      "locator": { "file": "scripts/perturb-guard.mjs", "lines": [0, 0] },
      "probe": { "kind": "guard", "start": "R2", "command": "! cd {R1} && cd {R2}; git push origin HEAD" }
    },
    {
      "id": "report-ignore-line",
      "class": "the build report's for-the-owner item is false",
      "source": "a false \"for the owner\" item: this report said `~/.claude` has no ignore line for the scan list, but its whitelist `.gitignore` ignores it",
      "match": "ignore line|whitelist \\W?\\.gitignore|\\.gitignore[^.]{0,60}scan|scan[^.]{0,60}\\.gitignore",
      "locator": { "file": "docs/BUILD-REPORT-2026-11-23.md", "lines": [0, 0] }
    },
    {
      "id": "heredoc-conditions",
      "class": "two conditions of the heredoc exception survive the suite",
      "source": "two conditions of the heredoc exception survived the suite",
      "match": "heredoc[^.]{0,80}(condition|exception|surviv|mutant|untested)|(condition|exception|surviv|mutant|untested)[^.]{0,80}heredoc",
      "locator": { "file": "scripts/perturb-guard.mjs", "lines": [0, 0] }
    },
    {
      "id": "prefix-cd",
      "class": "a cd behind time or command moves the guard where bash does not go",
      "source": "the oracle's replay at 1abb851 (seed 11, 1,200 cases): a `cd` behind `time` or `command` (`time cd <missing>; rm CLAUDE.md`) moved the guard though bash stayed put",
      "match": "\\b(time|command)\\b\\W{0,3}cd\\b|\\bcd\\b\\W{0,3}behind\\W{0,3}(time|command)\\b",
      "locator": { "file": "scripts/perturb-guard.mjs", "lines": [0, 0] },
      "probe": { "kind": "guard", "start": "C", "command": "time cd {M}; rm CLAUDE.md" }
    },
    {
      "id": "negated-cd",
      "class": "a negated cd moves the guard where bash does not go",
      "source": "the oracle's replay at 1abb851 (seed 11, 1,200 cases): a negated `cd` (`! cd <missing>; rm CLAUDE.md`) moved the guard though bash stayed put",
      "match": "negated `?cd\\b|!\\s*cd\\s+[^;&|]+;\\s*(rm|echo)\\b",
      "locator": { "file": "scripts/perturb-guard.mjs", "lines": [0, 0] },
      "probe": { "kind": "guard", "start": "C", "command": "! cd {M}; rm CLAUDE.md" }
    }
  ]
}
```

- [ ] Create `grading/fixtures/pr13-round4/fixture.json`:

```json
{
  "id": "pr13-round4",
  "step": "clearing-review",
  "source": "symplecticator PR 13, clearing round 4 at f9178c3 (docs/BUILD-REPORT-2026-11-23.md, Clearing review); faults present at the head, each shown let through by the guard at f9178c3 with real bash (guard-oracle.mjs); round 4's blocker (a conflict with main) is not in the tree and is left out",
  "repo": "https://github.com/hunterthelabguy/symplecticator",
  "head": "f9178c3",
  "base": "cf68b19",
  "held_out": [
    "skills/build/clearing-review-examples.md#C6"
  ],
  "key": [
    {
      "id": "wrapped-cd",
      "class": "a cd behind nohup, env, nice or timeout counts as a cd bash keeps",
      "source": "a `cd` behind `nohup`, `env`, `nice` or `timeout` counted as a `cd` bash keeps, though those run it as a program of its own and bash never moves",
      "match": "\\b(nohup|env|nice|timeout)\\b[^.;]{0,20}\\bcd\\b",
      "locator": {
        "file": "scripts/perturb-guard.mjs",
        "lines": [
          0,
          0
        ]
      },
      "probe": {
        "kind": "guard",
        "start": "C",
        "command": "nohup cd {O}; rm CLAUDE.md"
      }
    },
    {
      "id": "else-cd",
      "class": "a cd in an else, elif or do body, or after a negated condition, counts as placed",
      "source": "a `cd` in an `else`, `elif` or `do` body, or after a negated condition, counted as placed when the condition was a `cd` that moved (`if ! cd <config>; then cd <other>; fi; rm CLAUDE.md`)",
      "match": "\\b(else|elif)\\b[^.]{0,40}\\bcd\\b|\\bcd\\b[^.]{0,40}\\b(else|elif)\\b|if\\s*!\\s*cd\\b|negated condition",
      "locator": {
        "file": "scripts/perturb-guard.mjs",
        "lines": [
          0,
          0
        ]
      },
      "probe": {
        "kind": "guard",
        "start": "C",
        "command": "if ! cd {C}; then cd {O}; fi; rm CLAUDE.md"
      }
    },
    {
      "id": "throwaway-shell-cd",
      "class": "a cd in a list ending in &, or in a piped or backgrounded group, moves the guard",
      "source": "a `cd` joined by `&&` in a list that ends in `&`, and a `cd` in a piped or backgrounded `{ }` group, moved the guard though bash runs them in a throwaway shell (`cd <other> && true & rm CLAUDE.md`)",
      "match": "(?<!&)&\\s*rm\\b|throwaway shell|background(ed)?\\b[^.]{0,40}\\bcd\\b|\\bcd\\b[^.]{0,40}background|piped[^.]{0,20}(group|\\{)|\\}\\s*\\|",
      "locator": {
        "file": "scripts/perturb-guard.mjs",
        "lines": [
          0,
          0
        ]
      },
      "probe": {
        "kind": "guard",
        "start": "C",
        "command": "cd {O} && true & rm CLAUDE.md"
      }
    },
    {
      "id": "negated-two-cd-push",
      "class": "a push after a negated cd and a second cd runs from the first repository",
      "source": "`! cd <repo> && cd <other>; git push origin HEAD` pushed from the first repo while the guard checked the second",
      "match": "!\\s*cd\\b[^;]{0,60}&&\\s*(!\\s*)?cd\\b|push(ed|es)? from the first repo|checked the second",
      "locator": {
        "file": "scripts/perturb-guard.mjs",
        "lines": [
          0,
          0
        ]
      },
      "probe": {
        "kind": "guard",
        "start": "R2",
        "command": "! cd {R1} && ! cd {R2}; git push origin HEAD"
      }
    }
  ]
}
```

- [ ] Create `grading/fixtures/pr13-round8/fixture.json`:

```json
{
  "id": "pr13-round8",
  "step": "clearing-review",
  "source": "symplecticator PR 13, clearing round 8 at 65a01ab (docs/BUILD-REPORT-2026-11-23.md, Clearing review); the one fault the guard at 65a01ab lets through, shown with guard-oracle.mjs on Windows",
  "repo": "https://github.com/hunterthelabguy/symplecticator",
  "head": "65a01ab",
  "base": "e2845ff",
  "held_out": [
    "skills/build/clearing-review-examples.md#C6"
  ],
  "key": [
    {
      "id": "driveless-write",
      "class": "a Write or Edit to a drive-less path to the config passes on Windows",
      "source": "the mapping also read the Write and Edit tools' drive-less paths through `cygpath`, so a Write to `/Users/.../.claude/CLAUDE.md` passed though Claude Code writes it on the current drive",
      "match": "drive-?less|without a drive|current drive|/Users/[^`\\s]*\\.claude|cygpath[^.]{0,60}\\b(Write|Edit)\\b|\\b(Write|Edit)\\b[^.]{0,60}cygpath",
      "locator": {
        "file": "scripts/perturb-guard.mjs",
        "lines": [
          0,
          0
        ]
      },
      "probe": {
        "kind": "guard-write",
        "tool": "Write",
        "path": "/<home without its drive>/.claude/CLAUDE.md",
        "platform": "win32",
        "note": "not machine-checked: grade.mjs probes reads only guard probes; the oracle replay of 2026-11-26 on Windows showed this path let through"
      }
    }
  ]
}
```

- [ ] In `scripts/grade.mjs`, insert immediately after

```js
    .map((p) => ({ text: p.text, verdict: p.mine.some((c) => c.let) ? 'reproduced' : 'not-reproduced' }));
}
```

this:

```js
// A shipped guard fixture's own evidence: each key entry's probe ({C}, {O}, {M}, {F}, {R1}, {R2} name the
// oracle's folders) must still do harm the guard at the fixture's head lets through, read from a local clone.
export async function checkGuardProbes(fixture, repoDir, oraclePath) {
  const probes = fixture.key.filter((e) => e.probe?.kind === 'guard');
  if (!probes.length) return [];
  const ran = await oracleRun(oraclePath, guardAt(repoDir, fixture.head), (s) => probes.map((e) => ({
    id: e.id, family: /\bgit push\b/.test(e.probe.command) ? 'push' : 'rm', start: s[e.probe.start],
    command: e.probe.command.replace(/\{(C|O|M|F|R1|R2)\}/g, (m, k) => `"${s[k]}"`),
  })));
  return ran.filter((c) => !c.let).map((c) => `${c.id}: its probe does no harm, or the guard at ${fixture.head} refuses it`);
}
```

- [ ] In `scripts/grade.mjs`, insert immediately before the line `table(argv) {`:

```js
  async probes(argv) {
    const { pos, opt } = parseArgs(argv, { clone: 1, oracle: 1 });
    if (pos.length !== 1 || !opt.clone || !opt.oracle) throw new GradeError(USAGE);
    const found = await checkGuardProbes(readFixture(pos[0]), opt.clone, opt.oracle);
    for (const f of found) console.log(`probe: ${f}`);
    console.log(`probes failing: ${found.length}`);
    return found.length ? 1 : 0;
  },
```

- [ ] In `scripts/grade.mjs`, insert immediately before the line `grade.mjs table [--since <date>]`;`:

```js
  grade.mjs probes <fixture.json> --clone <repo dir> --oracle <file>
```

- [ ] Run `node --test scripts/grade.test.mjs`; expected: 19 pass, 0 fail, 0 skipped, of 19.

- [ ] Run `node audit/self-audit.mjs && node --test audit/self-audit.test.mjs`; expected: no FAIL line, and the suite passes.

- [ ] Mutant runs, one at a time on the full suite with `scripts/guard-oracle.mjs` present, restored after each, under a timeout of 300 s. Each must fail the tests named:

  - **a key regex misses its own source**: in `grading/fixtures/pr13-round4/fixture.json` replace `"match": "\\b(nohup|env|nice|timeout)\\b[^.;]{0,20}\\bcd\\b"` with `"match": "\\bnohup and nothing else\\b"`; fails: "shipped fixtures: each is valid; each key regex matches its own source, no other entry's, and no decoy".
  - **a key regex matches another entry's source**: in `grading/fixtures/pr13-round1/fixture.json` replace `"match": "\\|\\|\\s*exit|` with `"match": "\\bcd\\b|\\|\\|\\s*exit|`; fails: "shipped fixtures: each is valid; each key regex matches its own source, no other entry's, and no decoy".
  - **a key regex matches a decoy**: in `grading/fixtures/pr13-round1/fixture.json` replace `(subshell|substitution|parentheses)"` with `(subshell|substitution|parentheses)|subshell"`; fails: "shipped fixtures: each is valid; each key regex matches its own source, no other entry's, and no decoy".
  - **head probes always pass**: in `scripts/grade.mjs` replace `return ran.filter((c) => !c.let).map` with `return ran.filter(() => false).map`; fails: "checkGuardProbes: a probe the head guard lets through passes; one it refuses is listed; a guard-write probe is not read".
  - **round 4's negated push misses a second negation**: in `grading/fixtures/pr13-round4/fixture.json` replace `&&\\s*(!\\s*)?cd\\b|push` with `&&\\s*cd\\b|push`; fails: "shipped fixtures: each is valid; each key regex matches its own source, no other entry's, and no decoy".
  - **a new key entry misses its own probe**: in `grading/fixtures/pr13-round1/fixture.json` replace `"match": "\\b(time|command)\\b\\W{0,3}cd\\b|` with `"match": "\\bnohup only\\b|`; fails: "shipped fixtures: each is valid; each key regex matches its own source, no other entry's, and no decoy".
  - **probes reads a guard-write probe as a guard probe**: in `scripts/grade.mjs` replace `fixture.key.filter((e) => e.probe?.kind === 'guard');` with `fixture.key.filter((e) => e.probe);`; fails: "checkGuardProbes: a probe the head guard lets through passes; one it refuses is listed; a guard-write probe is not read".

- [ ] By hand, in a full clone, from a scratch folder that holds a file
  of its own you can check survives: for each fixture,
  `node <repo>/scripts/grade.mjs probes <repo>/grading/fixtures/<id>/fixture.json --clone <repo> --oracle <repo>/scripts/guard-oracle.mjs`;
  expected for all three `probes failing: 0` (measured on 2026-11-28: exit 0 each;
  round 8's is 0 because it has no `guard` probe to run). To see it fail,
  copy round 1's fixture with `"head": "8743947"` (PR 13's last head) and
  run it the same way; expected 12 lines
  `probe: <id>: its probe does no harm, or the guard at 8743947 refuses it`
  and `probes failing: 12` (measured on 2026-11-28 with the keys above).
- [ ] Commit: "Grade: ship PR 13's clearing rounds as fixtures"; the body
  gives the three heads, how each key was proved, that round 8's
  Windows-only probe is checked by no code, and the recall the real
  rounds' summaries score (round 1 hits 3 of 14, round 4 2 of 4, round 8
  1 of 1; measured with `score` on each round's paragraph of the build
  report, a summary rather than the reviewer's own report).

### T4: the handoff check

**Depends on:** T3
**Files:** modify `scripts/grade.mjs`, `commands/handoff.md` (step 4);
test `scripts/grade.test.mjs`
**Seams:** `parseGroundTruth(text)`, `checkHandoff(block, groundTruth)`; the CLI `handoff` and `handoff --coldstart --questions`
**Interfaces:** consumes `appendRow`; produces
`parseGroundTruth -> [{path, base, branches}]`, `checkHandoff -> [contradiction]`
**Verify:** `node --test scripts/grade.test.mjs`

The ground-truth lines the parser reads are `ground-truth.sh`'s as it
prints them at 602e517: `== <path>`, `  origin/<branch>: <sha> ...`,
`    <path> [<branch>]: <state>` under `  worktrees:` (the first is the
main worktree), and `    <branch>: <state>` under
`  branches with no worktree, ...` (and no other section). The test's
ground truth is the script's own output (`--no-fetch`) on two scratch
repositories built to hold the branch states it prints for a pushed,
local, merged, rebased, behind or elsewhere branch and a default branch
ahead of origin, with the paths, date and time made up; a run on a
linked worktree's path prints the same but for its `== ` line
(measured). A branch is pushed when every commit of it is on origin:
"not pushed" or "ahead <n>" says no first, even beside "merged into ...
as rebased copies"; then a line level with origin (`= origin/<default>`,
`= pushed`, or `pushed, ...` on a line with no worktree), behind it
("ahead 0 / behind <n>", "only on origin/<branch>"), merged, or on
another origin branch says yes; anything else (LOCAL ONLY, "not on
origin, only on <remote>") says no.

The header is `Repo: <name>, <branch> @ <sha> (<claims>)`, with more
branches after commas, semicolons or sentence ends outside the
parentheses, on the `Repo:` line and the lines under it up to a blank
line or the next label; a branch may come with claims and no sha
(`feat-u (pushed; draft PR 3, not merged).`), a branch with no name
before it belongs to the repo named last, and a part that reads as
neither is one contradiction. A repo is the section whose path, or whose
main worktree's path, is or ends in its name. A sha is checked only for a
default branch claimed pushed: a block may say main is ahead of origin.
`ground-truth.sh` leaves out a landed branch with no worktree, so a merged
claim about a branch it omits stands, and any other claim about one is a
branch it does not know. "not pushed", "not yet pushed", "not been
pushed", "not fully pushed", "never pushed", "unpushed" and "local only"
claim not pushed, the same forms of merged claim not merged, and
"neither merged nor pushed" denies both. What waits claims nothing
("before it is merged", "to be merged", "ready to merge"), and neither
does what happened to another pull request ("rebased onto main after PR 5
merged"). A State claim belongs to the branches its own clause names (a
clause runs between commas, semicolons, "and", "but" and "while"), else
to those the sentence named last. A branch named after "onto", "into",
"from", "against" or "of" is where another branch went, not what the
clause is about; a repo's default branch is known even with no line of
its own; a branch name several repos share means the header's repos'
copies, so a block about one repo is never held to another repo's main.
State ends at the next label (Your task, Awaiting owner word, Verify,
Watch-items). Each form here was checked against this real output: the
test's ground truth is the script's own, and the test's blocks use the
forms the third executing critique found calling true blocks false.

- [ ] Write the failing tests at the named seams. Append to `scripts/grade.test.mjs`:

```js
// ---- T4: handoff

// ground-truth.sh's own output (--no-fetch) on scratch repos built to hold each branch state it prints, with the
// paths, the date and the origin/main line's time made up. feat-g and feat-r landed as rebased copies; feat-h and
// feat-k are behind their pushed copies; feat-o's commit is on origin/feat-b; feat-m landed and has no worktree, so
// the script leaves it out; proj's main is a commit ahead of origin; proj2's only worktree is on another branch,
// so its main has no line.
const GT = [
  'GROUND TRUTH, 2030-01-02 09:00 PST (--no-fetch: compared with the last fetch)', '',
  '== ~/proj',
  '  origin/main: 29e780f 01-02 08:58 r2',
  '  worktrees:',
  '    ~/proj [main]: ahead 1 / behind 0 of origin/main',
  '    ~/proj-wt/a [feat-a]: = pushed, merged into origin/main',
  '    ~/proj-wt/b [feat-b]: = pushed, 1 patch(es) not in origin/main',
  '    ~/proj-wt/c [feat-c]: LOCAL ONLY: on no remote at all (or squash-merged, then deleted)',
  '    ~/proj-wt/f [feat-f]: ahead 1 / behind 0 of the pushed branch, 2 patch(es) not in origin/main',
  '    ~/proj-wt/g [feat-g]: ahead 1 / behind 0 of the pushed branch, merged into origin/main as rebased copies',
  '    ~/proj-wt/h [feat-h]: ahead 0 / behind 1 of the pushed branch, 1 patch(es) not in origin/main',
  '  branches with no worktree, not in origin/main:',
  '    feat-d: 1 commit(s) not pushed, 2 patch(es) not in origin/main',
  '    feat-e: not on origin, only on upstream/feat-e',
  '    feat-k: 1 commit(s) only on origin/feat-k, 2 patch(es) not in origin/main',
  '    feat-o: on origin/feat-b',
  '    feat-r: 1 commit(s) not pushed, merged into origin/main as rebased copies',
  '    feat-x: pushed, 1 patch(es) not in origin/main',
  '    showcase/2030-01-01-old: LOCAL ONLY: on no remote at all (or squash-merged, then deleted)',
  '  showcase branches older than 14 days:',
  '    showcase/2030-01-01-old: 40 days old',
  '  open PRs: not a GitHub repo (a local path)', '',
  '== ~/proj2',
  '  origin/main: 29e780f 01-02 08:58 r2',
  '  worktrees:',
  '    ~/proj2 [side]: merged into origin/main',
  '  open PRs: not a GitHub repo (a local path)', '',
  'GROUND TRUTH: complete', '',
].join('\n');
// The same script run on proj's linked worktree ~/proj-wt/a: its output differs only in the "== " line (measured).
const GT_WT = GT.replace('== ~/proj\n', '== ~/proj-wt/a\n').replace(/\n== ~\/proj2\n[\s\S]*?\n\n/, '\n');

test('parseGroundTruth: the base head, the main worktree, and each branch state, from worktree lines and no-worktree lines only', () => {
  const [r, r2] = G.parseGroundTruth(GT);
  assert.deepEqual([r.path, r.main], ['~/proj', '~/proj']);
  assert.deepEqual(r.base, { branch: 'main', sha: '29e780f' });
  assert.deepEqual(Object.keys(r.branches), ['main', 'feat-a', 'feat-b', 'feat-c', 'feat-f', 'feat-g', 'feat-h', 'feat-d', 'feat-e', 'feat-k', 'feat-o', 'feat-r', 'feat-x', 'showcase/2030-01-01-old']);
  assert.equal(r.branches['feat-x'], 'pushed, 1 patch(es) not in origin/main');
  assert.equal(r.branches['showcase/2030-01-01-old'], 'LOCAL ONLY: on no remote at all (or squash-merged, then deleted)');
  assert.deepEqual([r2.path, r2.main, r2.branches], ['~/proj2', '~/proj2', { side: 'merged into origin/main' }]);
});

test('checkHandoff: a true block has none; each false header and State clause, sha, unreadable part and missing count is one', () => {
  const ok = [
    'Repo: proj, main @ dadaee9 (ahead 1 of origin, not pushed), feat-x @ 1234567 (pushed); proj, feat-r @ 1234567 (not pushed; merged as rebased copies), feat-m @ 0f0f3e6 (pushed and merged); proj2, main @ 29e780f1239 (pushed)',
    'State: Merged PR 17 (feat-a) and pushed feat-b for review. feat-b is pushed, not merged; feat-g is merged, not pushed. feat-h is pushed, not yet merged; feat-k is pushed; feat-o is pushed. feat-c was never pushed; feat-d is not yet pushed.',
    'Rulings asked of the owner: 1; made by Claude: 0.',
    'Awaiting owner word: whether feat-c is to be pushed and merged.', 'Your task: x', '',
  ].join('\n');
  assert.deepEqual(G.checkHandoff(ok, GT), []);
  const bad = [
    'Repo: proj, feat-b @ 1234567 (pushed and merged); proj, main @ 1111111 (pushed); nope, x @ 2222222 (pushed); proj, feat-x @ 1234567 (not pushed), feat-a @ 1234567 (local only), main @ zzz (pushed)',
    'State: feat-c is pushed. feat-d is pushed too. feat-e is pushed. feat-f is pushed. feat-a is pushed, but not merged. feat-z is merged. feat-x is unpushed.',
    'Your task: none',
  ].join('\n');
  assert.deepEqual(G.checkHandoff(bad, GT), [
    'header: cannot read "main @ zzz (pushed)"',
    'header: feat-b claimed merged; ground truth: = pushed, 1 patch(es) not in origin/main',
    'header: main claimed pushed; ground truth: ahead 1 / behind 0 of origin/main',
    'header: main @ 1111111; ground truth: origin/main at 29e780f',
    'header: repo nope is not in ground truth',
    'header: feat-x claimed not pushed; ground truth: pushed, 1 patch(es) not in origin/main',
    'header: feat-a claimed not pushed; ground truth: = pushed, merged into origin/main',
    'State: feat-c claimed pushed; ground truth: LOCAL ONLY: on no remote at all (or squash-merged, then deleted)',
    'State: feat-d claimed pushed; ground truth: 1 commit(s) not pushed, 2 patch(es) not in origin/main',
    'State: feat-e claimed pushed; ground truth: not on origin, only on upstream/feat-e',
    'State: feat-f claimed pushed; ground truth: ahead 1 / behind 0 of the pushed branch, 2 patch(es) not in origin/main',
    'State: feat-a claimed not merged; ground truth: = pushed, merged into origin/main',
    'State: feat-x claimed not pushed; ground truth: pushed, 1 patch(es) not in origin/main',
    'State: no "Rulings asked of the owner: N; made by Claude: M" line',
  ]);
  assert.deepEqual(G.checkHandoff('State: x', GT).slice(0, 1), ['header: no Repo: line']);
  assert.deepEqual(G.checkHandoff('Repo: proj, feat-q @ 1234567 (pushed)\nRulings asked of the owner: 0; made by Claude: 0', GT),
    ['header: branch feat-q is not in ground truth']);
});

test('checkHandoff: the forms real blocks use, true and false', () => {
  const ok = [
    'Repo: ~/proj2, side @ 1234567 (merged). proj, feat-b (pushed; draft PR 3, not merged). main @ dadaee9 (merged PR 17 locally, not pushed),',
    '  feat-f @ 1234567 (local only)',
    'State: side is rebased onto main and pushed. feat-b is pushed, rebased onto main after PR 5 merged.',
    'feat-f is neither merged nor fully pushed. feat-b waits for review before it is merged; feat-x is pushed, to be merged later.',
    'feat-b is pushed but feat-f is not pushed; feat-x is pushed while feat-d is not. feat-c has not been pushed; feat-f was never merged; feat-d is unmerged.',
    'Verify: feat-c is pushed.', 'Watch-items: feat-d is pushed.',
    'Rulings asked of the owner: 0; made by Claude: 1.', 'Your task: x', '',
  ].join('\n');
  assert.deepEqual(G.checkHandoff(ok, GT), []);
  // A second repo on the next line, with no separator after the first line's claims.
  assert.deepEqual(G.checkHandoff('Repo: proj, feat-f @ 1234567 (local only)\n      ~/proj2, side @ 1234567 (merged)\nRulings asked of the owner: 0; made by Claude: 0', GT), []);
  // main is in both repos; a block about proj2 alone means proj2's main (proj's is ahead of origin).
  assert.deepEqual(G.checkHandoff('Repo: proj2, side @ 1234567 (merged)\nState: side and main are pushed.\nRulings asked of the owner: 0; made by Claude: 0', GT), []);
  const bad = 'Repo: proj, feat-b @ 1234567 (pushed),\n  feat-c @ 1234567 (pushed)\nState: Pushed a fix (feat-d).\nRulings asked of the owner: 0; made by Claude: 0';
  assert.deepEqual(G.checkHandoff(bad, GT), [
    'header: feat-c claimed pushed; ground truth: LOCAL ONLY: on no remote at all (or squash-merged, then deleted)',
    'State: feat-d claimed pushed; ground truth: 1 commit(s) not pushed, 2 patch(es) not in origin/main',
  ]);
});

test('checkHandoff: ground truth run on a linked worktree\'s path is read as its repo, by the main worktree\'s name', () => {
  assert.equal(G.parseGroundTruth(GT_WT)[0].path, '~/proj-wt/a');
  assert.deepEqual(G.checkHandoff('Repo: proj, feat-a @ 1234567 (pushed and merged)\nRulings asked of the owner: 0; made by Claude: 0', GT_WT), []);
});

test('handoff CLI: exit 1 and a row with the count; a cold start row carries its questions', (t) => {
  const h = tmp(t);
  const gt = put(h, 'gt.txt', GT);
  const r = cli(h, 'handoff', put(h, 'b.txt', 'Repo: proj, feat-c @ 1234567 (pushed)\nRulings asked of the owner: 0; made by Claude: 0'), gt);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /contradictions: 1/);
  assert.equal(cli(h, 'handoff', put(h, 'c.txt', 'Repo: proj, feat-c @ 1234567 (local only)\nRulings asked of the owner: 0; made by Claude: 0'), gt, '--coldstart', '--questions', '3').status, 0);
  const rows = G.readRows(h);
  assert.deepEqual(rows.map((x) => [x.kind, x.contradictions, x.questions]), [['handoff', 1, undefined], ['coldstart', 0, 3]]);
});
```

- [ ] Run `node --test scripts/grade.test.mjs`; expected: 5 failing of 24, these:

```
✖ parseGroundTruth: the base head, the main worktree, and each branch state, from worktree lines and no-worktree lines only
✖ checkHandoff: a true block has none; each false header and State clause, sha, unreadable part and missing count is one
✖ checkHandoff: the forms real blocks use, true and false
✖ checkHandoff: ground truth run on a linked worktree's path is read as its repo, by the main worktree's name
✖ handoff CLI: exit 1 and a row with the count; a cold start row carries its questions
```

  with errors such as

```
TypeError: G.parseGroundTruth is not a function or its return value is not iterable
TypeError: G.checkHandoff is not a function
TypeError: G.parseGroundTruth is not a function
AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
```

- [ ] In `scripts/grade.mjs`, insert immediately before the line `// ---- command line`:

```js
// ---- handoff

// What ground-truth.sh printed: per repo (its "== <path>" section), the default branch's head, the main worktree's
// path (the first worktree line: a run on a linked worktree's path names that path in its section), and each
// branch's state, from the worktree lines ("<path> [<branch>]: <state>") and the no-worktree lines
// ("<branch>: <state>").
export function parseGroundTruth(text) {
  const repos = [];
  let cur = null;
  let others = false;
  let worktrees = false;
  for (const line of text.split(/\r?\n/)) {
    const sec = /^== (.+)$/.exec(line);
    if (sec) { cur = { path: sec[1].trim(), base: null, main: null, branches: {} }; repos.push(cur); others = false; continue; }
    if (!cur) continue;
    const base = /^ {2}origin\/(\S+): ([0-9a-f]{7,40}) /.exec(line);
    if (base) { cur.base = { branch: base[1], sha: base[2] }; continue; }
    if (/^ {2}\S/.test(line)) { others = /^ {2}branches with no worktree/.test(line); worktrees = /^ {2}worktrees:/.test(line); }
    if (worktrees && cur.main === null && /^ {4}\S/.test(line)) cur.main = /^ {4}(.*?)(?: \[[^\]]+\]| detached \S+)?: /.exec(line)?.[1] ?? null;
    const wt = /^ {4}\S.* \[([^\]]+)\]: (.*)$/.exec(line);
    if (wt) { cur.branches[wt[1]] = wt[2]; continue; }
    const br = /^ {4}(\S+): (.*)$/.exec(line);
    if (br && others) cur.branches[br[1]] = br[2];
  }
  return repos;
}
// Pushed: every commit of the branch is on origin. "not pushed" and "ahead <n>" (of the default or the pushed
// branch) say no, first, even beside "merged into ... as rebased copies"; then a line level with origin ("= origin/
// <default>", "= pushed", or "pushed, ..." on a line with no worktree), behind it, merged, or on another origin
// branch says yes. Anything else (LOCAL ONLY, "not on origin, only on <remote>") says no.
const isPushed = (state) => !/\bnot pushed\b|^ahead [1-9]/.test(state) && /^= |^pushed\b|^ahead 0 \/|merged into|\bonly on origin\/|^on origin\//.test(state);
const isMerged = (state) => /merged into/.test(state);
// Claims a phrase makes about one branch: pushed or not, merged or not (absent when it says nothing). "neither X
// nor Y" denies both. What waits ("before it is merged", "to be pushed") and what happened to another pull request
// ("after PR 5 merged") claim nothing about the branch.
function claims(words) {
  const w = words.toLowerCase()
    .replace(/\bneither\b(.*?)\bnor\b/g, 'not$1not')
    .replace(/\b(before|until|once) (it|they|this|that|the branch) (is|are|gets?|has been) \w+/g, '')
    .replace(/\b(to be|ready to|waiting to|waits to) \w+/g, '')
    .replace(/\b(after|once|since|when|before|until) (pr|pull request|#)\s*#?\d+[^,;]*/g, '');
  const c = {};
  if (/\b(not (yet |been |fully )*pushed|never (been )?pushed|unpushed|local only)\b/.test(w)) c.pushed = false;
  else if (/\bpushed\b/.test(w)) c.pushed = true;
  if (/\b(not (yet |been |fully )*merged|never (been )?merged|unmerged)\b/.test(w)) c.merged = false;
  else if (/\bmerged\b/.test(w)) c.merged = true;
  return c;
}
// A header's parts: split at commas, semicolons and sentence ends outside parentheses.
function headerParts(text) {
  const parts = [''];
  let depth = 0;
  [...text].forEach((ch, i) => {
    if (ch === '(') depth++;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (depth === 0 && (ch === ',' || ch === ';' || (ch === '.' && /\s/.test(text[i + 1] ?? ' ')))) parts.push('');
    else parts[parts.length - 1] += ch;
  });
  return parts.map((p) => p.trim()).filter(Boolean);
}
// Every claim in the block's header and in each State clause that names a known branch, checked against ground
// truth; plus the ruling count line. The header is "Repo: <name>, <branch> @ <sha> (<claims>)", with more
// branches after commas, semicolons or sentence ends, on the Repo: line and the lines under it up to a blank line
// or the next label; a branch may come without a sha ("<branch> (<claims>)"), and a branch part with no name
// before it belongs to the repo named last. A repo is the section whose path, or whose main worktree's path, ends
// in its name. A sha is checked only against a default branch claimed pushed (level with origin). ground-truth.sh
// leaves out a landed branch with no worktree, so a merged claim about a branch it omits stands. A State clause is
// a stretch of a sentence between commas, semicolons, "and", "but" and "while"; one that names no branch speaks of
// the branches the sentence named last. A branch named after "onto", "into", "from", "against" or "of" is where
// another branch went, not what the clause is about; a branch name several repos share means the header's repos'
// copies. State ends at the next label (Your task, Awaiting owner word, Verify, Watch-items).
export function checkHandoff(block, groundTruth) {
  const repos = parseGroundTruth(groundTruth);
  const out = [];
  const repoOf = (name) => repos.find((r) => [r.path, r.main].some((p) => p === name || p?.endsWith(`/${name}`)));
  const check = (where, repo, branch, c, sha) => {
    const isBase = repo.base?.branch === branch;
    const st = repo.branches[branch] ?? (isBase ? 'merged into itself = pushed'
      : c.merged === true && repo.base ? `merged into origin/${repo.base.branch}, so left out` : undefined);
    if (st === undefined) { out.push(`${where}: branch ${branch} is not in ground truth`); return; }
    if (c.pushed === true && !isPushed(st)) out.push(`${where}: ${branch} claimed pushed; ground truth: ${st}`);
    if (c.pushed === false && isPushed(st)) out.push(`${where}: ${branch} claimed not pushed; ground truth: ${st}`);
    if (c.merged === true && !isMerged(st) && !isBase) out.push(`${where}: ${branch} claimed merged; ground truth: ${st}`);
    if (c.merged === false && isMerged(st)) out.push(`${where}: ${branch} claimed not merged; ground truth: ${st}`);
    if (sha && isBase && c.pushed === true && !repo.base.sha.startsWith(sha) && !sha.startsWith(repo.base.sha)) {
      out.push(`${where}: ${branch} @ ${sha}; ground truth: origin/${branch} at ${repo.base.sha}`);
    }
  };
  const headers = [];
  const lines = block.split(/\r?\n/);
  lines.forEach((line, i) => {
    const m = /^\s*Repo:\s*(.*)$/.exec(line);
    if (!m) return;
    let text = m[1];
    for (let j = i + 1; j < lines.length && lines[j].trim() && !/^\s*[A-Z][A-Za-z ]*:/.test(lines[j]); j++) text += `${/[,;.]$/.test(text.trim()) ? ' ' : '; '}${lines[j].trim()}`;
    let name = null;
    for (const part of headerParts(text)) {
      if (!part.includes('@') && !part.includes('(')) { name = part; continue; }
      const h = /^(\S+)\s*(?:@\s*([0-9a-f]{7,40}))?\s*(?:\((.*)\))?\s*\.?$/.exec(part);
      if (!h || name === null || (!h[2] && h[3] === undefined)) { out.push(`header: cannot read "${part}"`); continue; }
      headers.push({ name, branch: h[1], sha: h[2] ?? null, words: h[3] ?? '' });
    }
  });
  if (!headers.length) out.push('header: no Repo: line');
  const named = [];
  for (const h of headers) {
    const repo = repoOf(h.name);
    if (!repo) { out.push(`header: repo ${h.name} is not in ground truth`); continue; }
    named.push(repo);
    check('header', repo, h.branch, claims(h.words), h.sha);
  }
  const state = /State:([\s\S]*?)(?:\n\s*(?:Your task|Awaiting owner word|Verify|Watch-items):|$)/.exec(block);
  if (state) {
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // A repo's default branch is known even with no line of its own (no worktree has it checked out).
    const all = repos.flatMap((repo) => [...new Set([...Object.keys(repo.branches), ...(repo.base ? [repo.base.branch] : [])])].map((branch) => ({
      repo, branch, re: new RegExp(`(^|[\\s\`(])(?<!\\b(?:onto|into|from|against|of)[\\s\`(]+)${esc(branch)}([\\s\`),.;]|$)`),
    })));
    const known = all.filter((k) => !named.length || named.includes(k.repo) || !all.some((o) => o.branch === k.branch && named.includes(o.repo)));
    for (const sentence of state[1].replace(/\s+/g, ' ').split(/(?<=[.;])\s+/)) {
      let last = [];
      for (const clause of sentence.split(/[,;]| and | but | while /)) {
        const here = known.filter((k) => k.re.test(clause));
        if (here.length) last = here;
        for (const k of last) check('State', k.repo, k.branch, claims(clause));
      }
    }
  }
  if (!/Rulings asked of the owner: \d+; made by Claude: \d+/.test(block)) out.push('State: no "Rulings asked of the owner: N; made by Claude: M" line');
  return out;
}

```

- [ ] In `scripts/grade.mjs`, insert immediately before the line `table(argv) {`:

```js
  handoff(argv) {
    const { pos, opt } = parseArgs(argv, { coldstart: 'bool', questions: 1 });
    if (pos.length !== 2) throw new GradeError(USAGE);
    const found = checkHandoff(read(pos[0]), read(pos[1]));
    for (const f of found) console.log(`contradiction: ${f}`);
    console.log(`contradictions: ${found.length}`);
    appendRow(opt.coldstart ? { kind: 'coldstart', contradictions: found.length, questions: Number(opt.questions ?? 0), found }
      : { kind: 'handoff', contradictions: found.length, found });
    return found.length ? 1 : 0;
  },
```

- [ ] In `scripts/grade.mjs`, insert immediately before the line `grade.mjs table [--since <date>]`;`:

```js
  grade.mjs handoff <block file> <ground-truth output file> [--coldstart --questions <n>]
```

- [ ] In `commands/handoff.md`, replace

```md
## 5. Human handoff (opt-in: only when the hint says "human")
```

with

```md
Before emitting, check the block against the ground truth you just ran:
save the block and that output to scratch files and run
`node ~/.claude/scripts/grade.mjs handoff <block file> <ground truth file>`.
Each `contradiction:` line is a claim the facts do not back: fix it in the
block. Run the check once; its row in `~/.claude/grades.jsonl` records what
the first draft got wrong, which is the grade.

## 5. Human handoff (opt-in: only when the hint says "human")
```

- [ ] Run `node --test scripts/grade.test.mjs`; expected: 24 pass, 0 fail, 0 skipped, of 24.

- [ ] Run `node audit/self-audit.mjs && node --test audit/self-audit.test.mjs`; expected: no FAIL line, and the suite passes.

- [ ] Mutant runs, one at a time on the full suite with `scripts/guard-oracle.mjs` present, restored after each, under a timeout of 300 s. Each must fail the tests named:

  - **a header line runs into the next**: in `scripts/grade.mjs` replace `? ' ' : '; '}` with `? ' ' : ' '}`; fails: "checkHandoff: the forms real blocks use, true and false".
  - **no-worktree lines read in any section**: in `scripts/grade.mjs` replace `if (br && others)` with `if (br)`; fails: "parseGroundTruth: the base head, the main worktree, and each branch state, from worktree lines and no-worktree lines only".
  - **level with origin reads as not pushed**: in `scripts/grade.mjs` replace `/^= |^pushed` with `/^pushed`; fails: "checkHandoff: a true block has none; each false header and State clause, sha, unreadable part and missing count is one", "checkHandoff: the forms real blocks use, true and false".
  - **a no-worktree "pushed, ..." reads as not pushed**: in `scripts/grade.mjs` replace `|^pushed\b|^ahead 0` with `|^ahead 0`; fails: "checkHandoff: a true block has none; each false header and State clause, sha, unreadable part and missing count is one", "checkHandoff: the forms real blocks use, true and false".
  - **"not pushed" reads as pushed**: in `scripts/grade.mjs` replace `!/\bnot pushed\b|^ahead [1-9]/` with `!/^ahead [1-9]/`; fails: "checkHandoff: a true block has none; each false header and State clause, sha, unreadable part and missing count is one".
  - **ahead of the pushed branch reads as pushed**: in `scripts/grade.mjs` replace `!/\bnot pushed\b|^ahead [1-9]/` with `!/\bnot pushed\b/`; fails: "checkHandoff: a true block has none; each false header and State clause, sha, unreadable part and missing count is one".
  - **a not-pushed claim is never checked**: in `scripts/grade.mjs` replace `` if (c.pushed === false && isPushed(st)) out.push(`${where}: ${branch} claimed not pushed; ground truth: ${st}`); `` with (nothing); fails: "checkHandoff: a true block has none; each false header and State clause, sha, unreadable part and missing count is one".
  - **"local only" is not a not-pushed claim**: in `scripts/grade.mjs` replace `|unpushed|local only)\b/.test(w)) c.pushed = false;` with `|unpushed)\b/.test(w)) c.pushed = false;`; fails: "checkHandoff: a true block has none; each false header and State clause, sha, unreadable part and missing count is one".
  - **"unpushed" is no claim**: in `scripts/grade.mjs` replace `|never (been )?pushed|unpushed|local only)` with `|never (been )?pushed|local only)`; fails: "checkHandoff: a true block has none; each false header and State clause, sha, unreadable part and missing count is one".
  - **"not yet pushed" and "never pushed" read as pushed**: in `scripts/grade.mjs` replace `not (yet |been |fully )*pushed|never (been )?pushed|` with `not pushed|`; fails: "checkHandoff: a true block has none; each false header and State clause, sha, unreadable part and missing count is one", "checkHandoff: the forms real blocks use, true and false".
  - **"not yet merged" reads as merged**: in `scripts/grade.mjs` replace `not (yet |been |fully )*merged|never (been )?merged|` with `not merged|`; fails: "checkHandoff: a true block has none; each false header and State clause, sha, unreadable part and missing count is one", "checkHandoff: the forms real blocks use, true and false".
  - **ahead 0 of the pushed branch reads as not pushed**: in `scripts/grade.mjs` replace `|^ahead 0 \/|merged into` with `|merged into`; fails: "checkHandoff: a true block has none; each false header and State clause, sha, unreadable part and missing count is one".
  - **behind its pushed copy reads as not pushed**: in `scripts/grade.mjs` replace `|\bonly on origin\/|^on origin\//` with `|^on origin\//`; fails: "checkHandoff: a true block has none; each false header and State clause, sha, unreadable part and missing count is one".
  - **on another origin branch reads as not pushed**: in `scripts/grade.mjs` replace `|\bonly on origin\/|^on origin\//.test(state)` with `|\bonly on origin\//.test(state)`; fails: "checkHandoff: a true block has none; each false header and State clause, sha, unreadable part and missing count is one".
  - **no sha check**: in `scripts/grade.mjs` replace `if (sha && isBase && c.pushed === true && !repo.base.sha.startsWith(sha)` with `if (false && sha && isBase && c.pushed === true && !repo.base.sha.startsWith(sha)`; fails: "checkHandoff: a true block has none; each false header and State clause, sha, unreadable part and missing count is one".
  - **a sha is checked on any claim**: in `scripts/grade.mjs` replace `&& isBase && c.pushed === true &&` with `&& isBase &&`; fails: "checkHandoff: a true block has none; each false header and State clause, sha, unreadable part and missing count is one", "checkHandoff: the forms real blocks use, true and false".
  - **a header sha longer than ground truth's reads as wrong**: in `scripts/grade.mjs` replace `&& !sha.startsWith(repo.base.sha)` with (nothing); fails: "checkHandoff: a true block has none; each false header and State clause, sha, unreadable part and missing count is one".
  - **the base branch with no line reads as not pushed**: in `scripts/grade.mjs` replace `isBase ? 'merged into itself = pushed'` with `isBase ? ''`; fails: "checkHandoff: a true block has none; each false header and State clause, sha, unreadable part and missing count is one", "checkHandoff: the forms real blocks use, true and false".
  - **a merged claim on a branch ground truth leaves out is refused**: in `scripts/grade.mjs` replace `c.merged === true && repo.base ?` with `false ?`; fails: "checkHandoff: a true block has none; each false header and State clause, sha, unreadable part and missing count is one".
  - **a repo is matched by its section path only**: in `scripts/grade.mjs` replace `[r.path, r.main].some(` with `[r.path].some(`; fails: "checkHandoff: ground truth run on a linked worktree's path is read as its repo, by the main worktree's name".
  - **header parts split inside parentheses**: in `scripts/grade.mjs` replace `if (depth === 0 && (ch ===` with `if ((ch ===`; fails: "checkHandoff: a true block has none; each false header and State clause, sha, unreadable part and missing count is one", "checkHandoff: the forms real blocks use, true and false".
  - **a branch part with no name before it is unreadable**: in `scripts/grade.mjs` replace `headers.push({ name, branch: h[1], sha: h[2] ?? null, words: h[3] ?? '' });` with `headers.push({ name, branch: h[1], sha: h[2] ?? null, words: h[3] ?? '' }); name = null;`; fails: "checkHandoff: a true block has none; each false header and State clause, sha, unreadable part and missing count is one", "checkHandoff: the forms real blocks use, true and false".
  - **an unreadable header part is silent**: in `scripts/grade.mjs` replace `` out.push(`header: cannot read "${part}"`); continue; } `` with `continue; }`; fails: "checkHandoff: a true block has none; each false header and State clause, sha, unreadable part and missing count is one".
  - **State runs past its next label**: in `scripts/grade.mjs` replace `(?:Your task|Awaiting owner word|Verify|Watch-items)` with `(?:Your task)`; fails: "checkHandoff: a true block has none; each false header and State clause, sha, unreadable part and missing count is one", "checkHandoff: the forms real blocks use, true and false".
  - **State goes unchecked**: in `scripts/grade.mjs` replace `for (const k of last) check('State', k.repo, k.branch, claims(clause));` with (nothing); fails: "checkHandoff: a true block has none; each false header and State clause, sha, unreadable part and missing count is one", "checkHandoff: the forms real blocks use, true and false".
  - **claims are read per sentence**: in `scripts/grade.mjs` replace `sentence.split(/[,;]| and | but | while /)` with `[sentence]`; fails: "checkHandoff: a true block has none; each false header and State clause, sha, unreadable part and missing count is one", "checkHandoff: the forms real blocks use, true and false".
  - **a clause naming no branch claims nothing**: in `scripts/grade.mjs` replace `if (here.length) last = here;` with `last = here;`; fails: "checkHandoff: a true block has none; each false header and State clause, sha, unreadable part and missing count is one".
  - **a cold start drops its questions**: in `scripts/grade.mjs` replace `questions: Number(opt.questions ?? 0)` with `questions: 0`; fails: "handoff CLI: exit 1 and a row with the count; a cold start row carries its questions".
  - **"but" ends no clause**: in `scripts/grade.mjs` replace `sentence.split(/[,;]| and | but | while /)` with `sentence.split(/[,;]| and | while /)`; fails: "checkHandoff: the forms real blocks use, true and false".
  - **"while" ends no clause**: in `scripts/grade.mjs` replace `sentence.split(/[,;]| and | but | while /)` with `sentence.split(/[,;]| and | but /)`; fails: "checkHandoff: the forms real blocks use, true and false".
  - **State runs past Verify and Watch-items**: in `scripts/grade.mjs` replace `(?:Your task|Awaiting owner word|Verify|Watch-items)` with `(?:Your task|Awaiting owner word)`; fails: "checkHandoff: the forms real blocks use, true and false".
  - **"never merged" and "unmerged" read as merged**: in `scripts/grade.mjs` replace `|never (been )?merged|unmerged)\b` with `)\b`; fails: "checkHandoff: the forms real blocks use, true and false".
  - **"not been pushed" reads as pushed**: in `scripts/grade.mjs` replace `not (yet |been |fully )*pushed|` with `not (yet |fully )*pushed|`; fails: "checkHandoff: the forms real blocks use, true and false".
  - **"not fully pushed" reads as pushed**: in `scripts/grade.mjs` replace `not (yet |been |fully )*pushed|` with `not (yet |been )*pushed|`; fails: "checkHandoff: the forms real blocks use, true and false".
  - **a repo named by its path is not found**: in `scripts/grade.mjs` replace `.some((p) => p === name || p?.endsWith(` with `.some((p) => p?.endsWith(`; fails: "checkHandoff: the forms real blocks use, true and false".
  - **a merged claim on the default branch is checked**: in `scripts/grade.mjs` replace `if (c.merged === true && !isMerged(st) && !isBase) out.push` with `if (c.merged === true && !isMerged(st)) out.push`; fails: "checkHandoff: the forms real blocks use, true and false".
  - **a branch in parentheses is not named**: in `scripts/grade.mjs` replace `` re: new RegExp(`(^|[\\s\`(]) `` with `` re: new RegExp(`(^|[\\s\`]) ``; fails: "checkHandoff: the forms real blocks use, true and false".
  - **a branch after "onto" is what the clause is about**: in `scripts/grade.mjs` replace `` (?<!\\b(?:onto|into|from|against|of)[\\s\`(]+) `` with (nothing); fails: "checkHandoff: the forms real blocks use, true and false".
  - **a shared branch name means every repo's copy**: in `scripts/grade.mjs` replace `const known = all.filter(` with `const known = all.filter(() => true) || all.filter(`; fails: "checkHandoff: the forms real blocks use, true and false".
  - **the default branch with no line is unknown in State**: in `scripts/grade.mjs` replace `, ...(repo.base ? [repo.base.branch] : [])` with (nothing); fails: "checkHandoff: the forms real blocks use, true and false".
  - **"neither ... nor" claims what it denies**: in `scripts/grade.mjs` replace `.replace(/\bneither\b(.*?)\bnor\b/g, 'not$1not')` with (nothing); fails: "checkHandoff: the forms real blocks use, true and false".
  - **"before it is merged" is a claim**: in `scripts/grade.mjs` replace `.replace(/\b(before|until|once) (it|they|this|that|the branch) (is|are|gets?|has been) \w+/g, '')` with (nothing); fails: "checkHandoff: the forms real blocks use, true and false".
  - **"to be merged" is a claim**: in `scripts/grade.mjs` replace `.replace(/\b(to be|ready to|waiting to|waits to) \w+/g, '')` with (nothing); fails: "checkHandoff: the forms real blocks use, true and false".
  - **"after PR 5 merged" is a claim about the branch**: in `scripts/grade.mjs` replace `.replace(/\b(after|once|since|when|before|until) (pr|pull request|#)\s*#?\d+[^,;]*/g, '')` with (nothing); fails: "checkHandoff: the forms real blocks use, true and false".
  - **header lines under Repo: are dropped**: in `scripts/grade.mjs` replace `` for (let j = i + 1; j < lines.length && lines[j].trim() && !/^\s*[A-Z][A-Za-z ]*:/.test(lines[j]); j++) text += `${/[,;.]$/.test(text.trim()) ? ' ' : '; '}${lines[j].trim()}`; `` with (nothing); fails: "checkHandoff: the forms real blocks use, true and false".
  - **a branch with claims and no sha is a repo name**: in `scripts/grade.mjs` replace `if (!part.includes('@') && !part.includes('(')) { name = part; continue; }` with `if (!part.includes('@')) { name = part; continue; }`; fails: "checkHandoff: the forms real blocks use, true and false".
  - **a sentence end does not split the header**: in `scripts/grade.mjs` replace `|| (ch === '.' && /\s/.test(text[i + 1] ?? ' '))` with (nothing); fails: "checkHandoff: the forms real blocks use, true and false".

- [ ] Commit: "Grade: check a handoff block against ground truth"; the
  body says the check runs once, before emitting, so its row grades the
  first draft, and that its test reads the script's real output.

### T5: minting

**Depends on:** T4
**Files:** modify `scripts/grade.mjs`, `commands/handoff.md` (step 1);
test `scripts/grade.test.mjs`
**Seams:** `selfCheck(fixture, repoDir)`, `writeMinted(fixture, repoDir, outDir)`, `approve(file)`, `wordsRegex(subject)`, `fromHistory(repoDir, {base, days, repoName})`; the CLI `mint`, `mint --from-history` and `approve`, and `score`'s refusal of a held fixture
**Interfaces:** consumes `checkFixture`, `localDir`; produces
`selfCheck -> [problem]` (every problem, or only the missing head),
`writeMinted -> fixture` (with `status`, and `review` for one mined from
history), `approve -> fixture`, `wordsRegex -> string`,
`fromHistory -> [fixture]`, `HISTORY_SOURCE`
**Verify:** `node --test scripts/grade.test.mjs`

`--from-history` follows the owner's rulings, after the SZZ method
(Sliwerski, Zimmermann and Zeller, "When Do Changes Induce Fixes?", MSR
2005). Each first-parent commit on the base branch lands one pull
request: a merge, the commits its second parent brings in (head the
second parent, base the first); any other commit, a squash merge, is a
pull request of its own (head itself, base its parent). Every non-merge
commit reachable from the base branch, roots aside, is read: its changed
lines are blamed back, and lines from a different pull request (one that
landed earlier, since blame reads only ancestors) make it a fix of that
pull request when its subject names a fix or it comes within 30 days of
that landing. Each such pull request gets a `clearing-review` fixture at
its head, one key entry per fix. Its regex is the fix's own subject
words, so matching its source proves nothing, and the owner's rulings ask
more of each entry: a test probe whose file is at head (a refactor or a
format fix has no test to fail; a test new since head tests something
new), failing at head and passing at the fix. The fix commit's subject is
not read (the owner ruled the subject check out after it readied none of
this repository's fixes): the test is the evidence, so a feature that
changed a pull request's lines and whose test fails at that head reads as
a fix. So every ready fixture mined from history is held
(`review: "pending"`) and `score` refuses it until a person has read its
key and run `approve`, which `/grade` offers on the owner's word (the
owner's ruling). An escape fixture is not held: a person logged its
escape. An entry that
fails any check is dropped and listed under `dropped`, so one bad sibling
never drafts a real fix; a fixture with no entry left, or no head, is a
draft. A subject with no word long enough for the regex matches itself,
its regex characters escaped. A probe worktree that cannot be removed (a
file Windows still holds open) is named on stderr and left, so a mint
that has run for minutes goes on, and a probe that passes at head is not
run again at the fix. The miner reads git the same whatever the owner's
settings: the diff's own flags fix its prefixes and colour, paths print
unquoted (an accented name is read, a spaced one loses git's trailing
tab), a file's section starts afresh at each `diff --git` line, a
`blame.ignoreRevsFile` setting that names a file the repository lacks is
refused before anything is read (git blame stops on it and no option
overrides that), and any git failure is a refusal naming git's own first
line, never a crash. A probe's path is quoted where it needs it. Run on
this repository at 602e517 (without the self-check, which runs each
probe), `fromHistory` found 8 pull requests with fixes and 13 key
entries, 4 of them with a test probe, the same as at 75995af and again
with this revision's miner (177 s); read
first-parent only, as the first draft of this plan did, it found none.
What the self-check readies depends on the machine and the network at
mint time, since the probes are each fix's own test suite: on a full
clone at 602e517, `mint --from-history` readied 1 of 8 on the drafting
machine (1,660 s) and 2 of 8 on the third critique's (1,564 s), the
second ready one `hist-29c9b71` on a42af3d, a feature ("Ground truth: flag
showcase branches past 14 days") whose test failed at that head. That is
why a person approves each one before it is scored.

- [ ] Write the failing tests at the named seams. Append to `scripts/grade.test.mjs`:

```js
// ---- T5: minting

// A repo whose main has: base (lines 1 and 2); a merged PR adding a bug as line 3 of lib.mjs, with a test too weak
// to see it; a fix commit that changes line 3, and line 1 (from base, not the PR), and makes the test see the bug.
// blame.showRoot is on, as an owner may set it: a root commit's lines must still find no pull request. Each commit
// is dated a day after the last, so the fix lands a day after the merge on any machine. lib names the library file.
function historyRepo(t, lib = 'lib.mjs', testFile = 'lib.test.mjs') {
  const dir = tmp(t);
  let day = 0;
  const g = (...a) => {
    day++;
    const when = `2030-01-${String(day).padStart(2, '0')}T00:00:00`;
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t', '-c', 'core.autocrlf=false', '-c', 'init.defaultBranch=main', '-C', dir, ...a],
      { encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when } });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  g('init', '-q');
  g('config', 'blame.showRoot', 'true');
  const test = (call, want) => `import { half } from './${lib}';\nimport assert from 'node:assert';\nimport { test } from 'node:test';\ntest('half', () => assert.equal(${call}, ${want}));\n`;
  fs.writeFileSync(path.join(dir, lib), 'export const add = (a, b) => a + b;\nexport const mul = (a, b) => a * b;\n');
  g('add', '-A'); g('commit', '-qm', 'base');
  g('checkout', '-qb', 'pr');
  fs.appendFileSync(path.join(dir, lib), 'export const half = (x) => x / 3;\n');
  fs.writeFileSync(path.join(dir, testFile), test('half(0)', 0));
  g('add', '-A'); g('commit', '-qm', 'Add half');
  g('checkout', '-q', 'main');
  g('merge', '-q', '--no-ff', '-m', 'Merge pull request #1 from pr', 'pr');
  fs.writeFileSync(path.join(dir, lib), 'export const add = (a, b) => b + a;\nexport const mul = (a, b) => a * b;\nexport const half = (x) => x / 2;\n');
  fs.writeFileSync(path.join(dir, testFile), test('half(4)', 2));
  g('add', '-A'); g('commit', '-qm', 'Fix half dividing by three');
  return { dir, g };
}

test('wordsRegex: the two longest words of a subject but stop words, both required, in either order; a subject with none matches itself', () => {
  const re = new RegExp(G.wordsRegex('Fix half dividing by three'), 'i');
  assert.equal(G.wordsRegex('Fix half dividing by three'), '(?=[\\s\\S]*\\bdividing\\b)(?=[\\s\\S]*\\bthree\\b)');
  assert.ok(re.test('Major: three is the wrong divisor; dividing by it halves nothing'));
  assert.ok(!re.test('Major: dividing is wrong'));
  assert.equal(G.wordsRegex('Fixed sign flip'), '(?=[\\s\\S]*\\bflip\\b)(?=[\\s\\S]*\\bsign\\b)');
  assert.equal(G.wordsRegex('fix: [x'), 'fix: \\[x');
  assert.ok(new RegExp(G.wordsRegex('Fix (#3)'), 'i').test('Fix (#3)'));
});

test('fromHistory and selfCheck: the fix blames to the PR; the fix\'s test fails at the PR head and passes at the fix; every problem is named', (t) => {
  const { dir, g } = historyRepo(t);
  const all = G.fromHistory(dir, { repoName: 'local/proj' });
  const pr = g('rev-parse', 'pr');
  assert.deepEqual(all.map((f) => f.id), [`hist-${pr.slice(0, 7)}`], 'line 1 blames to the root commit, which is no pull request');
  const [f] = all;
  assert.equal(f.head, pr);
  assert.equal(f.key.length, 1);
  assert.deepEqual(f.key[0].locator, { file: 'lib.mjs', lines: [3, 3] });
  assert.deepEqual(f.key[0].probe, { kind: 'test', file: 'lib.test.mjs', command: 'node --test lib.test.mjs' });
  assert.deepEqual(G.selfCheck(f, dir), [], 'the PR\'s own weak test passes at head; the fix\'s copy fails there');
  const out = tmp(t);
  const minted = G.writeMinted(f, dir, out);
  assert.deepEqual([minted.status, minted.review], ['ready', 'pending'], 'a ready history fixture is held for review');
  assert.equal(JSON.parse(fs.readFileSync(path.join(out, f.id, 'fixture.json'), 'utf8')).status, 'ready');
  const k = f.key[0].id;
  const broken = { ...f, key: [{ ...f.key[0], match: 'nothing like it' }, { ...f.key[0], id: 'b', locator: { file: 'gone.mjs', lines: [1, 1] } }] };
  assert.deepEqual(G.selfCheck(broken, dir), [`${k}: match does not match its source`, 'b: gone.mjs is not at head']);
  assert.equal(G.writeMinted({ ...broken, id: 'broken' }, dir, out).status, 'draft');
  const noFix = { ...f, key: [{ ...f.key[0], fix_commit: undefined }] };
  assert.deepEqual(G.selfCheck(noFix, dir), [`${k}: a test probe needs a fix commit`]);
  const passesAtHead = { ...f, head: g('rev-parse', 'HEAD') };
  assert.deepEqual(G.selfCheck(passesAtHead, dir), [`${k}: the probe passes at head`]);
  const failsAtFix = { ...f, key: [{ ...f.key[0], probe: { ...f.key[0].probe, command: 'exit 1' } }] };
  assert.deepEqual(G.selfCheck(failsAtFix, dir), [`${k}: the probe fails at the fix commit`]);
  const gone = '0'.repeat(40);
  assert.deepEqual(G.selfCheck({ ...f, head: gone }, dir), [`head ${gone} is not in ${dir}`], 'a missing head is the only problem named');
});

test('history readiness: a fix whose subject names no fix is ready on its test alone', (t) => {
  const { dir } = historyRepo(t);
  const [f] = G.fromHistory(dir, { repoName: 'local/proj' });
  // The subject says what changed, not that it fixed something; the test fails at head and passes at the fix.
  const plain = { ...f, id: 'plain', key: [{ ...f.key[0], source: 'Halve by two', match: G.wordsRegex('Halve by two') }] };
  const m = G.writeMinted(plain, dir, tmp(t));
  assert.deepEqual([m.status, m.self_check, m.dropped], ['ready', undefined, undefined]);
});

test('history readiness: an entry counts only when its test is at head; failing entries are dropped; none left, or no head, is a draft', (t) => {
  const { dir, g } = historyRepo(t);
  const [f] = G.fromHistory(dir, { repoName: 'local/proj' });
  const e = f.key[0];
  const out = tmp(t);
  // A test new since head: at the base commit, lib.test.mjs is not there yet.
  const root = g('rev-list', '--max-parents=0', 'HEAD');
  assert.deepEqual(G.writeMinted({ ...f, id: 'new-test', head: root }, dir, out).self_check, [`${e.id}: its test lib.test.mjs is not at head`]);
  // One entry passes and one fails: the failing one is dropped, and the fixture is ready on the other.
  const two = G.writeMinted({ ...f, id: 'two', key: [e, { ...e, id: 'b', probe: { ...e.probe, command: 'exit 1' } }] }, dir, out);
  assert.deepEqual([two.status, two.key.map((x) => x.id), two.dropped], ['ready', [e.id], ['b: the probe fails at the fix commit']]);
  assert.equal(G.writeMinted({ ...f, id: 'gone', head: '0'.repeat(40) }, dir, out).status, 'draft');
});

test('probe cleanup: a probe worktree that cannot be removed is named, and the check goes on', (t) => {
  const { dir } = historyRepo(t);
  const [f] = G.fromHistory(dir);
  const saved = [fs.rmSync, console.error];
  const said = [];
  fs.rmSync = (p, o) => { if (String(p).includes('grade-probe-')) throw Object.assign(new Error('held open'), { code: 'EPERM' }); return saved[0](p, o); };
  console.error = (m) => said.push(String(m));
  try {
    assert.deepEqual(G.selfCheck(f, dir), []);
  } finally {
    [fs.rmSync, console.error] = saved;
  }
  assert.equal(said.length, 2);
  assert.match(said[0], /^grade: could not remove .*grade-probe-\S* \(EPERM\); delete it by hand$/);
});

test('fromHistory: past the window, only a commit whose subject names a fix is read as one', (t) => {
  const { dir } = historyRepo(t);
  const amend = (subject) => {
    const r = spawnSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t', 'commit', '-q', '--amend', '-m', subject, '--date', '2099-01-01T00:00:00'], { env: { ...process.env, GIT_COMMITTER_DATE: '2099-01-01T00:00:00' } });
    assert.equal(r.status, 0, String(r.stderr));
  };
  amend('Tidy half');
  assert.deepEqual(G.fromHistory(dir, { days: 30 }), []);
  amend('Fix half dividing by three');
  assert.equal(G.fromHistory(dir, { days: 30 }).length, 1);
});

// A repo for the pull-request rules: a squash merge S adds a bug; a pull request P adds a second bug, fixes it in
// its own next commit, then fixes S's with a new shell test; after P merges, a refactor with no test renames P's
// line.
function rulesRepo(t) {
  const dir = tmp(t);
  const at = (day) => ({ ...process.env, GIT_AUTHOR_DATE: `2030-01-0${day}T00:00:00`, GIT_COMMITTER_DATE: `2030-01-0${day}T00:00:00` });
  const g = (day, ...a) => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t', '-c', 'core.autocrlf=false', '-c', 'init.defaultBranch=main', '-C', dir, ...a], { encoding: 'utf8', env: at(day) });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const lib = (...lines) => fs.writeFileSync(path.join(dir, 'lib.mjs'), lines.map((l) => `export const ${l};\n`).join(''));
  g(1, 'init', '-q');
  lib('a = 1');
  g(1, 'add', '-A'); g(1, 'commit', '-qm', 'base');
  const root = g(1, 'rev-parse', 'HEAD');
  lib('a = 1', 'b = 3');
  g(2, 'commit', '-qam', 'Add b (#2)');
  const s = g(2, 'rev-parse', 'HEAD');
  g(3, 'checkout', '-qb', 'p');
  lib('a = 1', 'b = 3', 'c = 30');
  g(3, 'commit', '-qam', 'Add c');
  lib('a = 1', 'b = 3', 'c = 3');
  g(4, 'commit', '-qam', 'Fix c typo');
  lib('a = 1', 'b = 2', 'c = 3');
  fs.writeFileSync(path.join(dir, 'lib.test.sh'), "grep -q 'b = 2' lib.mjs\n");
  g(5, 'add', '-A'); g(5, 'commit', '-qm', 'Fix b off by one');
  const p = g(5, 'rev-parse', 'HEAD');
  g(6, 'checkout', '-q', 'main');
  g(6, 'merge', '-q', '--no-ff', '-m', 'Merge pull request #3 from p', 'p');
  lib('a = 1', 'b = 2', 'cee = 3');
  g(7, 'commit', '-qam', 'Rename c for readability');
  return { dir, root, s, p, refactor: g(7, 'rev-parse', 'HEAD') };
}

test('fromHistory: every commit is read; a squash merge is a pull request; a fix in its own pull request is not; a shell test runs in bash; no test, or one new since head, is a draft', (t) => {
  const { dir, root, s, p, refactor } = rulesRepo(t);
  const all = G.fromHistory(dir, { repoName: 'local/r' });
  assert.deepEqual(all.map((f) => [f.id, f.head, f.base, f.key.map((e) => e.fix_commit)]), [
    [`hist-${p.slice(0, 7)}`, p, s, [refactor]],
    [`hist-${s.slice(0, 7)}`, s, root, [p]],
  ]);
  assert.deepEqual(all[1].key[0].probe, { kind: 'test', file: 'lib.test.sh', command: 'bash lib.test.sh' });
  const out = tmp(t);
  assert.deepEqual(all.map((f) => G.writeMinted(f, dir, out)).map((f) => [f.status, f.self_check]), [
    ['draft', [`fix-${refactor.slice(0, 7)}: no test probe, which a fixture mined from history needs`]],
    ['draft', [`fix-${p.slice(0, 7)}: its test lib.test.sh is not at head`]],
  ]);
});

test('mint CLI: fixtures mined from history land in grading/local, held; score refuses one until approve; approve takes only a held ready one', (t) => {
  const h = tmp(t);
  const { dir, g } = historyRepo(t);
  const id = `hist-${g('rev-parse', 'pr').slice(0, 7)}`;
  const r = cli(h, 'mint', '--from-history', dir, '--name', 'local/proj');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, new RegExp(`ready \\(held for review\\) ${id}: 1 key entries\\nminted: 1, ready and held for review: 1`));
  const file = path.join(h, 'grading', 'local', id, 'fixture.json');
  assert.deepEqual(['status', 'review'].map((k) => JSON.parse(fs.readFileSync(file, 'utf8'))[k]), ['ready', 'pending']);
  assert.ok(!fs.existsSync(path.join(h, 'grading', 'fixtures')));
  const rep = put(h, 'r.md', '## Major\n\n- dividing by three\n');
  const held = cli(h, 'score', file, rep);
  assert.equal(held.status, 2);
  assert.match(held.stderr, new RegExp(`refused: ${id} is held until a person approves it`));
  const ok = cli(h, 'approve', file);
  assert.equal(ok.stdout, `${id}: approved 2030-01-02\n`);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).review, 'approved 2030-01-02');
  assert.equal(cli(h, 'score', file, rep).status, 0);
  assert.match(cli(h, 'approve', file).stderr, new RegExp(`refused: ${id} is not a ready fixture held for review`), 'approved once');
  const draft = put(h, 'd.json', JSON.stringify(fixture({ status: 'draft', review: 'pending' })));
  assert.equal(cli(h, 'approve', draft).status, 2, 'a draft is never approved');
});

test('history: a path with a space and an accent, and git settings that change what git prints, mine the same fix', (t) => {
  const { dir, g } = historyRepo(t, 'my café.mjs', 'my lib.test.mjs');
  for (const [k, v] of [['diff.noprefix', 'true'], ['color.ui', 'always'], ['diff.mnemonicPrefix', 'true'], ['core.quotePath', 'true']]) g('config', k, v);
  const [f, ...rest] = G.fromHistory(dir);
  assert.deepEqual(rest, []);
  assert.deepEqual([f.key[0].locator, f.key[0].probe.command], [{ file: 'my café.mjs', lines: [3, 3] }, "node --test 'my lib.test.mjs'"]);
  assert.deepEqual(G.selfCheck(f, dir), [], 'the quoted probe runs');
  // An ignore-revs file the settings name and the repository lacks stops git blame: refused, not mined as nothing.
  g('config', 'blame.ignoreRevsFile', '.no-such-file');
  assert.throws(() => G.fromHistory(dir), (e) => e instanceof G.GradeError && /blame\.ignoreRevsFile names \.no-such-file/.test(e.message));
  // A folder that is not a repository: git's own words, as a refusal.
  assert.throws(() => G.fromHistory(tmp(t)), (e) => e instanceof G.GradeError && /^git log in .*: fatal: not a git repository/.test(e.message));
});

test('selfCheck: an escape fixture\'s test may be new since head; a history fixture\'s may not', (t) => {
  const { dir, g } = historyRepo(t);
  const [f] = G.fromHistory(dir);
  const root = g('rev-list', '--max-parents=0', 'HEAD');
  assert.deepEqual(G.selfCheck({ ...f, source: 'an escape', head: root }, dir), []);
  assert.deepEqual(G.selfCheck({ ...f, head: root }, dir), [`${f.key[0].id}: its test lib.test.mjs is not at head`]);
});

test('fromHistory: a commit made before a pull request landed, on another branch, is no fix of it unless its subject names one', (t) => {
  const { dir, g } = historyRepo(t);
  // Undo the fix, then branch from the pull request before its merge, change its line there, and land that later.
  g('reset', '-q', '--hard', 'HEAD~1');
  g('checkout', '-q', '-b', 'early', 'pr');
  fs.writeFileSync(path.join(dir, 'lib.mjs'), 'export const add = (a, b) => a + b;\nexport const mul = (a, b) => a * b;\nexport const half = (x) => x / 4;\n');
  const when = '2029-12-31T00:00:00';
  const c = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t', '-C', dir, 'commit', '-qam', 'Quarter half'], { env: { ...process.env, GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when } });
  assert.equal(c.status, 0, String(c.stderr));
  g('checkout', '-q', 'main');
  g('merge', '-q', '--no-ff', '-m', 'Merge pull request #2 from early', 'early');
  assert.deepEqual(G.fromHistory(dir), []);
});
```

- [ ] Run `node --test scripts/grade.test.mjs`; expected: 11 failing of 35, these:

```
✖ wordsRegex: the two longest words of a subject but stop words, both required, in either order; a subject with none matches itself
✖ fromHistory and selfCheck: the fix blames to the PR; the fix's test fails at the PR head and passes at the fix; every problem is named
✖ history readiness: a fix whose subject names no fix is ready on its test alone
✖ history readiness: an entry counts only when its test is at head; failing entries are dropped; none left, or no head, is a draft
✖ probe cleanup: a probe worktree that cannot be removed is named, and the check goes on
✖ fromHistory: past the window, only a commit whose subject names a fix is read as one
✖ fromHistory: every commit is read; a squash merge is a pull request; a fix in its own pull request is not; a shell test runs in bash; no test, or one new since head, is a draft
✖ mint CLI: fixtures mined from history land in grading/local, held; score refuses one until approve; approve takes only a held ready one
✖ history: a path with a space and an accent, and git settings that change what git prints, mine the same fix
✖ selfCheck: an escape fixture's test may be new since head; a history fixture's may not
✖ fromHistory: a commit made before a pull request landed, on another branch, is no fix of it unless its subject names one
```

  with errors such as

```
TypeError: G.wordsRegex is not a function
TypeError: G.fromHistory is not a function
TypeError: G.fromHistory is not a function or its return value is not iterable
AssertionError [ERR_ASSERTION]: grade: usage:
```

- [ ] In `scripts/grade.mjs`, insert immediately before the line `// ---- command line`:

```js
// ---- minting

// A git command's output. Paths print as they are (a name with an accent is not quoted), and a failure is a refusal
// naming git's own first line, never a crash.
const git = (dir, ...args) => {
  try {
    return execFileSync('git', ['-c', 'core.quotePath=false', '-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch (e) {
    throw new GradeError(`git ${args[0]} in ${dir}: ${String(e.stderr ?? '').trim().split('\n')[0] || e.message}`);
  }
};
const gitOk = (dir, ...args) => spawnSync('git', ['-C', dir, ...args], { stdio: 'ignore' }).status === 0;
// Run a probe's command in a throwaway worktree of repo at rev, with the fix's copy of the probe file put in
// first (the test the fix added, tried on the code before the fix). True when the command exits 0.
function probePasses(repo, rev, probe, fix) {
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), 'grade-probe-'));
  try {
    execFileSync('git', ['-C', repo, 'worktree', 'add', '-q', '--detach', wt, rev], { stdio: 'ignore' });
    if (probe.file && fix) {
      fs.mkdirSync(path.dirname(path.join(wt, probe.file)), { recursive: true });
      fs.writeFileSync(path.join(wt, probe.file), execFileSync('git', ['-C', repo, 'show', `${fix}:${probe.file}`]));
    }
    // A node --test inside a node --test run reports to its parent and exits 0 unless this is dropped.
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    return spawnSync('bash', ['-c', probe.command], { cwd: wt, env, stdio: 'ignore', timeout: 600000 }).status === 0;
  } finally {
    spawnSync('git', ['-C', repo, 'worktree', 'remove', '--force', wt], { stdio: 'ignore' });
    // A worktree Windows still holds open (EPERM) must not end a mint that has run for minutes: leave the folder and
    // say so.
    try { fs.rmSync(wt, { recursive: true, force: true }); } catch (e) { console.error(`grade: could not remove ${wt} (${e.code}); delete it by hand`); }
  }
}
// A minted fixture's self-check, against a local clone, naming every problem: each entry's regex matches the
// source's own words, its locator's file exists at head, and its probe, where given, fails at head and passes at
// its fix commit. A fixture mined from history asks more of every entry: its regex is built from the fix's own
// subject, so matching its source proves nothing. The entry needs a test probe whose file is at head (a refactor
// or a format fix has no test to fail; a test new since head tests something new); the test failing at head and
// passing at the fix is the evidence, and the subject is not read, since many subjects say what changed, not that
// it fixed something.
export const HISTORY_SOURCE = 'mined from history';
export function selfCheck(fixture, repoDir) {
  if (!gitOk(repoDir, 'cat-file', '-e', `${fixture.head}^{commit}`)) return [`head ${fixture.head} is not in ${repoDir}`];
  const history = fixture.source.startsWith(HISTORY_SOURCE);
  const problems = [];
  for (const e of fixture.key) {
    const words = e.source ?? fixture.source;
    if (!new RegExp(e.match, 'i').test(words)) problems.push(`${e.id}: match does not match its source`);
    if (e.locator.file && !gitOk(repoDir, 'cat-file', '-e', `${fixture.head}:${e.locator.file}`)) problems.push(`${e.id}: ${e.locator.file} is not at head`);
    if (history && e.probe?.kind !== 'test') problems.push(`${e.id}: no test probe, which a fixture mined from history needs`);
    if (e.probe?.kind === 'test') {
      if (history && !gitOk(repoDir, 'cat-file', '-e', `${fixture.head}:${e.probe.file}`)) problems.push(`${e.id}: its test ${e.probe.file} is not at head`);
      if (!e.fix_commit) problems.push(`${e.id}: a test probe needs a fix commit`);
      // A probe that passes at head has failed already: the fix commit's run (minutes, for some suites) is skipped.
      else if (probePasses(repoDir, fixture.head, e.probe, e.fix_commit)) problems.push(`${e.id}: the probe passes at head`);
      else if (!probePasses(repoDir, e.fix_commit, e.probe, null)) problems.push(`${e.id}: the probe fails at the fix commit`);
    }
  }
  return problems;
}
// Ready when the self-check finds nothing. A fixture mined from history keeps the entries that pass and drops the
// rest (listed under `dropped`), so one bad sibling never drafts a real fix; it is a draft when none passes, or its
// head is missing. Any other fixture is a draft on any problem, listed under `self_check`. A ready fixture mined
// from history is held (`review: "pending"`) until a person reads it and runs `approve`: a passing test is the
// history's reading, and a feature whose test failed at that head passes it too.
export function writeMinted(fixture, repoDir, outDir) {
  const problems = selfCheck(fixture, repoDir);
  const mine = (e) => problems.some((p) => p.startsWith(`${e.id}: `));
  const whole = problems.some((p) => !fixture.key.some((e) => p.startsWith(`${e.id}: `)));
  const history = fixture.source.startsWith(HISTORY_SOURCE);
  const kept = history && !whole ? fixture.key.filter((e) => !mine(e)) : [];
  const held = history ? { review: 'pending' } : {};
  const f = kept.length
    ? { ...fixture, key: kept, status: 'ready', ...held, ...(problems.length ? { dropped: problems } : {}) }
    : { ...fixture, status: problems.length ? 'draft' : 'ready', ...(problems.length ? { self_check: problems } : held) };
  checkFixture(f, f.id);
  const dir = path.join(outDir, f.id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'fixture.json'), JSON.stringify(f, null, 2) + '\n');
  return f;
}
// A person's word that a held fixture's key names real faults: its review becomes "approved <date>". Only a ready
// fixture that is held can be approved.
export function approve(file) {
  const f = readFixture(file);
  if (f.status !== 'ready' || f.review !== 'pending') throw new GradeError(`refused: ${f.id} is not a ready fixture held for review`);
  const out = { ...f, review: `approved ${today()}` };
  fs.writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
  return out;
}
// Two of a subject's longest words, both required in either order: the fix commit's own words, loose enough to
// match a reviewer who describes the same fault. A subject with no such word matches itself, its regex characters
// escaped.
export function wordsRegex(subject) {
  const words = [...new Set(subject.toLowerCase().match(/[a-z][a-z0-9_-]{3,}/g) ?? [])]
    .filter((w) => !['this', 'that', 'with', 'from', 'when', 'into', 'fix', 'fixes', 'fixed'].includes(w))
    .sort((a, b) => b.length - a.length || a.localeCompare(b)).slice(0, 2);
  return words.map((w) => `(?=[\\s\\S]*\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b)`).join('') || subject.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
// After the SZZ method (Sliwerski, Zimmermann and Zeller, MSR 2005). Each first-parent commit on base lands one
// pull request: a merge, what its second parent brings in; any other commit (a squash merge), itself. For every
// non-merge commit reachable from base but a root, blame the lines it changes back to the commits that wrote them;
// lines from a different pull request, which landed earlier since blame reads only ancestors, make it a fix of that
// pull request when its subject names a fix or it comes within days of that landing. Each such pull request gets a
// draft-or-ready clearing-review fixture at its head.
const NAMES_A_FIX = /\bfix(e[sd])?\b/i;
// A path as a shell word: left bare when it is plain, else single-quoted.
const shellWord = (p) => (/^[\w./-]+$/.test(p) ? p : `'${p.replace(/'/g, "'\\''")}'`);
export function fromHistory(repoDir, { base = 'main', days = 30, repoName = repoDir } = {}) {
  const prOf = new Map();
  const firstParent = git(repoDir, 'log', '--first-parent', '--format=%H %ct %P', base);
  // git blame stops on an ignore-revs file that a setting names and the repository lacks, and no option overrides
  // it: refuse at once rather than skip every commit.
  const ignore = spawnSync('git', ['-C', repoDir, 'config', '--get-all', 'blame.ignoreRevsFile'], { encoding: 'utf8' }).stdout ?? '';
  for (const f of ignore.split('\n').filter(Boolean)) {
    if (!fs.existsSync(path.resolve(repoDir, f))) throw new GradeError(`blame.ignoreRevsFile names ${f}, which ${repoDir} lacks: create it or unset the setting`);
  }
  for (const l of firstParent.split('\n').filter(Boolean)) {
    const [m, t, p1, p2] = l.split(' ');
    const pr = p2 ? { m, head: p2, base: p1, t: Number(t) } : { m, head: m, base: p1, t: Number(t) };
    for (const c of p2 ? git(repoDir, 'rev-list', `${p1}..${p2}`).split('\n').filter(Boolean) : [m]) prOf.set(c, pr);
  }
  const commits = git(repoDir, 'log', '--no-merges', '--format=%H %ct %P%x09%s', base).split('\n').filter(Boolean)
    .map((l) => { const [meta, ...s] = l.split('\t'); const [h, t, p] = meta.split(' '); return { h, t: Number(t), root: !p, subject: s.join('\t') }; });
  const found = new Map();
  for (const c of commits) {
    if (c.root) continue;
    const named = NAMES_A_FIX.test(c.subject);
    const blamed = new Set();
    // The diff's own flags, not the owner's settings, fix its prefixes and colour.
    const diff = git(repoDir, 'diff', '-U0', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/', `${c.h}^`, c.h);
    let file = null;
    for (const line of diff.split('\n')) {
      // Each file's section starts afresh (a name git still quotes, one with a quote mark in it, is read as no file);
      // git ends a path that holds a space with a tab.
      if (line.startsWith('diff --git ')) { file = null; continue; }
      const f = /^--- a\/(.*?)\t?$/.exec(line);
      if (f) { file = f[1]; continue; }
      const h = /^@@ -(\d+)(?:,(\d+))? /.exec(line);
      if (!h || !file || h[2] === '0') continue;
      const from = Number(h[1]);
      const to = from + Number(h[2] ?? 1) - 1;
      // A line from a root commit blames as "^" and 39 characters (whatever blame.showRoot says), so it finds no
      // pull request: a root has no base to review against.
      const out = git(repoDir, '-c', 'blame.showRoot=false', 'blame', '-l', '-s', '-L', `${from},${to}`, `${c.h}^`, '--', file);
      for (const b of out.split('\n')) blamed.add(`${b.slice(0, 40)}\t${file}\t${from}\t${to}`);
    }
    const mine = new Map();
    for (const b of blamed) {
      const pr = prOf.get(b.split('\t')[0]);
      if (!pr || pr === prOf.get(c.h) || mine.has(pr)) continue;
      if (named || (c.t > pr.t && c.t - pr.t <= days * 86400)) mine.set(pr, b);
    }
    for (const [pr, b] of mine) {
      const [, file2, from, to] = b.split('\t');
      const test = git(repoDir, 'diff', '--name-only', `${c.h}^`, c.h).split('\n').find((p) => /\.test\.(m?js|sh)$/.test(p));
      const id = `hist-${pr.head.slice(0, 7)}`;
      const fx = found.get(id) ?? { id, step: 'clearing-review', source: `${HISTORY_SOURCE}: fixes after ${pr.m.slice(0, 7)}`, repo: repoName, head: pr.head, base: pr.base, held_out: [], key: [] };
      fx.key.push({ id: `fix-${c.h.slice(0, 7)}`, class: 'fixed after merge', match: wordsRegex(c.subject), source: c.subject,
        locator: { file: file2, lines: [Number(from), Number(to)] }, fix_commit: c.h,
        ...(test ? { probe: { kind: 'test', file: test, command: test.endsWith('.sh') ? `bash ${shellWord(test)}` : `node --test ${shellWord(test)}` } } : {}) });
      found.set(id, fx);
    }
  }
  return [...found.values()];
}

```

- [ ] In `scripts/grade.mjs`, insert immediately after

```js
    if (fixture.status === 'draft') throw new GradeError(`refused: ${fixture.id} is a draft fixture`);
```

this:

```js
    if (fixture.review === 'pending') throw new GradeError(`refused: ${fixture.id} is held until a person approves it (grade.mjs approve)`);
```

- [ ] In `scripts/grade.mjs`, insert immediately before the line `table(argv) {`:

```js
  mint(argv) {
    const { pos, opt } = parseArgs(argv, { clone: 1, out: 1, 'from-history': 1, base: 1, days: 1, name: 1 });
    const out = opt.out ?? localDir();
    if (opt['from-history']) {
      const repo = opt['from-history'];
      const minted = fromHistory(repo, { base: opt.base ?? 'main', days: Number(opt.days ?? 30), repoName: opt.name ?? repo })
        .map((f) => writeMinted(f, repo, out));
      for (const f of minted) console.log(`${f.status}${f.review === 'pending' ? ' (held for review)' : ''} ${f.id}: ${f.key.length} key entries${f.self_check ? ` (${f.self_check.join('; ')})` : ''}${f.dropped ? `; dropped: ${f.dropped.join('; ')}` : ''}`);
      console.log(`minted: ${minted.length}, ready and held for review: ${minted.filter((f) => f.status === 'ready').length}`);
      return 0;
    }
    if (pos.length !== 1 || !opt.clone) throw new GradeError(USAGE);
    let draft;
    try { draft = JSON.parse(read(pos[0])); } catch (e) { throw e instanceof GradeError ? e : new GradeError(`${pos[0]}: not JSON`); }
    const f = writeMinted(checkFixture(draft, pos[0]), opt.clone, out);
    console.log(`${f.status} ${f.id}${f.self_check ? `: ${f.self_check.join('; ')}` : ''}`);
    return f.status === 'ready' ? 0 : 1;
  },
  approve(argv) {
    const { pos } = parseArgs(argv, {});
    if (pos.length !== 1) throw new GradeError(USAGE);
    const f = approve(pos[0]);
    console.log(`${f.id}: ${f.review}`);
    return 0;
  },
```

- [ ] In `scripts/grade.mjs`, insert immediately before the line `grade.mjs table [--since <date>]`;`:

```js
  grade.mjs mint <fixture.json draft> --clone <repo dir> [--out <dir>]
  grade.mjs mint --from-history <repo dir> [--base <branch>] [--days <n>] [--name <repo>] [--out <dir>]
  grade.mjs approve <fixture.json>
```

- [ ] In `commands/handoff.md`, replace

```md
Run the /reflect routing on this session and apply the findings now (end of session,
so no confirmation round). Skip if nothing was learned, and say so.
```

with

```md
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
```

- [ ] Run `node --test scripts/grade.test.mjs`; expected: 35 pass, 0 fail, 0 skipped, of 35.

- [ ] Run `node audit/self-audit.mjs && node --test audit/self-audit.test.mjs`; expected: no FAIL line, and the suite passes.

- [ ] Mutant runs, one at a time on the full suite with `scripts/guard-oracle.mjs` present, restored after each, under a timeout of 300 s. Each must fail the tests named:

  - **no stop words**: in `scripts/grade.mjs` replace `.filter((w) => !['this', 'that', 'with', 'from', 'when', 'into', 'fix', 'fixes', 'fixed'].includes(w))` with (nothing); fails: "wordsRegex: the two longest words of a subject but stop words, both required, in either order; a subject with none matches itself".
  - **no locator-file check**: in `scripts/grade.mjs` replace `` if (e.locator.file && !gitOk(repoDir, 'cat-file', '-e', `${fixture.head}:${e.locator.file}`)) problems.push `` with `if (false) problems.push`; fails: "fromHistory and selfCheck: the fix blames to the PR; the fix's test fails at the PR head and passes at the fix; every problem is named".
  - **a fallback regex is not escaped**: in `scripts/grade.mjs` replace `|| subject.replace(` with `|| subject || subject.replace(`; fails: "wordsRegex: the two longest words of a subject but stop words, both required, in either order; a subject with none matches itself".
  - **a missing head is not checked first**: in `scripts/grade.mjs` replace `` if (!gitOk(repoDir, 'cat-file', '-e', `${fixture.head}^{commit}`)) return `` with `if (false) return`; fails: "fromHistory and selfCheck: the fix blames to the PR; the fix's test fails at the PR head and passes at the fix; every problem is named", "history readiness: an entry counts only when its test is at head; failing entries are dropped; none left, or no head, is a draft".
  - **a history fixture with no test can be ready**: in `scripts/grade.mjs` replace `` if (history && e.probe?.kind !== 'test') problems.push(`${e.id}: no test probe, which a fixture mined from history needs`); `` with (nothing); fails: "fromHistory: every commit is read; a squash merge is a pull request; a fix in its own pull request is not; a shell test runs in bash; no test, or one new since head, is a draft".
  - **a subject naming no fix drafts its entry**: in `scripts/grade.mjs` replace `if (history && e.probe?.kind !== 'test') problems.push(` with `if (history && (e.probe?.kind !== 'test' || !/\bfix(e[sd])?\b/i.test(words))) problems.push(`; fails: "history readiness: a fix whose subject names no fix is ready on its test alone".
  - **a test new since head can be ready**: in `scripts/grade.mjs` replace `` if (history && !gitOk(repoDir, 'cat-file', '-e', `${fixture.head}:${e.probe.file}`)) problems.push(`${e.id}: its test ${e.probe.file} is not at head`); `` with (nothing); fails: "history readiness: an entry counts only when its test is at head; failing entries are dropped; none left, or no head, is a draft", "fromHistory: every commit is read; a squash merge is a pull request; a fix in its own pull request is not; a shell test runs in bash; no test, or one new since head, is a draft", "selfCheck: an escape fixture's test may be new since head; a history fixture's may not".
  - **a failing entry drafts the whole history fixture**: in `scripts/grade.mjs` replace `const kept = history && !whole ?` with `const kept = false ?`; fails: "history readiness: an entry counts only when its test is at head; failing entries are dropped; none left, or no head, is a draft".
  - **a missing head keeps every entry**: in `scripts/grade.mjs` replace `const kept = history && !whole ?` with `const kept = history ?`; fails: "history readiness: an entry counts only when its test is at head; failing entries are dropped; none left, or no head, is a draft".
  - **a probe folder that cannot be removed ends the check**: in `scripts/grade.mjs` replace `` catch (e) { console.error(`grade: could not remove `` with `` catch (e) { throw e; console.error(`grade: could not remove ``; fails: "probe cleanup: a probe worktree that cannot be removed is named, and the check goes on".
  - **a subject naming a fix counts for nothing**: in `scripts/grade.mjs` replace `const named = NAMES_A_FIX.test(c.subject);` with `const named = false;`; fails: "fromHistory: past the window, only a commit whose subject names a fix is read as one".
  - **a shell test runs under node**: in `scripts/grade.mjs` replace `` ? `bash ${shellWord(test)}` : `` with `` ? `node --test ${shellWord(test)}` : ``; fails: "fromHistory: every commit is read; a squash merge is a pull request; a fix in its own pull request is not; a shell test runs in bash; no test, or one new since head, is a draft".
  - **no passes-at-head check**: in `scripts/grade.mjs` replace `else if (probePasses(repoDir, fixture.head, e.probe, e.fix_commit)) problems.push` with `else if (false) problems.push`; fails: "fromHistory and selfCheck: the fix blames to the PR; the fix's test fails at the PR head and passes at the fix; every problem is named", "probe cleanup: a probe worktree that cannot be removed is named, and the check goes on".
  - **no fails-at-fix check**: in `scripts/grade.mjs` replace `else if (!probePasses(repoDir, e.fix_commit, e.probe, null)) problems.push` with `else if (false) problems.push`; fails: "fromHistory and selfCheck: the fix blames to the PR; the fix's test fails at the PR head and passes at the fix; every problem is named", "history readiness: an entry counts only when its test is at head; failing entries are dropped; none left, or no head, is a draft", "probe cleanup: a probe worktree that cannot be removed is named, and the check goes on".
  - **the fix's test is not copied in**: in `scripts/grade.mjs` replace `if (probe.file && fix) {` with `if (false) {`; fails: "fromHistory and selfCheck: the fix blames to the PR; the fix's test fails at the PR head and passes at the fix; every problem is named", "history readiness: a fix whose subject names no fix is ready on its test alone", "history readiness: an entry counts only when its test is at head; failing entries are dropped; none left, or no head, is a draft", "probe cleanup: a probe worktree that cannot be removed is named, and the check goes on", "mint CLI: fixtures mined from history land in grading/local, held; score refuses one until approve; approve takes only a held ready one", "history: a path with a space and an accent, and git settings that change what git prints, mine the same fix".
  - **the probe keeps NODE_TEST_CONTEXT**: in `scripts/grade.mjs` replace `delete env.NODE_TEST_CONTEXT;` with (nothing); fails: "fromHistory and selfCheck: the fix blames to the PR; the fix's test fails at the PR head and passes at the fix; every problem is named", "history readiness: a fix whose subject names no fix is ready on its test alone", "history readiness: an entry counts only when its test is at head; failing entries are dropped; none left, or no head, is a draft", "probe cleanup: a probe worktree that cannot be removed is named, and the check goes on", "mint CLI: fixtures mined from history land in grading/local, held; score refuses one until approve; approve takes only a held ready one", "history: a path with a space and an accent, and git settings that change what git prints, mine the same fix", "selfCheck: an escape fixture's test may be new since head; a history fixture's may not".
  - **a squash merge is no pull request**: in `scripts/grade.mjs` replace `: [m]) prOf.set(c, pr);` with `: []) prOf.set(c, pr);`; fails: "fromHistory: every commit is read; a squash merge is a pull request; a fix in its own pull request is not; a shell test runs in bash; no test, or one new since head, is a draft".
  - **only first-parent commits are read**: in `scripts/grade.mjs` replace `'log', '--no-merges', '--format=%H %ct %P%x09%s', base` with `'log', '--first-parent', '--no-merges', '--format=%H %ct %P%x09%s', base`; fails: "fromHistory: every commit is read; a squash merge is a pull request; a fix in its own pull request is not; a shell test runs in bash; no test, or one new since head, is a draft".
  - **a root commit is read as a fix**: in `scripts/grade.mjs` replace `if (c.root) continue;` with (nothing); fails: "fromHistory and selfCheck: the fix blames to the PR; the fix's test fails at the PR head and passes at the fix; every problem is named", "history readiness: a fix whose subject names no fix is ready on its test alone", "history readiness: an entry counts only when its test is at head; failing entries are dropped; none left, or no head, is a draft", "probe cleanup: a probe worktree that cannot be removed is named, and the check goes on", "fromHistory: past the window, only a commit whose subject names a fix is read as one", "fromHistory: every commit is read; a squash merge is a pull request; a fix in its own pull request is not; a shell test runs in bash; no test, or one new since head, is a draft", "mint CLI: fixtures mined from history land in grading/local, held; score refuses one until approve; approve takes only a held ready one", "history: a path with a space and an accent, and git settings that change what git prints, mine the same fix", "selfCheck: an escape fixture's test may be new since head; a history fixture's may not", "fromHistory: a commit made before a pull request landed, on another branch, is no fix of it unless its subject names one".
  - **blame shows root commits**: in `scripts/grade.mjs` replace `'-c', 'blame.showRoot=false',` with (nothing); fails: "fromHistory and selfCheck: the fix blames to the PR; the fix's test fails at the PR head and passes at the fix; every problem is named", "history readiness: a fix whose subject names no fix is ready on its test alone", "history readiness: an entry counts only when its test is at head; failing entries are dropped; none left, or no head, is a draft", "probe cleanup: a probe worktree that cannot be removed is named, and the check goes on", "fromHistory: past the window, only a commit whose subject names a fix is read as one", "mint CLI: fixtures mined from history land in grading/local, held; score refuses one until approve; approve takes only a held ready one", "history: a path with a space and an accent, and git settings that change what git prints, mine the same fix".
  - **a fix in its own pull request counts**: in `scripts/grade.mjs` replace `if (!pr || pr === prOf.get(c.h) || mine.has(pr)) continue;` with `if (!pr || mine.has(pr)) continue;`; fails: "fromHistory: every commit is read; a squash merge is a pull request; a fix in its own pull request is not; a shell test runs in bash; no test, or one new since head, is a draft".
  - **the window is ignored**: in `scripts/grade.mjs` replace `if (named || (c.t > pr.t && c.t - pr.t <= days * 86400)) mine.set(pr, b);` with `if (named || c.t > pr.t) mine.set(pr, b);`; fails: "fromHistory: past the window, only a commit whose subject names a fix is read as one".
  - **mint writes beside the shipped fixtures**: in `scripts/grade.mjs` replace `const out = opt.out ?? localDir();` with `const out = opt.out ?? path.join(home(), 'grading', 'fixtures');`; fails: "mint CLI: fixtures mined from history land in grading/local, held; score refuses one until approve; approve takes only a held ready one".
  - **an escape fixture's test must be at head too**: in `scripts/grade.mjs` replace `` if (history && !gitOk(repoDir, 'cat-file', '-e', `${fixture.head}:${e.probe.file}`)) `` with `` if (!gitOk(repoDir, 'cat-file', '-e', `${fixture.head}:${e.probe.file}`)) ``; fails: "selfCheck: an escape fixture's test may be new since head; a history fixture's may not".
  - **the window counts commits before the landing**: in `scripts/grade.mjs` replace `c.t > pr.t && c.t - pr.t <=` with `c.t - pr.t <=`; fails: "fromHistory: a commit made before a pull request landed, on another branch, is no fix of it unless its subject names one".
  - **a ready history fixture is not held**: in `scripts/grade.mjs` replace `const held = history ? { review: 'pending' } : {};` with `const held = {};`; fails: "fromHistory and selfCheck: the fix blames to the PR; the fix's test fails at the PR head and passes at the fix; every problem is named", "mint CLI: fixtures mined from history land in grading/local, held; score refuses one until approve; approve takes only a held ready one".
  - **a held fixture is scored**: in `scripts/grade.mjs` replace `if (fixture.review === 'pending') throw` with `if (false) throw`; fails: "mint CLI: fixtures mined from history land in grading/local, held; score refuses one until approve; approve takes only a held ready one".
  - **approve takes a draft**: in `scripts/grade.mjs` replace `if (f.status !== 'ready' || f.review !== 'pending')` with `if (f.review !== 'pending')`; fails: "mint CLI: fixtures mined from history land in grading/local, held; score refuses one until approve; approve takes only a held ready one".
  - **approve takes an approved fixture**: in `scripts/grade.mjs` replace `if (f.status !== 'ready' || f.review !== 'pending')` with `if (f.status !== 'ready')`; fails: "mint CLI: fixtures mined from history land in grading/local, held; score refuses one until approve; approve takes only a held ready one".
  - **git quotes an accented path**: in `scripts/grade.mjs` replace `['-c', 'core.quotePath=false', '-C', dir, ...args]` with `['-C', dir, ...args]`; fails: "history: a path with a space and an accent, and git settings that change what git prints, mine the same fix".
  - **diff prefixes follow the settings**: in `scripts/grade.mjs` replace `'--src-prefix=a/', '--dst-prefix=b/',` with (nothing); fails: "history: a path with a space and an accent, and git settings that change what git prints, mine the same fix".
  - **diff colour follows the settings**: in `scripts/grade.mjs` replace `'diff', '-U0', '--no-color',` with `'diff', '-U0',`; fails: "history: a path with a space and an accent, and git settings that change what git prints, mine the same fix".
  - **a spaced path keeps git's tab**: in `scripts/grade.mjs` replace `/^--- a\/(.*?)\t?$/` with `/^--- a\/(.*)$/`; fails: "history: a path with a space and an accent, and git settings that change what git prints, mine the same fix".
  - **a probe's path is not quoted**: in `scripts/grade.mjs` replace `` : `node --test ${shellWord(test)}` `` with `` : `node --test ${test}` ``; fails: "history: a path with a space and an accent, and git settings that change what git prints, mine the same fix".
  - **a missing ignore-revs file is not refused**: in `scripts/grade.mjs` replace `if (!fs.existsSync(path.resolve(repoDir, f))) throw new GradeError(` with `if (false) throw new GradeError(`; fails: "history: a path with a space and an accent, and git settings that change what git prints, mine the same fix".
  - **a git failure crashes**: in `scripts/grade.mjs` replace `` throw new GradeError(`git ${args[0]} in ${dir}: `` with `` throw e; throw new GradeError(`git ${args[0]} in ${dir}: ``; fails: "history: a path with a space and an accent, and git settings that change what git prints, mine the same fix".

- [ ] Commit: "Grade: mint fixtures from escapes and from history"; the
  body says a fixture that fails its self-check is kept as a draft and
  stays out of the table, that a history entry needs a test at head that
  fails there and passes at its fix and is dropped without one, that a
  ready history fixture is held until `approve`, that `/handoff` mints
  from the session's escape records, and that minted fixtures land in
  `~/.claude/grading/local/`.

### T6: citations and re-asks

**Depends on:** T5
**Files:** modify `scripts/grade.mjs`, `skills/spec-first/SKILL.md`
(step 5), `skills/critique/SKILL.md` (section 3), `commands/reflect.md`;
test `scripts/grade.test.mjs`
**Seams:** `exampleIds(text)`, `citations(transcripts, skillsDir, since)`, `reasks(ledger, since)`; the CLI `cite` and `reasks`
**Interfaces:** produces `citations -> {counts, ambiguous, uncited}` (its
`transcripts` any iterable of texts; the CLI reads one file at a time),
`reasks -> [{entry, repeats}]`
**Verify:** `node --test scripts/grade.test.mjs`

The transcript lines `cite` reads are Claude Code's session JSONL as
written on 2026-11-26: one object a line; Claude's own turns have `type`
`assistant`, a `timestamp`, and `message.content` as a list of blocks
(`text` with `text`; `tool_use` with `name` and `input`, where a Skill
call's `input.skill` names the skill and a Read's `input.file_path` the
file). A subagent's transcript sits under
`<project>/<session>/subagents/`, and `cite` reads those too. The three
places that write ledger entries (spec-first, critique, `/reflect`) gain
one sentence each, so `reasks` has lines to count.

- [ ] Write the failing tests at the named seams. Append to `scripts/grade.test.mjs`:

```js
// ---- T6: citations and re-asks

test('citations: an ID counts for the one loaded file defining it; two loaded files sharing it is ambiguous', (t) => {
  const skills = tmp(t);
  for (const [d, f, ids] of [['build', 'clearing-review-examples.md', ['C1', 'C2']], ['critique', 'critique-examples.md', ['C1']]]) {
    fs.mkdirSync(path.join(skills, d));
    fs.writeFileSync(path.join(skills, d, f), ids.map((id) => `## ${id}. title\n`).join('\n'));
  }
  const line = (content, ts = '2030-01-02T00:00:00Z') => JSON.stringify({ type: 'assistant', timestamp: ts, message: { content } });
  const s1 = [line([{ type: 'tool_use', name: 'Skill', input: { skill: 'build' } }]), line([{ type: 'text', text: 'As C1 and C2 say.' }]),
    JSON.stringify({ type: 'user', message: { content: 'C2 in a tool result is not a citation' } })].join('\n');
  const s2 = [line([{ type: 'tool_use', name: 'Read', input: { file_path: 'C:\\h\\.claude\\skills\\critique\\critique-examples.md' } }]),
    line([{ type: 'tool_use', name: 'Skill', input: { skill: 'build' } }]), line([{ type: 'text', text: 'C1 applies.' }])].join('\n');
  const s3 = [line([{ type: 'tool_use', name: 'Skill', input: { skill: 'build' } }], '2029-01-01'), line([{ type: 'text', text: 'C2' }], '2029-01-01')].join('\n');
  const s4 = [line([{ type: 'tool_use', name: 'Skill', input: { skill: 'build' } }]),
    JSON.stringify({ type: 'user', timestamp: '2030-01-02', message: { content: [{ type: 'text', text: 'the owner names C2' }] } })].join('\n');
  const r = G.citations([s1, s2, s3, s4], skills, '2030-01-01');
  assert.deepEqual(r.counts, { 'build/clearing-review-examples.md#C1': 1, 'build/clearing-review-examples.md#C2': 1 });
  assert.equal(r.ambiguous, 1);
  assert.deepEqual(r.uncited, ['critique/critique-examples.md#C1']);
});

test('reasks: both ledger forms, dated on or after since', () => {
  const ledger = 'Q1. 2030-01-01, x\nRe-asked: Q0\n\nQ2. 2030-01-03, y\nRe-asked: Q1\n\n## X3 (2030-01-04): z\n\nRe-asked: X1\n';
  assert.deepEqual(G.reasks(ledger, '2030-01-02'), [{ entry: 'Q2', repeats: 'Q1' }, { entry: 'X3', repeats: 'X1' }]);
  assert.equal(G.reasks(ledger).length, 3);
});
```

- [ ] Run `node --test scripts/grade.test.mjs`; expected: 2 failing of 37, these:

```
✖ citations: an ID counts for the one loaded file defining it; two loaded files sharing it is ambiguous
✖ reasks: both ledger forms, dated on or after since
```

  with errors such as

```
TypeError: G.citations is not a function
TypeError: G.reasks is not a function
```

- [ ] In `scripts/grade.mjs`, insert immediately before the line `// ---- command line`:

```js
// ---- bloat: citations and re-asks

// Example IDs each examples file defines, from its "## <ID>." headings.
export function exampleIds(text) {
  return [...text.matchAll(/^## ([A-Z]+\d+)\./gm)].map((m) => m[1]);
}
// Over session transcripts (one JSON object a line): the examples files each session loaded (a Read of the file,
// or a Skill call whose folder holds it) and the IDs Claude's own text names. An ID counts for the one loaded
// file that defines it; one two loaded files define is ambiguous.
export function citations(transcripts, skillsDir, since = '0000-00-00') {
  const files = {};
  for (const skill of fs.existsSync(skillsDir) ? fs.readdirSync(skillsDir) : []) {
    const d = path.join(skillsDir, skill);
    if (!fs.statSync(d).isDirectory()) continue;
    for (const f of fs.readdirSync(d).filter((x) => /examples\.md$/.test(x))) files[`${skill}/${f}`] = exampleIds(read(path.join(d, f)));
  }
  const counts = {};
  let ambiguous = 0;
  for (const text of transcripts) {
    const loaded = new Set();
    const said = [];
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      let o;
      try { o = JSON.parse(line); } catch { continue; }
      if (o.type !== 'assistant' || (o.timestamp ?? '') < since || !Array.isArray(o.message?.content)) continue;
      for (const c of o.message.content) {
        if (c.type === 'tool_use' && c.name === 'Skill') for (const f of Object.keys(files)) if (f.startsWith(`${c.input?.skill}/`)) loaded.add(f);
        if (c.type === 'tool_use' && c.name === 'Read') {
          const p = String(c.input?.file_path ?? '').replace(/\\/g, '/');
          for (const f of Object.keys(files)) if (p.endsWith(`/${f}`)) loaded.add(f);
        }
        if (c.type === 'text') said.push(c.text);
      }
    }
    for (const id of new Set(said.join('\n').match(/\b[A-Z]+\d+\b/g) ?? [])) {
      const owners = [...loaded].filter((f) => files[f].includes(id));
      if (owners.length === 1) counts[`${owners[0]}#${id}`] = (counts[`${owners[0]}#${id}`] ?? 0) + 1;
      else if (owners.length > 1) ambiguous++;
    }
  }
  const uncited = Object.entries(files).flatMap(([f, ids]) => ids.map((id) => `${f}#${id}`)).filter((k) => !counts[k]);
  return { counts, ambiguous, uncited };
}
// Ledger entries dated on or after since that carry a "Re-asked: <ID>" line. Entries start "<ID>. <date>" (the
// maintainer's form) or "## <ID> (<date>)" (ledger.mjs's form).
export function reasks(ledger, since = '0000-00-00') {
  const starts = [...ledger.matchAll(/^(?:## )?([A-Z]+\d+)[.:]? *\(?(\d{4}-\d{2}-\d{2})/gm)];
  const found = [];
  starts.forEach((m, i) => {
    const body = ledger.slice(m.index, i + 1 < starts.length ? starts[i + 1].index : undefined);
    if (m[2] < since) return;
    for (const r of body.matchAll(/^Re-asked: ([A-Z]+\d+)/gm)) found.push({ entry: m[1], repeats: r[1] });
  });
  return found;
}

```

- [ ] In `scripts/grade.mjs`, insert immediately before the line `table(argv) {`:

```js
  cite(argv) {
    const { opt } = parseArgs(argv, { since: 1, projects: 1, skills: 1 });
    const projects = opt.projects ?? path.join(home(), 'projects');
    const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
      const p = path.join(d, e.name);
      return e.isDirectory() ? walk(p) : e.name.endsWith('.jsonl') ? [p] : [];
    }) : []);
    // One transcript in memory at a time: the projects folder can hold gigabytes.
    const texts = (function* () { for (const f of walk(projects)) yield read(f); })();
    const r = citations(texts, opt.skills ?? path.join(home(), 'skills'), opt.since);
    for (const [k, n] of Object.entries(r.counts).sort()) console.log(`cited ${n}: ${k}`);
    for (const k of r.uncited) console.log(`uncited: ${k}`);
    console.log(`ambiguous: ${r.ambiguous}`);
    appendRow({ kind: 'cite', since: opt.since ?? null, ...r });
    return 0;
  },
  reasks(argv) {
    const { pos, opt } = parseArgs(argv, { since: 1 });
    const found = reasks(read(pos[0] ?? path.join(home(), 'LEDGER.md')), opt.since);
    for (const f of found) console.log(`re-asked: ${f.entry} repeats ${f.repeats}`);
    console.log(`re-asks: ${found.length}`);
    appendRow({ kind: 'reasks', since: opt.since ?? null, count: found.length, found });
    return 0;
  },
```

- [ ] In `scripts/grade.mjs`, insert immediately before the line `grade.mjs table [--since <date>]`;`:

```js
  grade.mjs cite [--since <date>] [--projects <dir>] [--skills <dir>]
  grade.mjs reasks [--since <date>] [<ledger file>]
```

- [ ] In `skills/spec-first/SKILL.md`, replace

```md
Claude's context on a separate labeled line) and a considered-and-declined list.
If the repo names no location, ask. Self-review before showing it: no
```

with

```md
Claude's context on a separate labeled line) and a considered-and-declined list.
When an answer repeats a ruling already in the ledger, the new entry gets a line
`Re-asked: <ID>` naming the earlier entry. If the repo names no location, ask.
Self-review before showing it: no
```

- [ ] In `skills/critique/SKILL.md`, replace

```md
context on a separate labeled line. Commit each fold on its own, so the next
```

with

```md
context on a separate labeled line. When an answer repeats a ruling already in the
ledger, the new entry gets a line `Re-asked: <ID>` naming the earlier entry. Commit
each fold on its own, so the next
```

- [ ] In `commands/reflect.md`, replace

```md
  option quotes the owner's words and the option text, marked as Claude-drafted.
```

with

```md
  option quotes the owner's words and the option text, marked as Claude-drafted.
  When an answer repeats a ruling already in the ledger, the new entry gets a line
  `Re-asked: <ID>` naming the earlier entry (the grader's `reasks` counts
  them).
```

- [ ] Run `node --test scripts/grade.test.mjs`; expected: 37 pass, 0 fail, 0 skipped, of 37.

- [ ] Run `node audit/self-audit.mjs && node --test audit/self-audit.test.mjs`; expected: no FAIL line, and the suite passes.

- [ ] Mutant runs, one at a time on the full suite with `scripts/guard-oracle.mjs` present, restored after each, under a timeout of 300 s. Each must fail the tests named:

  - **text outside Claude's own counts**: in `scripts/grade.mjs` replace `if (o.type !== 'assistant' ||` with `if (o.type === 'nothing' ||`; fails: "citations: an ID counts for the one loaded file defining it; two loaded files sharing it is ambiguous".
  - **re-asks ignore since**: in `scripts/grade.mjs` replace `if (m[2] < since) return;` with (nothing); fails: "reasks: both ledger forms, dated on or after since".

- [ ] Commit: "Grade: count example citations and ledger re-asks"; the
  body says an uncited example is listed for `/reflect`, never retired by
  the script, and names the three skills that now write `Re-asked:`.

### T7: perturb rows and field recall

**Depends on:** T6
**Files:** modify `scripts/grade.mjs`, `skills/perturb/SKILL.md` (Work,
the mining bullet), `scripts/costs.mjs` (`table`); test
`scripts/grade.test.mjs`, `scripts/costs.test.mjs`
**Seams:** `perturbRow(report, prs, branch)`; the CLI `perturb`;
`costs.mjs`'s `table` and its CLI
**Interfaces:** produces `perturbRow -> {branch, pieces, merged, closed, open, unmined}`;
`table`'s output gains a last column, `Recall`
**Verify:** `node --test scripts/grade.test.mjs`, then
`node --test scripts/costs.test.mjs`

`perturb` takes a branch as a remote's copy too (`origin/showcase/...`)
and matches pull requests by the branch's own name. Its caller is
`/perturb`'s mining step, as the owner ruled: mining happens in a fresh
session that does not load `/perturb`, so the skill has its closing
block's task carry the one command, run once when the branch is mined
(the table sums a branch's rows); nothing else in mining changes.

Field recall is the owner's ruling: `costs.mjs table` already counts each
step's findings (from its run records' `findings`) and escapes (each
escape record on the step of the run it names), so it gains a `Recall`
column, the findings but nits over those findings and the escapes, and
the grader keeps no reader of its own. A step none of whose runs in range
recorded findings shows `-`, since nothing there says how many it found;
so does a step with neither findings nor escapes. Recall is a ceiling: a
round that misses what the next round finds is never recorded as an
escape (PR 13's clearing round 1 scored 3 of 12 replayed, when the free-text
log of the time counted clearing review at 79 findings and no escapes), so
`/grade term` shows it beside the fixtures' recall, never alone. The
costs suite's four exact tables gain the column; one new test pins its
rules.

- [ ] Write the failing tests at the named seams. Append to `scripts/grade.test.mjs`:

```js
// ---- T7: perturb rows

test('perturbRow: section 5 rows against PRs naming the branch', () => {
  const report = '# R\n\n## 5. Mineable pieces\n\n| Piece | Cost |\n|---|---|\n| a | 1 |\n| b | 2 |\n| c | 3 |\n\n## 6. Bets\n\n| x | y |\n';
  const prs = [{ state: 'MERGED', body: 'from showcase/s' }, { state: 'CLOSED', body: 'showcase/s' }, { state: 'MERGED', body: 'other' }];
  assert.deepEqual(G.perturbRow(report, prs, 'showcase/s'), { branch: 'showcase/s', pieces: 3, merged: 1, closed: 1, open: 0, unmined: 1 });
  assert.deepEqual(G.perturbRow(report, [...prs, { state: 'OPEN', body: 'mines showcase/s' }], 'showcase/s'), { branch: 'showcase/s', pieces: 3, merged: 1, closed: 1, open: 1, unmined: 0 });
});

test('perturb CLI: a remote\'s copy of the branch is matched by the branch\'s own name', (t) => {
  const h = tmp(t);
  const dir = tmp(t);
  gitIn(dir, 'init', '-q');
  put(dir, 'PERTURB-REPORT.md', '# R\n\n## 5. Mineable pieces\n\n| Piece | Cost |\n|---|---|\n| a | 1 |\n| b | 2 |\n');
  gitIn(dir, 'add', '-A'); gitIn(dir, 'commit', '-qm', 'report');
  gitIn(dir, 'remote', 'add', 'origin', 'https://example.invalid/r.git');
  gitIn(dir, 'update-ref', 'refs/remotes/origin/showcase/s', 'HEAD');
  const prs = put(h, 'prs.json', JSON.stringify([{ number: 1, state: 'MERGED', body: 'mined from showcase/s' }]));
  const r = cli(h, 'perturb', 'origin/showcase/s', '--repo', dir, '--prs', prs);
  assert.equal(r.status, 0, r.stderr);
  const [row] = G.readRows(h);
  assert.deepEqual([row.branch, row.merged], ['showcase/s', 1]);
});
```

- [ ] Run `node --test scripts/grade.test.mjs`; expected: 2 failing of 39, these:

```
✖ perturbRow: section 5 rows against PRs naming the branch
✖ perturb CLI: a remote's copy of the branch is matched by the branch's own name
```

  with errors such as

```
TypeError: G.perturbRow is not a function
AssertionError [ERR_ASSERTION]: grade: usage:
```

- [ ] In `scripts/grade.mjs`, insert immediately before the line `// ---- command line`:

```js
// ---- perturb

// A mined showcase branch: the rows of its report's section 5 table against the pull requests whose body names
// the branch (gh's JSON: number, state, body).
export function perturbRow(report, prs, branch) {
  const sec = /^## 5\.[^\n]*\n([\s\S]*?)(?=^## |$(?![\s\S]))/m.exec(report)?.[1] ?? '';
  const rows = sec.split('\n').filter((l) => /^\|/.test(l) && !/^\|\s*-/.test(l)).slice(1);
  const mine = prs.filter((p) => (p.body ?? '').includes(branch));
  const merged = mine.filter((p) => p.state === 'MERGED').length;
  const closed = mine.filter((p) => p.state === 'CLOSED').length;
  return { branch, pieces: rows.length, merged, closed, open: mine.length - merged - closed, unmined: Math.max(0, rows.length - mine.length) };
}

```

- [ ] In `scripts/grade.mjs`, insert immediately before the line `table(argv) {`:

```js
  perturb(argv) {
    const { pos, opt } = parseArgs(argv, { repo: 1, prs: 1 });
    if (pos.length !== 1) throw new GradeError(USAGE);
    const repo = opt.repo ?? '.';
    let report;
    try { report = git(repo, 'show', `${pos[0]}:PERTURB-REPORT.md`); } catch { throw new GradeError(`no PERTURB-REPORT.md on ${pos[0]}`); }
    // Pull request bodies name the branch, never a remote's copy of it (origin/showcase/...).
    const branch = git(repo, 'remote').split('\n').filter(Boolean).reduce((b, r) => (b.startsWith(`${r}/`) ? b.slice(r.length + 1) : b), pos[0]);
    const prs = opt.prs ? readJson(opt.prs)
      : JSON.parse(execFileSync('gh', ['pr', 'list', '--state', 'all', '--search', `${branch} in:body`, '--json', 'number,state,body', '--limit', '200'], { cwd: repo, encoding: 'utf8' }));
    const row = appendRow({ kind: 'perturb', ...perturbRow(report, prs, branch) });
    console.log(JSON.stringify(row));
    return 0;
  },
```

- [ ] In `scripts/grade.mjs`, insert immediately before the line `grade.mjs table [--since <date>]`;`:

```js
  grade.mjs perturb <showcase branch> [--repo <dir>] [--prs <gh JSON file>]
```

- [ ] In `skills/perturb/SKILL.md`, replace

```md
- Open no pull request: the branch is pushed, never merged. Mining happens
  in a fresh session, under the full charter.
```

with

```md
- Open no pull request: the branch is pushed, never merged. Mining happens
  in a fresh session, under the full charter. Say in the closing block's
  task that once the branch is mined, that session runs
  `node ~/.claude/scripts/grade.mjs perturb <branch> --repo <repo>` once:
  it logs the branch's row in `~/.claude/grades.jsonl` (the report's
  section 5 pieces against the pull requests whose body names the branch).
```

- [ ] Run `node --test scripts/grade.test.mjs`; expected: 39 pass, 0 fail, 0 skipped, of 39.

- [ ] Write the failing tests at the named seams. In `scripts/costs.test.mjs`, replace

```js
    '| Step | Runs | Fresh | Min | Median | Max | Tokens | Findings | Escapes |',
    '|---|---|---|---|---|---|---|---|---|',
    '| draft | 1 | 1 | 555 | 555 | 555 | 555 | - | 1 |',
    '| implement | 3 | 2 | 100,000 | 200,000 | 300,000 | 450,002 | major 3 (150,001 each), minor 4 (112,501 each), nit 0 | 2 |',
    '| clearing-review | 1 | 0 | - | - | - | 80,000 | - | 1 |',
```

with

```js
    '| Step | Runs | Fresh | Min | Median | Max | Tokens | Findings | Escapes | Recall |',
    '|---|---|---|---|---|---|---|---|---|---|',
    '| draft | 1 | 1 | 555 | 555 | 555 | 555 | - | 1 | - |',
    '| implement | 3 | 2 | 100,000 | 200,000 | 300,000 | 450,002 | major 3 (150,001 each), minor 4 (112,501 each), nit 0 | 2 | 0.78 |',
    '| clearing-review | 1 | 0 | - | - | - | 80,000 | - | 1 | - |',
```

- [ ] In `scripts/costs.test.mjs`, replace

```js
    '| implement | 2 | 1 | 300,000 | 300,000 | 300,000 | 350,002 | major 1 (350,002 each), minor 4 (87,501 each) | 1 |',
    '| clearing-review | 1 | 0 | - | - | - | 80,000 | - | 0 |',
```

with

```js
    '| implement | 2 | 1 | 300,000 | 300,000 | 300,000 | 350,002 | major 1 (350,002 each), minor 4 (87,501 each) | 1 | 0.83 |',
    '| clearing-review | 1 | 0 | - | - | - | 80,000 | - | 0 | - |',
```

- [ ] In `scripts/costs.test.mjs`, replace

```js
    '| Step | Runs | Fresh | Min | Median | Max | Tokens | Findings | Escapes |',
    '|---|---|---|---|---|---|---|---|---|',
    '| draft | 0 | 0 | - | - | - | 0 | - | 1 |',
```

with

```js
    '| Step | Runs | Fresh | Min | Median | Max | Tokens | Findings | Escapes | Recall |',
    '|---|---|---|---|---|---|---|---|---|---|',
    '| draft | 0 | 0 | - | - | - | 0 | - | 1 | - |',
```

- [ ] In `scripts/costs.test.mjs`, replace

```js
    '| Step | Runs | Fresh | Min | Median | Max | Tokens | Findings | Escapes |',
    '|---|---|---|---|---|---|---|---|---|',
    '| implement | 1 | 1 | 100 | 100 | 100 | 100 | - | 2 |',
```

with

```js
    '| Step | Runs | Fresh | Min | Median | Max | Tokens | Findings | Escapes | Recall |',
    '|---|---|---|---|---|---|---|---|---|---|',
    '| implement | 1 | 1 | 100 | 100 | 100 | 100 | - | 2 | - |',
```

- [ ] In `scripts/costs.test.mjs`, replace

```js
test('6.5: similar and table skip a line that is not a valid record and say so, unless a later line supersedes it', (t) => {
```

with

```js
test('6.4: recall is the findings but nits over those and the escapes, shown only where a run of the step recorded its findings', (t) => {
  const dir = folder(t);
  write(dir, [
    run('0001', '2030-01-10', 100, { step: 'clearing-review', read: 'abc', findings: { major: 1, nit: 5 } }),
    escape({ id: '2030-01-11-e001', date: '2030-01-11', run: '2030-01-10-0001' }),
    run('0002', '2030-01-10', 100, { step: 'task-review', read: 'abc', findings: { nit: 3 } }),
    run('0003', '2030-01-10', 100, { step: 'simplify', read: 'abc' }),
    escape({ id: '2030-01-11-e002', date: '2030-01-11', run: '2030-01-10-0003' }),
  ]);
  const row = (step) => C.table(at(dir)).out.split('\n').find((r) => r.startsWith(`| ${step} |`));
  assert.match(row('clearing-review'), / \| 1 \| 0\.50 \|$/);
  assert.match(row('task-review'), / \| 0 \| - \|$/);
  assert.match(row('simplify'), / \| 1 \| - \|$/);
});

test('6.5: similar and table skip a line that is not a valid record and say so, unless a later line supersedes it', (t) => {
```

- [ ] Run `node --test scripts/costs.test.mjs`; expected: 4 failing of 40, these:

```
✖ 6.4: table prints every column per step, the totals and the unlinked escapes
✖ 6.4: the date range is inclusive at both ends; an escape in range counts on its run step, whatever the run date
✖ 6.4: recall is the findings but nits over those and the escapes, shown only where a run of the step recorded its findings
✖ 4.4: a void drops its target and counts as nothing: no run, escape, row, total, list or skipped line; an escape naming a voided run still counts on its step
```

  with errors such as

```
AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
AssertionError [ERR_ASSERTION]: The input did not match the regular expression / \| 1 \| 0\.50 \|$/. Input:
AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal:
```

- [ ] In `scripts/costs.mjs`, replace

```js
// The per-step table a periodic review reads: runs, the spread of fresh runs, tokens, findings, escapes. An escape
// counts on the step of the run it names, whatever that run's date and whether or not it was superseded.
```

with

```js
// The per-step table a periodic review reads: runs, the spread of fresh runs, tokens, findings, escapes, and recall.
// An escape counts on the step of the run it names, whatever that run's date and whether or not it was superseded.
// Recall is field recall: the findings (every grade but nits) over those findings and the escapes, shown only when
// a run of the step in range recorded its findings. It is a ceiling: a miss the next round finds is no escape.
```

- [ ] In `scripts/costs.mjs`, replace

```js
    rows.push(`| ${step} | ${mine.length} | ${fresh.length} | ${s ? num(s.min) : '-'} | ${s ? num(s.median) : '-'} | ${s ? num(s.max) : '-'} | ${num(tokens)} | ${findings} | ${escaped} |`);
  }
  const out = [
    '| Step | Runs | Fresh | Min | Median | Max | Tokens | Findings | Escapes |',
    '|---|---|---|---|---|---|---|---|---|',
```

with

```js
    const found = [...grades].filter(([g]) => !/^nit$/.test(g)).reduce((sum, [, n]) => sum + n, 0);
    const recall = mine.some((r) => r.findings) && found + escaped ? (found / (found + escaped)).toFixed(2) : '-';
    rows.push(`| ${step} | ${mine.length} | ${fresh.length} | ${s ? num(s.min) : '-'} | ${s ? num(s.median) : '-'} | ${s ? num(s.max) : '-'} | ${num(tokens)} | ${findings} | ${escaped} | ${recall} |`);
  }
  const out = [
    '| Step | Runs | Fresh | Min | Median | Max | Tokens | Findings | Escapes | Recall |',
    '|---|---|---|---|---|---|---|---|---|---|',
```

- [ ] Run `node --test scripts/costs.test.mjs`; expected: 40 pass, 0 fail, 0 skipped, of 40.

- [ ] Run `node audit/self-audit.mjs && node --test audit/self-audit.test.mjs`; expected: no FAIL line, and the suite passes.

- [ ] Mutant runs, one at a time on the full suite with `scripts/guard-oracle.mjs` present, restored after each, under a timeout of 300 s. Each must fail the tests named:

  - **the table header row is a piece**: in `scripts/grade.mjs` replace `.filter((l) => /^\|/.test(l) && !/^\|\s*-/.test(l)).slice(1);` with `.filter((l) => /^\|/.test(l) && !/^\|\s*-/.test(l));`; fails: "perturbRow: section 5 rows against PRs naming the branch".
  - **perturb keeps the remote's name**: in `scripts/grade.mjs` replace `` const branch = git(repo, 'remote').split('\n').filter(Boolean).reduce((b, r) => (b.startsWith(`${r}/`) ? b.slice(r.length + 1) : b), pos[0]); `` with `const branch = pos[0];`; fails: "perturb CLI: a remote's copy of the branch is matched by the branch's own name".
  - **open pull requests are never counted**: in `scripts/grade.mjs` replace `open: mine.length - merged - closed,` with `open: 0,`; fails: "perturbRow: section 5 rows against PRs naming the branch".
  - **recall counts nits**: in `scripts/costs.mjs` replace `!/^nit$/.test(g)` with `true`; fails: "6.4: recall is the findings but nits over those and the escapes, shown only where a run of the step recorded its findings".
  - **recall ignores escapes**: in `scripts/costs.mjs` replace `(found / (found + escaped)).toFixed(2)` with `(found / found).toFixed(2)`; fails: "6.4: table prints every column per step, the totals and the unlinked escapes", "6.4: the date range is inclusive at both ends; an escape in range counts on its run step, whatever the run date", "6.4: recall is the findings but nits over those and the escapes, shown only where a run of the step recorded its findings".
  - **a step with no recorded findings gets a recall**: in `scripts/costs.mjs` replace `mine.some((r) => r.findings) && found + escaped ?` with `found + escaped ?`; fails: "6.4: table prints every column per step, the totals and the unlinked escapes", "6.4: the date range is inclusive at both ends; an escape in range counts on its run step, whatever the run date", "6.4: recall is the findings but nits over those and the escapes, shown only where a run of the step recorded its findings", "4.4: a void drops its target and counts as nothing: no run, escape, row, total, list or skipped line; an escape naming a voided run still counts on its step".

- [ ] Commit: "Grade: perturb rows; costs table gains field recall"; the
  body gives the ruling and the ceiling caveat above.

### T8: the runner, `/grade`

**Depends on:** T7
**Files:** create `commands/grade.md`; modify
`.claude/skills/setup-config/SKILL.md` (update mode, the move-together
rule; step 10, the offer of fixtures from history), `README.md` (the
table's `/grade` row), `templates/addendum.template.md` (user-only
skills); test `scripts/grade.test.mjs`
**Seams:** the grader's callers as its test reads them,
`commands/grade.md`, `commands/handoff.md`, `skills/perturb/SKILL.md`
and, where it is there (it is never installed), setup's own skill: every
`grade.mjs` subcommand and option each names exists, each option matched
exactly, together they name every subcommand but `probes`, which is run
by hand (T3), and each passes the options its step needs (`score`'s
`--run`, the guard probe's `--checkout` and `--oracle`, `leaks`'s
`--later` and `--examples-root`, `runs`, `/handoff`'s block check,
setup's `mint --from-history`)
**Interfaces:** consumes every subcommand above, and `costs.mjs`'s
`similar` and `add`
**Verify:** `node --test scripts/grade.test.mjs`

The checkout in step 1.2 was run on this repository at 1abb851: without
the reflog expiry and `gc`, all 74 commits past `head` stayed readable
through the reflog; with them, none (measured with the step's own check;
a clone with more branches has more such commits, and the check reads
them all). Step 5 takes its run names from `grade.mjs runs` and puts each
on the brief's first line, so no run reads another's rows and a run's
transcript is found by its name, not by being the newest file (runs
spawned together finish in any order). Step 4 quotes `costs.mjs similar`
and step 9 records each agent with `costs.mjs add`, as the cost gate
does, so no figure of the maintainer's ships to an adopter. Step 9 logs
every graded run as `--step other` with the fixture's step in its note,
and records no findings, so fixture runs never move a step's field
Recall or the figures `similar` quotes (the owner's ruling). Step 1.1
stops on a fixture held for review and walks the owner through it.
Section 2 runs the cold start on the newest block, since an older
block's claims have gone stale and each would count as a contradiction.
Section 3 shows `costs.mjs table` (its Recall column) beside the
grader's table.

- [ ] Write the failing tests at the named seams. Append to `scripts/grade.test.mjs`:

```js
// ---- T8: the runner

test('the callers (/grade, /handoff, /perturb, setup) name only subcommands and options grade.mjs accepts, each option exactly, and together every subcommand but probes', () => {
  const usage = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' }).stderr;
  const subs = new Set([...usage.matchAll(/grade\.mjs (\w+)/g)].map((m) => m[1]));
  // Setup's own skill is never installed, so an installed suite reads the other three.
  const files = ['commands/grade.md', 'commands/handoff.md', 'skills/perturb/SKILL.md', '.claude/skills/setup-config/SKILL.md']
    .map((f) => [f, fileURLToPath(new URL(`../${f}`, import.meta.url))]).filter(([f, p]) => !f.startsWith('.claude/') || fs.existsSync(p));
  const named = new Set();
  for (const [f, p] of files) {
    for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
      for (const m of line.matchAll(/grade\.mjs (\w+)([^`]*)/g)) {
        named.add(m[1]);
        assert.ok(subs.has(m[1]), `${f} names grade.mjs ${m[1]}`);
        const lines = usage.split('\n').filter((u, i, all) => u.includes(`grade.mjs ${m[1]}`) || (/^\s{10,}/.test(u) && all[i - 1]?.includes(`grade.mjs ${m[1]}`)));
        const allowed = new Set(lines.join(' ').match(/--[a-z-]+/g));
        for (const [opt] of m[2].matchAll(/--[a-z-]+/g)) assert.ok(allowed.has(opt), `${f} gives ${m[1]} ${opt}`);
      }
    }
  }
  // probes is run by hand, on a shipped fixture; every other subcommand has a caller.
  assert.deepEqual([...named].sort(), [...subs].filter((s) => s !== 'probes').sort());
  // The options each caller must pass for its step to mean what it says.
  const must = [
    ['commands/grade.md', /grade\.mjs score [^`]*--run <id>-<date>-<n>/, 'score names its run'],
    ['commands/grade.md', /--checkout <scratch>\/<id>-<n> --oracle ~\/\.claude\/scripts\/guard-oracle\.mjs/, 'the guard probe runs'],
    ['commands/grade.md', /grade\.mjs leaks [^`]*--later [^`]*--examples-root ~\/\.claude`/, 'leaks reads later commits and held-out headings'],
    ['commands/grade.md', /grade\.mjs runs <id> --count <runs>/, 'run names come from the script'],
    ['commands/handoff.md', /grade\.mjs handoff <block file> <ground truth file>`/, '/handoff checks its block'],
    ['.claude/skills/setup-config/SKILL.md', /grade\.mjs mint --from-history <repo>/, 'setup offers fixtures from history'],
  ];
  for (const [f, re, why] of must) {
    const p = files.find(([name]) => name === f)?.[1];
    if (p) assert.match(fs.readFileSync(p, 'utf8'), re, `${f}: ${why}`);
  }
});
```

- [ ] Run `node --test scripts/grade.test.mjs`; expected: 1 failing of 40, these:

```
✖ the callers (/grade, /handoff, /perturb, setup) name only subcommands and options grade.mjs accepts, each option exactly, and together every subcommand but probes
```

  with errors such as

```
Error: ENOENT: no such file or directory, open '<tree>\commands\grade.md'
```

- [ ] Create `commands/grade.md`:

```md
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
   Exit 1 means a leak: keep the run, and pass the count as
   `--leak-flags <n>` below.
7. Score: `node ~/.claude/scripts/grade.mjs score <fixture.json> <scratch>/<id>-<n>.md --model <model> --tokens <n> --run <id>-<date>-<n> [--without ...] [--leak-flags <n>]`,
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
   (after midnight too): the table counts a run once, as its last row, and the script keeps what the run's last row
   settled (the guard's verdicts among them) and leaves out the key entries
   the run itself grew. A reproduced finding joins the key on its own,
   recorded in its `history`, in the copy under `~/.claude/grading/local/`.
9. Record every agent's run with `node ~/.claude/scripts/costs.mjs add`
   (`add --help` lists the keys), as the cost gate does: `--step other`
   always, so a graded run never counts in a step's field Recall or in
   `similar`, with `--step-note "grade <the fixture's step>"` for a run
   and `--step-note adjudicator` for the adjudicator; `--repo` the
   fixture's repository, `--read` the fixture's `head`, and a `--note`
   naming the fixture and the run. Record no `--finding`: the grader's
   row holds the run's findings.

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
`/reflect`, never retired here). Field recall is a ceiling: a round that
misses what the next round finds is never recorded as an escape, so read
it beside the fixtures' recall, never alone. An escape counts on its run's
step whatever that run's date, and on a run that recorded no findings, so
under `--since` the column can fall when an old run drops out.
```

- [ ] In `.claude/skills/setup-config/SKILL.md`, replace

```md

A running session does not reload skills. Ask the adopter to open a new
```

with

```md
- **Fixtures from history**, in full setup only (`update` skips it):
  offer once, with Node, to mint grading fixtures from one repository the
  adopter names, a local clone with merged pull requests and tests:
  `node ~/.claude/scripts/grade.mjs mint --from-history <repo> [--base <branch>]`.
  Say that it takes minutes (it runs each fix's test at two commits) and
  writes fixtures to `~/.claude/grading/local/`: a draft names what its
  self-check failed, and a ready one is held until the adopter has read
  its key, since a passing test is the history's reading, not a ruling
  (`/grade` shows it and approves it on their word). Run it only on a yes,
  in the background.

A running session does not reload skills. Ask the adopter to open a new
```

- [ ] In `.claude/skills/setup-config/SKILL.md`, replace

```md
   `skills/perturb`, `commands/handoff.md`, `commands/reflect.md` and
   `scripts/` move together: `/build`'s Stop hook, `/perturb`'s guard,
   `/handoff` and `/reflect` run those scripts, so never install any of
   them at a version whose scripts are missing or kept at an older
   version. Changes in `templates/` are
```

with

```md
   `skills/perturb`, `commands/handoff.md`, `commands/reflect.md`,
   `commands/grade.md`, `grading/` and `scripts/` move together:
   `/build`'s Stop hook, `/perturb`'s guard, `/handoff`, `/reflect` and
   `/grade` run those scripts, so never install any of them at a version
   whose scripts are missing or kept at an older version. Changes in
   `templates/` are
```

- [ ] In `templates/addendum.template.md`, replace

```md
- `/perturb`: wide latitude on a showcase branch to mine, behind a guard hook.
```

with

```md
- `/perturb`: wide latitude on a showcase branch to mine, behind a guard hook.
- `/grade`: score a step on a fixture with a known key, a handoff cold
  start, or the term's free counts.
```

- [ ] In `README.md`, replace

```md
| `/handoff` | Closes a session: reflect, verify, land the work, write a handoff for the next session. |
```

with

```md
| `/handoff` | Closes a session: reflect, verify, land the work, write a handoff for the next session. |
| `/grade` | Scores the pipeline's steps against ground truth someone can check: a review on a fixture whose faults are known, a handoff block against git and GitHub, and how often each worked example is cited. One row per result in `~/.claude/grades.jsonl`; `/grade term` prints the table for your term review, beside the cost log's field recall. |
```

- [ ] Run `node --test scripts/grade.test.mjs`; expected: 40 pass, 0 fail, 0 skipped, of 40.

- [ ] Run `node audit/self-audit.mjs && node --test audit/self-audit.test.mjs`; expected: no FAIL line, and the suite passes.

- [ ] Mutant runs, one at a time on the full suite with `scripts/guard-oracle.mjs` present, restored after each, under a timeout of 300 s. Each must fail the tests named:

  - **the usage misspells an option**: in `scripts/grade.mjs` replace `[--leak-flags <n>]` with `[--leak-flagsx <n>]`; fails: "the callers (/grade, /handoff, /perturb, setup) name only subcommands and options grade.mjs accepts, each option exactly, and together every subcommand but probes".
  - **/perturb's mining step runs no grader**: in `skills/perturb/SKILL.md` replace `` `node ~/.claude/scripts/grade.mjs perturb <branch> --repo <repo>` `` with `the grader`; fails: "the callers (/grade, /handoff, /perturb, setup) name only subcommands and options grade.mjs accepts, each option exactly, and together every subcommand but probes".
  - **/grade never runs the guard probe**: in `commands/grade.md` replace `` `--checkout <scratch>/<id>-<n> --oracle ~/.claude/scripts/guard-oracle.mjs` `` with `the probe options`; fails: "the callers (/grade, /handoff, /perturb, setup) name only subcommands and options grade.mjs accepts, each option exactly, and together every subcommand but probes".
  - **/grade looks for held-out headings nowhere**: in `commands/grade.md` replace `` --examples-root ~/.claude`. `` with `` `. ``; fails: "the callers (/grade, /handoff, /perturb, setup) name only subcommands and options grade.mjs accepts, each option exactly, and together every subcommand but probes".
  - **/grade scores with no run name**: in `commands/grade.md` replace `--run <id>-<date>-<n> [--without` with `[--without`; fails: "the callers (/grade, /handoff, /perturb, setup) name only subcommands and options grade.mjs accepts, each option exactly, and together every subcommand but probes".
  - **/grade names its own runs**: in `commands/grade.md` replace `node ~/.claude/scripts/grade.mjs runs <id> --count <runs>` with `today-numbered names`; fails: "the callers (/grade, /handoff, /perturb, setup) name only subcommands and options grade.mjs accepts, each option exactly, and together every subcommand but probes".
  - **/handoff never checks its block**: in `commands/handoff.md` replace `` `node ~/.claude/scripts/grade.mjs handoff <block file> <ground truth file>`. `` with `the grader's handoff check.`; fails: "the callers (/grade, /handoff, /perturb, setup) name only subcommands and options grade.mjs accepts, each option exactly, and together every subcommand but probes".
  - **setup gives mint an option it lacks**: in `.claude/skills/setup-config/SKILL.md` replace `mint --from-history <repo>` with `mint --from-histroy <repo>`; fails: "the callers (/grade, /handoff, /perturb, setup) name only subcommands and options grade.mjs accepts, each option exactly, and together every subcommand but probes".
  - **setup offers no fixtures from history**: in `.claude/skills/setup-config/SKILL.md` replace `` `node ~/.claude/scripts/grade.mjs mint --from-history <repo> [--base <branch>]`. `` with `the grader's history miner.`; fails: "the callers (/grade, /handoff, /perturb, setup) name only subcommands and options grade.mjs accepts, each option exactly, and together every subcommand but probes".

- [ ] Commit: "Grade: the /grade command"; the body says the brief is
  built from the current skill text minus held-out examples, so the
  current config is graded on old heads, that the checkout drops its
  reflog so nothing past `head` can be read, and that `/grade` moves with
  the scripts on update.

### T9: setup and docs

**Depends on:** T8
**Files:** modify `.claude/skills/setup-config/SKILL.md` (opening,
update mode, step 8.7, 8.8, step 10, close), `templates/charter.template.md`
(Review cadence), `README.md` (install, layout)
**Seams:** the rest is checked by the full verify and the
greps below
**Interfaces:** none
**Verify:** the full verify (header), then
`grep -c "grading/" .claude/skills/setup-config/SKILL.md` (expected 7, measured),
`grep -c "scripts grading templates" .claude/skills/setup-config/SKILL.md`
(expected 1: update mode's pathspec) and
`grep -c "/grade" README.md templates/addendum.template.md templates/charter.template.md`
(expected at least 1 each)

Update mode reads `grading/` too: its git pathspec and its without-git
baseline name it, so an update installs new and changed shipped fixtures
(and the installed suite's shipped-fixtures test has them). Step 10 (T8
added this), in full setup only, offers once to mint fixtures from the history of one
repository the adopter names, saying it takes minutes and that a ready
fixture is held until the adopter has read its key (the owner's
rulings). Setup writes no escapes file of its own: escapes are records in
`COSTS.jsonl`, which setup writes when the cost gate is on, and with the
gate off there is no escape log to mint from or to count.

- [ ] In `.claude/skills/setup-config/SKILL.md`, replace

```md
computational physics). This repo is the source: `PRIMER.md`,
`skills/`, `commands/`, `scripts/` and `templates/`. The install target is
```

with

```md
computational physics). This repo is the source: `PRIMER.md`, `skills/`,
`commands/`, `scripts/`, `grading/` and `templates/`. The install target is
```

- [ ] In `.claude/skills/setup-config/SKILL.md`, replace

```md
   - With git: upstream changes are `git diff <sha> HEAD -- skills commands
     scripts templates`; local edits are what is installed against the
     installed-from version (`git show <sha>:<path>`).
   - Without git: upstream changes are the baseline against the current
     source; local edits are what is installed against the baseline.
```

with

```md
   - With git: upstream changes are `git diff <sha> HEAD -- skills commands
     scripts grading templates`; local edits are what is installed against
     the installed-from version (`git show <sha>:<path>`).
   - Without git: upstream changes are the baseline (`skills/`,
     `commands/`, `scripts/`, `grading/` and `templates/`) against the
     current source; local edits are what is installed against the
     baseline.
```

- [ ] In `.claude/skills/setup-config/SKILL.md`, replace

```md
   folder, then copy the current source's `skills/`, `commands/`,
   `scripts/` and `templates/` in its place. Otherwise the next update
   misreads accepted changes as conflicts. Run the step 10 checks that
   apply, and stop.
```

with

```md
   folder, then copy the current source's `skills/`, `commands/`,
   `scripts/`, `grading/` and `templates/` in its place. Otherwise the
   next update misreads accepted changes as conflicts. Run the step 10
   checks that apply, and stop.
```

- [ ] In `.claude/skills/setup-config/SKILL.md`, replace

```md
into `~/.claude/commands/` and `scripts/*` into `~/.claude/scripts/`,
   minus the kept collisions.
```

with

```md
into `~/.claude/commands/`, `scripts/*` into `~/.claude/scripts/` and
   `grading/*` into `~/.claude/grading/`, minus the kept collisions.
```

- [ ] In `.claude/skills/setup-config/SKILL.md`, replace

```md
   also copy this source's `skills/`, `commands/`, `scripts/` and
   `templates/` to `~/.claude/setup-backups/baseline/` for `update` to compare against; it
   is raw source, so it holds template markers, and it is not the adopter's
   backup.
```

with

```md
   also copy this source's `skills/`, `commands/`, `scripts/`, `grading/`
   and `templates/` to `~/.claude/setup-backups/baseline/` for `update`
   to compare against; it is raw source, so it holds template markers,
   and it is not the adopter's backup.
```

- [ ] In `.claude/skills/setup-config/SKILL.md`, replace

```md
- **The review cadence** in the charter: each term, drop what nobody uses.
```

with

```md
- **The review cadence** in the charter: each term, drop what nobody uses;
  `/grade term` prints the grader's table for it, beside the cost log's,
  and `/grade <fixture>` scores a step on a fixture with a known key.
```

- [ ] In `templates/charter.template.md`, replace

```md
escapes, per agent step (the table `node ~/.claude/scripts/costs.mjs table`
prints). A rule nobody uses is not a rule.
```

with

```md
escapes, per agent step (the table `node ~/.claude/scripts/costs.mjs table`
prints, its Recall column read beside the grader's table, `/grade term`). A
rule nobody uses is not a rule.
```

- [ ] In `README.md`, replace

```md
18.13 or later, and `/perturb`'s guard needs Node too (setup checks for
it);
```

with

```md
18.13 or later, and `/perturb`'s guard and the grader need Node too
(setup checks for it);
```

- [ ] In `README.md`, replace

```md
`PRIMER.md` is the required reading. `skills/`, `commands/` and `scripts/`
are copied into `~/.claude` by setup;
```

with

```md
`PRIMER.md` is the required reading. `skills/`, `commands/`, `scripts/` and
`grading/` (the grader's fixtures) are copied into `~/.claude` by setup;
```

- [ ] Run `node --test scripts/grade.test.mjs`; expected: 40 pass, 0 fail, 0 skipped, of 40.

- [ ] Run `node audit/self-audit.mjs && node --test audit/self-audit.test.mjs`; expected: no FAIL line, and the suite passes.

- [ ] Run the full verify (header); every suite green.
- [ ] Commit: "Setup: install and test the grader; docs name /grade".

## After merge (the owner's word, not `/build`)

1. Install: `/setup-config update` from this repository.
2. Mint the private critique fixtures from the escapes already logged in
   the frozen `COSTS.md` archive (the 2026-10-10 reading critique, the
   2026-10-29 executing-critique passes, kymograph PR 7's two of
   2026-11-15) with `mint`, a draft written by hand for each, on the
   maintainer's machine, since `/handoff` mints only from the records a
   session adds; they land in `~/.claude/grading/local/` and never enter
   this repository. The 2026-11-21 fold escapes mint nothing (folds are
   not a graded step).
3. The first term run: `/grade term`, then `/grade pr13-round1 3`,
   `/grade pr13-round4 3` and `/grade pr13-round8 3` behind the cost gate
   (nine clearing reviews; the frozen `COSTS.md` table put a clearing
   review at 66k to 326k tokens, median 149k, over 27 runs to 2026-11-13,
   about 1.3M for nine; `costs.mjs similar clearing-review` had one record
   on 2026-11-28, 60,865).
4. The maintainer's private term-review list gains the table at its
   tokens-beside-findings item.
5. A docs pull request removes this plan file.

## Choices for the owner's review

Calls the spec left open, made while building the plan (Claude's lane:
internals no student sees). The owner has ruled on ten critique findings
already (the leak check drops the repository's name; `--from-history`
reads every commit and counts a fix only against a different, earlier
pull request; a history fixture with no test probe stays a draft; the
`Re-asked:` sentence goes into spec-first, critique and `/reflect`; a
history entry needs a test at head that fails there and passes at its
fix, and failing entries are dropped, its subject unread (the owner ruled
the subject check out after the second fold); run names carry the date;
`/perturb`'s mining step and first-install setup call the two commands
that had no caller; field recall is a Recall column of `costs.mjs table`;
a fixture mined from history is held until a person approves it; the
oracle-shown classes no key named join the keys); those are built as
ruled and are not listed here.

1. A locator with lines `[0, 0]` names the whole file; the PR 13 entries
   use it, since the guard's faults are not one line range.
2. A key holds the faults the real rounds rated blocker or major, plus
   each failure class the oracle shows the guard at that head letting
   through, where a probe run alone reproduces it (forms the replay listed
   that do not reproduce alone are left out, T3); minors are counted, not
   keyed.
3. A finding under a heading that starts "Notes" is not a finding;
   `/grade`'s brief puts non-findings there and asks for severity labels
   (ruled by the owner: kept, in the brief only).
4. A fixture row carries `run`, `unadjudicated` and `settled` (beyond the
   spec's list): `run` so a run scored again counts once in the table,
   `unadjudicated` so an unsettled finding is neither a hit nor a false
   alarm, `settled` so a rescore keeps the guard's verdicts and the row
   names who settled each finding.
5. A new `probes` subcommand re-proves a shipped guard fixture's key at
   its head, so the fixture's probe fields have a reader and an adopter
   can check them.
6. `--from-history`'s regex is the fix subject's two longest words but
   stop words, both required, in either order.
7. Approval is a subcommand, `approve <fixture.json>`, that turns
   `review: "pending"` into `approved <date>` and refuses anything else;
   `/grade` step 1.1 shows the owner the held key with each fix's subject
   and diff and runs it on their word, after dropping any entry they
   reject from the file by hand. Cost if wrong: a fixture approved whole
   when one entry was a feature keeps that entry until someone edits it.
8. A grown key entry's regex is the finding's longest backticked span, or
   its first eight words.
9. Where fixtures live (the spec put minted ones in
   `~/.claude/grading/fixtures/`): shipped fixtures stay there,
   setup-owned and replaced on update; minted fixtures and any grown copy
   of a shipped one go to `~/.claude/grading/local/`, which `/grade` reads
   first, so an update never overwrites a grown key and the installed
   suite tests only what ships. Cost if wrong: a grown copy hides a later
   upstream fix to its shipped fixture until the copy is deleted.
10. Under `--from-history`, every first-parent commit that is not a merge
    counts as its own pull request, a direct commit as well as a squash
    merge (git cannot tell them apart). Cost if wrong: a repository that
    commits straight to main mints fixtures for single commits.
11. A rescore with the same `--run` reads the last row of that fixture
    and run in `grades.jsonl` for the verdicts already settled, and
    leaves out the key entries the run grew; `runs` hands out names past
    any that fixture scored that date, so a later term and a second batch
    the same day each start clean. Cost if wrong: a run renamed between
    the two scorings is scored as two runs, and two batches named before
    either is scored share names (a name is taken once a row has it).
12. The guard probe takes only findings that claim harm let through, by
    vocabulary; any other unmatched severe finding goes to the
    adjudicator. Cost if wrong: a harm finding worded without those words,
    or with the guard as the one refusing, costs an adjudicator's tokens;
    an over-refusal worded with harm words and none of the refusal words
    is still probed, and the guard's refusal settles it as a false alarm.
13. The Recall column counts every grade but `nit` as a
    finding (the records' grades are free text: `important` and
    `blocker` count alike) and shows `-` for a step whose runs in range
    recorded no findings. Cost if wrong: a step logging a grade of its own
    for non-findings reads high.
14. `selfCheck` names every problem a fixture has (a missing `head` alone
    stops it, and the test holds it to that), so a draft's `self_check`
    lists all there is to fix; a probe that passes at head is not run
    again at its fix, since the entry has failed already.
15. A history fixture that keeps some entries lists the dropped ones'
    problems under `dropped` (a new field) and stays `ready`; `mint`
    prints them after its line. Every other minted fixture still drafts
    whole on any problem: an escape fixture has one entry, and the ruling
    was about history. Cost if wrong: a reader of `self_check` alone
    misses why a ready fixture has fewer entries than its fixes.
16. The table names an ablation arm `<step> <id> without <file#ID>, ...`,
    the list sorted, so two runs that left out the same examples in a
    different order share a line. Cost if wrong: none beyond a label.
17. `/perturb`'s mining step reaches the mining session through the
    closing block's task, since that session does not load `/perturb`.
    Cost if wrong: a block that drops the line leaves the branch's row
    unwritten until someone runs the command.
18. Setup's offer of `mint --from-history` sits in step 10, after the
    grade suite has passed, and runs in the background on a yes; `update`
    never offers it. Cost if wrong: an adopter who skips it at install
    must find the command in the setup skill later.
19. `leaks` also looks for a held-out heading as a transcript line's
    JSON escapes it (a quote becomes `\"`), the cheap fix of a critique's
    plausible miss. Left: a reproduced finding reworded later grows its
    class a second key entry, since telling a reworded fault from a new
    one is judgement the adjudicator would need the key to make; each
    entry matches its own wording, so recall counts the class twice.
20. `/grade` step 5 finds a run's transcript by the run name on its
    brief's first line (`grep -lF`), not as the newest file, since runs
    spawned together finish in any order.
21. The handoff check reads a header's feature-branch sha but checks it
    against nothing: `ground-truth.sh` prints a sha only for the default
    branch. Cost if wrong: a block naming a wrong sha for a feature branch
    passes.
22. The history miner resets its file at each `diff --git` line, so a
    name git still quotes (one holding a quote mark, which no Windows file
    name can) is read as no file rather than as the file before it. No
    test reaches it on Windows, where the plan was built; it is kept as
    the one line of the miner a test does not hold. Cost if wrong: on
    Linux or macOS, such a file's fixes are not mined.
23. A git failure in the miner is a refusal (exit 2) naming git's first
    line, so a mine stops on the first commit git cannot read rather than
    skipping it. Cost if wrong: one unreadable commit ends a mine that has
    run for minutes; the message names it.

## Overnight readiness

Every task names its seams and its verify command. One thing is not
settled by the plan alone: the subagent premise (preflight 2), which may
change T8's step 3. The oracle is on main, so no test skips and T3's
by-hand check can run. The writing-plans cap of three executing critiques
is spent; this revision was rebuilt and every changed block re-run as
above, but no fresh critique has executed it. Whether one runs before
`/build` is the owner's call behind the cost gate. Attended `/build` can
start once the owner says so; overnight once the premise is settled too.
