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

// ---- command line

const USAGE = `usage:
  grade.mjs score <fixture.json> <report> [--verdicts <file>] [--checkout <dir>] [--oracle <file>]
                  [--model <m>] [--tokens <n>] [--without <file#ID>]... [--leak-flags <n>] [--run <name>]
  grade.mjs runs <fixture id> [--count <n>]
  grade.mjs leaks <transcript> <fixture.json> [--later <file of shas>] [--examples-root <dir>]
  grade.mjs probes <fixture.json> --clone <repo dir> --oracle <file>
  grade.mjs handoff <block file> <ground-truth output file> [--coldstart --questions <n>]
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
    const { pos, opt } = parseArgs(argv, { verdicts: 1, checkout: 1, oracle: 1, model: 1, tokens: 1, without: 'list', 'leak-flags': 1, run: 1 });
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
    if (opt.oracle && !fs.existsSync(opt.oracle)) throw new GradeError(`cannot read ${opt.oracle}`);
    const probed = fixture.key.some((e) => e.probe?.kind === 'guard');
    if (probed && opt.checkout && opt.oracle) {
      const first = score(fixture, report, verdicts, run);
      const open = first.severe_unmatched.filter((t) => !verdicts.some((v) => v.text === t));
      verdicts = [...verdicts, ...(await probeGuard(open, guardAt(opt.checkout, fixture.head), opt.oracle)).map((v) => ({ ...v, by: 'guard' }))];
    }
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
  async probes(argv) {
    const { pos, opt } = parseArgs(argv, { clone: 1, oracle: 1 });
    if (pos.length !== 1 || !opt.clone || !opt.oracle) throw new GradeError(USAGE);
    const found = await checkGuardProbes(readFixture(pos[0]), opt.clone, opt.oracle);
    for (const f of found) console.log(`probe: ${f}`);
    console.log(`probes failing: ${found.length}`);
    return found.length ? 1 : 0;
  },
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
