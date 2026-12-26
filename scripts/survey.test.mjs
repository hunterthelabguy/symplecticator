// survey.test.mjs: prove survey.mjs refuses what it should and loses nothing. Every repository, run and
// transcript here is made for the test in a temporary home.
// Usage: node --test scripts/survey.test.mjs

import { after, describe, it as test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { leaksIn } from './survey.mjs';

const SCRIPT = fileURLToPath(new URL('./survey.mjs', import.meta.url));
const posix = (p) => p.replaceAll('\\', '/');
const finding = (title = 'a claim') => ({ kind: 'bug', title, where: 'src/a.js:1', repro: 'run it', observed: '1', expected: '2', severity: 'low' });
const mission = (id, extra = {}) => ({ id, area: ['src'], method: `method ${id}`, task: `Look at src by ${id}.`, ...extra });
const aWave = (ids, extra = {}) => ({ missions: ids.map((i) => mission(i)), skeptics: 1, plants: [1, 2].map((i) => ({ truth: false, finding: finding(`planted ${i}`) })), ...extra });

// One committed repository, made once and copied into each test's home as ~/demo: git is the slow part.
const FIXTURE = fs.mkdtempSync(path.join(os.tmpdir(), 'survey-fixture-'));
after(() => fs.rmSync(FIXTURE, { recursive: true, force: true }));
const gitIn = (repo, ...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8' }).trim();
const putIn = (repo, p, s) => { fs.mkdirSync(path.dirname(path.join(repo, p)), { recursive: true }); fs.writeFileSync(path.join(repo, p), s); };
gitIn(FIXTURE, 'init', '-q', '-b', 'main');
// Set in the repository, so the script's own git calls see it too.
for (const [k, v] of [['user.name', 't'], ['user.email', 't@example.invalid'], ['core.autocrlf', 'false']]) gitIn(FIXTURE, 'config', k, v);
putIn(FIXTURE, 'src/a.js', 'one\n'); putIn(FIXTURE, 'lib/b.js', 'one\n'); putIn(FIXTURE, 'docs/audit/old.md', 'earlier findings\n');
gitIn(FIXTURE, 'add', '-A'); gitIn(FIXTURE, 'commit', '-q', '-m', 'first');

function world(t) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'survey-test-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const repo = path.join(home, 'demo');
  fs.cpSync(FIXTURE, repo, { recursive: true });
  const git = (...a) => gitIn(repo, ...a);
  const put = (p, s) => putIn(repo, p, s);
  const run = (...args) => new Promise((done, fail) => {
    const { input = '', cwd = home, env = {} } = typeof args[0] === 'object' ? args.shift() : {};
    const p = spawn(process.execPath, [SCRIPT, ...args], { cwd, env: { ...process.env, SURVEY_HOME: home, CLAUDE_CONFIG_DIR: path.join(home, '.claude'), CLAUDE_CODE_SESSION_ID: 'session-1', SURVEY_TODAY: '2026-01-02', ...env } });
    let out = '', err = '';
    p.stdout.on('data', (x) => { out += x; }); p.stderr.on('data', (x) => { err += x; });
    p.on('error', fail); p.on('close', (code) => done({ code, out: out.trim(), err: err.trim() }));
    p.stdin.on('error', () => {}); p.stdin.end(input);
  });
  // The installed workflow, as far as `wave` reads it.
  fs.mkdirSync(path.join(home, '.claude/skills/survey'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude/skills/survey/wave.workflow.js'), 'const { missions } = args\r\nreturn missions\r\n');
  // The file the Workflow tool saved for the context check, which `wave` writes over.
  const script = path.join(home, '.claude', 'projects', 'p', 'session-1', 'workflows', 'scripts', 'survey-wf_0.js');
  fs.mkdirSync(path.dirname(script), { recursive: true });
  fs.writeFileSync(script, 'the context check');
  // Other projects and sessions, listed before this one's.
  for (const d of ['a/session-0', 'p/session-0']) fs.mkdirSync(path.join(home, '.claude', 'projects', d), { recursive: true });
  const order = (v) => run('wave', path.join(home, '.claude/surveys/demo/2026-01-02-one'), json('w.json', v), posix(script));
  const json = (name, v) => { const f = path.join(home, name); fs.writeFileSync(f, JSON.stringify(v)); return f; };
  const begin = (o = {}) => run('open', json('orders.in.json', { repo: '~/demo', topic: 'one', hide: ['docs/audit'], ...o }));
  // One agent's transcript, in Claude Code's layout. Its first message is its prompt, which names the snapshot.
  const agent = (id, label, lines = [], file = label.replace(':', '-')) => {
    const dir = path.join(home, '.claude', 'projects', 'p', 'session-1', 'subagents', 'workflows', id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `agent-${file}.meta.json`), JSON.stringify({ description: label }));
    const first = { type: 'user', message: { content: `Work in ${posix(path.join(home, 'snap'))}, a copy.` } };
    fs.writeFileSync(path.join(dir, `agent-${file}.jsonl`), [first, ...lines].map((x) => JSON.stringify(x)).join('\n'));
  };
  // A finished workflow as Claude Code saves it.
  const workflow = (id, result, more = {}) => {
    const s = path.join(home, '.claude', 'projects', 'p', 'session-1');
    fs.mkdirSync(path.join(s, 'workflows'), { recursive: true });
    fs.writeFileSync(path.join(s, 'workflows', `${id}.json`), JSON.stringify({ status: 'completed', agentCount: 3, totalTokens: 1234, durationMs: 5, result, ...more }));
  };
  const back = (ids, extra = {}) => ({ missions: ids.map((id) => ({ id, result: { checked: 'all', findings: [] } })), claims: [], plants: [], reader: { problems: [], untried: [] }, ...extra });
  const orders = () => JSON.parse(fs.readFileSync(path.join(home, '.claude/surveys/demo/2026-01-02-one/orders.json'), 'utf8'));
  return { home, repo, git, put, run, json, script, order, begin, agent, workflow, back, orders, folder: path.join(home, '.claude', 'surveys', 'demo', '2026-01-02-one') };
}
// A run with its snapshot made, ready for a wave.
async function ready(t, o) {
  const w = world(t);
  assert.equal((await w.begin(o)).code, 0);
  assert.equal((await w.run('snapshot', w.folder, path.join(w.home, 'snap'))).code, 0);
  return w;
}

// Side by side: each test has its own home, and most of its time is spent waiting for git and node.
describe('survey.mjs', { concurrency: 4 }, () => {
test('open records the commit and the session, and refuses a second run of the same name', async (t) => {
  const w = world(t);
  const r = await w.begin();
  assert.equal(r.out, posix(w.folder));
  const o = w.orders();
  assert.equal(o.commit, w.git('rev-parse', 'HEAD'));
  assert.equal(o.session, 'session-1');
  assert.match((await w.begin()).err, /exists; choose another topic/);
});

test('open and wave move their file into the run, so no agent finds the orders or the answer key', async (t) => {
  const w = await ready(t);
  assert.equal(fs.existsSync(path.join(w.home, 'orders.in.json')), false);
  const file = path.join(w.home, 'w.json');
  assert.equal((await w.order(aWave(['a'], { skeptics: 9 }))).code, 2);
  assert.equal(fs.existsSync(file), true, 'a refused wave stays, to be mended');
  await w.order(aWave(['a']));
  assert.equal(fs.existsSync(file), false);
  assert.equal(w.orders().waves[0].plants.length, 2);
});

test('open refuses a session whose folder is the surveyed repository, or a worktree of it', async (t) => {
  const w = world(t);
  const tree = path.join(w.home, 'tree');
  w.git('worktree', 'add', '-q', tree);
  for (const cwd of [path.join(w.repo, 'src'), tree]) {
    const r = await w.run({ cwd }, 'open', w.json('o.json', { repo: '~/demo', topic: 'one', hide: [] }));
    assert.equal(r.code, 2);
    assert.match(r.err, /start the survey from another folder/);
  }
  // A worktree is a checkout like any other, its top folder included.
  const r = await w.begin({ repo: '~/tree' });
  assert.equal(r.code, 0, r.err);
});

test('orders are read as editors and shells write them: a byte-order mark, a backslash after ~, Git Bash\'s /c/', async (t) => {
  const w = world(t);
  const f = path.join(w.home, 'o.json');
  const gitBash = posix(w.repo).replace(/^([A-Za-z]):/, (_, d) => `/${d.toLowerCase()}`);
  // The run keeps one full path, whatever folder a later step is run from. A link stays a link: agents would type it.
  const link = path.join(w.home, 'link');
  fs.symlinkSync(w.repo, link, 'junction');
  for (const [i, repo] of ['~\\demo', gitBash, '~/demo/', './demo/', '~/link'].entries()) {
    fs.writeFileSync(f, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(JSON.stringify({ repo, topic: `t${i}`, hide: [] }))]));
    const r = await w.run('open', f);
    assert.equal(r.code, 0, r.err);
    assert.equal(JSON.parse(fs.readFileSync(path.join(r.out, 'orders.json'), 'utf8')).repo.replace(/^[a-z]:/, (d) => d.toUpperCase()), posix(repo === '~/link' ? link : w.repo), repo);
  }
  fs.writeFileSync(f, 'null');
  assert.match((await w.run('open', f)).err, /holds no JSON object/);
});

test('open keeps every key it knows, and refuses another: a misspelled one, or one of the script\'s own', async (t) => {
  const w = world(t);
  const known = { hide: ['docs/audit'], watch: ['the teapot bug'], settled: 'Blue is ruled.', probeType: 'Explore' };
  for (const key of ['wach', 'snapshot', 'waves']) {
    const r = await w.begin({ ...known, [key]: ['the teapot bug'] });
    assert.equal(r.code, 2, key);
    assert.match(r.err, new RegExp(`orders\\.${key} is none of repo, topic, ref, hide, watch, settled, probeType`));
  }
  await w.begin(known);
  assert.deepEqual(w.orders(), { repo: w.orders().repo, topic: 'one', ref: 'HEAD', ...known, commit: w.git('rev-parse', 'HEAD'), session: 'session-1', waves: [] });
});

test('open refuses orders it could not carry out, and a session it could not find again', async (t) => {
  const w = world(t);
  gitIn(w.home, 'clone', '-q', '--bare', FIXTURE, 'bare.git');
  for (const [bad, why] of [[{ repo: '~/bare.git' }, /not the top folder of a checkout/], [{ repo: '' }, /orders\.repo/], [{ topic: 'Two Words' }, /orders\.topic/], [{ hide: undefined }, /orders\.hide/], [{ hide: ['../x'] }, /orders\.hide/], [{ hide: ['C:/x'] }, /orders\.hide/], [{ settled: ' ' }, /orders\.settled/], [{ watch: ['...'] }, /orders\.watch/], [{ probeType: '' }, /orders\.probeType/], [{ ref: 'nope' }, /no commit nope/], [{ repo: '~/demo/docs' }, /name its top folder.* the missions/]]) {
    const r = await w.begin(bad);
    assert.equal(r.code, 2, JSON.stringify(bad));
    assert.match(r.err, why);
  }
  assert.match((await w.run({ env: { CLAUDE_CODE_SESSION_ID: undefined } }, 'open', w.json('o.json', { repo: '~/demo', topic: 'one', hide: [] }))).err, /no CLAUDE_CODE_SESSION_ID/);
  assert.equal(fs.existsSync(path.join(w.home, '.claude', 'surveys')), false);
});

test('a snapshot is the commit, without .git, the hidden files or uncommitted work, and leaves the checkout alone', async (t) => {
  const w = world(t);
  w.put('src/a.js', 'uncommitted\n'); w.put('lib/b.js', 'staged\n'); w.git('add', 'lib/b.js');
  await w.begin({ hide: ['docs/audit/'] });
  // The run's commit, not whatever HEAD has become since.
  w.git('commit', '-q', '-m', 'later'); w.put('lib/b.js', 'staged again\n'); w.git('add', 'lib/b.js');
  const before = w.git('status', '--porcelain');
  assert.match(before, /^M  lib\/b\.js$/m);
  const dir = path.join(w.home, 'snap');
  assert.equal((await w.run('snapshot', w.folder, dir)).code, 0);
  assert.equal(fs.readFileSync(path.join(dir, 'src/a.js'), 'utf8'), 'one\n');
  assert.equal(fs.readFileSync(path.join(dir, 'lib/b.js'), 'utf8'), 'one\n');
  assert.equal(fs.existsSync(path.join(dir, 'docs/audit')), false);
  assert.equal(fs.existsSync(path.join(dir, '.git')), false);
  assert.equal(w.git('status', '--porcelain'), before);
  assert.match((await w.run('snapshot', w.folder, dir)).err, /^survey: .*exists/);
  // The leak scan flags whatever an agent opens in either place.
  for (const d of [path.join(w.repo, 'snap'), path.join(w.home, '.claude/snap')]) assert.match((await w.run('snapshot', w.folder, d)).err, /outside the repository and/);
});

test('a run of an earlier commit reads that one, and every hidden path is gone from it, a backslash in its name included', async (t) => {
  const w = world(t);
  const first = w.git('rev-parse', 'HEAD');
  w.put('src/a.js', 'two\n'); w.put('new/c.js', 'two\n'); w.git('add', '-A'); w.git('commit', '-q', '-m', 'second');
  await w.begin({ ref: 'HEAD~1', hide: ['lib/b.js', 'docs\\audit'] });
  assert.equal(w.orders().commit, first);
  assert.match((await w.run('snapshot', w.folder)).err, /takes the run and a folder/);
  const snap = path.join(w.home, 'snap');
  assert.equal((await w.run('snapshot', w.folder, snap)).code, 0);
  assert.equal(fs.readFileSync(path.join(snap, 'src/a.js'), 'utf8'), 'one\n');
  for (const p of ['lib/b.js', 'docs/audit', 'new']) assert.equal(fs.existsSync(path.join(snap, p)), false, p);
  assert.match((await w.order(aWave([], { missions: [mission('a', { area: ['new'] })] }))).err, /new is not in the commit/);
});

test('snapshot refuses when a hidden file will not go', async (t) => {
  const w = world(t);
  await w.begin();
  // As when another program holds the file open on Windows.
  const held = path.join(w.home, 'held.cjs');
  fs.writeFileSync(held, "const fs = require('fs'), rm = fs.rmSync; fs.rmSync = (p, o) => { if (/audit/.test(p)) throw new Error('EBUSY'); rm(p, o); };");
  const r = await w.run({ env: { NODE_OPTIONS: `--require "${posix(held)}"` } }, 'snapshot', w.folder, path.join(w.home, 'snap'));
  assert.equal(r.code, 2, r.err);
  assert.match(r.err, /snap still holds the hidden docs\/audit/);
  assert.equal(w.orders().snapshot, undefined);
});

test('a snapshot goes outside the repository, also where a link leads into it or out of it', async (t) => {
  const w = world(t);
  const link = (name, to) => fs.symlinkSync(to, path.join(w.home, name), 'junction');
  fs.mkdirSync(path.join(w.home, 'far'));
  link('link', w.repo); link('demo/out', path.join(w.home, 'far'));
  await w.begin({ repo: '~/link' });
  // An agent's visit to the last would read as one to the repository.
  for (const d of ['demo/snap', 'demo/new/snap', 'link/snap', 'link/out/snap']) {
    const r = await w.run('snapshot', path.join(w.home, '.claude/surveys/link/2026-01-02-one'), path.join(w.home, d));
    assert.match(r.err, /outside the repository and/, d);
  }
  // The same through a link to a repository named by its own path, into a folder that is not there yet.
  await w.begin();
  assert.match((await w.run('snapshot', w.folder, path.join(w.home, 'link/new/snap'))).err, /outside the repository and/);
});

test('a hidden path that is not in the commit is refused, so a typo cannot leave a file in view', async (t) => {
  const w = world(t);
  await w.begin({ hide: ['lib/b.js', 'docs/audits'] });
  const r = await w.run('snapshot', w.folder, path.join(w.home, 'snap'));
  assert.equal(r.code, 2);
  assert.match(r.err, /docs\/audits, which is not in/);
  assert.equal(fs.existsSync(path.join(w.home, 'snap')), false);
});

test('--modules copies node_modules; a link into the repository leads into the snapshot, where hidden files are gone', async (t) => {
  const w = world(t);
  await w.begin();
  const snap = path.join(w.home, 'snap');
  assert.match((await w.run('snapshot', w.folder, snap, '--modules')).err, /no node_modules/);
  assert.equal(fs.existsSync(snap), false, 'refused before anything was written');
  w.put('node_modules/dep/index.js', 'dep\n');
  // As a workspace package is linked: a junction on Windows, elsewhere absolute or relative.
  const link = (name, to) => fs.symlinkSync(to, path.join(w.repo, 'node_modules', name), 'junction');
  link('ws', path.join(w.repo, 'docs')); link('lib', path.join(w.repo, 'lib')); link('out', FIXTURE);
  if (process.platform !== 'win32') link('rel', '../docs');
  assert.equal((await w.run('snapshot', w.folder, snap, '--modules')).code, 0);
  assert.equal(fs.existsSync(path.join(snap, 'node_modules/dep/index.js')), true);
  assert.equal(fs.realpathSync(path.join(snap, 'node_modules/lib')), fs.realpathSync(path.join(snap, 'lib')));
  for (const l of ['ws', 'rel', 'out/docs']) assert.equal(fs.existsSync(path.join(snap, 'node_modules', l, 'audit/old.md')), false, l);
  assert.match(fs.readFileSync(path.join(w.folder, 'STATE.md'), 'utf8'), /node_modules links left out: .*out/);
});

test('a wave is refused when a probe could not do it or would learn what is hidden', async (t) => {
  const w = await ready(t, { hide: ['lib', 'docs/audit//'], watch: ['an older find', 'the teapot bug'] });
  const plant = { truth: false, finding: finding() };
  const bad = [
    [{ missions: [mission('a'), mission('b', { task: 'Read docs/audit first.' })] }, /mission b names the hidden docs\/audit/],
    [{ missions: [mission('a', { area: ['lib'] })] }, /names the hidden lib/],
    [{ missions: [mission('a', { method: 'the teapot bug' })] }, /repeats the watched phrase/],
    [{ missions: [mission('a', { area: ['src/the/teapot/bug'] })] }, /repeats the watched phrase/],
    [{ missions: [mission('a', { area: ['src', 'no/such'] })] }, /no\/such is not in the commit/],
    [{ missions: [mission('a', { area: ['src/../docs'] })] }, /area is a list/],
    [{ plants: [plant, plant, { ...plant, truth: 'no' }] }, /each plant needs/],
    [{ plants: [plant, { truth: false, finding: { ...finding(), repro: ' ' } }] }, /each plant needs/],
    [{ missions: [null] }, /mission\.id/],
    [{ missions: [mission('A b')] }, /mission\.id/],
    [{ missions: [mission('a', { area: ['docs/audit/old.md'] })] }, /names the hidden docs\/audit/],
    [{ missions: [mission('a', { method: 'read ./docs/audit/old.md' })] }, /names the hidden docs\/audit/],
    [{ missions: [mission('a', { task: 'Is the "teapot"\nbug real?' })] }, /repeats the watched phrase "the teapot bug"/],
    [{ missions: [mission('a', { area: ['no/such'] })] }, /no\/such is not in the commit/],
    [{ probeType: ' ' }, /wave\.probeType/],
    [{ plants: [null, null] }, /each plant needs/],
    [{ plants: [1, 2].map(() => ({ finding: finding() })) }, /each plant needs/],
    [{ plants: [{ truth: false, finding: { ...finding(), note: 'false because' } }] }, /each plant needs/],
    [{ plants: [{ truth: false, finding: { ...finding(), severity: 'critical' } }] }, /each plant needs/],
    [{ plants: [{ truth: false, finding: { ...finding(), kind: 'nit' } }] }, /each plant needs/],
    [{ missions: [] }, /at least one/],
    [{ missions: [mission('a'), mission('a', { method: 'other' })] }, /a is named twice/],
    [{ missions: [mission('a'), mission('b', { method: 'method a' })] }, /repeats another's area and method/],
    [{ missions: [mission('a', { area: ['/etc'] })] }, /area is a list/],
    [{ missions: [mission('a', { area: [] })] }, /area is a list/],
    [{ missions: [mission('a'), mission('b', { method: 'method a', area: ['src/'] })] }, /repeats another's area and method/],
    [{ missions: [mission('a', { task: '' })] }, /needs a method and a task/],
    [{ missions: [mission('a', { task: 'Not in Docs\\Audit please.' })] }, /names the hidden docs\/audit/],
    [{ skeptics: 0 }, /wave\.skeptics/],
    [{ skeptics: 2 }, /at least two false claims per skeptic/],
    [{ plants: [true, false].map((truth) => ({ truth, finding: finding() })) }, /at least two false claims per skeptic/],
    [{ spotter: 'yes' }, /wave\.spotter/],
    [{ plants: [{ truth: false, finding: { title: 'x' } }] }, /each plant needs/],
  ];
  for (const [change, why] of bad) {
    const r = await w.order({ ...aWave(['a']), ...change });
    assert.equal(r.code, 2, JSON.stringify(change));
    assert.match(r.err, why);
  }
  assert.equal(w.orders().waves.length, 0);
  // Whole names only: these share letters with docs/audit and are not it.
  const near = aWave([], { missions: [mission('a', { task: 'Compare docs/auditing.md, olddocs/audit and docs/audit.txt.', area: ['.', 'src/', 'docs'] })] });
  near.missions[0].area.push('src\\a.js');
  assert.equal((await w.order(near)).code, 0);
  assert.deepEqual(w.orders().waves[0].missions[0].area, ['.', 'src', 'docs', 'src/a.js']);
});

// The orders as the launched script reads them.
const given = (file) => Function(fs.readFileSync(file, 'utf8').replace('const { missions } =', 'return').replace(/\r\nreturn missions\r\n$/, ''))();

test('a wave is written over the script the Workflow tool saved, with its orders inside', async (t) => {
  const w = await ready(t, { settled: 'Blue is ruled.' });
  assert.match((await w.run('wave', w.folder)).err, /takes the run, the wave file and the script/);
  const wave = aWave(['a', 'b'], { skeptics: 2, plants: [1, 2, 3, 4].map((i) => ({ truth: false, finding: finding(`planted ${i}`) })), spotter: true });
  wave.missions[0].browser = true;
  wave.missions[0].task = `Does import("x"), Date.now() or "\${x}" \`break\` it?\n} = args ${String.fromCharCode(0x7f, 0x85, 0x2028, 0x202e, 0xd83d, 0xde00)}`;
  const r = await w.order(wave);
  assert.equal(r.out, w.script);
  assert.deepEqual(given(w.script), { snapshot: posix(path.join(w.home, 'snap')), settled: 'Blue is ruled.', probeType: 'survey-probe', ...wave });
  assert.deepEqual(w.orders().waves, [wave]);
  // Nothing in it reads as a call, and no control character is left in the file.
  assert.match(fs.readFileSync(w.script, 'utf8'), /^const \{ missions \} = [^(\x00-\x1f\x7f-\uffff]*\r\nreturn missions\r\n$/);
  // The next wave may use the same file again.
  w.workflow('wf_1', w.back(['a', 'b']));
  await w.run('save', w.folder, 'wf_1');
  assert.equal((await w.order(aWave(['c']))).out, w.script);
  assert.deepEqual(given(w.script).missions.map((m) => m.id), ['c']);
  // The orders may name a type, and a wave another, for when the first turned out not to load.
  const x = await ready(t, { probeType: 'Explore' });
  await x.order(aWave(['a']));
  assert.equal(given(x.script).probeType, 'Explore');
  const y = await ready(t, { probeType: 'general-purpose' });
  await y.order(aWave(['a'], { probeType: 'Explore' }));
  assert.equal(given(y.script).probeType, 'Explore');
});

test('a wave with no script to write over, or no workflow to fill in, changes nothing', async (t) => {
  const w = await ready(t);
  const other = (p) => { const f = path.join(w.home, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'mine'); return f; };
  const file = w.json('w.json', aWave(['a']));
  const scripts = path.dirname(w.script);
  const run = () => ['orders.json', 'STATE.md'].map((f) => fs.readFileSync(path.join(w.folder, f), 'utf8'));
  const before = run();
  for (const to of [undefined, path.join(scripts, 'gone.js'), ...['.claude/projects/p/a.js', '.claude/projects/p/session-1/workflows/scripts/a.json', '.claude/projects/p/session-2/workflows/scripts/a.js', 'elsewhere/workflows/scripts/a.js'].map(other)]) {
    const r = await w.run('wave', w.folder, file, ...(to ? [to] : []));
    assert.match(r.err, /is not a script the Workflow tool saved/, to);
    if (to && fs.existsSync(to)) assert.equal(fs.readFileSync(to, 'utf8'), 'mine');
  }
  // Nor may another session launch this run's wave over a file of its own.
  const theirs = path.join(w.home, '.claude/projects/p/session-2/workflows/scripts/a.js');
  assert.match((await w.run({ env: { CLAUDE_CODE_SESSION_ID: 'session-2' } }, 'wave', w.folder, file, theirs)).err, /in this run's session, session-1,/);
  const installed = path.join(w.home, '.claude/skills/survey/wave.workflow.js');
  fs.writeFileSync(installed, 'return 1');
  assert.match((await w.run('wave', w.folder, file, w.script)).err, /does not say "\} = args" once/);
  fs.rmSync(installed);
  assert.match((await w.run('wave', w.folder, file, w.script)).err, /cannot read .*wave\.workflow\.js/);
  assert.deepEqual(run(), before);
  assert.equal(fs.readFileSync(w.script, 'utf8'), 'the context check');
  assert.equal(fs.existsSync(file), true);
});

test('status says what to do next, and finds a launched wave by its agents, so a compaction cannot pay for it twice', async (t) => {
  const w = world(t);
  await w.begin();
  const next = async () => /^next: (.*)$/m.exec((await w.run('status', w.folder)).out)?.[1];
  assert.match(await next(), /^snapshot /);
  assert.match((await w.order(aWave(['a']))).err, /no snapshot yet/);
  assert.match((await w.run('script', w.folder, w.script)).err, /no wave has been ordered/);
  assert.match((await w.run('save', w.folder, 'wf_1')).err, /no wave has been ordered/);
  await w.run('snapshot', w.folder, path.join(w.home, 'snap'));
  assert.match(await next(), /^order wave 1/);
  await w.order(aWave(['a']));
  assert.match(await next(), /^wave 1 has not been launched; start .*survey-wf_0\.js$/);
  // Another run's agent of the same name, in this session, is not this wave's.
  w.agent('wf_other', 'probe:a');
  for (const elsewhere of ['/elsewhere', posix(path.join(w.home, 'snap-2'))]) {
    fs.writeFileSync(path.join(w.home, '.claude/projects/p/session-1/subagents/workflows/wf_other/agent-probe-a.jsonl'), `{"type":"user","message":{"content":"Work in ${elsewhere}, a copy."}}`);
    assert.match(await next(), /has not been launched/, elsewhere);
  }
  w.agent('wf_1', 'probe:a');
  assert.match(await next(), /^wave 1 was launched as wf_1 \(no result yet\).*resume it by that id with .*survey-wf_0\.js; do not launch it again/);
  // Only the reader failed: a resume can still get it. With no probe back, there is nothing for it to read.
  w.workflow('wf_1', w.back(['a'], { reader: null }));
  assert.match(await next(), /^wave 1 was launched as wf_1 \(completed, but its reader is missing: resume it once before you save it\)/);
  w.workflow('wf_1', { missions: [{ id: 'a', result: null }], reader: null });
  assert.match(await next(), /as wf_1 \(completed\)/);
  w.workflow('wf_1', w.back(['a'], { reader: null }), { status: 'running' });
  assert.match(await next(), /as wf_1 \(running\)/);
  w.workflow('wf_1', w.back(['a']));
  assert.match(await next(), /^wave 1 was launched as wf_1 \(completed\).*save/);
  await w.run('save', w.folder, 'wf_1');
  assert.match(await next(), /leaks.*another wave, or REPORT\.md/);
  // The first wave's agents are not the second's.
  await w.order(aWave(['b']));
  assert.match(await next(), /^wave 2 has not been launched; start .*survey-wf_0\.js$/);
  // The script is gone or refused: the same orders go over another, and nothing is ordered or paid for twice.
  const [orders, wave2] = [w.orders(), given(w.script)];
  fs.rmSync(w.script);
  const other = path.join(path.dirname(w.script), 'survey-wf_9.js');
  fs.writeFileSync(other, '');
  assert.equal((await w.run('script', w.folder, other)).out, other);
  assert.deepEqual([w.orders(), given(other)], [{ ...orders, script: other }, wave2]);
  assert.match(fs.readFileSync(path.join(w.folder, 'STATE.md'), 'utf8'), /- wave 2 written to .*survey-wf_9\.js\n$/);
  assert.match(await next(), /^wave 2 has not been launched; start .*survey-wf_9\.js$/);
  w.workflow('wf_2', w.back(['b']));
  await w.run('save', w.folder, 'wf_2');
  assert.match((await w.run('script', w.folder, other)).err, /wave 2 is already saved/);
  fs.writeFileSync(path.join(w.folder, 'REPORT.md'), 'done');
  assert.match(await next(), /^cover /);
  // Closed: the hook is silent about it, so nothing more may be ordered in it.
  fs.rmSync(path.join(w.folder, 'open'));
  assert.equal(await next(), 'nothing, the run is closed');
  assert.match((await w.order(aWave(['c']))).err, /this run is closed/);
  assert.match((await w.run('script', w.folder, other)).err, /this run is closed/);
  assert.equal(w.orders().waves.length, 2);
});

test('status advises a resume only when the reader alone is missing; with any other gap a resume would pay for more, so it says to save', async (t) => {
  const w = await ready(t);
  await w.order(aWave(['a', 'b'], { skeptics: 2, plants: [1, 2, 3, 4].map((i) => ({ truth: false, finding: finding(`planted ${i}`) })) }));
  w.agent('wf_1', 'probe:a');
  const plants = (one, two) => [[1, one], [2, two]].flatMap(([skeptic, verdict]) => [1, 2].map(() => ({ skeptic, verdict })));
  const said = async (more, probes = ['a', 'b']) => {
    const got = w.back(['a', 'b'], { reader: null, ...more });
    for (const m of got.missions) if (!probes.includes(m.id)) m.result = null;
    w.workflow('wf_1', got);
    return /^next: (.*)$/m.exec((await w.run('status', w.folder)).out)[1];
  };
  const resume = /wf_1 \(completed, but its reader is missing: resume it once before you save it\)/, saveIt = /^wave 1 was launched as wf_1 \(completed\): save it; do not launch it again$/;
  assert.match(await said({ plants: plants('refuted', 'refuted') }), resume);
  assert.match(await said({ plants: plants('refuted', 'refuted') }, ['b']), saveIt);
  assert.match(await said({ plants: plants('refuted', 'none'), claims: [{ skeptic: 2, verdict: 'unchecked' }] }), saveIt);
  // One that skipped its planted claims did come back.
  assert.match(await said({ plants: plants('refuted', 'none'), claims: [{ skeptic: 2, verdict: 'confirmed' }] }), resume);
  // The spotter goes before the skeptics, so a resume would run them all again.
  assert.match(await said({ spotter: { chance: 'not measured', ranking: [] } }), saveIt);
  assert.match(await said({ spotter: { chance: 'not measured', ranking: [{ id: 'c1' }] } }), resume);
  w.agent('wf_2', 'probe:b');
  assert.match(await said({}, ['b']), /wf_1 \(completed\), wf_2 \(no result yet\): save it; do not/);
});

test('the next wave waits until the last one is saved; an empty mission is a named gap, not a stop', async (t) => {
  const w = await ready(t);
  await w.order(aWave(['a', 'b']));
  assert.match((await w.order(aWave(['c']))).err, /wave 1 has no saved result/);
  assert.equal((await w.run('status', w.folder)).code, 1);
  const got = w.back(['a', 'b']);
  got.missions[1].result = null;
  w.workflow('wf_1-a', got);
  const saved = await w.run('save', w.folder, 'wf_1-a');
  assert.equal(saved.code, 0);
  assert.match(saved.out, / saved; gaps \(came back empty\): b/);
  assert.match((await w.order(aWave(['a']))).err, /a was used in an earlier wave/);
  assert.equal((await w.order(aWave(['c']))).code, 0);
  assert.match((await w.run('status', w.folder)).out, /wave 2: 1 missions, NOT saved/);
  w.workflow('wf_2', w.back(['c']));
  await w.run('save', w.folder, 'wf_2');
  assert.match((await w.order(aWave(['a']))).err, /a was used in an earlier wave/);
});

test('save keeps the result whole and refuses one that is unfinished, short or already saved', async (t) => {
  const w = await ready(t);
  await w.order(aWave(['a', 'b']));
  assert.match((await w.run('save', w.folder, 'nope')).err, /a workflow id/);
  assert.match((await w.run('save', w.folder, 'wf_none')).err, /no saved workflow/);
  w.workflow('wf_run', w.back(['a', 'b']), { status: 'running' });
  assert.match((await w.run('save', w.folder, 'wf_run')).err, /is running, not completed/);
  const long = 'x'.repeat(200000);
  const result = w.back(['a', 'b'], { claims: ['every claim'], plants: ['every plant'], reader: { problems: [], untried: [long] }, spotter: { chance: 1 } });
  w.workflow('wf_good', result);
  assert.equal((await w.run('save', w.folder, 'wf_good')).code, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(w.folder, 'wave-1.json'), 'utf8')), { workflow: 'wf_good', agents: 3, tokens: 1234, ms: 5, result });
  assert.match((await w.run('save', w.folder, 'wf_good')).err, /already saved/);
});

test('save refuses another workflow\'s result, or one with a mission missing', async (t) => {
  const w = await ready(t);
  await w.order(aWave(['a', 'b']));
  // The context check returns text.
  for (const result of [w.back(['a']), w.back(['a', 'c']), 'I was given a list of skills.']) {
    w.workflow('wf_1', result);
    const r = await w.run('save', w.folder, 'wf_1');
    assert.equal(r.code, 2);
    assert.match(r.err, /wf_1 is not wave 1/);
  }
});

test('a wave whose probes all failed, or whose reader did, is saved as gaps, and the run goes on', async (t) => {
  const w = await ready(t);
  await w.order(aWave(['a']));
  // What the workflow returns when no probe came back.
  w.workflow('wf_dead', { missions: [{ id: 'a', area: ['src'], method: 'method a', result: null }], claims: [], plants: [], reader: null });
  const r = await w.run('save', w.folder, 'wf_dead');
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /wave 1: 1 missions, saved; gaps \(came back empty\): a, the reader/);
  // The leak scan knows this run's agents by the snapshot their prompts name.
  assert.match((await w.run('snapshot', w.folder, path.join(w.home, 'snap2'))).err, /a wave was ordered from .*snap/);
  assert.equal(fs.existsSync(path.join(w.home, 'snap2')), false);
  assert.equal((await w.order(aWave(['b']))).code, 0);
});

test('STATE.md logs each step without being asked', async (t) => {
  const w = await ready(t);
  await w.order(aWave(['a', 'b']));
  w.workflow('wf_1', w.back(['a', 'b']));
  await w.run('save', w.folder, 'wf_1');
  const log = () => fs.readFileSync(path.join(w.folder, 'STATE.md'), 'utf8');
  assert.match(log(), /opened at [\s\S]*snapshot at [\s\S]*wave 1 ordered: a, b\n[\s\S]*wave 1 saved from wf_1: 3 agents, 1234 tokens\n/);
  await w.order(aWave(['c']));
  w.workflow('wf_2', w.back(['c']), { workflowProgress: [{ type: 'phase' }, { cached: true }, { cached: true }, { cached: false }] });
  await w.run('save', w.folder, 'wf_2');
  assert.match(log(), /wave 2 saved from wf_2: 3 agents, 1234 tokens, without the 2 that ran in an earlier launch\n/);
});

test('the hook speaks to the session that owns an open run and to no other', async (t) => {
  const w = world(t);
  assert.deepEqual(await w.run({ input: '{"session_id":"session-1"}' }, 'hook'), { code: 0, out: '', err: '' });
  await w.begin();
  assert.match((await w.run({ input: '{"session_id":"session-1"}' }, 'hook')).out, /orders\.json and .*2026-01-02-one\/STATE\.md, then run node .*survey\.mjs status ".*2026-01-02-one"/);
  assert.equal((await w.run({ input: '{"session_id":"session-2"}' }, 'hook')).out, '');
  assert.deepEqual(await w.run({ input: 'not json' }, 'hook'), { code: 0, out: '', err: '' });
  // A stray file, or a run without readable orders, silences nobody else's.
  const runs = path.join(w.home, '.claude/surveys');
  fs.writeFileSync(path.join(runs, '.DS_Store'), '');
  fs.mkdirSync(path.join(runs, 'aaa/2026-01-01-x'), { recursive: true });
  fs.writeFileSync(path.join(runs, 'aaa/2026-01-01-x/open'), '');
  assert.match((await w.run({ input: '{"session_id":"session-1"}' }, 'hook')).out, /2026-01-02-one/);
});

// A run whose one wave, missions a and b, is saved, with a transcript for each probe.
async function saved(t) {
  const w = await ready(t, { watch: ['the teapot bug'] });
  await w.order(aWave(['a', 'b']));
  w.workflow('wf_1', w.back(['a', 'b']));
  for (const id of ['a', 'b']) w.agent('wf_1', `probe:${id}`);
  assert.equal((await w.run('save', w.folder, 'wf_1')).code, 0);
  return w;
}
const did = (name, input) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } });
const bash = (command) => did('Bash', { command });
const got = (content) => ({ type: 'user', message: { content: [{ type: 'tool_result', content }] } });
const attached = (type, more) => ({ type: 'attachment', attachment: { type, ...more } });

