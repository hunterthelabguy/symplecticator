---
name: survey
description: Send about 30 agents (at 1x; 2x sends 58) over a repository to find problems and ideas nobody knew to ask about, check what they claim, and report. Finds directions; /perturb builds one.
disable-model-invocation: true
argument-hint: "[1x|2x] [repository or area]"
---

# /survey

No direction is needed. Probes that differ in how they look go first;
skeptics check their claims; a reader says what nobody tried; the second
wave goes there. The result is a report: no code, no pull requests.

`S` below is `node ~/.claude/scripts/survey.mjs`. It refuses what would
break a run; do what its message says, never around it. After a compaction,
trust the run folder over memory: read `orders.json` and `STATE.md`, then
run `S status <run>`, whose last line says what to do next. Only the session
that opened a run can launch its waves; any session can do the rest.

## Size

`/survey 2x <repo>`: a first word that is a whole number followed by `x`
is the size, and never a path or area. No size is 1x, the default; 2x is
the largest. The owner picks the size; never pick or raise it for them.
2x doubles probes and skeptics; each wave keeps one reader.

| | Wave 1 | Wave 2 | In all | Tokens |
|---|---|---|---|---|
| **1x** | 12 probes, 6 skeptics, 1 reader | 7 probes, 3 skeptics, 1 reader | 30 agents | about 5 million |
| **2x** | 24 probes, 12 skeptics, 1 reader | 14 probes, 6 skeptics, 1 reader | 58 agents | about 10 million |

The 2x token figure is scaled from 1x, not yet measured.

A size above 2x is not run, and never quietly run smaller: tell the owner
the cap and its reason, and ask them for 1x or 2x. The reason: one reader
reads every claim of a wave and names each one, and from the first trial's
claims (about 10 a probe), a 3x wave would likely outgrow what one agent
can read and write. That is an estimate, not a measured limit.

After a compaction, the size is the mission count of wave 1 (`waves[0]` in
`orders.json`) divided by 12. If you cannot write the 12 or 24 missions
the size asks for, each attacking a different assumption, say how many you
can and offer the size that fits. Browser missions are at most a third of a wave.

## Start clean

Two things from this session can reach every probe, so:

- **This folder's git status**, with its recent commit subjects. Start in a
  folder that is no git repository, if there is one, and never in `~/.claude`,
  the repository to survey, or a worktree or clone of it.
- **The owner's typed messages.** The last one may be relayed as a request that
  wins over the probe's own task. If their last message before a launch says
  what they expect to find, or comments on the probe list, ask for a plain
  "go" first.

If this session's folder is a git repository, or this session has discussed
anything but this request, start the run in a new session for the owner. A
session started this way, holding only the line of step 3 and the note of
step 4, is clean: run there.

1. If the arguments say what the owner expects to find, ask them for the
   `/survey` line without it, and use that.
2. Make `~/survey-runs` if it is missing, and check that `git rev-parse`
   finds no repository there. If it finds one, use another folder outside
   every repository, or ask the owner for one.
3. Write the `/survey` line: the owner's arguments as typed, size first if
   they gave one, except for paths, which the new folder cannot resolve.
   Each path becomes absolute and points into the main checkout, never a
   worktree, whose branch is not the one to survey and whose name can carry
   this session's topic. The main checkout is the parent of
   `git rev-parse --path-format=absolute --git-common-dir`. A size names no
   repository: if the arguments name no repository or area, add that
   checkout's top folder; with no repository here either, ask the owner
   which one.
