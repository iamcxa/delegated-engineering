---
commissioned-by: spacedock@0.28.0
entity-type: change
id-style: slug
entity-label: change
entity-label-plural: changes
trunk: main
extensions: [progress]
state: .spacedock-state
generated-from: delegated-engineering@0.14.0
input-carries: ["title", "rests_on", "expects"]
input-from: ["person"]
output-results: ["PASSED", "REJECTED"]
output-hands-back: "the change kept or reverted, with one line under Kept or Reverted of LEARNING.md, or a declined proposal archived with its ruling"
description: "One smallest change of how the work is done, ended kept or reverted on a number."
load:
  - file: "${{ plugin }}/PROTOCOL.md"
  - skill: "delegated-engineering:learn"
on:
  workflow_dispatch: {}
inputs:
  title:
    description: "The change, in one line."
  rests_on:
    description: "The LEARNING.md entries or cards it starts from."
  expects:
    description: "One number and its direction."
outputs:
  results: ["PASSED", "REJECTED"]
  description: "the change kept or reverted, with one line under Kept or Reverted of LEARNING.md, or a declined proposal archived with its ruling"
stages:
  defaults:
    concurrency: 1
    worktree: false
  states:
    - name: proposed
      description: "He rules on what PROTOCOL or this page keeps his; the council rules on the rest unless a settling run archives it first."
      initial: true
      gate: true
      calls: "council"
      wait: true
      on-result: ["ruled=next", "his=next", "unavailable=next"]
      with:
        title: "the change's title"
        asked_by: "learn/<slug> of this change"
    - name: trial
      description: "The change is approved; once built it is in force and tasks run under it."
    - name: closed
      description: "Kept or reverted on the evidence; a revert is a development task."
      terminal: true
      calls: "dev"
      wait: false
      with:
        title: "the revert, in one line"
---

# Learning workflow

A repository adopts this file as `docs/learn/README.md`. One change is one smallest change of how the work is done: one line of a skill, a workflow page or PROTOCOL.md added, changed or removed. It starts from entries of the project's `LEARNING.md`, which development tasks without an anchor write at their `learn` stage, from a debrief over named days, or from the learning run, and it ends kept or reverted. What binds: PROTOCOL.md at the plugin root.

The loop: a plan is cut into tasks; a task is built, verified and recorded; records become a change; an accepted change is itself planned and built like any other work, and the next plans and tasks run under it.

## Schema

Frontmatter: `title`, `status`, `decider` (`captain` or `council` for a waiting proposal), `decide_by` (only a real date, `yyyy-mm-dd`), `started`, `completed`, `verdict` (`PASSED` kept, `REJECTED` reverted), `rests_on` (the `LEARNING.md` entries by task slug, or cards of the other workflows as `<workflow>/<slug>`), `expects` (one number and its direction: `minutes`, `returns`, `gate_attempts` or `findings`), `after` (how many closed tasks before it is read; five by default), `baseline` (the key of the last `LEARNING.md` entry when the trial began), `task` (the development task that made the change).

## Stages

### `proposed`

Before convening anything the first officer compares the change's paths with what PROTOCOL keeps his: PROTOCOL.md, `scripts/learn.py`, `hooks/`, `workflows/learn/` and a hard stop (H1 to H5). A change that touches any of them is taken to him at `proposed` as one Question (PROTOCOL 6), with no council. The comparison is made at intake and again before a ruling is applied: a change that touches any of them is applied from no council answer, whatever it was, and goes to him as one Question. Any other change is put to the council (PROTOCOL 12), which rules it in his place. Its card names the change in `asked_by` as `learn/<slug>` and has two fixed options, written by the first officer: A, adopt for trial; B, decline.