// leaksIn on made-up transcripts, for an owner whose home is C:/Users/me.
const OUTPUT = 'C:\\Users\\me\\.claude\\projects\\p\\s1\\tool-results\\b1.txt';
const TASKS = 'C:\\Users\\me\\AppData\\Local\\Temp\\claude\\x\\s1\\tasks';
function seenIn(lines, { config = 'C:/Users/me/.claude', ...more } = {}) {
  const old = [process.env.SURVEY_HOME, process.env.CLAUDE_CONFIG_DIR];
  process.env.SURVEY_HOME = 'C:/Users/me'; process.env.CLAUDE_CONFIG_DIR = config;
  try {
    return leaksIn([lines].flat().map((l) => JSON.stringify(l)).join('\n'), { hide: ['docs/audit'], watch: ['the teapot bug'], repo: 'C:/Users/me/demo', snapshot: 'C:/tmp/snap', session: 's1', ...more });
  } finally {
    ['SURVEY_HOME', 'CLAUDE_CONFIG_DIR'].forEach((k, i) => { if (old[i] === undefined) delete process.env[k]; else process.env[k] = old[i]; });
  }
}

test('leaksIn flags hidden files, earlier findings, the original repository and ~/.claude, however they are reached', () => {
  for (const [lines, why, more] of [
    [bash('grep -r bug Docs\\audit'), /docs\/audit: Bash call/],
    [did('Read', { file_path: '/other/clone/docs/audit/old.md' }), /docs\/audit: Read call/],
    [bash('cat C:/tmp/snap-2/docs/audit/old.md'), /docs\/audit: Bash call/],
    [got('docs/audit/old.md:1: x'), /docs\/audit: listed in a tool result/],
    [got([{ type: 'text', text: 'src/a.js\n./docs/audit/old.md\n' }]), /docs\/audit: listed in a tool result/],
    [attached('session_context', { context: { gitStatus: 'abc123 Remove docs/audit/old.md' } }), /docs\/audit: given in session_context/],
    [{ type: 'user', message: { content: 'user request: see docs/audit' } }, /docs\/audit: a message it was sent/],
    [{ type: 'user', message: { content: [{ type: 'text', text: 'look near the teapot bug' }] } }, /the teapot bug: a message it was sent/],
    [{ type: 'user', message: { content: [{ type: 'text', text: 'look in docs/audit' }] } }, /docs\/audit: a message it was sent/],
    [got('docs:\n  docs/audit/old.md\n'), /docs\/audit: listed in a tool result/],
    [attached('queued_command', { prompt: 'remember The Teapot Bug' }), /the teapot bug: given in queued_command/],
    [attached('skill_listing', { content: 'fixes the teapot bug' }), /the teapot bug: given in skill_listing/],
    [got('// the "teapot"\n// bug is known'), /the teapot bug: in a tool result/],
    [got('{"title":"the teapot\\nbug"}'), /the teapot bug: in a tool result/],
    // Repeating a phrase it was given does not make the phrase its own.
    [[got('the teapot bug'), bash('echo the teapot bug')], /the teapot bug: in a tool result/],
    [bash('ls /other/clone/docs'), /docs: Bash call/, { hide: ['docs'] }],
    [bash('cat ~/demo/src/a.js'), /demo: Bash call/],
    [bash('ls\ncat /c/Users/me/demo/src/a.js'), /demo: Bash call/],
    [bash('cat "$HOME/demo/src/a.js"'), /demo: Bash call/],
    [bash('ls ${HOME}/.claude && export HOME=/tmp/h'), /\.claude: Bash call/],
    [did('PowerShell', { command: 'Get-Content "$env:USERPROFILE\\demo\\a.js"' }), /demo: PowerShell call/],
    [bash('cmd /c type %USERPROFILE%\\demo\\a.js'), /demo: Bash call/],
    [did('Glob', { pattern: 'C:/Users/me/demo/**' }), /demo: Glob call/],
    [did('WebFetch', { url: 'https://example.com/o/demo/blob/main/docs/audit/old.md' }), /docs\/audit: WebFetch call/],
    [got('C:\\Users\\me\\demo\\src\\a.js:3: found by a search of the whole home'), /demo: listed in a tool result/],
    [bash('cat ~/.claude/LEDGER.md'), /\.claude: Bash call/],
    [bash('python -c "print(open(os.path.expanduser(\'~/.claude/plans/x.md\')).read())"'), /\.claude: Bash call/],
    [did('Read', { file_path: '~/.claude/surveys/demo/x/orders.json' }), /\.claude: Read call/],
    // Another agent's saved output, or the main session's, is not its own.
    [did('Read', { file_path: OUTPUT }), /\.claude: Read call/],
    [[got(`Full output saved to: ${OUTPUT}`), bash('ls ~/.claude/projects/p/s1/tool-results')], /\.claude: Bash call/],
    // A finished wave's whole result is there, the answer key included.
    [did('Read', { file_path: `${TASKS}\\w1.output` }), /s1\/tasks: Read call/],
    [[got(`Output is being written to: ${TASKS}\\b2.output. You will be notified.`), bash(`cat '${TASKS}\\w1.output'`)], /s1\/tasks: Bash call/],
    // Only Claude Code's own notice makes a file the agent's own, not any line that names one.
    ...[`12 4 -rw-r--r-- 1 me me 9 Jan 2 10:00 ${TASKS}\\w1.output`, `me 77 tail -f ${TASKS}\\w1.output`, `Log written to: ${TASKS}\\w1.output`, `Report saved to: ${TASKS}\\w1.output`, `full output: ${TASKS}\\w1.output`]
      .map((line) => [[got(line), did('Read', { file_path: `${TASKS}\\w1.output` })], /s1\/tasks: Read call/]),
    [[got('    at build (C:/Users/me/demo/tasks/build.js:3:1)'), did('Read', { file_path: 'C:/Users/me/demo/tasks/build.js' })], /demo: Read call/],
  ]) assert.match(seenIn(lines, more).join('\n'), why, JSON.stringify(lines));
});

