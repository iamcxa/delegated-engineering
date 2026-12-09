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

A repository adopts this file as `docs/learn/README.md`. One change is one smallest change of how the work is done: one line of a skill, a workflow page or PROTOCOL.md added, changed or removed. It starts from entries of the project's `LEARNING.md`, which every development task writes at its `learn` stage, and it ends kept or reverted on a number. What binds: PROTOCOL.md at the plugin root.

The loop: a plan is cut into tasks; a task is built, verified and recorded; records become a change; an accepted change is itself planned and built like any other work, and the next plans and tasks run under it.

## Schema

Frontmatter: `title`, `status`, `started`, `completed`, `verdict` (`PASSED` kept, `REJECTED` reverted), `rests_on` (the `LEARNING.md` entries, by task slug), `expects` (one number and its direction: `minutes`, `asked`, `returns` or `findings`), `after` (how many closed tasks before it is read; three by default), `baseline` (the key of the last `LEARNING.md` entry when the trial began), `task` (the development task that made the change).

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

- **Outputs:** `task` and `baseline` recorded when the development task is done; after `after` closed tasks, run `python3 scripts/learn.py numbers LEARNING.md --since <baseline>` and set the result beside the change's `expects`.

### `closed`

Terminal. `verdict: PASSED` when the expected number moved and none got worse: the change stays. `verdict: REJECTED` otherwise: the change is reverted by a development task and the numbers are written here. Either way one line goes under `## Kept` or `## Reverted` of `LEARNING.md`.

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
after: 3
baseline:
task:
---

## Change
```
