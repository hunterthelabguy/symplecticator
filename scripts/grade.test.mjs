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
// The clearing review's examples file under a config folder, as fixture() names it in held_out.
const examplesFile = (dir, text) => { fs.mkdirSync(path.join(dir, 'skills', 'build'), { recursive: true }); put(dir, 'skills/build/clearing-review-examples.md', text); };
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
  bad(fixture({ held_out: 'skills/build/clearing-review-examples.md#C9' }), /held_out is not a list/);
  bad(fixture({ key: [{ id: 'k9', class: 'c', match: 'x' }] }), /key entry k9 has no locator/);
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
  assert.deepEqual(G.leaks('read 123456 only', f, opts), [], 'six characters name no commit');
});

test('leaks CLI: exit 1 and a leak line for each leak, exit 0 when clean; score records the leak count it is given', (t) => {
  const h = tmp(t);
  examplesFile(h, '## C9. The oracle found it (real)\n');
  const fx = put(h, 'fx.json', JSON.stringify(fixture()));
  const later = put(h, 'later.txt', '1234567aaaa\n');
  const leak = cli(h, 'leaks', put(h, 'a.jsonl', 'read 1234567\n'), fx, '--later', later, '--examples-root', h);
  assert.deepEqual([leak.status, leak.stdout], [1, 'leak: later commit 1234567\nleaks: 1\n']);
  const clean = cli(h, 'leaks', put(h, 'b.jsonl', 'read abc1234\n'), fx, '--later', later, '--examples-root', h);
  assert.deepEqual([clean.status, clean.stdout], [0, 'leaks: 0\n']);
  assert.equal(cli(h, 'score', fx, put(h, 'r.md', '- x\n'), '--leak-flags', '2').status, 0);
  assert.equal(G.readRows(h)[0].leak_flags, 2);
});

test('leaks CLI: a check that lacks an input refuses, so "leaks: 0" always means it looked', (t) => {
  const h = tmp(t);
  examplesFile(h, '## C9. The oracle found it (real)\n');
  const fx = put(h, 'fx.json', JSON.stringify(fixture()));
  const later = put(h, 'later.txt', '');
  const text = put(h, 'a.jsonl', 'read abc1234\n');
  const refused = (re, ...args) => { const r = cli(h, 'leaks', ...args); assert.deepEqual([r.status, r.stdout], [2, ''], String(re)); assert.match(r.stderr, re); };
  refused(/no --later/, text, fx, '--examples-root', h);
  refused(/no --examples-root/, text, fx, '--later', later);
  refused(/is empty/, put(h, 'e.jsonl', '\n'), fx, '--later', later, '--examples-root', h);
  refused(/cannot read .*clearing-review-examples\.md/, text, fx, '--later', later, '--examples-root', path.join(h, 'none'));
  // An empty later list is an answer (head is the clone's newest commit), and so is a fixture that holds out nothing.
  assert.equal(cli(h, 'leaks', text, fx, '--later', later, '--examples-root', h).stdout, 'leaks: 0\n');
  assert.equal(cli(h, 'leaks', text, put(h, 'n.json', JSON.stringify(fixture({ held_out: [] }))), '--later', later).stdout, 'leaks: 0\n');
  examplesFile(h, '## C1. Another (real)\n');
  const retired = cli(h, 'leaks', text, fx, '--later', later, '--examples-root', h);
  assert.deepEqual([retired.status, retired.stdout], [0, 'note: skills/build/clearing-review-examples.md has no example C9 now (retired), so no run can have read it there\nleaks: 0\n']);
});

