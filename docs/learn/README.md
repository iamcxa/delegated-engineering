---
commissioned-by: spacedock@0.28.0
entity-type: change
id-style: slug
entity-label: change
entity-label-plural: changes
trunk: main
extensions: [progress]
state: .spacedock-state
stages:
  defaults:
    concurrency: 1
    worktree: false
  states:
    - name: proposed
      initial: true
      gate: true
    - name: trial
    - name: closed
      terminal: true
---

# Learning workflow

A repository adopts this file as `docs/learn/README.md`. One change is one smallest change of how the work is done: one line of a skill, a workflow page or PROTOCOL.md added, changed or removed. It starts from entries of the project's `LEARNING.md`, which every development task writes at its `learn` stage, or from cards the nightly pass read, and it ends kept or reverted on a number. What binds: PROTOCOL.md at the plugin root.

The loop: a plan is cut into tasks; a task is built, verified and recorded; records become a change; an accepted change is itself planned and built like any other work, and the next plans and tasks run under it.

## Schema

Frontmatter: `title`, `status`, `started`, `completed`, `verdict` (`PASSED` kept, `REJECTED` reverted), `rests_on` (the `LEARNING.md` entries by task slug, or cards of the other workflows as `<workflow>/<slug>`), `expects` (one number and its direction: `minutes`, `returns`, `gate_attempts` or `findings`), `after` (how many closed tasks before it is read; five by default), `baseline` (the key of the last `LEARNING.md` entry when the trial began), `task` (the development task that made the change).

## Stages

### `proposed`

Before convening anything the first officer compares the change's paths with what PROTOCOL keeps his: PROTOCOL.md, `scripts/learn.py`, `hooks/`, `workflows/learn/` and a hard stop (H1 to H5). A change that touches any of them is taken to him at `proposed` as one Question (PROTOCOL 6), with no council. The comparison is made at intake and again before a ruling is applied: a change that touches any of them is applied from no council answer, whatever it was, and goes to him as one Question. Any other change is put to the council (PROTOCOL 12), which rules it in his place. Its card names the change in `asked_by` as `learn/<slug>` and has two fixed options, written by the first officer: A, adopt for trial; B, decline.