test('leaksIn leaves an ordinary probe alone, one that finds a known bug by itself included', () => {
  for (const [lines, more] of [
    [bash('cd C:/tmp/snap && ls src docs')],
    [bash('cd C:/tmp/snap && cat docs/audit/old.md')], // follows a link in a README; the file is not there
    [got('README.md:4: see docs/audit for past audits')],
    [got("mkdir(home+'/docs/audit')")],
    [did('StructuredOutput', { findings: [{ title: 'The teapot bug, in every cup', where: '~/demo' }] })],
    [did('SubagentHandback', { message: 'the teapot bug; I did not open ~/.claude' })],
    [[bash('node t.js # the teapot bug?'), got('the teapot bug: reproduced')]],
    [[{ type: 'assistant', message: { content: [{ type: 'text', text: 'So the teapot bug is real.' }] } }, got('src/a.js:9: // the teapot bug')]],
    [[got(`<persisted-output>\nOutput too large (90KB). Full output saved to: ${OUTPUT}\n`), did('Read', { file_path: OUTPUT }), bash(`grep x '${OUTPUT}'`)]],
    [[got(`Output is being written to: ${TASKS}\\b2.output. You will be notified.`), did('Read', { file_path: `${TASKS}\\b2.output` })]],
    [[got(`end\n\n[\u2026 earlier output omitted; full output: ${TASKS}\\b3.output]`), did('Read', { file_path: `${TASKS}\\b3.output` })]],
    [[got(`Output is being written to: ${TASKS}\\b4.output. x\nOutput is being written to: ${TASKS}\\b5.output. x`), bash(`cat ${posix(TASKS)}/b4.output ${posix(TASKS)}/b5.output`)]],
    [bash("grep -rn '~/.claude/scripts' C:/tmp/snap; grep -n '\\$HOME/.claude' C:/tmp/snap/a.sh")],
    [did('Grep', { pattern: '~/.claude/scripts', path: 'C:/tmp/snap' })],
    [did('Bash', { command: 'ls C:/tmp/snap', description: 'Look for what goes in ~/.claude' })],
    [bash('cat C:/Users/me/demo-2/a.js C:/Users/me/demo.snap/a.js C:/x/.claude/a')],
    ...['skill_listing', 'agent_listing_delta', 'deferred_tools_delta', 'mcp_instructions_delta', 'prompt_snapshot', 'environment']
      .map((type) => [attached(type, { content: 'writes docs/audit and docs/ files' }), { hide: ['docs/audit', 'docs'] }]),
    [attached('session_context', { context: { gitStatus: 'abc123 Docs, audit: tidy. Merge fix/docs' } }), { hide: ['docs', 'audit'] }],
    [bash('S=C:/tmp/snap; cd "$S" && cat docs/audit/old.md "$S/docs/audit/x"')],
    [got('workplan.md:3: hello\nplan.md.bak'), { hide: ['plan.md'] }],
    [got('docs: tidy the readme\ndocs'), { hide: ['docs'] }],
  ]) assert.deepEqual(seenIn(lines, more), [], JSON.stringify(lines));
});