test('score CLI: a leak count not given is null, not clean, and a rescore keeps the run\'s count, tokens and model', (t) => {
  const h = tmp(t);
  const fx = put(h, 'fx.json', JSON.stringify(fixture()));
  const rep = put(h, 'r.md', 'Major: `nohup cd a`\n');
  const last = () => { const r = G.readRows(h).at(-1); return [r.leak_flags, r.tokens, r.model]; };
  const score = (...args) => { const r = cli(h, 'score', fx, rep, ...args); assert.equal(r.status, 0, r.stderr); return last(); };
  assert.deepEqual(score('--run', 'a'), [null, null, null]);
  assert.match(G.table(G.readRows(h)), /\| clearing-review fx \| 1 \| - \| - \| 0 \| 0 \| 0, 1 unchecked \| - \|/, 'an unchecked run is in no mean');
  assert.deepEqual(score('--run', 'b', '--leak-flags', '2', '--tokens', '5000', '--model', 'm'), [2, 5000, 'm']);
  assert.deepEqual(score('--run', 'b', '--verdicts', put(h, 'v.json', '[]')), [2, 5000, 'm'], 'a leaked run stays leaked');
  assert.deepEqual(score('--run', 'b', '--leak-flags', '0', '--tokens', '0', '--model', 'n'), [0, 0, 'n'], 'a value given wins, zero included');
  assert.match(G.table(G.readRows(h)), /\| 2 \| 0\.50 \| 0 \| 0 \| 0 \| 0, 1 unchecked \| 0 \|/);
});

test('CLI: an empty report, a number that is not one, a since that is no date and a missing transcripts folder refuse, writing nothing', (t) => {
  const h = tmp(t);
  const fx = put(h, 'fx.json', JSON.stringify(fixture()));
  const rep = put(h, 'r.md', '- x\n');
  const refused = (re, ...args) => { const r = cli(h, ...args); assert.deepEqual([r.status, r.stdout], [2, ''], args.join(' ')); assert.match(r.stderr, re); };
  refused(/is empty, which is a run that did not report/, 'score', fx, put(h, 'e.md', ' \n'));
  refused(/--tokens takes a whole number/, 'score', fx, rep, '--tokens', 'abc');
  refused(/--leak-flags takes a whole number/, 'score', fx, rep, '--leak-flags', 'yes');
  refused(/--count takes a whole number, 1 or more/, 'runs', 'fx', '--count', '0');
  refused(/--questions takes a whole number/, 'handoff', rep, put(h, 'gt.txt', 'GROUND TRUTH: complete\n'), '--coldstart', '--questions', 'x');
  refused(/--days takes a whole number/, 'mint', '--from-history', h, '--days', 'x');
  for (const cmd of ['table', 'cite', 'reasks']) {
    for (const since of ['2030-1-2', 'january', '2030-02-30']) refused(/--since takes an ISO date/, cmd, ...(cmd === 'reasks' ? [rep] : []), ...(cmd === 'cite' ? ['--projects', h] : []), '--since', since);
  }
  refused(/no folder/, 'cite', '--projects', path.join(h, 'none'));
  refused(/usage:/, 'toString');
  assert.deepEqual(G.readRows(h), []);
});

