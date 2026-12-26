// mistakes.test.mjs: prove mistakes.mjs can fail. Every transcript here is written for the test.
// Usage: node --test scripts/mistakes.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scan } from './mistakes.mjs';

const SCRIPT = fileURLToPath(new URL('./mistakes.mjs', import.meta.url));
const lines = (...xs) => xs.map((x) => JSON.stringify(x)).join('\n');
const say = (text) => ({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
const call = (name, input, id = 'a') => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } });
const result = (id, is_error, content) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error, content }] } });
const human = (content) => ({ type: 'user', origin: { kind: 'human' }, message: { content } });

function home(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mistakes-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const run = (dir, id, ...args) => spawnSync(process.execPath, [SCRIPT, ...args],
  { encoding: 'utf8', env: { ...process.env, CLAUDE_CONFIG_DIR: dir, CLAUDE_CODE_SESSION_ID: id } });

test('an admission is found, ordinary prose is not', () => {
  assert.equal(scan(lines(say('Fine so far. I misread the count. Moving on.'))).admitted[0].text, 'I misread the count.');
  assert.equal(scan(lines(say('This is actually the wrong folder for it.'))).admitted.length, 0);
  assert.equal(scan(lines(say('Correction: the count is 27.'))).admitted.length, 1);
  assert.equal(scan(lines(say('I miss nothing here.'))).admitted.length, 0);
  for (const s of ['I also made a mistake: the script was still being read.', 'I made two errors there.', 'One correction to what I told you: it was filed.',
    'A correction to my earlier note: it is LF.']) assert.equal(scan(lines(say(s))).admitted.length, 1, s);
  for (const s of ['I made a list of errors.', 'The reviewer made a mistake.', 'The correction to the docs landed.']) assert.equal(scan(lines(say(s))).admitted.length, 0, s);
});

test('an answer to a question card is something the user said, the answer first; another tool\'s result is not', () => {
  const answered = (id, answers) => ({ ...result(id, false, 'Your questions have been answered'), toolUseResult: { answers } });
  const s = scan(lines(call('AskUserQuestion', { questions: [] }, 'q'), answered('q', { 'Which one?': 'Neither, start over', 'Go?': ['Yes', 'Now'] }),
    call('Bash', { command: 'ls' }, 'b'), answered('b', { 'Which one?': 'x' }), call('AskUserQuestion', { questions: [] }, 'n'), result('n', false, 'only the text')));
  assert.deepEqual(s.said, [{ line: 2, text: 'answered "Neither, start over" to: Which one?' }, { line: 2, text: 'answered "["Yes","Now"]" to: Go?' },
    { line: 6, text: 'answered: only the text' }]);
});

test('a subagent\'s lines inside the session are skipped', () => {
  assert.equal(scan(lines({ ...say('I was wrong.'), isSidechain: true })).admitted.length, 0);
});

test('a stopped task and a failed call are found; a call that worked is not', () => {
  const s = scan(lines(call('TaskStop', { task_id: 'x' }, 's'), call('Bash', { command: 'ls nope' }, 'b'),
    result('b', true, 'No such file'), result('s', false, 'ok')));
  assert.equal(s.stopped.length, 1);
  assert.equal(s.failed.length, 1);
  assert.match(s.failed[0].text, /ls nope -> No such file/);
});

test('a reworked command is found; an identical or unrelated one is not', () => {
  const a = 'grep -rn "colour" docs notes plans reviews --include=file.md';
  const b = 'grep -rn "color" docs notes plans reviews --include=file.md';
  assert.equal(scan(lines(call('Bash', { command: a }), call('Bash', { command: b }))).reruns.length, 1);
  assert.equal(scan(lines(call('Bash', { command: a }), call('Bash', { command: a }))).reruns.length, 0);
  assert.equal(scan(lines(call('Bash', { command: a }), call('Bash', { command: 'node --test scripts/one.mjs scripts/two.mjs && echo done' }))).reruns.length, 0);
});

test('reruns: PowerShell counts, and the threshold, length floor and window hold', () => {
  const a = 'grep -rn "colour" docs notes plans reviews --include=file.md';
  const b = 'grep -rn "color" docs notes plans reviews --include=file.md';
  assert.equal(scan(lines(call('PowerShell', { command: a }), call('PowerShell', { command: b }))).reruns.length, 1);
  // Half the words shared: below 0.7, not a rerun.
  assert.equal(scan(lines(call('Bash', { command: 'grep -rn colour docs notes plans' }),
    call('Bash', { command: 'grep -rn colour docs notes plans extra words added here now' }))).reruns.length, 0);
  // Short commands are never compared.
  assert.equal(scan(lines(call('Bash', { command: 'git log -n 5 --oneline docs a' }), call('Bash', { command: 'git log -n 5 --oneline docs b' }))).reruns.length, 0);
  // Only the last five commands are compared.
  const fillers = ['node --test alpha.mjs beta.mjs gamma.mjs delta.mjs', 'git log --oneline --graph --decorate -n 40 main',
    'ls -la src/components/widgets/legacy/assets', 'curl -s https://example.test/api/health | jq .status',
    'python -X utf8 tools/render.py --out build/site --clean'];
  const other = (i) => call('Bash', { command: fillers[i - 1] });
  assert.equal(scan(lines(call('Bash', { command: a }), ...[1, 2, 3, 4, 5].map(other), call('Bash', { command: b }))).reruns.length, 0);
  assert.equal(scan(lines(call('Bash', { command: a }), ...[1, 2, 3, 4].map(other), call('Bash', { command: b }))).reruns.length, 1);
});

test('a file is listed at the third edit, not the second', () => {
  const e = call('Edit', { file_path: 'x.md' });
  assert.equal(scan(lines(e, e)).reedits.length, 0);
  assert.equal(scan(lines(e, e, e)).reedits.length, 1);
});

test('writes and every edit tool count toward one file however its path is spelled', () => {
  const s = scan(lines(call('Write', { file_path: 'd/x.md' }), call('MultiEdit', { file_path: 'd\\x.md' }), call('Edit', { file_path: 'd/x.md' }),
    call('NotebookEdit', { notebook_path: 'n.ipynb' }), call('NotebookEdit', { notebook_path: 'n.ipynb' }), call('NotebookEdit', { notebook_path: 'n.ipynb' })));
  assert.deepEqual(s.reedits.map((r) => r.text), ['d/x.md, 3 times', 'n.ipynb, 3 times']);
});

test('only typed messages count as the user; compactions and bad lines are counted', () => {
  const reminded = human([{ type: 'text', text: '<system-reminder>\nnote</system-reminder>' }, { type: 'text', text: 'no, the other one' }]);
  const s = scan(`${lines(reminded, { ...human('summary'), origin: undefined },
    { type: 'system', subtype: 'compact_boundary' })}\n{broken`);
  assert.deepEqual(s.said, [{ line: 1, text: 'no, the other one' }]);
  assert.equal(s.compactions, 1);
  assert.equal(s.unreadable, 1);
});

test('log keeps one file per session, one valid line per mistake', (t) => {
  const dir = home(t);
  assert.equal(run(dir, 'aaa', 'log', 'say "28"', 'it is\n27', 'recount').status, 0);
  assert.equal(run(dir, 'aaa', 'log', 'b', 'c', 'd').status, 0);
  assert.equal(run(dir, 'bbb', 'log', 'e', 'f', 'g').status, 0);
  const rows = fs.readFileSync(path.join(dir, 'mistakes', 'aaa.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].actual, 'it is\n27');
  assert.deepEqual(fs.readdirSync(path.join(dir, 'mistakes')).sort(), ['aaa.jsonl', 'bbb.jsonl']);
});

test('log refuses a missing part and an id that is a path', (t) => {
  const dir = home(t);
  assert.equal(run(dir, 'aaa', 'log', 'only', 'two').status, 2);
  assert.equal(run(dir, 'aaa', 'log', 'a', ' ', 'c').status, 2);
  assert.equal(run(dir, '../x', 'log', 'a', 'b', 'c').status, 2);
  assert.equal(fs.existsSync(path.join(dir, 'mistakes')), false);
});

test('show reads the log and the transcript, and a missing transcript is an error', (t) => {
  const dir = home(t);
  run(dir, 'aaa', 'log', 'assumed this', 'b', 'c');
  const missing = run(dir, 'aaa', 'show');
  assert.equal(missing.status, 2);
  assert.match(missing.stdout, /assumed this/);
  assert.match(missing.stderr, /NOT checked/);
  fs.mkdirSync(path.join(dir, 'projects', 'p'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'projects', 'p', 'aaa.jsonl'), lines(say('That was wrong.')));
  const ok = run(dir, 'zzz', 'show', 'aaa');
  assert.equal(ok.status, 0);
  assert.match(ok.stdout, /Claude said it was wrong: 1/);
  assert.match(ok.stdout, /a zero below is not proof/);
});

test('show prints the count in full and only the latest 15 of a section', (t) => {
  const dir = home(t);
  fs.mkdirSync(path.join(dir, 'projects', 'p'), { recursive: true });
  const sixteen = Array.from({ length: 16 }, (_, i) => say(`I was wrong, number ${i + 1}.`));
  fs.writeFileSync(path.join(dir, 'projects', 'p', 'aaa.jsonl'), lines(...sixteen));
  const out = run(dir, 'aaa', 'show').stdout;
  assert.match(out, /Claude said it was wrong: 16/);
  assert.doesNotMatch(out, /\[1\] /);
  assert.match(out, /\[2\] .*number 2\./);
  assert.match(out, /the latest 15 shown/);
});
