---
commissioned-by: spacedock@0.28.0
entity-type: plan
id-style: slug
entity-label: plan
entity-label-plural: plans
trunk: main
extensions: [progress]
state: .spacedock-state
stages:
  defaults:
    concurrency: 1
    worktree: false
  states:
    - name: intent
      initial: true
      gate: true
    - name: cut
      gate: true
    - name: filed
      terminal: true
---

# Planning workflow

A repository adopts this file as `docs/plan/README.md`. One plan takes one goal from the Captain's words to a few small tasks that can each be built and accepted alone. Every stage is the first officer's own work with him; nothing is dispatched. What binds: PROTOCOL.md at the plugin root.

## Stages

### `intent`

The first officer restates what he wants and he confirms it (PROTOCOL 4).

- **Outputs:** `## Intent` in the plan: the outcome in his words with where and when he said them; for whom and the example he gave; what he would do or see to say yes; the bound (time, cost, deadline) or "he set none"; what he does not want.
- **Gate content:** the `## Intent` section. His approval means the understanding is right and cutting may start.
- **Bad:** a solution, a data model or a date.

### `cut`

The goal is cut into the fewest tasks that each ship something he can accept.

- **Outputs:** `## Tasks`: each with one outcome, how it is proved, and what it waits for; the first one small enough to finish in a day. Where something has to be seen to be judged, a clickable mock-up before any build.
- **Gate content:** the `## Tasks` list. His approval files each task in the development workflow (`spacedock new`), and the plan is `filed`.
- **Bad:** a task whose proof is "tests pass"; more than seven tasks.

### `filed`

Terminal. The tasks exist in the development workflow and the plan links them.

## Plan template

```yaml
---
title: Plan name here
status: intent
started:
completed:
---

## Intent

## Tasks
```