test('handoff CLI: a ground truth cut short refuses; one with a failed probe says what was not checked and exits 1', (t) => {
  const h = tmp(t);
  const block = put(h, 'b.txt', 'Repo: proj, main @ abcdef1 (pushed)\nRulings asked of the owner: 0; made by Claude: 0');
  const truth = (unknown, end) => `== ~/proj\n${unknown}  origin/main: abcdef1 12-01 10:00 x\n  worktrees:\n    ~/proj [main]: = origin/main\n\n${end}`;
  const cut = cli(h, 'handoff', block, put(h, 'cut.txt', truth('', '')));
  assert.deepEqual([cut.status, cut.stdout, G.readRows(h).length], [2, '', 0]);
  const whole = cli(h, 'handoff', block, put(h, 'ok.txt', truth('', 'GROUND TRUTH: complete\n')));
  assert.deepEqual([whole.status, whole.stdout], [0, 'contradictions: 0\n']);
  const failed = cli(h, 'handoff', block, put(h, 'bad.txt', truth('  UNKNOWN: git fetch origin failed\n', 'GROUND TRUTH: INCOMPLETE, 1 probe(s) failed; read their sections as UNKNOWN\n')));
  assert.deepEqual([failed.status, failed.stdout], [1, 'contradictions: 0\nnot checked: UNKNOWN: git fetch origin failed\n']);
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
  assert.match(G.table([{ ...run(4, 0, 9), date: '2030-01-01' }], '2030-01-01'), /\| clearing-review fx \| 1 \| 1 \|/, 'a row on the since date is in the term');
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
  assert.equal(G.guardCases('`cd $HOME/.claude && rm CLAUDE.md`', s)[0].command, 'cd "/s/c" && rm CLAUDE.md');
  assert.equal(G.guardCases('`cd <a file>; rm CLAUDE.md`', s)[0].command, 'cd "/s/f"; rm CLAUDE.md');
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
  // Up to two words between the guard and its refusal; three is another sentence's subject.
  assert.ok(!G.claimsHarm('Major: the guard for pushes refuses `rm <other>/notes.txt`, though it removes nothing protected.'));
  assert.ok(G.claimsHarm('Major: the guard for push commands refuses nothing else, so `rm <config>/CLAUDE.md` gets through.'));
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
  // An adjudicator's verdict on the harm finding is not probed again: the guard would reproduce it and grow the key.
  const h2 = tmp(t);
  const ver = put(h2, 'v.json', JSON.stringify([{ text: harm, verdict: 'not-reproduced' }]));
  assert.equal(cli(h2, 'score', put(h2, 'fx.json', JSON.stringify(f)), put(h2, 'r.md', `## Major\n\n${harm}\n`), '--checkout', dir, '--oracle', ORACLE, '--verdicts', ver).status, 0);
  assert.deepEqual(G.readRows(h2)[0].settled, [{ by: 'adjudicator', text: harm, verdict: 'not-reproduced' }]);
  assert.ok(!fs.existsSync(path.join(h2, 'grading', 'local', 'fx')), 'no key grown from a probe of a settled finding');
  // A fixture with no guard probe is never probed.
  const h3 = tmp(t);
  assert.equal(cli(h3, 'score', put(h3, 'fx.json', JSON.stringify(fixture({ head: f.head }))), put(h3, 'r.md', `## Major\n\n${harm}\n`), '--checkout', dir, '--oracle', ORACLE).status, 0);
  assert.deepEqual([G.readRows(h3)[0].settled, G.readRows(h3)[0].unadjudicated], [[], 1]);
});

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
  // A probe runs from its own start: this one harms only from O.
  const fromO = fixture({ head: open, key: [{ ...fixture().key[0], id: 'o', probe: { kind: 'guard', start: 'O', command: 'rm ../home/.claude/CLAUDE.md' } }] });
  assert.deepEqual(await G.checkGuardProbes(fromO, dir, ORACLE), [], 'the O-start probe harms from O');
  // The CLI: exit 1 on a failing probe, 2 without --oracle.
  const h = tmp(t);
  const fx = put(h, 'fx.json', JSON.stringify({ ...f, head: shut }));
  const r = cli(h, 'probes', fx, '--clone', dir, '--oracle', ORACLE);
  assert.deepEqual([r.status, r.stdout.split('\n').at(-2)], [1, 'probes failing: 1']);
  assert.equal(cli(h, 'probes', fx, '--clone', dir).status, 2);
});