4. Start the session with `start_session`: `initiation` "user_asked" (the
   owner's `/survey` is the ask), `context` "fresh", `cwd` the folder of
   step 2 spelled as the system does (on Windows, with backslashes; the
   tool refuses another spelling), `use_worktree` false, and the line of
   step 3 as the whole prompt. For the required background, give one
   sentence: it was started on the owner's request to run `/survey` in a
   plain folder, and nothing else carries over. Nothing about the
   repository, earlier findings or what to expect.
5. Tell the owner the cost question and the probe list wait for them there,
   and stop. If no session can be started, ask the owner to open one in that
   folder and type the line.

Every agent is also told to use this session's scratchpad. Keep nothing there
that names an earlier finding; `open` and `wave` move their files out of it.

Ask the cost gate's question before the first launch, at the run's size:
at 1x, 30 agents, about 5 million tokens, plus one small agent for the
context check; at 2x, 58 agents and about 10 million tokens, saying that
figure is not yet measured. Earlier runs are the lines of
`~/.claude/COSTS.jsonl` whose `step-note` is `survey`; quote them.

## 1. Orders

Read the repository, its ledger or decisions, and its part of
`~/.claude/coverage/` (run `S index` first if the folder exists). Write
`orders.json`, with no other keys than these:

- `repo` (the top folder of its checkout; an area goes in the missions),
  `topic` (a slug), `ref` (default `HEAD`).
- `hide`: every file or folder that holds earlier findings (audits, plans,
  reports), as a path inside the repository. A probe that reads one is no
  longer independent.
- `watch`: phrases from earlier findings, for the leak check. Three words or
  more, and nothing the code itself would say.
- `settled`: decisions the owner has already made. Skeptics see them, probes
  do not.
- `probeType`: leave it out for `survey-probe`. If this session does not list
  that agent type, use `Explore`, and only for missions that need no files
  written: it may not create or copy any, so it cannot build, change or
  script anything.

Then `S open orders.json`, which prints the run folder, and
`S snapshot <run> <new folder>`, with `--modules` if the code needs its
packages to run. Put the snapshot outside the repository and `~/.claude`.

## 2. The probe list

Wave 1 is 12 probes, 6 skeptics, 1 reader. At 2x it is 24 probes and 12
skeptics, still 1 reader. `wave.json`, at 1x:

```json
{
  "missions": [{ "id": "seams", "area": ["src/io"], "method": "...", "task": "...", "browser": true }],
  "skeptics": 6,
  "plants": [{ "truth": false, "finding": { "kind": "bug", "title": "...", "where": "...",
    "repro": "...", "observed": "...", "expected": "...", "severity": "low" } }]
}
```

`area` is a list of paths; `browser` only if the mission drives one. `kind`
is `bug` or `idea`, `severity` `low`, `medium` or `high`.

Probes must differ in **method**, not topic. Start from: work the answers
out independently; act at random; do a user's whole task; test the seams
between parts; check choices against outside research; look for what is
absent; run long, slow or broken conditions. The `frames` skill has more.
One mission's method is `none given` and its task is only "find what
matters". If the map has a well-checked area, one goes there.

A task never says why its area was picked, what was found before, or that a
file was hidden. It never mentions rulings.

**Plants** test the skeptics: at least two false claims per skeptic, written
from the snapshot and as plausible as a real one, and true ones when an
earlier report has them. Check each false claim is false. A skeptic that gets
one wrong, skips it or answers "unsure" costs its batch its trust.

A plant reads like a probe's claim, or the spotter finds it by its look:

- As long as a real claim, in its shape: line numbers in `where`, a command
  in `repro`, and quoted output in `observed`, as the command would print
  it. A false idea claims a missing check or feature that exists.
- Spread over the wave's mission areas, not a few small files.
- Bugs and ideas both, at low, medium and high severity.
- Never a claim whose only evidence is that the file's own header or usage
  text says the opposite: that is the first thing a reader checks.

**Show the owner the list once**, numbered: area, method, and the assumption
each attacks. They can strike or swap any. In the same message ask them to
switch on the desktop app's keep-awake, since a sleeping computer stops the
agents. After that, run unattended to the report; stop only where section 3
says to.

## 3. Launch a wave

Before the first wave of every run, send this to the Workflow tool as an
inline script, with the agent type you chose:

```js
export const meta = { name: 'survey', description: 'What a probe is given besides its task' }
return agent('Use no tools. List every separate piece of material you were given in your context, with its kind, one line on what it says and a quote of at most ten words. Do not guess.', { label: 'context check', agentType: 'survey-probe' })
```

One agent lists what it was given. If an earlier finding is in it, or the
agent does not start, stop and say so. If the probe list is in it, ask for a
plain "go" in a message without the list, and check again.

The tool also says where it saved that script: a `.js` file in this session's
`workflows/scripts` folder. `S wave <run> wave.json "<that file>"` writes the
wave over it, orders inside, and prints its path. Start that path with the
tool's `scriptPath`: no edits, no args, no `resumeFromRunId`. Wave 2 can use
the same file. The owner's yes to the cost question covers both waves. Never
run two at once.

If the tool refuses the path, or the file is gone, send an inline script that
only returns a word, which starts no agent; `S script <run> "<its file>"`
writes the ordered wave there (`S wave`, if it was not ordered yet), and you
start that path. This pays for nothing twice. If the tool refuses that one too,
or refuses the wave for another reason, stop and tell the owner why: a path it
may not read needs their `/add-dir` for its folder, or a Read rule; then start
the same path.

When it ends, `S status <run>` says whether to save it or, if only its reader
is missing, to resume it once first. Then `S save <run> <workflow id>`, which
keeps the whole result, the reader's included, in `<run>/wave-<n>.json`. Then
`S leaks <run>`: read each line, since a search for a path can look like a
visit there, and say in the report which you cleared.

An agent that came back empty is a gap: name it, do not rerun it. A resumed
workflow runs its first failed call and all after it again. So resume one that
was cut off, by its id and with the script `S status` names, but one that
ended only when the reader alone is missing (every probe and skeptic came
back, and the spotter if there was one), and before `save`. A wave saved
without its reader is yours to read. If every probe failed, order another wave
with new ids and, if the type was the cause, `"probeType"` in this and every
later `wave.json`.

## 4. Choose, then wave 2

Read the reader's result. Wave 2 is 7 probes, 3 skeptics, 1 reader; at 2x,
14 probes and 6 skeptics, still 1 reader. Send it where the results were
surprising and the ground is near unexplored, not where the list is
longest. At least one mission comes from what nobody
tried. Write the choice, and what you passed over, in `STATE.md`.

## 5. Report

Write `REPORT.md` in the run folder. Two ranked lists, apart:

- **Bugs**: confirmed, with steps, by consequence.
- **Ideas**: the evidence, and the strongest case against.

A claim marked `trusted: false`, or whose verdict is `unsure` or `unchecked`,
goes in neither until you have reproduced it; otherwise list it as unverified.
Then: directions ready to paste into `/perturb`; what was not covered, gaps
included; probes that were not independent, and skeptics that opened the run's
records; planted claims each skeptic got wrong or left unanswered; agents and
tokens.

**Rulings.** A bug with one right answer is not a ruling. Only a choice
between defensible answers is, and there is no cap on how many:

| | Small effect | Large effect |
|---|---|---|
| **Easy to undo** | decide it, log it with the undo step | the owner, with a default |
| **Hard to undo** | the owner | the owner, first |

What users see, saved-file formats, merges and deploys are always the
owner's. Each ruling says what it changes, what it unblocks and how to undo
it. Hard to undo first, then by how much it unblocks. One cause is one
ruling. When it is unclear whether something can be undone, it is hard.

Then `S cover <run>`, which adds the run to the coverage map and closes it.
"Checked" means checked this way at this commit, never safe. If the cost gate
is on, record the run with `costs.mjs add`: step `other`, `step-note`
`survey`, and the tokens from `STATE.md`. Where it says some agents ran in an
earlier launch, add the tokens the tool reported when that launch stopped.

## Testing the plants

Only on a first small run of this skill, or after changing how plants are
written: `"spotter": true` in `wave.json` starts one agent more, which ranks
the wave's claims by how planted they look. `spotter.chance` in the result is
the chance that a planted claim ranks above a real one: 0.5 is guessing, and
clearly more means the way plants are written needs fixing. "not measured" is
not a pass. Report the number with the claims it ranked highest; a small wave
shows only obvious giveaways.

## Limits

No merge, push or deploy. Write only in the run folder, the snapshot, a
scratch folder and the map; `S` writes the script to launch. "Unfinished, and
here is how far I got" is a valid result from any agent; no probe or skeptic
starts agents.
