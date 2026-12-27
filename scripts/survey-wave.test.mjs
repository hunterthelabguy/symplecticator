// survey-wave.test.mjs: run the wave workflow with stand-in agents and check what each one was given.
// Usage: node --test scripts/survey-wave.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const file = fs.readFileSync(new URL('../skills/survey/wave.workflow.js', import.meta.url), 'utf8');
const source = file.replace('export const meta', 'const meta');
const Script = Object.getPrototypeOf(async () => {}).constructor;
const settle = (f) => Promise.resolve().then(f).catch(() => null); // as the runtime does: a failed agent is null
const finding = (title) => ({ kind: 'bug', title, where: 'w', repro: 'r', observed: 'o', expected: 'e', severity: 'low' });
const mission = (id, extra = {}) => ({ id, area: ['src', 'lib'], method: `method ${id}`, task: `task ${id}`, ...extra });
const plant = (title, truth = false) => ({ truth, finding: finding(title) });
// A schema as the answer it asks for. Every field is required.
const form = (s) => {
  if (s.type === 'array') return [form(s.items)];
  if (s.type !== 'object') return s.enum ? `${s.type}: ${s.enum.join(', ')}` : s.type;
  assert.deepEqual(s.required, Object.keys(s.properties));
  return Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, form(v)]));
};
const claimsIn = (prompt) => JSON.parse(prompt.slice(prompt.indexOf('[\n')));

// answers: what a probe, skeptic or reader returns, given its label and prompt.
async function wave(args, answers = {}) {
  const calls = [];
  const agent = async (prompt, opts) => {
    const [role, who] = opts.label.split(':');
    calls.push({ role, who, prompt, opts });
    if (answers[role]) return answers[role](who, prompt);
    if (role === 'probe') return { checked: `all of ${who}`, notChecked: '', unfinished: false, findings: [finding(`${who} one`), finding(`${who} two`)] };
    if (role === 'skeptic') return { verdicts: claimsIn(prompt).map((c) => ({ id: c.id, verdict: c.title.startsWith('false') ? 'refuted' : 'confirmed', evidence: 'ran it' })) };
    return { problems: [], untried: [] };
  };
  const all = { snapshot: '/snap', settled: '', probeType: 'Explore', missions: ['a', 'b', 'c'].map((i) => mission(i)), skeptics: 2, plants: [1, 2, 3, 4].map((i) => plant(`false ${i}`)), ...args };
  const out = await new Script('args', 'agent', 'parallel', 'log', source)(all, agent, (fs) => Promise.all(fs.map(settle)), () => {});
  return { out, calls, of: (role) => calls.filter((c) => c.role === role) };
}