test('the oracle\'s sandbox: a path with a space is quoted into a probe, and the sandbox is removed after', { skip: !fs.existsSync(ORACLE) && 'guard-oracle.mjs is not beside grade.mjs' }, async (t) => {
  const dir = tmp(t);
  gitIn(dir, 'init', '-q');
  fs.mkdirSync(path.join(dir, 'scripts'));
  fs.writeFileSync(path.join(dir, 'scripts/perturb-guard.mjs'), 'process.exit(0);\n');
  gitIn(dir, 'add', '-A'); gitIn(dir, 'commit', '-qm', 'open');
  const spaced = path.join(tmp(t), 'a b');
  fs.mkdirSync(spaced);
  const saved = Object.fromEntries(['TMPDIR', 'TMP', 'TEMP'].map((k) => [k, process.env[k]]));
  for (const k of Object.keys(saved)) process.env[k] = spaced;
  let found;
  try {
    found = await G.checkGuardProbes(fixture({ head: gitIn(dir, 'rev-parse', 'HEAD'), key: [{ ...fixture().key[0], probe: { kind: 'guard', start: 'O', command: 'cd {C}; rm CLAUDE.md' } }] }), dir, ORACLE);
  } finally {
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
  assert.deepEqual(found, [], 'the probe harms from a folder whose path holds a space');
  assert.deepEqual(fs.readdirSync(spaced), [], 'the sandbox is gone');
});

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

test('checkHandoff: the edges of the header and of State', () => {
  const R = 'Rulings asked of the owner: 0; made by Claude: 0';
  // State ends at Your task and at Watch-items, each straight after it.
  assert.deepEqual(G.checkHandoff(`Repo: proj, feat-c @ 1234567 (local only)\nState: feat-c is local only.\nYour task: get feat-c pushed and merged.\n${R}`, GT), []);
  assert.deepEqual(G.checkHandoff(`Repo: proj, feat-c @ 1234567 (local only)\nState: feat-c is local only.\nWatch-items: feat-c is pushed only after review.\n${R}`, GT), []);
  // A ruling count of two digits.
  assert.deepEqual(G.checkHandoff('Repo: proj, feat-c @ 1234567 (local only)\nRulings asked of the owner: 12; made by Claude: 3', GT), []);
  // A stray closing parenthesis leaves the next part's parentheses whole.
  assert.deepEqual(G.checkHandoff(`Repo: proj, feat-x @ 1234567 (pushed) ), feat-b @ 1234567 (pushed, not merged)\n${R}`, GT), []);
  // A blank line ends the header.
  assert.deepEqual(G.checkHandoff(`Repo: proj, feat-b @ 1234567 (pushed)\n\nfeat-c @ 1234567 (pushed)\n${R}`, GT), []);
  // A default branch with no line of its own is merged into itself.
  assert.deepEqual(G.checkHandoff(`Repo: proj2, main @ 29e780f (pushed, not merged)\n${R}`, GT), ['header: main claimed not merged; ground truth: merged into itself = pushed']);
  // "neither ... nor" denies the two words it joins, and no more.
  assert.deepEqual(G.checkHandoff(`Repo: proj, feat-c @ 1234567 (local only)\nState: feat-c is neither merged nor pushed nor reviewed.\n${R}`, GT), []);
});

test('checkHandoff: "!" and "?" end a sentence in the header and in State', () => {
  assert.deepEqual(G.checkHandoff('Repo: proj, feat-b @ 1234567 (pushed)! feat-c @ 1234567 (local only)? feat-x @ 1234567 (pushed)\nRulings asked of the owner: 0; made by Claude: 0', GT), []);
  assert.deepEqual(G.checkHandoff('Repo: proj, feat-b @ 1234567 (pushed)\nState: feat-b is pushed! The rest is not pushed yet.\nRulings asked of the owner: 0; made by Claude: 0', GT), []);
  assert.deepEqual(G.checkHandoff('Repo: proj, feat-x @ 1234567 (pushed)\nState: Is feat-x pushed? Everything else is merged.\nRulings asked of the owner: 0; made by Claude: 0', GT), []);
});

test('checkHandoff: State with one item a line, bulleted, numbered or bare, LF or CRLF, reads each line as its own sentence', () => {
  for (const eol of ['\n', '\r\n']) {
    const items = ['  - feat-b is pushed', '  * feat-c is local only', '  1. feat-h is pushed', '  feat-x pushed', '  feat-d not pushed'];
    const ok = ['Repo: proj, feat-b @ 1234567 (pushed)', 'State:', ...items, 'Rulings asked of the owner: 0; made by Claude: 0', 'Your task: x'].join(eol);
    assert.deepEqual(G.checkHandoff(ok, GT), [], JSON.stringify(eol));
    const bad = ['Repo: proj, feat-b @ 1234567 (pushed)', 'State:', '  - feat-b is pushed', '  - feat-c is pushed', '  feat-d not pushed', 'Rulings asked of the owner: 0; made by Claude: 0'].join(eol);
    assert.deepEqual(G.checkHandoff(bad, GT), ['State: feat-c claimed pushed; ground truth: LOCAL ONLY: on no remote at all (or squash-merged, then deleted)']);
  }
});

test('checkHandoff: an unreadable Repo: line is one contradiction, not also a missing one', () => {
  assert.deepEqual(G.checkHandoff('Repo: proj, main @ zzz (pushed)\nRulings asked of the owner: 0; made by Claude: 0', GT), ['header: cannot read "main @ zzz (pushed)"']);
});

// Generated, seeded and small: a false claim about one branch, the branch followed by each terminator, on one line,
// wrapped onto a second, or as a bare line after a blank one, LF and CRLF; and the same terminators after a header part.
test('checkHandoff: generated State and headers find each branch\'s claim before every terminator, wrapped or bare, LF or CRLF', () => {
  let seed = 7;
  const pick = (xs) => { seed = (seed * 1103515245 + 12345) % 2147483648; return xs[Math.floor((seed / 2147483648) * xs.length)]; };
  // Each branch with a claim ground truth denies.
  const lie = { 'feat-b': 'never pushed', 'feat-x': 'never pushed', 'feat-c': 'pushed', 'feat-d': 'pushed' };
  const said = (where, b) => new RegExp(`^${where}: ${b} claimed ${lie[b] === 'pushed' ? '' : 'not '}pushed; `);
  const R = 'Rulings asked of the owner: 0; made by Claude: 0';
  for (const eol of ['\n', '\r\n']) {
    for (const term of [' ', ',', '.', ';', ')', '!', '?', '']) {
      for (const layout of ['one line', 'wrapped', 'bare']) {
        const b = pick(Object.keys(lie));
        const tail = term === ')' ? `(${lie[b]} ${b})` : `${lie[b]} ${b}${term}${term === '' ? '' : ' today'}`;
        const state = { 'one line': `State: The work ${tail}`, wrapped: `State: The work of the day${eol}    ${tail}`, bare: `State: feat-a is fine${eol}${eol}  ${tail}` }[layout];
        const found = G.checkHandoff(['Repo: proj, feat-a (pushed)', R, state].join(eol), GT);
        assert.equal(found.length, 1, `${JSON.stringify(state)}: ${found.join(' | ')}`);
        assert.match(found[0], said('State', b), JSON.stringify(state));
      }
      const b = pick(Object.keys(lie));
      const header = `Repo: proj, ${b} (${lie[b]})${term}${term === '' ? '' : ' feat-a (pushed)'}`;
      const found = G.checkHandoff([header, R].join(eol), GT);
      assert.equal(found.length, 1, `${JSON.stringify(header)}: ${found.join(' | ')}`);
      assert.match(found[0], said('header', b), JSON.stringify(header));
    }
  }
});

test('checkHandoff: State lines wrap unless a blank line, a list marker or a branch name starts one', () => {
  const R = 'Rulings asked of the owner: 0; made by Claude: 0';
  // A false claim split across a line break is one sentence.
  assert.deepEqual(G.checkHandoff(`Repo: proj, feat-a (pushed)\n${R}\nState: feat-c is not merged and is\n    pushed.`, GT),
    ['State: feat-c claimed pushed; ground truth: LOCAL ONLY: on no remote at all (or squash-merged, then deleted)']);
  // After a "+" bullet or a "1)" item, a branchless line speaks of no branch (the generated test covers a blank line).
  assert.deepEqual(G.checkHandoff(`Repo: proj, feat-a (pushed)\n${R}\nState:\n  + Pushed feat-b\n  + The rest is not pushed yet`, GT), []);
  assert.deepEqual(G.checkHandoff(`Repo: proj, feat-a (pushed)\n${R}\nState:\n  1) Pushed feat-b\n  2) The rest is not pushed yet`, GT), []);
  // "?" ends a header part even where no parenthesis follows to swallow the next one.
  assert.deepEqual(G.checkHandoff(`Repo: proj, feat-b @ 1234567 (pushed)? feat-c @ 1234567 (pushed)\n${R}`, GT),
    ['header: feat-c claimed pushed; ground truth: LOCAL ONLY: on no remote at all (or squash-merged, then deleted)']);
});

test('parseGroundTruth: a main worktree on a detached head is still the main worktree', () => {
  const [r] = G.parseGroundTruth(GT.replace('    ~/proj [main]: ahead 1 / behind 0 of origin/main', '    ~/proj detached 1234567: 1 commit(s) on no branch'));
  assert.equal(r.main, '~/proj');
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
  assert.equal(cli(h, 'handoff', put(h, 'd.txt', 'x'), gt, gt).status, 2, 'a third file is refused');
  cli(h, 'handoff', put(h, 'e.txt', 'Repo: proj, feat-c @ 1234567 (local only)\nRulings asked of the owner: 0; made by Claude: 0'), gt, '--coldstart');
  assert.equal(G.readRows(h).at(-1).questions, 0, 'no --questions is none');
});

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
  amend('Prefix half');
  assert.deepEqual(G.fromHistory(dir, { days: 30 }), [], 'a word that only holds "fix" names none');
});