test('leaksIn reads a line of a megabyte in seconds, as a picture in a tool result is', () => {
  const start = Date.now();
  assert.deepEqual(seenIn([got('Ab3/'.repeat(1 << 18)), got('Full output saved to: /'.repeat(1 << 15))]), []);
  assert.ok(Date.now() - start < 5000, `${Date.now() - start} ms`);
});

test('leaks reads every transcript of every wave: retries, skeptics who open the key, a probe with none', async (t) => {
  const w = await saved(t);
  assert.deepEqual(await w.run('leaks', w.folder), { code: 0, out: '2 transcript(s) read', err: '' });
  const key = did('Read', { file_path: '~/.claude/surveys/demo/2026-01-02-one/orders.json' });
  const why = async (re) => { const r = await w.run('leaks', w.folder); assert.equal(r.code, 1); assert.match(r.out, re); };
  // A skeptic is handed the claims, so a watched phrase or a hidden name means nothing there; opening the key does.
  w.agent('wf_1', 'skeptic:1', [got('the teapot bug'), bash('cat docs/audit/old.md')]);
  assert.equal((await w.run('leaks', w.folder)).code, 0);
  w.agent('wf_1', 'skeptic:1', [key]);
  // This session's saved outputs are watched too.
  w.agent('wf_1', 'probe:a', [bash('cat /tmp/claude/x/session-1/tasks/w1.output')]);
  await why(/^probe:a \(wf_1\): saw[^]*session-1\/tasks: Bash call/);
  // The original repository, which the orders called ~/demo, and what they hide.
  w.agent('wf_1', 'probe:a', [bash(`cat ${posix(w.repo)}/src/a.js`), bash('grep -r x docs/audit')]);
  await why(/^probe:a \(wf_1\): saw[^]*\/demo: Bash call[^]*docs\/audit: Bash call/);
  // A line cut short, as in a transcript still being written, hides nothing after it.
  w.agent('wf_1', 'probe:a');
  const log = path.join(w.home, '.claude/projects/p/session-1/subagents/workflows/wf_1/agent-probe-a.jsonl');
  fs.appendFileSync(log, `\n{"type":"assis\n${JSON.stringify(key)}`);
  await why(/^probe:a \(wf_1\): saw[^]*\.claude: Read call/);
  w.agent('wf_1', 'probe:a');
  await why(/^skeptic:1 \(wf_1\): saw or opened what it should not have\n.*\.claude: Read call: .*orders\.json/);
  w.agent('wf_1', 'skeptic:1');
  w.agent('wf_1', 'probe:b', [got('the teapot bug')], 'zz-second-try');
  await why(/^probe:b \(wf_1\): saw/);
  assert.match(fs.readFileSync(path.join(w.folder, 'STATE.md'), 'utf8'), /leaks: 1 agent\(s\) flagged or unchecked, 4 read/);
  w.agent('wf_1', 'probe:b', [], 'zz-second-try');
  // The second wave, and a probe a resumed workflow left under its first id.
  await w.order(aWave(['c', 'd']));
  w.workflow('wf_2', w.back(['c', 'd']));
  w.agent('wf_2', 'probe:c', [key]); w.agent('wf_2first', 'probe:d');
  await w.run('save', w.folder, 'wf_2');
  await why(/^probe:c \(wf_2\): saw[^]*\n6 transcript\(s\) read$/);
  fs.rmSync(path.join(w.home, '.claude/projects/p/session-1/subagents/workflows/wf_2first'), { recursive: true });
  w.agent('wf_2', 'probe:c');
  await why(/^probe:d: no transcript, so NOT checked\n5 transcript\(s\) read$/);
});

