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
  // Clean is a leak check that ran and found nothing; a run whose check never ran (leak_flags null) is not in the
  // means either, and is counted as unchecked.
  const inTerm = rows.filter((r, i) => r.date >= since && !(r.kind === 'fixture' && r.run && last.get(`${r.fixture}\n${r.run}`) !== i));
  const lines = ['| What | Rows | Recall (mean) | False alarms (mean) | New faults | Unadjudicated | Leak-flagged | Tokens (median) |', '|---|---|---|---|---|---|---|---|'];
  const arm = (r) => `${r.fixture}\n${[...(r.without ?? [])].sort().join(', ')}`;
  const arms = [...new Set(inTerm.filter((r) => r.kind === 'fixture').map(arm))].sort();
  for (const a of arms) {
    const all = inTerm.filter((r) => r.kind === 'fixture' && arm(r) === a);
    const clean = all.filter((r) => r.leak_flags === 0);
    const unchecked = all.filter((r) => typeof r.leak_flags !== 'number').length;
    const [id, without] = a.split('\n');
    lines.push(`| ${all[0].step} ${id}${without ? ` without ${without}` : ''} | ${all.length} | ${fmt(mean(clean.map((r) => r.hits.length / r.key_size)))} | ${fmt(mean(clean.map((r) => r.false_alarms)))} | ${clean.reduce((a, r) => a + r.new_faults.length, 0)} | ${clean.reduce((a, r) => a + r.unadjudicated, 0)} | ${all.length - clean.length - unchecked}${unchecked ? `, ${unchecked} unchecked` : ''} | ${fmt(median(all.filter((r) => typeof r.tokens === 'number').map((r) => r.tokens)), 0)} |`);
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
// A header's parts: split at commas, semicolons and sentence ends (".", "!" or "?" before a space or the end) outside
// parentheses.
function headerParts(text) {
  const parts = [''];
  let depth = 0;
  [...text].forEach((ch, i) => {
    if (ch === '(') depth++;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (depth === 0 && (ch === ',' || ch === ';' || (/[.!?]/.test(ch) && /\s/.test(text[i + 1] ?? ' ')))) parts.push('');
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
// the branches the sentence named last. State is read one item a line where a line starts with a list marker or a
// branch's name, or follows a blank line (any other line wraps the one before), and each item splits into sentences
// at ".", ";", "!" or "?" before a space. A branch named after "onto", "into", "from", "against" or "of" is where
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
  let repoLines = 0;
  const lines = block.split(/\r?\n/);
  lines.forEach((line, i) => {
    const m = /^\s*Repo:\s*(.*)$/.exec(line);
    if (!m) return;
    repoLines++;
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
  if (!repoLines) out.push('header: no Repo: line');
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
      repo, branch, re: new RegExp(`(^|[\\s\`(])(?<!\\b(?:onto|into|from|against|of)[\\s\`(]+)${esc(branch)}([\\s\`).!?]|$)`),
    })));
    const known = all.filter((k) => !named.length || named.includes(k.repo) || !all.some((o) => o.branch === k.branch && named.includes(o.repo)));
    const items = [];
    let fresh = true;
    for (const raw of state[1].split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) { fresh = true; continue; }
      const marker = /^(?:[-*+]|\d+[.)])\s+/.exec(line);
      const first = /^[`(]*([^\s`(),.;:!?]+)/.exec(line)?.[1];
      if (fresh || marker || known.some((k) => k.branch === first)) items.push(line);
      else items[items.length - 1] += ` ${line}`;
      fresh = false;
    }
    for (const sentence of items.flatMap((x) => x.replace(/\s+/g, ' ').split(/(?<=[.;!?])\s+/))) {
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

// ---- perturb

// A mined showcase branch: the rows of its report's section 5 table against the pull requests whose body names
// the branch (gh's JSON: number, state, body). A body names the branch where no branch-name character follows it
// (a full stop only when one follows that: no branch name ends in one), so showcase/s2 is not showcase/s.
export function perturbRow(report, prs, branch) {
  const sec = /^## 5\.[^\n]*\n([\s\S]*?)(?=^## |$(?![\s\S]))/m.exec(report)?.[1] ?? '';
  const rows = sec.split('\n').filter((l) => /^\|/.test(l) && !/^\|\s*-/.test(l)).slice(1);
  const names = new RegExp(`${branch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_/-]|\\.[A-Za-z0-9_/-])`);
  const mine = prs.filter((p) => names.test(p.body ?? ''));
  const merged = mine.filter((p) => p.state === 'MERGED').length;
  const closed = mine.filter((p) => p.state === 'CLOSED').length;
  return { branch, pieces: rows.length, merged, closed, open: mine.length - merged - closed, unmined: Math.max(0, rows.length - mine.length) };
}

// ---- command line

const USAGE = `usage:
  grade.mjs score <fixture.json> <report> [--verdicts <file>] [--checkout <dir>] [--oracle <file>]
                  [--model <m>] [--tokens <n>] [--without <file#ID>]... [--leak-flags <n>] [--run <name>]
  grade.mjs runs <fixture id> [--count <n>]
  grade.mjs leaks <transcript> <fixture.json> [--later <file of shas>] [--examples-root <dir>]
  grade.mjs probes <fixture.json> --clone <repo dir> --oracle <file>
  grade.mjs handoff <block file> <ground-truth output file> [--coldstart --questions <n>]
  grade.mjs mint <fixture.json draft> --clone <repo dir> [--out <dir>]
  grade.mjs mint --from-history <repo dir> [--base <branch>] [--days <n>] [--name <repo>] [--out <dir>]
  grade.mjs approve <fixture.json>
  grade.mjs cite [--since <date>] [--projects <dir>] [--skills <dir>]
  grade.mjs reasks [--since <date>] [<ledger file>]
  grade.mjs perturb <showcase branch> [--repo <dir>] [--prs <gh JSON file>]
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

// A whole number given to an option, no less than min; undefined when the option was not given. Number() alone would
// store "abc" as NaN, which JSON writes as null: a value nobody gave.
function wholeOpt(opt, name, min = 0) {
  if (opt[name] === undefined) return undefined;
  if (!/^\d+$/.test(opt[name]) || Number(opt[name]) < min) throw new GradeError(`--${name} takes a whole number, ${min} or more, not ${opt[name]}`);
  return Number(opt[name]);
}
// A real ISO date given to --since; dates compare as text, so any other form would silently leave rows out.
function sinceOpt(opt) {
  const v = opt.since;
  if (v === undefined) return undefined;
  const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : new Date(NaN);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw new GradeError(`--since takes an ISO date, not ${v}`);
  return v;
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
    if (fixture.review === 'pending') throw new GradeError(`refused: ${fixture.id} is held until a person approves it (grade.mjs approve)`);
    const report = read(pos[1]);
    if (!report.trim()) throw new GradeError(`refused: ${pos[1]} is empty, which is a run that did not report, not one that found nothing`);
    const run = opt.run ?? null;
    const given = { tokens: wholeOpt(opt, 'tokens'), leaks: wholeOpt(opt, 'leak-flags') };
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
      kind: 'fixture', step: fixture.step, fixture: fixture.id, head: fixture.head, run, model: opt.model ?? last?.model ?? null,
      tokens: given.tokens ?? last?.tokens ?? null, held_out: fixture.held_out, without,
      // Not given: what the run's last row says, else null, "not checked". A rescore must not turn a leaked run clean.
      leak_flags: given.leaks ?? last?.leak_flags ?? null, ...result,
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
    for (const name of runNames(pos[0], wholeOpt(opt, 'count', 1) ?? 1)) console.log(name);
    return 0;
  },
  leaks(argv) {
    const { pos, opt } = parseArgs(argv, { later: 1, 'examples-root': 1 });
    if (pos.length !== 2) throw new GradeError(USAGE);
    // A leak check that lacks one of its inputs refuses: "leaks: 0" must mean it looked.
    const transcript = read(pos[0]);
    if (!transcript.trim()) throw new GradeError(`refused: ${pos[0]} is empty, so there is no transcript to check`);
    const fixture = readFixture(pos[1]);
    if (opt.later === undefined) throw new GradeError('refused: no --later, so later commits would go unchecked');
    const later = read(opt.later).split(/\s+/).filter(Boolean);
    const held = fixture.held_out.map((h) => h.split('#'));
    if (held.length && opt['examples-root'] === undefined) throw new GradeError(`refused: ${fixture.id} holds out examples and no --examples-root was given`);
    for (const [file, id] of held) {
      const text = read(path.join(opt['examples-root'], file));
      if (!exampleIds(text).includes(id)) console.log(`note: ${file} has no example ${id} now (retired), so no run can have read it there`);
    }
    const found = leaks(transcript, fixture, { later, examplesRoot: opt['examples-root'] ?? null });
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
    const truth = read(pos[1]);
    // ground-truth.sh ends with its own verdict; without that line the output was cut short.
    const ending = /^GROUND TRUTH: (complete|INCOMPLETE)\b/m.exec(truth)?.[1];
    if (!ending) throw new GradeError(`refused: ${pos[1]} has no "GROUND TRUTH: complete" or "INCOMPLETE" line, so it is not a whole run of ground-truth.sh`);
    const questions = wholeOpt(opt, 'questions') ?? 0;
    const found = checkHandoff(read(pos[0]), truth);
    for (const f of found) console.log(`contradiction: ${f}`);
    console.log(`contradictions: ${found.length}`);
    // A failed probe backs nothing: what it covers is not checked, whatever the count above.
    if (ending === 'INCOMPLETE') for (const l of truth.match(/^.*UNKNOWN: .*$/gm) ?? []) console.log(`not checked: ${l.trim()}`);
    appendRow(opt.coldstart ? { kind: 'coldstart', contradictions: found.length, questions, found }
      : { kind: 'handoff', contradictions: found.length, found });
    return found.length || ending === 'INCOMPLETE' ? 1 : 0;
  },
  mint(argv) {
    const { pos, opt } = parseArgs(argv, { clone: 1, out: 1, 'from-history': 1, base: 1, days: 1, name: 1 });
    const out = opt.out ?? localDir();
    if (opt['from-history']) {
      const repo = opt['from-history'];
      const minted = fromHistory(repo, { base: opt.base ?? 'main', days: wholeOpt(opt, 'days') ?? 30, repoName: opt.name ?? repo })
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
  cite(argv) {
    const { opt } = parseArgs(argv, { since: 1, projects: 1, skills: 1 });
    const projects = opt.projects ?? path.join(home(), 'projects');
    const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
      const p = path.join(d, e.name);
      return e.isDirectory() ? walk(p) : e.name.endsWith('.jsonl') ? [p] : [];
    }) : []);
    // One transcript in memory at a time: the projects folder can hold gigabytes.
    const texts = (function* () { for (const f of walk(projects)) yield read(f); })();
    if (!fs.existsSync(projects)) throw new GradeError(`refused: no folder ${projects}, so no transcript was read`);
    const r = citations(texts, opt.skills ?? path.join(home(), 'skills'), sinceOpt(opt));
    for (const [k, n] of Object.entries(r.counts).sort()) console.log(`cited ${n}: ${k}`);
    for (const k of r.uncited) console.log(`uncited: ${k}`);
    console.log(`ambiguous: ${r.ambiguous}`);
    appendRow({ kind: 'cite', since: opt.since ?? null, ...r });
    return 0;
  },
  reasks(argv) {
    const { pos, opt } = parseArgs(argv, { since: 1 });
    const found = reasks(read(pos[0] ?? path.join(home(), 'LEDGER.md')), sinceOpt(opt));
    for (const f of found) console.log(`re-asked: ${f.entry} repeats ${f.repeats}`);
    console.log(`re-asks: ${found.length}`);
    appendRow({ kind: 'reasks', since: opt.since ?? null, count: found.length, found });
    return 0;
  },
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
  table(argv) {
    const { opt } = parseArgs(argv, { since: 1 });
    console.log(table(readRows(), sinceOpt(opt)));
    return 0;
  },
};

export async function main(argv) {
  const [cmd, ...rest] = argv;
  try {
    if (!Object.hasOwn(commands, cmd ?? '')) throw new GradeError(USAGE);
    return await commands[cmd](rest);
  } catch (e) {
    if (e instanceof GradeError) { console.error(`grade: ${e.message}`); return 2; }
    throw e;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