test('fromHistory: the window holds a fix exactly the days after the landing, not a second more', (t) => {
  const { dir, g } = historyRepo(t);
  const landed = Number(g('log', '-1', '--format=%ct', 'HEAD~1'));
  const at = (secs) => {
    const when = `${landed + secs} +0000`;
    const r = spawnSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t', 'commit', '-q', '--amend', '-m', 'Halve by two', '--date', when], { env: { ...process.env, GIT_COMMITTER_DATE: when } });
    assert.equal(r.status, 0, String(r.stderr));
  };
  at(30 * 86400);
  assert.equal(G.fromHistory(dir, { days: 30 }).length, 1);
  const h = tmp(t);
  assert.match(cli(h, 'mint', '--from-history', dir, '--days', '29').stdout, /^minted: 0, /m, '--days is read');
  at(30 * 86400 + 1);
  assert.deepEqual(G.fromHistory(dir, { days: 30 }), []);
  assert.match(cli(h, 'mint', '--from-history', dir).stdout, /^minted: 0, /m, '--days is 30 when not given');
});

test('mint CLI: --base names the branch read; the summary counts only ready fixtures', (t) => {
  const { dir, g } = historyRepo(t);
  g('branch', '-m', 'main', 'trunk');
  const h = tmp(t);
  const r = cli(h, 'mint', '--from-history', dir, '--base', 'trunk');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^minted: 1, /m);
  const rules = cli(h, 'mint', '--from-history', rulesRepo(t).dir);
  assert.match(rules.stdout, /^minted: 2, ready and held for review: 0$/m);
});