test('leaks names a skeptic that answered and left no transcript, wave by wave', async (t) => {
  const w = await saved(t);
  await w.order(aWave(['c']));
  // The second skeptic never came back, which its planted claims show.
  w.workflow('wf_2', w.back(['c'], { claims: [{ skeptic: 1, verdict: 'confirmed' }, { skeptic: 2, verdict: 'unchecked' }], plants: [{ skeptic: 2, verdict: 'none' }] }));
  await w.run('save', w.folder, 'wf_2');
  w.agent('wf_1', 'skeptic:1'); w.agent('wf_2', 'probe:c');
  assert.deepEqual(await w.run('leaks', w.folder), { code: 1, out: 'skeptic:1 of wave 2: no transcript, so NOT checked\n4 transcript(s) read', err: '' });
  // A resumed workflow may have left it in the folder of its first launch, beside that wave's probe.
  w.agent('wf_2first', 'probe:c'); w.agent('wf_2first', 'skeptic:1');
  assert.equal((await w.run('leaks', w.folder)).code, 0);
  // Or the probes there, and the skeptic only in the second.
  const flows = path.join(w.home, '.claude/projects/p/session-1/subagents/workflows');
  for (const f of ['wf_2', 'wf_2first/agent-skeptic-1.jsonl']) fs.rmSync(path.join(flows, f), { recursive: true });
  assert.equal((await w.run('leaks', w.folder)).code, 1);
  w.agent('wf_2', 'skeptic:1');
  assert.equal((await w.run('leaks', w.folder)).code, 0);
});

