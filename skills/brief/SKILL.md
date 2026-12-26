---
name: brief
description: >
  Write the prompt for a subagent or workflow agent. Fire on your own before
  launching one with a prompt written from scratch, and when editing a saved
  agent template. Not for looking up a single fact.
license: MIT (checkable done, positive wording and the no-op test adapted 2026-12-26 from github.com/mattpocock/skills @688f28b, writing-for-agents, (c) 2026 Matt Pocock; see LICENSE)
---

# Brief

The agent starts with nothing from this conversation. What you overlooked, it
will probably overlook too, unless the brief sends it looking.

## First

1. **Use the saved template** if the job has one (`/build`'s task reviewer,
   the plan critiques in `writing-plans`). Fill it in; do not rewrite it.
2. **Name the assumption** that would make the result useless if it is wrong.
   If one command settles it, settle it now. Otherwise it goes in part 3.

## The six parts

1. **Goal.** What to produce, and what it will be used for.
2. **Where to look.** Exact paths, and the commit if the files can change.
   Then one place to search beyond them, by topic: "search the whole ledger
   for the Workflow tool", not only "read rulings 12 to 15".
3. **What is open.** The assumption from step 2, any change nobody has
   reviewed, and Claude's own rulings: each may be overturned with evidence.
   The owner's rulings are closed; if a file shows one rests on a false
   premise, the agent reports that and does not act on it.
4. **Done.** A condition the agent can check, covering every item: "each of
   the 12 findings reproduced, fixed or declined with a reason", not "address
   the findings".
5. **Limits.** Where it may write, what it must leave alone, and whether it
   may start agents or background work.
6. **Report.** Its shape, evidence for each claim (a path and line, or a
   command and its output), and what it could not check. When it is looking
   for problems, say that finding none is a valid result.

If you want its own judgment, leave out the answer you expect. Say what the
work rests on, never what you think it will find.

## Then cut

- Delete each sentence that would not change what the agent does.
- Say what to do. Keep a "do not" for hard limits only.
- Say each thing once.

## When it comes back

- Check the claim that matters most yourself before you repeat it.
- If it missed something, reread the brief before blaming the agent. When the
  brief was at fault, fix the template, or replace the example below if the
  new one teaches more. Keep one example.

## Example

Three executing critiques of one plan, 2026-12-26. The plan launched a
workflow from a folder the Workflow tool refuses, which an older ledger entry
recorded. None of the three briefs named that entry.

- **Critiques 1 and 2 missed it.** The second was told "Ruled points are not
  findings", with no exception.
- **Critique 3 found it.** Its brief let it overturn Claude's rulings with
  evidence, pointed at the one change nobody had reviewed, and asked it to
  check the launch against the tool's own rules.

One case, and the launch step had changed in between, so it suggests the
wording mattered and does not prove it.