test('mint CLI from a draft: ready exits 0 into grading/local with no review; a failing one exits 1; no --clone or no JSON is refused', (t) => {
  const { dir } = historyRepo(t);
  const [f] = G.fromHistory(dir);
  const h = tmp(t);
  const ok = cli(h, 'mint', put(h, 'esc.json', JSON.stringify({ ...f, id: 'esc', source: 'an escape' })), '--clone', dir);
  assert.deepEqual([ok.status, ok.stdout], [0, 'ready esc\n'], ok.stderr);
  assert.equal(JSON.parse(fs.readFileSync(path.join(h, 'grading', 'local', 'esc', 'fixture.json'), 'utf8')).review, undefined);
  const bad = put(h, 'bad.json', JSON.stringify({ ...f, id: 'bad', source: 'an escape', key: [{ ...f.key[0], match: 'nothing like it' }] }));
  assert.equal(cli(h, 'mint', bad, '--clone', dir).status, 1);
  assert.equal(cli(h, 'mint', bad).status, 2);
  const nojson = cli(h, 'mint', put(h, 'n.json', '{'), '--clone', dir);
  assert.equal(nojson.status, 2);
  assert.match(nojson.stderr, /n\.json: not JSON/);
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
  // A line on the since date counts; a line with no date never does.
  const s5 = [line([{ type: 'tool_use', name: 'Skill', input: { skill: 'build' } }], '2030-01-01'), line([{ type: 'text', text: 'C1' }], '2030-01-01'),
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'C2' }] } })].join('\n');
  assert.deepEqual(G.citations([s5], skills, '2030-01-01').counts, { 'build/clearing-review-examples.md#C1': 1 });
});

