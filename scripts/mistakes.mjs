#!/usr/bin/env node
// mistakes.mjs: what this session got wrong, for /reflect. `log` appends one JSON line per corrected mistake
// to ~/.claude/mistakes/<session id>.jsonl (one file per session, never tracked). `show` prints those lines,
// then signs of unlogged rework found in the session's transcript, which survives compaction.
// The signs are leads to check, not findings, and a zero is not proof: the harness can leave messages Claude wrote
// between tool calls out of the transcript (seen 2026-12-21: two admissions made mid-turn were in no line of it).
// The log is the record; write to it when the mistake is corrected. No dependencies.
//
// Usage: node ~/.claude/scripts/mistakes.mjs log "<assumed>" "<actual>" "<how it was found>"
//        node ~/.claude/scripts/mistakes.mjs show [session id]
// Exit: 0 done; 2 refused, or the transcript could not be read (never reported as "nothing found").

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const CAP = 15; // leads printed per section; the count is always printed in full
const ID = /^[A-Za-z0-9-]+$/;
const one = (s, n = 220) => { const t = String(s).replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n)}...` : t; };

// Claude saying it was wrong. Narrow on purpose: a bare "actually" or "wrong" matches ordinary prose.
// "correction:" sits outside the final \b, which would need a word character right after the colon.
const ADMITS = /\b(?:(?:I was wrong|that was wrong|I (?:mis(?!s\b)\w+|overstated|missed|had (?:it|that|the \w+) (?:backwards|wrong))|my (?:mistake|error)|was my mistake|I should have|turned out to be wrong|I (?:\w+ )?made (?:an?|one|two|another) (?:\w+ )?(?:mistake|error)s?|correction to (?:what I|my))\b|correction:)/i;
const EDITS = { Edit: 'file_path', Write: 'file_path', MultiEdit: 'file_path', NotebookEdit: 'notebook_path' };
// One file, however the path was spelled: slashes always, case where the file system ignores it.
const fold = process.platform === 'win32' || process.platform === 'darwin' ? (p) => p.replaceAll('\\', '/').toLowerCase() : (p) => p.replaceAll('\\', '/');

const words = (s) => new Set(s.match(/[\w./-]+/g) ?? []);
function alike(a, b) {
  const x = words(a), y = words(b);
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both || 1);
}

export function scan(text) {
  const out = { compactions: 0, unreadable: 0, stopped: [], failed: [], reruns: [], reedits: [], admitted: [], said: [] };
  const calls = new Map(), edits = new Map(), asked = new Set();
  const recent = [];
  text.split('\n').forEach((raw, i) => {
    if (!raw.trim()) return;
    const line = i + 1;
    let d;
    try { d = JSON.parse(raw); } catch { out.unreadable++; return; }
    if (d.type === 'system' && d.subtype === 'compact_boundary') out.compactions++;
    if (d.isSidechain || !d.message) return;
    const body = d.message.content;
    const blocks = typeof body === 'string' ? [{ type: 'text', text: body }] : body ?? [];
    for (const b of blocks) {
      if (d.type === 'assistant' && b.type === 'text') {
        const hit = b.text.split(/(?<=[.!?])\s+|\n/).find((s) => ADMITS.test(s));
        if (hit) out.admitted.push({ line, text: one(hit) });
      } else if (d.type === 'assistant' && b.type === 'tool_use') {
        const { name, input = {} } = b;
        const gist = one(input.command ?? input.file_path ?? input.notebook_path ?? JSON.stringify(input), 160);
        calls.set(b.id, `${name}: ${gist}`);
        if (name === 'TaskStop') out.stopped.push({ line, text: gist });
        if (name === 'AskUserQuestion') asked.add(b.id);
        if (EDITS[name] && input[EDITS[name]]) {
          const key = fold(String(input[EDITS[name]]));
          const seen = edits.get(key) ?? { file: input[EDITS[name]], lines: [] };
          seen.lines.push(line);
          edits.set(key, seen);
        }
        if (name === 'Bash' || name === 'PowerShell') {
          const cmd = input.command ?? '';
          const before = recent.find((p) => p.cmd !== cmd && cmd.length > 40 && alike(p.cmd, cmd) >= 0.7);
          if (before) out.reruns.push({ line, text: `like line ${before.line}: ${gist}` });
          recent.push({ line, cmd });
          if (recent.length > 5) recent.shift();
        }
      } else if (d.type === 'user' && b.type === 'tool_result' && b.is_error) {
        const said = Array.isArray(b.content) ? b.content.map((c) => c.text ?? '').join(' ') : b.content;
        out.failed.push({ line, text: `${calls.get(b.tool_use_id) ?? 'unknown call'} -> ${one(said, 160)}` });
      } else if (d.type === 'user' && b.type === 'tool_result' && asked.has(b.tool_use_id)) {
        // A question card's answers come back as a tool result: the user's words all the same, often a ruling. The
        // answer goes first, since the question is long and the line is cut; an
        // answer goes with no question when the harness kept only its text.
        const answers = Object.entries(d.toolUseResult?.answers ?? {});
        for (const [q, a] of answers) out.said.push({ line, text: one(`answered "${one(typeof a === 'string' ? a : JSON.stringify(a), 200)}" to: ${q}`, 300) });
        if (!answers.length) out.said.push({ line, text: one(`answered: ${typeof b.content === 'string' ? b.content : JSON.stringify(b.content)}`, 300) });
      } else if (d.type === 'user' && b.type === 'text' && d.origin?.kind === 'human' && !/^\s*<system-reminder>/.test(b.text)) {
        // A reminder the harness puts in front of a typed message is not something the user said.
        out.said.push({ line, text: one(b.text, 300) });
      }
    }
  });
  for (const { file, lines } of edits.values()) if (lines.length >= 3) out.reedits.push({ line: lines[0], text: `${file}, ${lines.length} times` });
  return out;
}

export function findTranscript(root, id) {
  const projects = path.join(root, 'projects');
  if (!fs.existsSync(projects)) return null;
  for (const p of fs.readdirSync(projects)) {
    const f = path.join(projects, p, `${id}.jsonl`);
    if (fs.existsSync(f)) return f;
  }
  return null;
}

function section(title, items) {
  console.log(`\n${title}: ${items.length}`);
  for (const { line, text } of items.slice(-CAP)) console.log(`  [${line}] ${text}`);
  if (items.length > CAP) console.log(`  (the latest ${CAP} shown; open the transcript for the rest)`);
}

function main([verb, ...args]) {
  const refuse = (m) => { console.error(`mistakes: ${m}`); return 2; };
  const root = process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), '.claude');
  const id = (verb === 'show' && args[0]) || process.env.CLAUDE_CODE_SESSION_ID;
  if (verb !== 'log' && verb !== 'show') return refuse('use `log "<assumed>" "<actual>" "<how found>"` or `show [session id]`');
  if (!id || !ID.test(id)) return refuse('no valid session id (CLAUDE_CODE_SESSION_ID is unset, or the id given is malformed)');
  const log = path.join(root, 'mistakes', `${id}.jsonl`);

  if (verb === 'log') {
    if (args.length !== 3 || args.some((a) => !a.trim())) return refuse('log takes three non-empty texts: assumed, actual, how found');
    const [assumed, actual, found] = args;
    fs.mkdirSync(path.dirname(log), { recursive: true });
    fs.appendFileSync(log, `${JSON.stringify({ at: new Date().toISOString(), cwd: process.cwd(), assumed, actual, found })}\n`);
    console.log(`logged to ${log}`);
    return 0;
  }

  const logged = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter((l) => l.trim()) : [];
  console.log(`LOGGED MISTAKES: ${logged.length}`);
  for (const l of logged) console.log(`  ${l}`);
  const file = findTranscript(root, id);
  if (!file) return refuse(`no transcript for session ${id}; rework was NOT checked`);
  const s = scan(fs.readFileSync(file, 'utf8'));
  console.log(`\nTRANSCRIPT ${file}\ncompactions so far: ${s.compactions}; unreadable lines: ${s.unreadable}. [n] is the line number.\nMessages written between tool calls can be missing from it, so a zero below is not proof.`);
  section('Claude said it was wrong', s.admitted);
  section('Tasks stopped', s.stopped);
  section('Failed calls', s.failed);
  section('Near-identical commands run again', s.reruns);
  section('Files written or edited 3 or more times', s.reedits);
  section('What the user said', s.said);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) process.exitCode = main(process.argv.slice(2));