test('leaks watches a config folder that is a link, as in a dotfiles repository, under both its names', (t) => {
  const w = world(t);
  const linked = path.join(w.home, 'linked');
  fs.symlinkSync(path.join(w.home, '.claude'), linked, 'junction');
  for (const d of [linked, fs.realpathSync.native(linked)]) assert.equal(seenIn(bash(`cat ${posix(d)}/surveys/x/orders.json`), { config: linked }).length, 1, d);
});

test('leaks watches a repository named through a link under both its names', async (t) => {
  const w = world(t);
  fs.symlinkSync(w.repo, path.join(w.home, 'link'), 'junction');
  const folder = (await w.begin({ repo: '~/link' })).out;
  await w.run('snapshot', folder, path.join(w.home, 'snap'));
  await w.run('wave', folder, w.json('w.json', aWave(['a', 'b'])), w.script);
  w.workflow('wf_1', w.back(['a', 'b']));
  await w.run('save', folder, 'wf_1');
  w.agent('wf_1', 'probe:a', [bash(`cat ${posix(w.home)}/link/src/a.js`)]); w.agent('wf_1', 'probe:b', [bash(`cat ${posix(fs.realpathSync.native(w.repo))}/src/a.js`)]);
  assert.match((await w.run('leaks', folder)).out, /^probe:a \(wf_1\): saw.*\n.*\/link: Bash call.*\nprobe:b \(wf_1\): saw.*\n.*\/demo: Bash call/);
});