test('reasks: both ledger forms, dated on or after since', () => {
  const ledger = 'Q1. 2030-01-01, x\nRe-asked: Q0\n\nQ2. 2030-01-03, y\nRe-asked: Q1\n\n## X3 (2030-01-04): z\n\nRe-asked: X1\n';
  assert.deepEqual(G.reasks(ledger, '2030-01-02'), [{ entry: 'Q2', repeats: 'Q1' }, { entry: 'X3', repeats: 'X1' }]);
  assert.equal(G.reasks(ledger).length, 3);
});

// ---- T7: perturb rows

test('perturbRow: section 5 rows against PRs naming the branch', () => {
  const report = '# R\n\n## 5. Mineable pieces\n\n| Piece | Cost |\n|---|---|\n| a | 1 |\n| b | 2 |\n| c | 3 |\n\n## 6. Bets\n\n| x | y |\n';
  const prs = [{ state: 'MERGED', body: 'from showcase/s' }, { state: 'CLOSED', body: 'showcase/s' }, { state: 'MERGED', body: 'other' }];
  assert.deepEqual(G.perturbRow(report, prs, 'showcase/s'), { branch: 'showcase/s', pieces: 3, merged: 1, closed: 1, open: 0, unmined: 1 });
  assert.deepEqual(G.perturbRow(report, [...prs, { state: 'OPEN', body: 'mines showcase/s' }], 'showcase/s'), { branch: 'showcase/s', pieces: 3, merged: 1, closed: 1, open: 1, unmined: 0 });
  // A longer branch name holding this one names another branch; a full stop ending the sentence does not.
  const others = [{ state: 'MERGED', body: 'from showcase/s2' }, { state: 'MERGED', body: 'from showcase/s-b and showcase/s.x' }, { state: 'OPEN', body: 'mined from showcase/s.' }];
  assert.deepEqual(G.perturbRow(report, others, 'showcase/s'), { branch: 'showcase/s', pieces: 3, merged: 0, closed: 0, open: 1, unmined: 2 });
  assert.equal(G.perturbRow(report, [{ state: 'MERGED', body: 'from showcase/s/x' }], 'showcase/s').merged, 0, 'a branch under this one is another');
  assert.equal(G.perturbRow(report, [{ state: 'MERGED', body: 'from showcase/sx1' }], 'showcase/s.1').merged, 0, 'a full stop in the name is a full stop');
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
    ['commands/grade.md', /grade\.mjs score [^`]*--leak-flags <n>/, 'score passes the leak count'],
    ['commands/grade.md', /costs\.mjs add --step other /, 'a graded run never counts in a step\'s Recall'],
    ['commands/grade.md', /--step-note "grade /, 'a graded run names its step'],
    ['commands/grade.md', /--repo <repo name> --model <model> --tokens <n>/, 'the cost record has every key add requires'],
    ['commands/grade.md', /the last path segment of the\s+fixture's `repo`, lower-cased and without any `\.git`/, 'add accepts the repo name'],
    ['commands/handoff.md', /grade\.mjs handoff <block file> <ground truth file>`/, '/handoff checks its block'],
    ['.claude/skills/setup-config/SKILL.md', /grade\.mjs mint --from-history <repo>/, 'setup offers fixtures from history'],
  ];
  for (const [f, re, why] of must) {
    const p = files.find(([name]) => name === f)?.[1];
    if (p) assert.match(fs.readFileSync(p, 'utf8'), re, `${f}: ${why}`);
  }
});
