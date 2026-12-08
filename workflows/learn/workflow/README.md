---
commissioned-by: spacedock@0.28.0
entity-type: change
id-style: slug
entity-label: change
entity-label-plural: changes
trunk: main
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

Frontmatter: `title`, `status`, `started`, `completed`, `verdict` (`PASSED` kept, `REJECTED` reverted), `rests_on` (the `LEARNING.md` entries, by task slug), `expects` (one number and its direction: `minutes`, `returns`, `gate_attempts` or `findings`), `after` (how many closed tasks before it is read; five by default), `baseline` (the key of the last `LEARNING.md` entry when the trial began), `task` (the development task that made the change).

## Stages

### `proposed`

The first officer puts the change to him as one Question (PROTOCOL 6).

- **Outputs:** `## Change`: the exact line and file, and what it replaces or which `Hurt:` it answers; `rests_on`, `expects`, `after`.
- **Gate content:** the `## Change` section. His approval files the change as a development task (or, when it is more than one line, as a plan) and starts the trial once that task is done.
- **Bad:** two changes in one; a rule added with no line removed and no pain named; a change to how the numbers are computed or to the closing hook slipped in as an ordinary change.

### `trial`

The change is in force and tasks run under it. One trial at a time per project.

- **Outputs:** `baseline` recorded when it begins; after `after` closed tasks, `learn.py numbers --since <baseline>` beside what the change expected.

### `closed`

Terminal. `verdict: PASSED` when the expected number moved, none got worse and no task came back: the change stays. `verdict: REJECTED` otherwise: the change is reverted by a development task and the numbers are written here. Either way one line goes under `## Kept` or `## Reverted` of `LEARNING.md`.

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
