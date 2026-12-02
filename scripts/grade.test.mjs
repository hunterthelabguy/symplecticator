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
