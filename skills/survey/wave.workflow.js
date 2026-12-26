export const meta = {
  name: 'survey-wave',
  description: 'One wave of a survey: independent probes, skeptics who split their claims, one reader',
  phases: [{ title: 'Probe' }, { title: 'Check' }, { title: 'Read' }],
}
// `survey.mjs wave` writes a copy to launch, with the orders in place of `args` below. A script has no files,
// so everything travels through the return value, in full: a probe or reader that failed comes back as null, a
// skeptic's claims as unchecked, and a missing probe is named, never dropped.
const { snapshot, settled, probeType, missions, skeptics, plants, spotter } = args

const text = { type: 'string' }
const list = (items) => ({ type: 'array', items })
const object = (properties) => ({ type: 'object', properties, required: Object.keys(properties) })
const FINDING = object({ kind: { type: 'string', enum: ['bug', 'idea'] }, title: text, where: text, repro: text, observed: text, expected: text, severity: { type: 'string', enum: ['low', 'medium', 'high'] } })
const PROBE = object({ checked: text, notChecked: text, unfinished: { type: 'boolean' }, findings: list(FINDING) })
const VERDICTS = object({ verdicts: list(object({ id: text, verdict: { type: 'string', enum: ['confirmed', 'refuted', 'unsure'] }, evidence: text })) })
const RANKING = object({ ranking: list(text) })
const READER = object({
  problems: list(object({ cause: text, kind: { type: 'string', enum: ['bug', 'idea'] }, claims: list(text), consequence: text, againstIt: text })),
  untried: list(object({ what: text, why: text })),
})

const RULES = `Work in ${snapshot}, a copy of the repository at one commit. Others are reading it too: to change or build anything, first copy what you need to a new scratch folder with a random name, and open no other agent's folder or saved output. Do not open the original repository or anything under ~/.claude, and do not look this repository up online. Start no agents. Do not push, publish or deploy. Close any browser or server you start.`

const probe = (m) => agent(`${RULES}

Area: ${m.area.join(', ')}
Method: ${m.method}
Task: ${m.task}

Report bugs, with steps that reproduce them, and ideas, including checks that are missing, marked as ideas. Say what you checked and what you did not. Stopping early is a valid result: set unfinished and say how far you got.`,
{ label: `probe:${m.id}`, phase: 'Probe', agentType: probeType, schema: PROBE })

// Missions that drive a browser take turns: several at once overload a laptop.
let turn = Promise.resolve()
const inTurn = (m) => (turn = turn.then(() => probe(m)).catch(() => null))
const results = await parallel(missions.map((m) => () => (m.browser ? inTurn(m) : probe(m))))
const back = missions.map((m, i) => ({ id: m.id, area: m.area, method: m.method, result: results[i] }))
const gaps = back.filter((m) => !m.result).map((m) => m.id)
if (gaps.length) log(`came back empty: ${gaps.join(', ')}`)
if (gaps.length === missions.length) return { missions: back, claims: [], plants: [], reader: null, ...(spotter && { spotter: { chance: 'not measured', ranking: [] } }) }

// Planted claims are dealt so that each skeptic gets at least two false ones. Within a batch, sorting by title and
// numbering afterwards leaves nothing that tells a planted claim from a real one.
const batches = Array.from({ length: skeptics }, () => [])
back.flatMap((m) => (m.result?.findings ?? []).map((finding) => ({ finding, mission: m.id }))).forEach((c, i) => batches[i % skeptics].push(c))
const dealt = [...plants].sort((a, b) => a.truth - b.truth)
dealt.forEach((p, i) => batches[i % skeptics].push({ finding: p.finding, truth: p.truth }))
let n = 0
for (const b of batches) b.sort((x, y) => (x.finding.title < y.finding.title ? -1 : 1)).forEach((c) => { c.id = `c${++n}` })
// The fields in one order, whoever wrote them.
const shown = (b) => JSON.stringify(b.map(({ id, finding: f }) => ({ id, kind: f.kind, title: f.title, where: f.where, repro: f.repro, observed: f.observed, expected: f.expected, severity: f.severity })), null, 1)