- **Outputs:** `## Change`: the exact line and file, and what it replaces or which `Hurt:` it answers; `rests_on`, `expects`, `after`.
- **Gate content:** the `## Change` section. A yes (his, or the council's ruling for A) files the change as a development task (or, when it is more than one line, as a plan). The first officer, not the quote, chooses the command by the option ruled.
  - Adopt (A, and only A): `spacedock gate record <change> --decision approve --actor agent:first-officer --reason "<the council ruled it in his place>" --conn-quote "<the ruling line of the card>" --conn-source "docs/council/<slug>.md" --consume --workflow-dir docs/learn`. The pull request that builds the change is left ready for his merge (the review workflow's `closed`).
  - Decline (B), three commands in order: `spacedock gate record <change> --decision hold --actor agent:first-officer --reason "<the council declined it>" --conn-quote "<the council's ruling line>" --conn-source "docs/council/<slug>.md" --workflow-dir docs/learn`; then `spacedock status --set <change> verdict=REJECTED --workflow-dir docs/learn`; then `spacedock status --archive <change> --workflow-dir docs/learn`. That leaves the card retired under `_archive/` with `status: proposed`, `verdict: REJECTED`, the hold and the ruling line on it. It was never in force, so nothing is reverted and the `closed` stage (a built change, kept or reverted) does not apply to it.
- **Bad:** two changes in one; a rule added with no line removed and no pain named; a change to how the numbers are computed or to the closing hook slipped in as an ordinary change.

### `trial`

The change is approved and, once built, in force; tasks run under it. One trial at a time per project. The approval already sets `status: trial`, but the trial has not begun while `task` and `baseline` are empty: the change is approved and not yet built. When its development task is done, `task` and `baseline` are written and the trial begins; `after` counts from there.

- **Outputs:** `task` and `baseline` recorded when the development task is done; after `after` closed tasks, `learn.py numbers --since <baseline>` beside what the change expected.

### `closed`

Terminal. `verdict: PASSED` when the expected number moved, none got worse and no task came back: the change stays. `verdict: REJECTED` otherwise: the change is reverted by a development task and the numbers are written here. Either way one line goes under `## Kept` or `## Reverted` of `LEARNING.md`.

## The nightly pass

Run by hand, one day at a time, by a fresh worker who did none of that day's work. There is no schedule yet. For the day `<yyyy-mm-dd>` it reads:

- **Cards changed that day.** In each of the plan, council and review workflows, the card folder is the `entity_dir` printed by `spacedock status --boot --json --workflow-dir <dir>`. The candidates are the plan, council and review cards named by `git log --since '<day> 00:00:00' --until '<day> 23:59:59' --name-only` in that folder's repository (commit time at or after 00:00:00 and before 24:00:00 of the day in the machine's local time; a commit at 00:00:00 of the next day is not in it). Each is read as committed at the day's end (`git log --until '<day> 23:59:59' -1` for its path).
- **The day's Progress questions**, each with what the chosen option meant, not its letter. Read the host's record, `~/.local/state/paseo-progress/<worktree name>-<first 8 hex of the SHA-1 of the absolute worktree path>/progress.jsonl` (JSON lines): a `question.ask` line holds `id`, `title` and `options` (each with `letter` and `label`), a `question.answer` line holds `id` and `choice`, and both carry a `ts` in UTC and a `ws`. An answer is tied to its question by the pair `ws` and `id` (an ask with no `ws` serves every workspace), taking the latest `question.ask` with that pair before the answer; an answer whose question cannot be tied to one ask is listed with no meaning claimed. Take the questions answered that day (the day's bounds in local time) and the meaning from the `label` of the option whose `letter` is the `choice`. `paseo-progress show` is only the fallback: it prints an answered question as title and letter, so take the option text from the card that cites it. A question whose meaning cannot be read is listed with none claimed. A day with none is fine.
- **Memory files written that day on this machine** (by modification time) in the host's project memory folder. None is fine.

A candidate is **finished** when it is under `_archive/`, or its `status:` is a terminal stage of its workflow page, or its body holds a verdict line (a line starting PASS, PASSED, REJECT or REJECTED under `## Verdict`, or such a whole sentence in the last paragraph, or its last paragraph says it merged, as a line `Merge ... merged as <7-40 hex>`), whatever its `status:` says. It is **returned** when the last gate `decision:` recorded on it that day is `revise`. A card deleted that day and not moved to `_archive/` is **removed**, listed and not judged. A card none of these decides is written under `Skipped:` with the reason, never dropped.

The digest is `daily/<yyyy-mm-dd>.md` in the learning workflow's card folder, under 80 lines: what finished, returned and removed (`<workflow>/<slug>`), the questions and memories read, then one `Hurt:` line for each pain (the pain, the record it quotes, the pieces it shows on) and the `Skipped:` lines. A day with nothing finished gets one line and no change. It is not a card, and `spacedock state commit` refuses a path, so it is committed with plain git in that folder's repository and pushed to that checkout's remote. Where the checkout has no remote, the pass says so in its report and the commit stays local.

When the same pain shows on two or more pieces, the pass opens at most one change at `proposed` with `spacedock new <slug> --workflow-dir <learn dir>`: `rests_on` names those cards as `<workflow>/<slug>`, `expects` and `after` stay empty, and `## Change` is written; the card is committed with `spacedock state commit <slug> --workflow-dir <learn dir>`. It opens none when an open change already answers that pain. A trial already running does not stop it: the change waits at `proposed` for the council, or for him when it touches what PROTOCOL keeps his (see `proposed`).

If `daily/<yyyy-mm-dd>.md` already exists, the pass stops: no second change, and the digest is not rewritten.

## Change template

```yaml
---
title: Change name here
status: proposed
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