- **Outputs:** `## Change`: the exact line and file, and what it replaces or which `Hurt:` it answers; `rests_on`, `expects`, `after`.
- **Gate content:** the `## Change` section. A yes (his, or the council's ruling for A) records the adopted change for a first officer to file as a development task, or as a plan when it is more than one line. The first officer chooses the command by the option ruled.
  - Adopt (A): first run `spacedock gate prepare <change> --question "<the adoption question>" --artifact <card> --summary "<the change>" --workflow-dir docs/learn`. Then run `spacedock gate record <change> --decision approve --actor agent:first-officer --reason "<the council ruled it in his place>" --conn-quote "<the ruling line of the card>" --conn-source "docs/council/<slug>.md" --consume --workflow-dir docs/learn`. The pull request that builds the change is left ready for his merge (the review workflow's `closed`).
  - Decline (B): first run the same `spacedock gate prepare` command. Then run `spacedock gate record <change> --decision hold --actor agent:first-officer --reason "<the council declined it>" --conn-quote "<the council's ruling line>" --conn-source "docs/council/<slug>.md" --workflow-dir docs/learn`; then `spacedock status --set <change> verdict=REJECTED --workflow-dir docs/learn`; then `spacedock status --archive <change> --workflow-dir docs/learn`. That leaves the card retired under `_archive/` with `status: proposed`, `verdict: REJECTED`, the hold and the ruling line on it. It was never in force, so nothing is reverted and the `closed` stage (a built change, kept or reverted) does not apply to it.
- **Bad:** two changes in one; a rule added with no line removed and no pain named; a change to how the numbers are computed or to the closing hook slipped in as an ordinary change.

### `trial`

The change is approved and, once built, in force; tasks run under it. Several changes may be in force together. Judge each on its own pain during its own trial window. The approval already sets `status: trial`, but the trial has not begun while `task` and `baseline` are empty: the change is approved and not yet built. When its development task is done, `task` and `baseline` are written and the trial begins; `after` counts from there.

- **Outputs:** `task` and `baseline` recorded when the development task is done; after `after` closed tasks, `learn.py numbers --since <baseline>` beside what the change expected. Entries written before `returns` counted rejected rounds keep the old count (entries into build after the first), so a trial that spans that change compares the median on a common basis, not across the two.

### `closed`

Terminal. Set `verdict: PASSED` when the pain did not recur in the next `after` closed tasks and nothing measured got worse. Set `verdict: REJECTED` when that pain recurred or something measured got worse, and file a development task to revert the change. Write the evidence and the numbers here. Either way one line goes under `## Kept` or `## Reverted` of `LEARNING.md`.

## Where a change lands

In this plugin's own repository (its root has `.claude-plugin/plugin.json` named `delegated-engineering`) a change is made where it is written, and nothing in this section applies. In any other project a change at `proposed` lands in one of two places.

- **The project's own way of working.** A line added, changed or removed in its root `AGENTS.md` or `CLAUDE.md`, built as a development task there; the council or the Captain rules it as above.
- **A plugin path** (a skill, a workflow page, `PROTOCOL.md`, a script, a hook). It is never changed in the project, whose pages are rewritten at upgrade. It goes to the Captain as one Question (PROTOCOL 6), because opening anything upstream is an outward action (H2). On his yes the project's agent opens a pull request on `iamcxa/delegated-engineering` from a fork, after `python3 -B -m unittest discover -s scripts -p 'test_*.py'` passed on it. The pull request carries no name, machine path, tracker id or record of the project; the `Hurt:` lines it answers are quoted without them. When it cannot open one (no fork, the tests fail, the change is more than one line), it opens an issue there with the same evidence.

## Settling proposals

In a project that lists `anchor` for development or planning, `de learn next` starts one fresh Paseo run. If the project already has a run in progress, it prints the same schedule ID and whether the run is working or waiting for permission. A question to the Captain is held by an asker: one small agent started for that question, in a workspace of its own, with the project's main checkout as its folder. It waits there, his press reaches it, and it records the answer and applies it. The committed record is the result.

Check the current rules, the work in flight and the distinct tasks where the pain showed up. Write the exit and its reason under `## Proposal exit` on the proposal and commit before archiving it. Each proposal takes one exit:

- **Adopted.** Record the approval and advance to `trial`. Leave the build for a first officer.
- **Declined by the council.** Record the hold, set `verdict: REJECTED` and archive.
- **Answered or stale.** Quote the current rule and its path when it already covers the proposal. For stale evidence, say what changed and made the proposal moot. Archive.
- **In flight.** Name the task already doing the work and archive.
- **Seen once.** If fewer than two distinct tasks show the pain, put the pain and its source on one line in `seen-once.md` in the learning records. Commit that list and archive the proposal. A second case can open another proposal that names this record.
- **The Captain's choice.** Leave it at `proposed` with the asker's workspace, question ID, ask time and asker under `## Progress decision`. Apply A as adoption and B as retirement. Keep his words verbatim if he gives them. An A with words beyond the letter is read before anything is applied. Read the answer from the same workspace and question. The command applies a recorded B, and an A when the proposal’s title and text match the hash recorded at the ask, with nothing more, whether or not its asker is still there; free words, an A with words, or any other A are held until someone reads them. When the asker does not come up or Progress refuses the question, nothing is asked: the card stays at `decider: captain` with no date. The asker is archived if it is at rest, and otherwise named on stderr.
- **Seven days without his choice.** After the local `decide_by` day ends, record the reason, set `verdict: REJECTED`, commit and archive. A repeat of the pain can open another proposal that names this record. If by then the asker is archived or unknown, or a later Progress run in its workspace dropped the question, he could not answer, and that is not "no choice": clear `decide_by`, keep `decider: captain`, and do not ask it again.

A run applies recorded answers and retires expired questions first, then clears what can be settled from the records. It takes at most one case to the council and asks at most one question. Once a question is answered and applied, or retired, `de learn progress` archives the asker's workspace, only when that agent is not working and waits on no permission, and never by force. Ask at most one learning question per local day across workspaces in the project, counted from the asks in the main checkout's Progress record. Order waiting proposals by any order the Captain recorded, then oldest first. Record `decider` on each waiting proposal; before its ask, keep its reason in the body. Write `decide_by` only for a real date. The ask command sets `decider: captain` and lists the local date reached seven full days after the ask. The Captain can answer through the end of that day. Leave a card with the correct decider, date and reason alone. Keep all run files inside the project.

List the waiting proposals and their decision fields:

```sh
spacedock status --workflow-dir docs/learn --where status=proposed --fields slug,decider,decide_by
```

## Debrief by hand for named days

A fresh worker reads the named local day or range from 00:00:00 on the first day up to, but excluding, 00:00:00 after the last day. Read the commits in each of the plan, development, council and review state checkouts, and record the last commit read in each as `Read to: <workflow> <commit>`. Get each checkout from `spacedock status --boot --json --workflow-dir <dir>` (`entity_dir`). Read changes to cards, answered Progress questions, and project memory files in the same window. For a range still in progress, record the instant the reading started and read no further than that instant.

Progress's `progress.jsonl` pairs `question.ask` and `question.answer` by workspace and ID. Use the latest matching ask before the answer, including an ask with no workspace if it served every workspace. Read the answer's `ts` as an instant and report the option's words alongside any letter. Read memory files by their modification times, in `<$CLAUDE_CONFIG_DIR or ~/.claude>/projects/<project path with slashes and dots replaced by hyphens>/memory`. None is fine.

**What a card is.** Among the paths a commit changed, a card is a `<slug>.md` or `<slug>/index.md` directly in the card folder or under its `_archive/`, never `README.md`; every other path is not read. A card moved into `_archive/` is the same card (read at its new path); a card deleted and added again in one window is read as it stands at the last commit of the window. A card is read as it stands at the last commit of the window; a card that no longer exists there and is not under `_archive/` is **removed**, listed and not judged.

A candidate is **finished** when it is under `_archive/`, or its `status:` is a terminal stage of its workflow page, or its `status:` is `done` whatever the page's stages, or its body holds a verdict line (a line starting PASS, PASSED, REJECT or REJECTED under `## Verdict`, or such a whole sentence in the last paragraph, or its last paragraph says it merged, as a line `Merge ... merged as <7-40 hex>`), or its frontmatter holds a `verdict:` with a value (an empty `verdict:` is not one), or a heading line carries the verdict (`## Verdict: PASSED`), whatever its `status:` says. It is **returned** when the last gate `decision:` recorded on it in the window is `revise` (gate times are UTC: compare instants). A card approved in the window and not yet at a terminal stage is **in progress**: listed in one line and not judged. A card with no `status:` is judged by its verdict alone. A card none of these decides is written under `Skipped:` with the reason, never dropped.

Write `debrief/<yyyy-mm-dd>.md` or `debrief/<first>_<last>.md` in the learning records. Lead with `Worked: <practice> — <verbatim evidence and location> — <pieces>` or `Worked: nothing`. List the cards and what each did, the questions and memories read, and each `Hurt:` with the pain, the record it quotes and the pieces it shows on. Keep each run section under 80 lines. End with the `Read to:` cursors and `Questions to: <UTC instant>`. Commit the digest with plain git in the records checkout and sync it with that checkout’s remote when configured.

When the last day is still in progress write `Status: partial` after the `Worked:` lines. A repeat debrief of the same days reads on from the last cursors. Append a `## Run <UTC instant>` section even if nothing changed. A new piece of evidence can replace the lead before the first `Hurt:` line. Keep earlier evidence below the lead. Verify any recorded commit still exists and is an ancestor before writing. Mark `Status: complete` once the last day is over. A complete digest stops a repeat debrief of those days.

A pain seen on one task goes to `seen-once.md`. When the same pain shows on two distinct tasks, join it to the open proposal that covers it. If there is no such proposal or trial, a debrief may open at most one change at `proposed` with `spacedock new <slug> --workflow-dir docs/learn`, then commit it with `spacedock state commit <slug> --workflow-dir docs/learn`. Keep further evidence in the digest.

## Change template

```yaml
---
title: Change name here
status: proposed
decider:
# decide_by: yyyy-mm-dd
started:
completed:
verdict:
rests_on:
expects:
after: 5
baseline:
task:
---

## Change
```