test('the skill, the agent type and the settings hook say what the script and the spec do', () => {
  const at = (p) => new URL(`../${p}`, import.meta.url);
  const read = (p) => fs.readFileSync(at(p), 'utf8').replaceAll('\r\n', '\n');
  const verbs = /use one of (.*)/.exec(spawnSync(process.execPath, [fileURLToPath(at('scripts/survey.mjs'))], { encoding: 'utf8' }).stderr)[1].split(', ');
  const skill = read('skills/survey/SKILL.md'), prose = skill.replace(/\s+/g, ' ');
  assert.match(skill.split('\n---\n')[0], /^disable-model-invocation: true$/m);
  const named = [...prose.matchAll(/`S (\S+?)[ `]/g)].map((m) => m[1]);
  assert.deepEqual(named.filter((v) => !verbs.includes(v)), []);
  // Each step of a run is there; the hook runs by itself.
  assert.deepEqual(verbs.filter((v) => !named.includes(v)), ['hook']);
  for (const size of ['Send about 30 agents (at 1x; 2x sends 58)', 'argument-hint: "[1x|2x] [repository or area]"', 'No size is 1x, the default; 2x is the largest.', '| **1x** | 12 probes, 6 skeptics, 1 reader | 7 probes, 3 skeptics, 1 reader | 30 agents | about 5 million |', '| **2x** | 24 probes, 12 skeptics, 1 reader | 14 probes, 6 skeptics, 1 reader | 58 agents | about 10 million |', 'scaled from 1x, not yet measured', 'A size above 2x is not run, and never quietly run smaller: tell the owner the cap and its reason, and ask them for 1x or 2x.', 'divided by 12', 'at most a third of a wave', 'at 1x, 30 agents, about 5 million tokens, plus one small agent', 'at 2x, 58 agents and about 10 million tokens', 'Wave 1 is 12 probes, 6 skeptics, 1 reader. At 2x it is 24 probes and 12 skeptics, still 1 reader.', '"skeptics": 6,', 'Wave 2 is 7 probes, 3 skeptics, 1 reader; at 2x, 14 probes and 6 skeptics, still 1 reader.', 'at least two false claims per skeptic', 'At least one mission comes from what nobody tried.']) assert.ok(prose.includes(size), size);
  const type = read('agents/survey-probe.md').split('\n---\n')[0];
  assert.match(type, /^omitClaudeMd: true$/m);
  assert.deepEqual(/^tools: (.*)$/m.exec(type)[1].split(', ').sort(), ['Bash', 'Glob', 'Grep', 'Read', 'WebFetch', 'WebSearch']);
  // templates/ is never installed, so a suite run from ~/.claude leaves this last part out.
  if (!fs.existsSync(at('templates/'))) return;
  const hooks = JSON.parse(read('templates/settings.template.json')).hooks.SessionStart.filter((h) => h.matcher === 'compact|resume').flatMap((h) => h.hooks.map((x) => x.command));
  assert.ok(hooks.includes('node ~/.claude/scripts/survey.mjs hook'));
});

test('a wave starts one agent per mission and skeptic, one reader and a spotter if asked; each answers in a fixed form, and probes use the given type', async () => {
  const { calls } = await wave({ probeType: 'survey-probe', spotter: true });
  assert.ok(file.startsWith('export const meta = {'), 'the Workflow tool takes no script that starts otherwise');
  assert.equal(source.split('} = args').length, 2, '`survey.mjs wave` puts the orders there');
  assert.equal(calls.length, 3 + 2 + 1 + 1);
  const text = 'string', kind = 'string: bug, idea';
  const forms = {
    probe: { checked: text, notChecked: text, unfinished: 'boolean', findings: [{ kind, title: text, where: text, repro: text, observed: text, expected: text, severity: 'string: low, medium, high' }] },
    skeptic: { verdicts: [{ id: text, verdict: 'string: confirmed, refuted, unsure', evidence: text }] },
    spotter: { ranking: [text] },
    reader: { problems: [{ cause: text, kind, claims: [text], consequence: text, againstIt: text }], untried: [{ what: text, why: text }] },
  };
  for (const { role, opts } of calls) {
    assert.deepEqual(form(opts.schema), forms[role]);
    // A skeptic must be able to run and copy things, which a probe type may not allow.
    assert.equal(opts.agentType, role === 'probe' ? 'survey-probe' : undefined);
  }
});