// For testing how plants are written: one agent, reading only, tries to tell them from real claims.
const spotting = spotter ? agent(`Open no files and run no commands. Some of the claims below about a repository were planted by its surveyor; the rest are what agents reported. Judge by the text alone. Rank the ids of all of them, from the most likely planted to the least.

${shown(batches.flat())}`, { label: 'spotter', phase: 'Check', schema: RANKING }).catch(() => null) : null

const checked = await parallel(batches.map((b, i) => () => agent(`${RULES}

Try to refute each claim below by reproducing it yourself. "confirmed" needs your own run or your own reading of the lines that prove it, given as evidence; "unsure" is a valid answer. For an idea, check its facts and whether it already exists.
${settled ? `\nAlready decided by the owner, so not a problem in itself:\n${settled}\n` : ''}
${shown(b)}`,
{ label: `skeptic:${i + 1}`, phase: 'Check', schema: VERDICTS })))

const claims = [], plantResults = []
batches.forEach((b, i) => {
  const verdicts = checked[i]?.verdicts ?? []
  const said = (c) => verdicts.filter((v) => v.id === c.id)
  // Anything but the right answer to any planted claim costs the batch its trust: no answer, "unsure", or a wrong
  // answer beside the right one.
  let failed = false
  for (const c of b.filter((c) => c.truth !== undefined)) {
    const right = c.truth ? 'confirmed' : 'refuted'
    const answers = said(c).map((v) => v.verdict)
    const verdict = answers.find((v) => v !== right) ?? answers[0] ?? 'none'
    if (verdict !== right) failed = true
    plantResults.push({ skeptic: i + 1, title: c.finding.title, truth: c.truth, verdict })
  }
  for (const c of b) {
    if (c.truth !== undefined) continue
    const answers = said(c), both = answers.some((v) => v.verdict !== answers[0].verdict)
    claims.push({ ...c.finding, id: c.id, mission: c.mission, verdict: both ? 'unsure' : answers[0]?.verdict ?? 'unchecked', evidence: answers.map((v) => v.evidence).join('\n'), skeptic: i + 1, trusted: answers.length > 0 && !both && !failed })
  }
})

const reader = await agent(`Read every result below in full. It is one wave of a survey of a repository; the copy surveyed is ${snapshot}. Open no files; start no agents.

1. Merge the claims that share a cause into problems, bugs and ideas apart. Name every claim by its id; leave out only those refuted with trusted true. For each problem give its consequence and the strongest case against it. A claim with trusted false was not reliably checked: say so.
2. Name what nobody tried: methods, areas and assumptions no mission covered, the most surprising first, each with why it might matter.

Missions that came back empty: ${gaps.join(', ') || 'none'}.

MISSIONS
${JSON.stringify(back.map(({ id, area, method, result }) => ({ id, area, method, checked: result?.checked, notChecked: result?.notChecked, unfinished: result?.unfinished })), null, 1)}

CLAIMS
${JSON.stringify(claims, null, 1)}`, { label: 'reader', phase: 'Read', schema: READER }).catch(() => null)

const out = { missions: back, claims, plants: plantResults, reader }
if (spotter) {
  const known = new Map(batches.flat().map((c) => [c.id, { id: c.id, title: c.finding.title, planted: c.truth !== undefined, truth: c.truth }]))
  const ids = (await spotting)?.ranking ?? []
  const ranking = ids.map((id) => known.get(id)).filter(Boolean)
  // The chance that a planted claim ranks above a real one; 0.5 is guessing. A ranking that is not of every
  // claim, once each, measures nothing.
  let above = 0, pairs = 0
  ranking.forEach((c, i) => ranking.slice(i + 1).forEach((d) => { if (c.planted !== d.planted) { pairs++; if (c.planted) above++ } }))
  const whole = new Set(ids).size === known.size && ranking.length === known.size
  out.spotter = { chance: whole && pairs ? above / pairs : 'not measured', ranking }
}
return out