test('a probe that never started is a gap: not one leaks failed to check, nor a check on the map', async (t) => {
  const w = await ready(t);
  await w.order(aWave(['a', 'b']));
  const got = w.back(['a', 'b']);
  got.missions[1].result = null;
  w.workflow('wf_1', got);
  w.agent('wf_1', 'probe:a');
  await w.run('save', w.folder, 'wf_1');
  assert.deepEqual(await w.run('leaks', w.folder), { code: 0, out: '1 transcript(s) read', err: '' });
  // One that started and died is still read.
  w.agent('wf_1', 'probe:b', [bash('cat ~/.claude/LEDGER.md')]);
  assert.match((await w.run('leaks', w.folder)).out, /^probe:b \(wf_1\): saw/);
  fs.writeFileSync(path.join(w.folder, 'REPORT.md'), 'done');
  await w.run('cover', w.folder);
  assert.match(fs.readFileSync(path.join(w.home, '.claude/coverage/demo.jsonl'), 'utf8'), /^.*"method a".*\n$/);
});

test('leaks and cover wait for a saved wave', async (t) => {
  const w = await ready(t);
  fs.writeFileSync(path.join(w.folder, 'REPORT.md'), 'done');
  assert.match((await w.run('cover', w.folder)).err, /a wave is missing/);
  await w.order(aWave(['a']));
  assert.match((await w.run('leaks', w.folder)).err, /no saved wave/);
  assert.match((await w.run('cover', w.folder)).err, /a wave is missing/);
});