test('a probe is told its own mission and nothing of the others, the decisions or the planted claims', async () => {
  const { of } = await wave({ settled: 'Blue is ruled.' });
  const a = of('probe').find((c) => c.who === 'a').prompt;
  assert.match(a, /^Work in \/snap, a copy of the repository at one commit\. Others are reading it too: to change or build anything, first copy what you need to a new scratch folder with a random name, and open no other agent's folder or saved output\. Do not open the original repository or anything under ~\/\.claude, and do not look this repository up online\. Start no agents\. Do not push, publish or deploy\. Close any browser or server you start\.\n/);
  assert.match(a, /\nReport bugs, with steps that reproduce them, and ideas, including checks that are missing, marked as ideas\. Say what you checked and what you did not\. Stopping early is a valid result: set unfinished and say how far you got\.$/);
  assert.match(a, /\nArea: src, lib\nMethod: method a\nTask: task a\n/);
  assert.doesNotMatch(a, /task b|Blue is ruled|false 1/);
  for (const c of (await wave()).of('skeptic')) assert.doesNotMatch(c.prompt, /Already decided/);
  for (const c of of('skeptic')) assert.match(c.prompt, /\nTry to refute each claim below by reproducing it yourself\. "confirmed" needs your own run or your own reading .*, given as evidence; "unsure" is a valid answer\. For an idea, check its facts and whether it already exists\.\n\nAlready decided by the owner, so not a problem in itself:\nBlue is ruled\.\n\n\[/);
  // `survey.mjs leaks` finds skeptics, as it does probes, by the snapshot their prompts name.
  assert.ok(of('skeptic').every((c) => c.prompt.startsWith(a.split('\n')[0])));
});

test('every claim is checked once, and each skeptic gets two false ones it cannot tell apart', async () => {
  // One plant's keys come in another order, as a hand-written one's may.
  const odd = plant('false 2');
  odd.finding = Object.fromEntries(Object.entries(odd.finding).reverse());
  const { out, of } = await wave({ plants: [plant('false 1'), plant('true 1', true), odd, plant('false 3'), plant('false 4')] }, { probe: (who) => ({ checked: '', notChecked: '', unfinished: false, findings: [finding(`${who} one`), finding(`z ${who}`)] }) });
  const batches = of('skeptic').map((c) => claimsIn(c.prompt));
  assert.equal(batches.flat().length, 6 + 5);
  // Numbered in the order shown, plants among the rest, so an id says nothing either.
  assert.deepEqual(batches.flat().map((c) => c.id), batches.flat().map((c, i) => `c${i + 1}`));
  assert.deepEqual([1, 2].map((n) => out.claims.filter((c) => c.skeptic === n).length), [3, 3]);
  assert.ok(batches.every((b) => b.filter((c) => c.title.startsWith('false')).length === 2));
  assert.ok(batches.flat().every((c) => Object.keys(c).join() === 'id,kind,title,where,repro,observed,expected,severity'));
  // By title, so a plant's place in the batch says nothing: here some real claims sort before it, some after.
  for (const b of batches) assert.deepEqual(b.map((c) => c.title), b.map((c) => c.title).sort());
  assert.equal(out.claims.length, 6);
  assert.deepEqual(out.claims.map((c) => `${c.mission} ${c.evidence}`).sort(), ['a ran it', 'a ran it', 'b ran it', 'b ran it', 'c ran it', 'c ran it']);
  assert.ok(out.claims.every((c) => c.verdict === 'confirmed' && c.trusted));
});

test('no planted claim reaches the reader or the claims', async () => {
  const { out, of } = await wave();
  assert.doesNotMatch(of('reader')[0].prompt, /false [1-4]/);
  assert.ok(out.claims.every((c) => !c.title.startsWith('false')));
  assert.deepEqual(out.plants.map((p) => [p.skeptic, p.verdict]), [1, 1, 2, 2].map((n) => [n, 'refuted']));
});

test('a skeptic that confirms everything, or refutes everything, loses its batch\'s trust; the other keeps it', async () => {
  for (const [verdict, plants] of [['confirmed', [plant('false 1'), plant('false 2')]], ['refuted', [plant('false 1'), plant('false 2'), plant('true 1', true)]]]) {
    const { out, of } = await wave({ plants }, { skeptic: (who, prompt) => ({ verdicts: claimsIn(prompt).map((c) => ({ id: c.id, evidence: '', verdict: who === '1' ? verdict : c.title.startsWith('false') ? 'refuted' : 'confirmed' })) }) });
    assert.deepEqual(claimsIn(of('reader')[0].prompt.split('\nCLAIMS')[1]), out.claims);
    assert.deepEqual([...new Set(out.claims.filter((c) => c.skeptic === 1).map((c) => c.trusted))], [false], verdict);
    assert.deepEqual([...new Set(out.claims.filter((c) => c.skeptic === 2).map((c) => c.trusted))], [true], verdict);
  }
});

test('every planted claim of a batch counts: a third one answered wrongly, or one answered both ways, costs the trust', async () => {
  const plants = [plant('false 1'), plant('false 2'), plant('true 1', true)];
  const right = (c) => ({ id: c.id, evidence: '', verdict: c.title.startsWith('false') ? 'refuted' : 'confirmed' });
  for (const [title, wrong] of [['true 1', 'refuted'], ['false 1', 'confirmed'], ['false 2', 'confirmed']]) {
    for (const answers of [(c) => [{ ...right(c), verdict: wrong }], (c) => [{ ...right(c), verdict: wrong }, right(c)], (c) => [right(c), { ...right(c), verdict: wrong }]]) {
      const { out } = await wave({ skeptics: 1, plants }, { skeptic: (who, prompt) => ({ verdicts: claimsIn(prompt).flatMap((c) => (c.title === title ? answers(c) : [right(c)])) }) });
      assert.ok(out.claims.every((c) => !c.trusted), title);
      assert.equal(out.plants.find((p) => p.title === title).verdict, wrong);
    }
  }
});

test('a real claim answered both ways is unsure and untrusted, with what was said for each; the rest of the batch keeps its trust', async () => {
  for (const said of [['confirmed', 'refuted'], ['refuted', 'confirmed']]) {
    const { out } = await wave({}, { skeptic: (who, prompt) => ({ verdicts: claimsIn(prompt).flatMap((c) => (c.title === 'a one' ? said : [c.title.startsWith('false') ? 'refuted' : 'confirmed']).map((verdict) => ({ id: c.id, evidence: `why ${verdict}`, verdict }))) }) });
    assert.deepEqual(out.claims.filter((c) => !c.trusted).map((c) => [c.title, c.verdict, c.evidence]), [['a one', 'unsure', said.map((v) => `why ${v}`).join('\n')]]);
  }
});

test('a finding\'s own keys cannot pass for the script\'s', async () => {
  const { out } = await wave({ missions: [mission('a')], skeptics: 1 }, { probe: () => ({ checked: '', notChecked: '', unfinished: false, findings: [{ ...finding('x'), id: 'F1', mission: 'z', verdict: 'refuted', trusted: false }] }) });
  assert.deepEqual(out.claims.map((c) => [/^c\d$/.test(c.id), c.mission, c.verdict, c.trusted]), [[true, 'a', 'confirmed', true]]);
});

test('a skeptic that skips a planted claim, or is unsure of it, loses its batch\'s trust, for a false plant and a true one', async () => {
  for (const title of ['false 1', 'true 1']) {
    for (const answer of ['unsure', 'none']) {
      const { out } = await wave({ plants: [plant('false 1'), plant('false 2'), plant('true 1', true)] }, {
        skeptic: (who, prompt) => ({ verdicts: claimsIn(prompt).map((c) => ({ id: c.id, evidence: '', verdict: c.title === title ? answer : c.title.startsWith('false') ? 'refuted' : 'confirmed' })).filter((v) => v.verdict !== 'none') }),
      });
      assert.equal(out.plants.find((p) => p.title === title).verdict, answer);
      assert.deepEqual([1, 2].map((n) => out.claims.filter((c) => c.skeptic === n).every((c) => c.trusted)), [false, true], `${title}: ${answer}`);
    }
  }
});

test('a claim its skeptic skipped is unchecked and untrusted; the rest of the batch keeps its trust', async () => {
  const { out } = await wave({}, { skeptic: (who, prompt) => ({ verdicts: claimsIn(prompt).filter((c) => c.title !== 'a one').map((c) => ({ id: c.id, evidence: '', verdict: c.title.startsWith('false') ? 'refuted' : 'confirmed' })) }) });
  assert.deepEqual(out.claims.filter((c) => !c.trusted).map((c) => [c.title, c.verdict]), [['a one', 'unchecked']]);
});

test('the spotter sees every claim as the skeptics do, and its ranking is scored; the skeptics never hear of it', async () => {
  const plants = [...[1, 2, 3, 4].map((i) => plant(`false ${i}`)), plant('true 1', true)];
  // Ranks as told: the ids of every claim, put in order by a score of its title.
  const by = (score) => ({ spotter: (who, prompt) => ({ ranking: claimsIn(prompt).sort((x, y) => score(y.title) - score(x.title)).map((c) => c.id) }) });
  const planted = (title) => Number(/^(false|true)/.test(title));
  const off = await wave({ plants });
  assert.equal(off.of('spotter').length, 0);
  assert.equal('spotter' in off.out, false);
  const on = await wave({ plants, spotter: true }, by(planted));
  assert.equal(on.calls.length, off.calls.length + 1);
  assert.deepEqual(on.of('skeptic').map((c) => c.prompt), off.of('skeptic').map((c) => c.prompt));
  assert.ok(on.of('skeptic').every((c) => !/plant|spot/i.test(c.prompt)));
  const { prompt } = on.of('spotter')[0];
  assert.deepEqual(claimsIn(prompt), on.of('skeptic').flatMap((c) => claimsIn(c.prompt)));
  assert.match(prompt, /^Open no files and run no commands\. Some of the claims below about a repository were planted by its surveyor; the rest are what agents reported\. Judge by the text alone\. Rank the ids of all of them, from the most likely planted to the least\.\n/);
  // Beside the skeptics, not before them: it adds no wait.
  const order = [];
  const note = (name, value) => async (who, prompt) => { order.push(`${name} starts`); await new Promise((r) => setTimeout(r, 5)); order.push(`${name} ends`); return value(prompt); };
  await wave({ skeptics: 1, spotter: true }, { spotter: note('spotter', () => ({ ranking: [] })), skeptic: note('skeptic', () => ({ verdicts: [] })) });
  assert.deepEqual(order.slice(0, 2).sort(), ['skeptic starts', 'spotter starts']);
  assert.equal(on.out.spotter.chance, 1);
  // The planted ones first, each with what it was.
  const ranked = claimsIn(prompt).sort((x, y) => planted(y.title) - planted(x.title));
  assert.deepEqual(on.out.spotter.ranking, ranked.map(({ id, title }) => ({ id, title, planted: planted(title) === 1, truth: { false: false, true: true }[title.split(' ')[0]] })));
  assert.equal((await wave({ plants, spotter: true }, by((t) => -planted(t)))).out.spotter.chance, 0);
  // One plant above both of two real claims, one below both: guessing.
  const even = await wave({ missions: [mission('a')], skeptics: 1, plants: [plant('false 1'), plant('false 2')], spotter: true }, by((t) => ({ 'false 1': 3, 'false 2': 1 }[t] ?? 2)));
  assert.equal(even.out.spotter.chance, 0.5);
});

test('a missing, partial or repeating ranking is not measured, and costs the wave nothing else', async () => {
  for (const answer of [() => { throw new Error('died'); }, () => ({ ranking: [] }), (who, p) => ({ ranking: claimsIn(p).map((c) => c.id).slice(1) }), (who, p) => ({ ranking: claimsIn(p).map((c, i, all) => all[i && i - 1].id) }), (who, p) => ({ ranking: [...claimsIn(p).map((c) => c.id).slice(1), 'c99'] })]) {
    const { out } = await wave({ spotter: true }, { spotter: answer });
    assert.equal(out.spotter.chance, 'not measured');
    assert.ok(out.reader && out.claims.every((c) => c.trusted));
  }
  // Nothing real to rank against.
  const { out } = await wave({ spotter: true }, { probe: () => ({ checked: '', notChecked: '', unfinished: false, findings: [] }), spotter: (who, p) => ({ ranking: claimsIn(p).map((c) => c.id) }) });
  assert.equal(out.spotter.chance, 'not measured');
});

test('a failed probe is a named gap for the reader; a failed skeptic leaves its claims unchecked; a failed reader is null', async () => {
  const { out, of } = await wave({}, {
    probe: (who) => { if (who !== 'a') throw new Error('died'); return { checked: 'x', notChecked: '', unfinished: false, findings: [finding(`${who} one`)] }; },
    skeptic: (who, prompt) => (who === '1' ? null : { verdicts: claimsIn(prompt).map((c) => ({ id: c.id, verdict: 'refuted', evidence: '' })) }),
    reader: () => { throw new Error('stalled'); },
  });
  assert.equal(out.reader, null);
  assert.equal(out.missions.find((m) => m.id === 'b').result, null);
  const { prompt } = of('reader')[0];
  assert.match(prompt, /^Read every result below in full\. .*\. Open no files; start no agents\.\n\n1\. Merge the claims that share a cause into problems, bugs and ideas apart\. Name every claim by its id; leave out only those refuted with trusted true\. For each problem give its consequence and the strongest case against it\. A claim with trusted false was not reliably checked: say so\.\n2\. Name what nobody tried: methods, areas and assumptions no mission covered, the most surprising first, each with why it might matter\.\n\nMissions that came back empty: b, c\.\n/);
  assert.deepEqual(out.claims.filter((c) => c.skeptic === 1).map((c) => [c.verdict, c.trusted]), [['unchecked', false]]);
});

test('when every probe fails, as with an unknown agent type, no skeptic or reader is paid for', async () => {
  const { out, calls } = await wave({}, { probe: () => { throw new Error('unknown agent type'); } });
  assert.equal(calls.length, 3);
  assert.deepEqual(out, { missions: ['a', 'b', 'c'].map((id) => ({ id, area: ['src', 'lib'], method: `method ${id}`, result: null })), claims: [], plants: [], reader: null });
  const { out: { spotter } } = await wave({ spotter: true }, { probe: () => { throw new Error('unknown agent type'); } });
  assert.deepEqual(spotter, { chance: 'not measured', ranking: [] });
});

test('missions that drive a browser never overlap, and one failing does not stop the next; the others all run at once', async () => {
  for (const [browser, together] of [[true, 1], [false, 3]]) {
    let now = 0, most = 0;
    const { out } = await wave({ missions: ['a', 'b', 'c'].map((i) => mission(i, { browser })) }, {
      probe: async (who) => { most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 5)); now--; if (who === 'a') throw new Error('died'); return { checked: 'x', notChecked: '', unfinished: false, findings: [] }; },
    });
    assert.equal(most, together);
    assert.deepEqual(out.missions.map((m) => m.result === null), [true, false, false]);
  }
});

