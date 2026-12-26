#!/usr/bin/env node
// survey.mjs: the records a /survey run keeps, so that nothing rests on the main session's memory. A run is a
// folder, ~/.claude/surveys/<repo>/<date>-<topic>/, holding orders.json (what was asked), STATE.md (what
// happened), wave-<n>.json (what came back, in full) and REPORT.md. No dependencies.
//
// Usage: node ~/.claude/scripts/survey.mjs <verb> [args]
//   open <orders.json>            start a run and move the file into it; prints the run's folder
//   snapshot <run> <dir> [--modules]  copy the repo at its commit, without .git or the files orders.hide names
//   wave <run> <wave.json> <script>  add the next wave and move the file into the run; writes its workflow, orders
//                                 inside, over a script this session's Workflow tool saved, and prints the path to launch;
//                                 refused until the last wave is in
//   script <run> <script>         write the last wave ordered over another such script, if the first is gone or refused
//   save <run> <workflow id>      copy a finished workflow's result into the run
//   status <run>                  orders against what was saved, and what to do next; exit 1 while anything is missing
//   leaks <run>                   what each agent saw or opened that it should not have; exit 1 if anything
//   cover <run>                   close a reported run: add its checks to the coverage map
//   index                         rewrite the map's INDEX.md; a check is stale once its area has changed
//   hook                          for a SessionStart hook: speaks only when this session has an open run
// Exit: 0 done; 1 something is missing or was found; 2 refused, nothing changed.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

class SurveyError extends Error {}
const refuse = (m) => { throw new SurveyError(m); };

// ==== files