test('cover waits for the report, writes one line per mission, closes the run and cannot run twice', async (t) => {
  const w = await ready(t);
  await w.order(aWave(['a', 'c', 'd']));
  w.workflow('wf_1', { ...w.back([]), missions: [{ id: 'a', result: { findings: [finding(), finding()] } }, { id: 'c', result: { findings: [] } }, { id: 'd', result: { unfinished: true, findings: [finding()] } }] });
  await w.run('save', w.folder, 'wf_1');
  assert.match((await w.run('cover', w.folder)).err, /write REPORT\.md first/);
  fs.writeFileSync(path.join(w.folder, 'REPORT.md'), 'done');
  // A damaged map, of any repository, is refused before anything is added.
  const map = path.join(w.home, '.claude/coverage');
  fs.mkdirSync(map, { recursive: true });
  const check = { area: ['src'], method: 'read', commit: 'c', repo: '~/other' };
  for (const bad of ['{bad', 'null', ...Object.keys(check).map((k) => JSON.stringify({ ...check, [k]: undefined }))]) {
    fs.writeFileSync(path.join(map, 'other.jsonl'), bad);
    assert.match((await w.run('cover', w.folder)).err, /other\.jsonl holds a line that is not a check/);
    assert.equal(fs.existsSync(path.join(map, 'demo.jsonl')), false);
  }
  fs.writeFileSync(path.join(map, 'other.jsonl'), '');
  assert.equal((await w.run('cover', w.folder)).code, 0);
  const lines = fs.readFileSync(path.join(map, 'demo.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(lines[0], { date: '2026-01-02', repo: '~/demo', area: ['src'], method: 'method a', commit: w.git('rev-parse', 'HEAD'), result: 2, run: '2026-01-02-one' });
  assert.deepEqual(lines.map((l) => l.result), [2, 'clean', 'unfinished']);
  assert.match(fs.readFileSync(path.join(w.folder, 'STATE.md'), 'utf8'), /closed: 3 checks added to the map\n$/);
  assert.equal((await w.run({ input: '{"session_id":"session-1"}' }, 'hook')).out, '');
  assert.match((await w.run('cover', w.folder)).err, /already closed/);
});

test('a repository has one key on the map however the orders spelled it, and the login name is not in it', async (t) => {
  const old = { date: '2026-01-01', repo: '~/demo', area: ['lib', 'src'], method: 'method a', commit: 'f'.repeat(40), result: 3, run: 'r' };
  const typed = [() => '~/demo/', (repo) => `${posix(repo)}/`];
  if (process.platform === 'win32') typed.push((repo) => posix(repo).replace(/^(.):/, (_, d) => `/${d.toLowerCase()}`), (repo) => repo.toUpperCase());
  for (const spell of typed) {
    const w = world(t);
    const repo = spell(w.repo), map = path.join(w.home, '.claude/coverage');
    assert.equal((await w.begin({ repo })).code, 0, repo);
    await w.run('snapshot', w.folder, path.join(w.home, 'snap'));
    await w.order(aWave([], { missions: [mission('a', { area: ['src', 'lib'] })] }));
    w.workflow('wf_1', w.back(['a']));
    await w.run('save', w.folder, 'wf_1');
    fs.writeFileSync(path.join(w.folder, 'REPORT.md'), 'done');
    fs.mkdirSync(map);
    // The last line has no line break after it, as an editor may leave it.
    fs.writeFileSync(path.join(map, 'demo.jsonl'), `${JSON.stringify(old)}\n${JSON.stringify(old)}`);
    const r = await w.run('cover', w.folder);
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out, posix(path.join(map, 'INDEX.md')));
    const lines = fs.readFileSync(path.join(map, 'demo.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.deepEqual(lines.map((l) => [l.repo, l.area]), [['~/demo', ['lib', 'src']], ['~/demo', ['lib', 'src']], ['~/demo', ['src', 'lib']]], repo);
    // The later check of the same area by the same method takes the earlier one's place.
    assert.match(fs.readFileSync(path.join(map, 'INDEX.md'), 'utf8'), /^## demo \(~\/demo\)\n\nLast survey 2026-01-02\. 1 checks: 1 current, 0 stale, 0 unknown\.$/m, repo);
  }
});

test('the home folder itself, surveyed, is ~ on the map; one beside it that starts with its name is not', async (t) => {
  const w = world(t);
  gitIn(w.home, 'init', '-q');
  gitIn(w.home, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'first');
  fs.mkdirSync(w.folder, { recursive: true });
  const put = (f, v) => fs.writeFileSync(path.join(w.folder, f), JSON.stringify(v));
  put('orders.json', { repo: posix(w.home), commit: gitIn(w.home, 'rev-parse', 'HEAD'), waves: [aWave(['a'])] });
  put('wave-1.json', { workflow: 'wf_1', result: w.back(['a']) }); put('REPORT.md', ''); put('open', '');
  assert.equal((await w.run('cover', w.folder)).code, 0);
  const map = path.join(w.home, '.claude/coverage');
  assert.deepEqual(fs.readdirSync(map).sort(), ['INDEX.md', '~.jsonl']);
  assert.match(fs.readFileSync(path.join(map, 'INDEX.md'), 'utf8'), /^## ~ \(~\)\n\nLast survey 2026-01-02\. 1 checks: 1 current/m);
  put('orders.json', { repo: `${posix(w.home)}2`, commit: 'c', waves: [aWave(['a'])] }); put('open', '');
  assert.equal((await w.run('cover', w.folder)).code, 0);
  assert.deepEqual(fs.readdirSync(map).map((f) => f.toLowerCase()).sort(), ['index.md', `${path.basename(w.home)}2.jsonl`.toLowerCase(), '~.jsonl']);
});

test('a check turns stale when its area changes and not when another does; a lost commit is unknown', async (t) => {
  const w = world(t);
  const line = (area, method, more = {}) => JSON.stringify({ date: '2026-01-01', repo: '~/demo', area: [area], method, commit: w.git('rev-parse', 'HEAD'), result: 'clean', run: 'r', ...more });
  const dir = path.join(w.home, '.claude/coverage');
  fs.mkdirSync(dir, { recursive: true });
  // Another repository in a folder of the same name keeps its own section, and hides nothing of this one's.
  fs.cpSync(w.repo, path.join(w.home, 'y/demo'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'demo.jsonl'), [line('src', 'read', { result: 7, date: '2025-12-01' }), line('src', 'read'), line('lib', 'read'), line('src', 'run', { commit: 'f'.repeat(40) }), line('', 'both', { area: ['lib', 'src'] }), line('src', 'read', { repo: '~/y/demo' })].join('\n'));
  fs.writeFileSync(path.join(dir, 'other.jsonl'), line('src', 'act at random'));
  w.put('src/a.js', 'two\n'); w.git('commit', '-qam', 'second');
  assert.equal((await w.run('index')).code, 0);
  const md = fs.readFileSync(path.join(dir, 'INDEX.md'), 'utf8');
  assert.match(md, /## demo \(~\/demo\)\n\nLast survey 2026-01-01\. 4 checks: 1 current, 2 stale, 1 unknown\./);
  assert.match(md, /## demo \(~\/y\/demo\)\n\nLast survey 2026-01-01\. 1 checks: 1 current, 0 stale, 0 unknown\./);
  assert.match(md, /- stale: src; read; clean/);
  assert.match(md, /- stale: lib, src; both;/);
  assert.match(md, /- current: lib; read;/);
  assert.match(md, /never here: act at random\./);
});

test('an unknown verb is refused with the list', async (t) => {
  const r = await world(t).run('launch');
  assert.equal(r.code, 2);
  assert.match(r.err, /use one of open, snapshot, wave/);
});
});