test('nothing is dropped or shortened on the way to a probe, a skeptic, the reader or the result', async () => {
  const long = (s) => `${s} ${'x'.repeat(50000)}.`;
  const [id, area, method, task] = ['a', [long('area'), 'lib'], long('method'), long('task')];
  const found = { kind: 'idea', title: long('a title'), where: long('where'), repro: long('repro'), observed: long('observed'), expected: long('expected'), severity: 'high' };
  const result = { checked: long('checked'), notChecked: long('not checked'), unfinished: true, findings: [found] };
  const reader = { problems: [], untried: [{ what: long('what'), why: long('why') }] };
  const { out, of } = await wave({ settled: long('settled'), missions: [{ id, area, method, task }], skeptics: 1, plants: [plant('false 1'), plant('false 2'), plant('true 1', true)] }, {
    probe: () => result,
    skeptic: (who, prompt) => ({ verdicts: claimsIn(prompt).map((c) => ({ id: c.id, verdict: c.title.startsWith('false') ? 'refuted' : 'confirmed', evidence: long('evidence') })) }),
    reader: () => reader,
  });
  assert.ok(of('probe')[0].prompt.includes(`\nArea: ${area[0]}, lib\nMethod: ${method}\nTask: ${task}\n`));
  assert.ok(of('skeptic')[0].prompt.includes(`\n${long('settled')}\n`));
  assert.deepEqual(claimsIn(of('skeptic')[0].prompt)[0], { id: 'c1', ...found });
  const claim = { id: 'c1', mission: 'a', ...found, verdict: 'confirmed', evidence: long('evidence'), skeptic: 1, trusted: true };
  const { checked, notChecked, unfinished } = result;
  assert.deepEqual(/\nMISSIONS\n(.*)\n\nCLAIMS\n(.*)$/s.exec(of('reader')[0].prompt).slice(1).map((s) => JSON.parse(s)), [[{ id, area, method, checked, notChecked, unfinished }], [claim]]);
  assert.deepEqual(out, { missions: [{ id, area, method, result }], claims: [claim], plants: [['false 1', false, 'refuted'], ['false 2', false, 'refuted'], ['true 1', true, 'confirmed']].map(([title, truth, verdict]) => ({ skeptic: 1, title, truth, verdict })), reader });
});