const home = () => process.env.SURVEY_HOME ?? os.homedir();
const root = () => process.env.CLAUDE_CONFIG_DIR ?? path.join(home(), '.claude');
const today = () => process.env.SURVEY_TODAY ?? new Date().toLocaleDateString('sv');
// A path as an editor or a shell writes it: ~/ or ~\, and Git Bash's /c/ on Windows.
const expand = (p) => (/^~(?=[\\/]|$)/.test(p) ? path.join(home(), p.slice(2)) : process.platform === 'win32' ? p.replace(/^\/([A-Za-z])\//, '$1:/') : p);
const posix = (p) => p.replaceAll('\\', '/');
// A path inside the repository, as git spells it.
const bare = (p) => posix(p).replace(/\/+$/, '');
// The system's own answer, which on Windows also spells out a shortened name (RUNNER~1), as git does.
const realpath = fs.realpathSync.native;
// Where a path leads through any links, as far as it exists.
function real(p) {
  try { return realpath(p); } catch { return path.dirname(p) === p ? p : path.join(real(path.dirname(p)), path.basename(p)); }
}
function readJson(file) {
  let text, value;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return refuse(`cannot read ${file}`); }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // a byte-order mark
  try { value = JSON.parse(text); } catch { return refuse(`${file} is not valid JSON`); }
  return value !== null && typeof value === 'object' ? value : refuse(`${file} holds no JSON object`);
}
const writeJson = (file, value) => fs.writeFileSync(file, `${JSON.stringify(value, null, 1)}\n`);
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const note = (run, text) => fs.appendFileSync(path.join(run, 'STATE.md'), `- ${text}\n`);
const ordersOf = (run) => readJson(path.join(run ?? refuse('name the run folder'), 'orders.json'));
const waveFile = (run, n) => path.join(run, `wave-${n}.json`);
const isOpen = (run) => fs.existsSync(path.join(run, 'open'));
const list = (dir) => { try { return fs.readdirSync(dir); } catch { return []; } };

// ==== what a text names

// One spelling for a path however it was typed: slashes, case and Git Bash's /c/.
const flat = (v) => v.replace(/\\+/g, '/').toLowerCase().replace(/(^|[^a-z0-9.~/])\/([a-z])\//g, '$1$2:/');
const literal = (p) => flat(bare(p)).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Whole names only: "plan.md" is not in "workplan.md", nor "docs/audit" in "docs/audits". A bare word such as
// "docs" counts only before a slash: "docs/", not "the docs" or a branch called "fix/docs".
function names(value, p) {
  const x = literal(p);
  return new RegExp(`(?<![\\w.-])${/[./]/.test(x) ? x : `${x}(?=/)`}(?![\\w-]|\\.\\w)`).test(flat(value));
}
// A phrase is its words: case, punctuation and line breaks do not count, an escaped line break included.
const words = (v) => v.replace(/\\[nrt]/g, ' ').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const says = (value, phrase) => ` ${words(value)} `.includes(` ${words(phrase)} `);

// ==== orders

const text = (v) => typeof v === 'string' && v.trim() !== '';
const texts = (v) => Array.isArray(v) && v.every(text);
// A path inside the repository: relative, no climbing out.
const inside = (p) => text(p) && !path.isAbsolute(p) && !/^[A-Za-z]:|^~/.test(p) && !posix(p).split('/').includes('..');
const FINDING = ['kind', 'title', 'where', 'repro', 'observed', 'expected', 'severity'];
const isFinding = (f) => FINDING.every((k) => text(f?.[k])) && Object.keys(f).length === FINDING.length && ['bug', 'idea'].includes(f.kind) && ['low', 'medium', 'high'].includes(f.severity);

const ORDERS = ['repo', 'topic', 'ref', 'hide', 'watch', 'settled', 'probeType'];
function checkOrders(o) {
  for (const k of Object.keys(o)) if (!ORDERS.includes(k)) refuse(`orders.${k} is none of ${ORDERS.join(', ')}`);
  if (!text(o.repo)) refuse('orders.repo: the repository folder');
  if (!text(o.topic) || !/^[a-z0-9-]+$/.test(o.topic)) refuse('orders.topic: lower-case letters, digits and hyphens');
  if (!Array.isArray(o.hide) || !o.hide.every(inside)) refuse('orders.hide: a list of paths inside the repository (empty if none)');
  if (o.settled !== undefined && !text(o.settled)) refuse('orders.settled: text, or leave it out');
  if (o.watch !== undefined && (!texts(o.watch) || !o.watch.every(words))) refuse('orders.watch: a list of phrases from earlier findings, or leave it out');
  if (o.probeType !== undefined && !text(o.probeType)) refuse('orders.probeType: an agent type, or leave it out');
}

function checkWave(w, { hide, watch = [] }) {
  if (!Array.isArray(w.missions) || !w.missions.length) refuse('wave.missions: at least one');
  const ids = new Set(), pairs = new Set();
  for (const m of w.missions) {
    if (!text(m?.id) || !/^[a-z0-9-]+$/.test(m.id)) refuse('mission.id: lower-case letters, digits and hyphens');
    if (ids.has(m.id)) refuse(`mission ${m.id} is named twice`);
    ids.add(m.id);
    if (!texts(m.area) || !m.area.length || !m.area.every(inside)) refuse(`mission ${m.id}: area is a list of paths inside the repository`);
    m.area = m.area.map(bare); // one spelling, here and on the map
    if (!text(m.method) || !text(m.task)) refuse(`mission ${m.id}: needs a method and a task`);
    const pair = `${[...m.area].sort().join()}|${m.method}`;
    if (pairs.has(pair)) refuse(`mission ${m.id} repeats another's area and method`);
    pairs.add(pair);
    // All three go into the probe's prompt, which must not tell it what is hidden or what was found before.
    for (const v of [m.task, m.method, ...m.area.map((a) => `${a}/`)]) {
      for (const h of hide) if (names(v, h)) refuse(`mission ${m.id} names the hidden ${h}`);
      for (const p of watch) if (says(v, p)) refuse(`mission ${m.id} repeats the watched phrase "${p}"`);
    }
  }
  if (!Number.isInteger(w.skeptics) || w.skeptics < 1) refuse('wave.skeptics: a whole number, one or more');
  if (!Array.isArray(w.plants)) refuse('wave.plants: a list');
  for (const p of w.plants) if (typeof p?.truth !== 'boolean' || !isFinding(p.finding)) refuse(`each plant needs truth (true or false) and a finding with only ${FINDING.join(', ')}; kind is bug or idea, severity low, medium or high`);
  if (w.plants.filter((p) => !p.truth).length < 2 * w.skeptics) refuse('wave.plants: at least two false claims per skeptic');
  if (w.probeType !== undefined && !text(w.probeType)) refuse('wave.probeType: an agent type, or leave it out');
  if (w.spotter !== undefined && typeof w.spotter !== 'boolean') refuse('wave.spotter: true, or leave it out');
}

// The .git folder a checkout and all its worktrees share.
const shared = (dir) => { try { return realpath(path.resolve(dir, git(dir, 'rev-parse', '--git-common-dir'))); } catch { return null; } };

function open(file) {
  const o = readJson(file ?? refuse('open takes the orders file'));
  checkOrders(o);
  const session = process.env.CLAUDE_CODE_SESSION_ID ?? refuse('no CLAUDE_CODE_SESSION_ID, so the run could not be found again after a compaction');
  // One full path, whatever folder a later step runs in. A link in it stays, since an agent would type it too.
  const repo = posix(path.resolve(expand(o.repo)));
  const { topic, ref = 'HEAD' } = o;
  let commit;
  try { commit = git(repo, 'rev-parse', '--verify', `${ref}^{commit}`); } catch { refuse(`${o.repo}: no commit ${ref}`); }
  // git names a commit's files from the top folder, and so must orders.hide.
  if (git(repo, 'rev-parse', '--is-inside-work-tree', '--show-prefix') !== 'true') refuse(`${o.repo} is not the top folder of a checkout: name its top folder, and put the area in the missions`);
  // Its git status, with recent commit subjects, would reach every probe.
  if (shared(process.cwd()) === shared(repo)) refuse(`this folder belongs to ${o.repo}; start the survey from another folder`);
  const run = path.join(root(), 'surveys', path.basename(repo).toLowerCase(), `${today()}-${topic}`);
  if (fs.existsSync(run)) refuse(`${run} exists; choose another topic`);
  fs.mkdirSync(run, { recursive: true });
  writeJson(path.join(run, 'orders.json'), { ...o, repo, ref, commit, session, waves: [] });
  fs.writeFileSync(path.join(run, 'open'), '');
  fs.writeFileSync(path.join(run, 'STATE.md'), `# ${path.basename(repo)}, ${topic}\n\n`);
  note(run, `opened at ${commit.slice(0, 9)}`);
  fs.rmSync(file); // the scratchpad it was written in is one every agent is told to use
  console.log(posix(run));
}

// ==== snapshot

// Copies node_modules. A link in it may lead into the repository, as a workspace package's does, and so to the
// hidden files. A relative one keeps its text; an absolute one is made again, to the same place in the snapshot,
// or left out and named when there is no such place.
function copyModules(modules, repo, dir) {
  const links = [], left = [];
  const to = path.join(dir, 'node_modules');
  fs.cpSync(fs.realpathSync(modules), to, { recursive: true, verbatimSymlinks: true, filter: (from, copy) => {
    if (!fs.lstatSync(from).isSymbolicLink() || !path.isAbsolute(fs.readlinkSync(from))) return true;
    links.push([from, copy]);
    return false;
  } });
  for (const [from, copy] of links) {
    const place = fs.existsSync(from) ? path.relative(realpath(repo), realpath(from)) : '..';
    if (inside(place) && fs.existsSync(path.join(dir, place))) fs.symlinkSync(path.resolve(dir, place), copy, 'junction');
    else left.push(posix(path.relative(to, copy)));
  }
  return left;
}

function snapshot(run, dir, ...flags) {
  const o = ordersOf(run);
  if (!dir) refuse('snapshot takes the run and a folder to create');
  // A wave's agents are found by the snapshot their prompts name.
  if (o.waves.length) refuse(`a wave was ordered from ${o.snapshot}, so this run keeps that snapshot`);
  if (fs.existsSync(dir)) refuse(`${dir} exists`);
  const { repo } = o, hide = o.hide.map(bare);
  // The leak scan flags whatever an agent opens in either place, by the path it is given or where that leads.
  const within = (parent, p) => { const r = path.relative(parent, p); return !r.startsWith('..') && !path.isAbsolute(r); };
  const under = (parent) => within(parent, path.resolve(dir)) || within(real(parent), real(path.resolve(dir)));
  if (under(repo) || under(root())) refuse(`${dir}: choose a folder outside the repository and ${posix(root())}`);
  const modules = flags.includes('--modules') && path.join(repo, 'node_modules');
  if (modules && !fs.existsSync(modules)) refuse(`${repo} has no node_modules to copy`);
  // git writes the commit's files through a throwaway index, so the checkout and its index are not touched.
  const index = path.join(run, 'index.tmp');
  const env = { ...process.env, GIT_INDEX_FILE: path.resolve(index) };
  try {
    execFileSync('git', ['-C', repo, 'read-tree', o.commit], { env, stdio: 'pipe' });
    const files = execFileSync('git', ['-C', repo, 'ls-files', '-z'], { env, encoding: 'utf8', maxBuffer: 1 << 28 }).split('\0');
    for (const h of hide) if (!files.some((f) => f === h || f.startsWith(`${h}/`))) refuse(`orders.hide names ${h}, which is not in ${o.commit.slice(0, 9)}`);
    execFileSync('git', ['-C', repo, 'checkout-index', '--all', `--prefix=${posix(path.resolve(dir))}/`], { env, stdio: 'pipe' });
  } finally { fs.rmSync(index, { force: true }); }
  for (const h of hide) {
    const at = path.join(dir, h);
    try { fs.rmSync(at, { recursive: true, force: true }); } catch { /* refused below */ }
    if (fs.lstatSync(at, { throwIfNoEntry: false })) refuse(`${dir} still holds the hidden ${h}: delete that folder and try again`);
  }
  const out = modules ? copyModules(modules, repo, dir) : [];
  writeJson(path.join(run, 'orders.json'), { ...o, snapshot: posix(path.resolve(dir)) });
  note(run, `snapshot at ${posix(path.resolve(dir))}, ${hide.length} path(s) hidden${out.length ? `; node_modules links left out: ${out.join(', ')}` : ''}`);
  console.log(posix(path.resolve(dir)));
}

// ==== waves

// The skeptics that answered at least one claim.
const heard = ({ claims, plants }) => new Set([...claims, ...plants].filter((c) => !['unchecked', 'none'].includes(c.verdict)).map((c) => c.skeptic));
// For each wave, which agents came back empty, or null while it is not saved.
const look = (run, o) => o.waves.map((_, i) => {
  if (!fs.existsSync(waveFile(run, i + 1))) return null;
  const { missions, reader } = readJson(waveFile(run, i + 1)).result;
  return [...missions.filter((m) => !m.result).map((m) => m.id), ...(reader ? [] : ['the reader'])];
});

// Writes the last wave's workflow, its orders inside, so that nobody has to copy them into the launch. The Workflow
// tool starts a file only if it saved that file itself or the session may read it, so this goes over one it saved.
function launchable(run, o, to = '') {
  const w = o.waves.at(-1), file = path.join(root(), 'skills', 'survey', 'wave.workflow.js');
  let at = '', parts;
  try { at = posix(path.relative(realpath(path.join(root(), 'projects')), realpath(to))); } catch { /* refused below */ }
  if (at.split('/')[1] !== o.session || !/\/workflows\/scripts\/[^/]+\.js$/.test(at)) refuse(`"${to}" is not a script the Workflow tool saved in this run's session, ${o.session}, under ${posix(root())}/projects`);
  try { parts = fs.readFileSync(file, 'utf8').split('} = args'); } catch { refuse(`cannot read ${posix(file)}`); }
  if (parts.length !== 2) refuse(`${posix(file)} does not say "} = args" once`);
  const args = { snapshot: o.snapshot, settled: o.settled ?? '', probeType: w.probeType ?? o.probeType ?? 'survey-probe', missions: w.missions, skeptics: w.skeptics, plants: w.plants, spotter: w.spotter };
  // Claude Code may refuse a script that holds import() or a control character, and a task may quote one.
  const safe = JSON.stringify(args).replace(/[(\x7f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  const script = path.resolve(to); // with the system's own slashes, as the tool spells it
  fs.writeFileSync(script, parts.join(`} = ${safe}`));
  writeJson(path.join(run, 'orders.json'), { ...o, script });
  console.log(script);
}

function script(run, to) {
  const o = ordersOf(run), n = o.waves.length;
  if (!n) refuse('no wave has been ordered');
  if (!isOpen(run)) refuse('this run is closed');
  if (look(run, o).at(-1)) refuse(`wave ${n} is already saved`);
  launchable(run, o, to);
  note(run, `wave ${n} written to ${posix(path.resolve(to))}`);
}

function wave(run, file, to) {
  const o = ordersOf(run);
  if (!o.snapshot) refuse('no snapshot yet');
  if (!isOpen(run)) refuse('this run is closed');
  const unsaved = look(run, o).includes(null);
  const w = readJson(file ?? refuse('wave takes the run, the wave file and the script to write over'));
  checkWave(w, o);
  if (unsaved) refuse(`wave ${o.waves.length} has no saved result; see status`);
  const used = new Set(o.waves.flatMap((x) => x.missions.map((m) => m.id)));
  for (const m of w.missions) {
    if (used.has(m.id)) refuse(`mission ${m.id} was used in an earlier wave`);
    // The map would call a misspelled area checked, and never stale.
    for (const a of m.area) if (!git(o.repo, 'ls-tree', '--name-only', o.commit, '--', a)) refuse(`mission ${m.id}: ${a} is not in the commit`);
  }
  o.waves.push(w);
  launchable(run, o, to);
  note(run, `wave ${o.waves.length} ordered: ${w.missions.map((m) => m.id).join(', ')}`);
  fs.rmSync(file); // it holds the answer key
}

// This run's probes and skeptics, found by their labels and by the snapshot their prompts name. Only the session
// that opened the run can launch its waves; `result` is where Claude Code saves the workflow's result.
function agents(o) {
  const projects = path.join(root(), 'projects');
  return list(projects).map((p) => path.join(projects, p, o.session)).flatMap((session) => {
    const base = path.join(session, 'subagents', 'workflows');
    return list(base).flatMap((id) => list(path.join(base, id)).filter((f) => f.endsWith('.meta.json')).flatMap((f) => {
      const label = readJson(path.join(base, id, f)).description ?? '';
      const log = path.join(base, id, f.replace(/\.meta\.json$/, '.jsonl'));
      if (!/^(probe|skeptic):/.test(label) || !fs.existsSync(log)) return [];
      const transcript = fs.readFileSync(log, 'utf8');
      return names(transcript, o.snapshot) ? [{ id, label, transcript, result: path.join(session, 'workflows', `${id}.json`) }] : [];
    }));
  });
}

function findWorkflow(id) {
  if (!/^wf_[a-z0-9-]+$/.test(id ?? '')) refuse('save takes the run and a workflow id (wf_...)');
  const projects = path.join(root(), 'projects');
  const files = list(projects).flatMap((p) => list(path.join(projects, p)).map((s) => path.join(projects, p, s, 'workflows', `${id}.json`)));
  return files.find((f) => fs.existsSync(f)) ?? refuse(`no saved workflow ${id} under ${posix(projects)}`);
}

function save(run, id) {
  const o = ordersOf(run);
  const n = o.waves.length || refuse('no wave has been ordered');
  if (fs.existsSync(waveFile(run, n))) refuse(`wave ${n} is already saved`);
  const w = readJson(findWorkflow(id));
  if (w.status !== 'completed') refuse(`${id} is ${w.status}, not completed`);
  const ids = (missions) => JSON.stringify(missions?.map((m) => m.id));
  if (ids(w.result?.missions) !== ids(o.waves[n - 1].missions)) refuse(`${id} is not wave ${n}: its missions are not the ones ordered`);
  writeJson(waveFile(run, n), { workflow: id, agents: w.agentCount, tokens: w.totalTokens, ms: w.durationMs, result: w.result });
  // Claude Code counts every agent of a resumed workflow, but only the last launch's tokens.
  const cached = (w.workflowProgress ?? []).filter((a) => a.cached).length;
  note(run, `wave ${n} saved from ${id}: ${w.agentCount} agents, ${w.totalTokens} tokens${cached ? `, without the ${cached} that ran in an earlier launch` : ''}`);
  return status(run);
}

// A launched wave leaves its mark in Claude Code's files, not in ours: without this, a compaction in the middle
// of one would make it look unlaunched.
function next(run, o, seen) {
  const n = o.waves.length;
  if (!o.snapshot) return `snapshot ${run} <new folder>`;
  if (!n) return `order wave 1: wave ${run} <wave.json> <script>`;
  if (!seen.at(-1)) {
    const mine = new Set(o.waves.at(-1).missions.map((m) => `probe:${m.id}`));
    // A resume runs the first failed call and everything after it again: worth it for a missing reader, not for more.
    const state = (file) => {
      if (!fs.existsSync(file)) return 'no result yet';
      const { status, result } = readJson(file);
      const alone = status === 'completed' && result?.reader === null && result.missions.every((m) => m.result) && [...result.claims, ...result.plants].every((c) => heard(result).has(c.skeptic)) && result.spotter?.ranking.length !== 0;
      return alone ? 'completed, but its reader is missing: resume it once before you save it' : status;
    };
    const found = new Map(agents(o).filter((a) => mine.has(a.label)).map((a) => [a.id, state(a.result)]));
    if (!found.size) return `wave ${n} has not been launched; start ${o.script}`;
    const act = [...found.values()].includes('completed') ? 'save it' : `save it once it ends or, if it stopped, resume it by that id with ${o.script}`;
    return `wave ${n} was launched as ${[...found].map(([id, s]) => `${id} (${s})`).join(', ')}: ${act}; do not launch it again`;
  }
  if (!isOpen(run)) return 'nothing, the run is closed';
  if (fs.existsSync(path.join(run, 'REPORT.md'))) return `cover ${run}`;
  return `leaks ${run}, then another wave, or REPORT.md`;
}

function status(run) {
  const o = ordersOf(run);
  const seen = look(run, o);
  seen.forEach((gaps, i) => console.log(`wave ${i + 1}: ${o.waves[i].missions.length} missions, ${gaps ? 'saved' : 'NOT saved'}${gaps?.length ? `; gaps (came back empty): ${gaps.join(', ')}` : ''}`));
  console.log(`next: ${next(run, o, seen)}`);
  return seen.includes(null) ? 1 : 0;
}

// ==== leaks

// Material that names files and skills by the dozen, or the session's own folders: a hidden name in it says nothing.
const LISTS = /listing|deferred_tools|mcp_instructions|prompt_snapshot|environment/;
// An agent's own report. What it says there it did not open there.
const REPORTS = ['StructuredOutput', 'SubagentHandback'];
const leaves = (v) => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(leaves) : []);
// ~, $HOME and %USERPROFILE% where a shell or a program would expand them: not in quotes or after a backslash,
// which is how a search for the words "~/.claude" is written.
const expandHome = (v) => v.replace(/(?<![\\'])(?:\$(?:\{home\}|home\b|env:userprofile\b)|%userprofile%)|(?<=^|[\s=:,;|&<>(]|\(["'])~(?=[\\/])/gi, () => home());

// Claude Code's own notice that it saved this agent's long or background output, which tells the agent to read it.
// Nothing looser: another agent's output, named by a listing or a trace, is not this one's. The length is bounded
// so that a very long line stays quick to read.
const SAVED = /(?:output is being written to|full output saved to|earlier output omitted; full output): ((?:[a-z]:)?\/[^\n"]{0,1000}?\/(?:tool-results|tasks)\/[\w-]+(?:\.[\w-]+)*)/g;

// What one transcript shows: hidden files or watched phrases it was given or fetched; and the original checkout,
// under any of the names in `repo`, the config folder or the session's saved outputs, a finished wave's among them,
// in anything it opened. A phrase the agent wrote before anything gave it that phrase is its own discovery. Each
// line quotes the call, since only a reader can tell a search for a path from a visit.
export function leaksIn(transcript, { hide, watch = [], repo, snapshot, session }) {
  const found = new Map(), wrote = new Set(), own = new Set();
  const add = (what, how, quote = '') => { const k = `${what}: ${how}`; if (!found.has(k)) found.set(k, `${k}${quote && `: ${quote.trim().replace(/\s+/g, ' ').slice(0, 160)}`}`); };
  const off = [repo, root(), real(root()), `${session}/tasks`].flat().map((p) => flat(posix(p)));
  const given = (how, value) => { for (const w of watch) if (!wrote.has(w) && says(value, w)) add(w, how); };
  for (const line of transcript.split('\n')) {
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (e.type === 'attachment') {
      const { type } = e.attachment ?? {}, value = leaves(e.attachment).join('\n');
      given(`given in ${type}`, value);
      if (!LISTS.test(type)) for (const h of hide) if (names(value, h)) add(h, `given in ${type}`);
    }
    const body = e.message?.content;
    for (const b of typeof body === 'string' ? [{ type: 'text', text: body }] : body ?? []) {
      if (e.type === 'assistant') {
        for (const w of watch) if (says(leaves(b).join('\n'), w)) wrote.add(w);
        if (b.type !== 'tool_use' || REPORTS.includes(b.name)) continue;
        // A Grep's pattern is text to look for; a Glob's is a path.
        const { command, pattern, ...rest } = b.input ?? {};
        let said = flat(expandHome(leaves(command ?? [rest, b.name === 'Grep' ? '' : pattern]).join('\n')));
        for (const f of own) said = said.replaceAll(f, '');
        // Inside the snapshot a hidden name leads nowhere: the file is not there.
        for (const p of names(said, snapshot) ? off : [...off, ...hide]) if (names(`${said}/`, p)) add(p, `${b.name} call`, leaves(b.input).join(' '));
      } else if (e.type === 'user' && b.type === 'text') {
        // The harness relays the owner's last typed message to every agent as a plain message.
        given('a message it was sent', b.text);
        for (const h of hide) if (names(b.text, h)) add(h, 'a message it was sent');
      } else if (b.type === 'tool_result') {
        const value = leaves(b.content).join('\n');
        given('in a tool result', value);
        // A path that starts a line is a search's or a listing's; elsewhere it is some file's mention of it.
        for (const p of [...hide, ...off]) {
          const at = new RegExp(`^[ \\t]*(?:(?:[a-z]:)?[\\w.@~+/-]*/)?${literal(p)}(?:/[^\\n:]*)?(?::|[ \\t]*$)`, 'm').exec(flat(value))?.[0];
          if (at && /[./]/.test(at)) add(p, 'listed in a tool result', at);
        }
        for (const m of flat(value).matchAll(SAVED)) own.add(m[1]);
      }
    }
  }
  return [...found.values()];
}

function leaks(run) {
  const o = ordersOf(run);
  const saved = o.waves.flatMap((_, i) => (fs.existsSync(waveFile(run, i + 1)) ? [readJson(waveFile(run, i + 1))] : []));
  if (!saved.length) refuse('no saved wave to check');
  // Every transcript counts: a retry leaves a second one, and a resumed workflow may start a new folder.
  const all = agents(o);
  let bad = 0;
  for (const a of all) {
    // A skeptic is handed claims and settled decisions, so for it only the watched places count.
    const found = leaksIn(a.transcript, { ...o, repo: [o.repo, real(o.repo)], ...(a.label.startsWith('probe:') ? {} : { hide: [], watch: [] }) });
    if (found.length) { bad++; console.log(`${a.label} (${a.id}): saw or opened what it should not have`); for (const x of found) console.log(`  ${x}`); }
  }
  const missed = (label) => { bad++; console.log(`${label}: no transcript, so NOT checked`); };
  saved.forEach(({ workflow, result }, i) => {
    // One that came back empty may never have started; status names it as a gap.
    const probes = result.missions.filter((m) => m.result).map((m) => `probe:${m.id}`);
    for (const p of probes) if (!all.some((a) => a.label === p)) missed(p);
    // Each wave has a skeptic 1, so one counts only in a folder that is this wave's.
    const folders = [workflow, ...all.filter((a) => probes.includes(a.label)).map((a) => a.id)];
    for (const n of heard(result)) if (!all.some((a) => a.label === `skeptic:${n}` && folders.includes(a.id))) missed(`skeptic:${n} of wave ${i + 1}`);
  });
  console.log(`${all.length} transcript(s) read`);
  note(run, `leaks: ${bad} agent(s) flagged or unchecked, ${all.length} read`);
  return bad ? 1 : 0;
}

// ==== coverage

const mapDir = () => path.join(root(), 'coverage');
// A repository's one name on the map: the home folder is ~, which keeps the login name out, and on Windows, where
// it means nothing, case is dropped.
function tilde(p) {
  const [at, base] = [p, path.resolve(home())].map((x) => (process.platform === 'win32' ? posix(x).toLowerCase() : x));
  return at === base || at.startsWith(`${base}/`) ? `~${at.slice(base.length)}` : at;
}

function cover(run) {
  const o = ordersOf(run);
  if (!isOpen(run)) refuse('this run is already closed');
  if (!o.waves.length || look(run, o).includes(null)) refuse('a wave is missing; see status');
  if (!fs.existsSync(path.join(run, 'REPORT.md'))) refuse('write REPORT.md first');
  const repo = tilde(o.repo);
  const lines = o.waves.flatMap((w, i) => {
    const got = new Map(readJson(waveFile(run, i + 1)).result.missions.map((m) => [m.id, m.result]));
    // A probe that came back empty checked nothing that anybody knows of.
    return w.missions.filter((m) => got.get(m.id)).map((m) => {
      const r = got.get(m.id);
      return { date: today(), repo, area: m.area, method: m.method, commit: o.commit, result: r.unfinished ? 'unfinished' : r.findings.length || 'clean', run: path.basename(run) };
    });
  });
  maps(); // refuses a damaged map before anything is added
  fs.mkdirSync(mapDir(), { recursive: true });
  const map = path.join(mapDir(), `${path.basename(repo)}.jsonl`);
  // An editor may have left the last line without its line break.
  const start = fs.existsSync(map) && !fs.readFileSync(map, 'utf8').endsWith('\n') ? '\n' : '';
  fs.appendFileSync(map, start + lines.map((l) => `${JSON.stringify(l)}\n`).join(''));
  fs.rmSync(path.join(run, 'open'));
  note(run, `closed: ${lines.length} checks added to the map`);
  return index();
}

// Every map, one entry per repository: two in folders of the same name share a file.
function maps() {
  const dir = mapDir();
  return list(dir).filter((f) => f.endsWith('.jsonl')).sort().flatMap((f) => {
    const lines = fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter((l) => l.trim()).map((l) => {
      let check;
      try { check = JSON.parse(l); } catch { /* refused below */ }
      return texts(check?.area) && text(check.method) && text(check.commit) && text(check.repo) ? check : refuse(`${f} holds a line that is not a check`);
    });
    return [...new Set(lines.map((l) => l.repo))].map((repo) => [`${f.slice(0, -6)} (${repo})`, lines.filter((l) => l.repo === repo)]);
  });
}

function index() {
  const dir = mapDir(), all = maps();
  const every = new Set(all.flatMap(([, ls]) => ls.map((l) => l.method)));
  const out = ['# Coverage map', '', 'Generated by `survey.mjs index`; edits are lost. "Checked" means checked this way', 'at this commit, never that the area is safe. Staleness is against each checkout\'s HEAD.', ''];
  for (const [name, ls] of all) {
    const last = new Map(ls.map((l) => [`${[...l.area].sort().join()}|${l.method}`, l]));
    const state = (l) => {
      try { return git(expand(l.repo), 'diff', '--name-only', l.commit, 'HEAD', '--', ...l.area) ? 'stale' : 'current'; } catch { return 'unknown'; }
    };
    const rows = [...last.values()].map((l) => [state(l), l]);
    const n = (k) => rows.filter(([s]) => s === k).length;
    out.push(`## ${name}`, '', `Last survey ${ls.at(-1).date}. ${rows.length} checks: ${n('current')} current, ${n('stale')} stale, ${n('unknown')} unknown.`, '');
    for (const [s, l] of rows) out.push(`- ${s}: ${l.area.join(', ')}; ${l.method}; ${l.result} at ${l.commit.slice(0, 9)}`);
    const never = [...every].filter((m) => !ls.some((l) => l.method === m));
    out.push('', `Used elsewhere, never here: ${never.join('; ') || 'nothing'}.`, '');
  }
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'INDEX.md'), out.join('\n'));
  console.log(posix(path.join(dir, 'INDEX.md')));
}

// ==== after a compaction

function openRuns() {
  const base = path.join(root(), 'surveys');
  return list(base).flatMap((r) => list(path.join(base, r)).map((d) => path.join(base, r, d))).filter(isOpen);
}
const ownerOf = (run) => { try { return ordersOf(run).session; } catch { return null; } };
// A hook that fails must not block a session, so every fault here is silence.
function hook() {
  try {
    const { session_id: id } = JSON.parse(fs.readFileSync(0, 'utf8'));
    for (const run of openRuns()) {
      if (ownerOf(run) === id) console.log(`This session is running a /survey. Before anything else read ${posix(run)}/orders.json and ${posix(run)}/STATE.md, then run node ~/.claude/scripts/survey.mjs status "${posix(run)}". Trust those files over what you remember.`);
    }
  } catch { /* silence */ }
}

// ==== main

const VERBS = { open, snapshot, wave, script, save, status, leaks, cover, index, hook };
function main([verb, ...args]) {
  try {
    if (!Object.hasOwn(VERBS, verb)) refuse(`use one of ${Object.keys(VERBS).join(', ')}`);
    return VERBS[verb](...args) ?? 0;
  } catch (e) {
    if (!(e instanceof SurveyError)) throw e;
    console.error(`survey: ${e.message}`);
    return 2;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) process.exitCode = main(process.argv.slice(2));
