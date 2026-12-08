---
commissioned-by: spacedock@0.28.0
entity-type: council
id-style: slug
entity-label: council
entity-label-plural: councils
trunk: main
state: .spacedock-state
stages:
  defaults:
    concurrency: 2
    worktree: false
  states:
    - name: frame
      initial: true
    - name: deliberate
      fresh: true
    - name: rule
    - name: done
      terminal: true
---

# Council workflow

A repository adopts this file as `docs/council/README.md`. One council takes one question the first officer would put to the Captain and either decides it in his place or hands it to him. It decides only what agents could already decide; a ruling of the council is not his word (PROTOCOL 1). What binds: PROTOCOL.md at the plugin root.

## Schema

Frontmatter: `title`, `status`, `started`, `completed`, `asked_by` (the task, review or plan it came from), `risk` (`yes` when the answer touches a risk surface the dev skill lists or what an ADR in force governs), `places` (how many places the answer changes), `undo` (`easy` or `hard`), `options` (how many), `class`, `verdict` (`ruled`, `his`, or `unavailable` when the three members could not be convened), `choice` (the option ruled, or the option recommended to him), `decided` (when the tally ran).

## Stages

### `frame`

The first officer writes the question as he would have asked it.

- **Outputs:** `## Question` (title, question, options, recommendation, background); `## Premises tried`: every premise of the question a command can settle, with the command and what it printed; the four classifier fields; `class` from `python3 ${CLAUDE_PLUGIN_ROOT}/scripts/council.py classify <card>`.
- **Bad:** a premise a command could settle, left untried; a field chosen to get a class; a question asked at a gate or one that narrows a scope, which is his and never comes here.

### `deliberate`

Three fresh members, one from each of three model families, each decide as he would. The class sets the members (`council.py classify` prints them).

- **Outputs:** `## Members`: one line per member, `- <model> (<reasoning>): <option letter> — <reason>` or `- <model> (<reasoning>): his <PROTOCOL item>: <option letter> — <reason>`, the option it would recommend to him.
- **Good:** each member read his recorded rulings, not the first officer's account of them.
- **Bad:** a member who saw another member's answer before giving its own.

### `rule`

The first officer runs `python3 ${CLAUDE_PLUGIN_ROOT}/scripts/council.py tally <card>` and writes what it prints.

- **Outputs:** `verdict`, `choice`, `decided`, and `## Ruling`: the tally line; for `his`, the option most members recommended is the recommendation carried into the question to him.
- **Bad:** a ruling the tally did not print.

`ruled`: the first officer acts on the choice and does not ask him. `his`: he asks him, naming the card.

### `done`

Terminal.

## Council template

```yaml
---
title: The question in one line
status: frame
started:
completed:
asked_by:
risk:
places:
undo:
options:
class:
verdict:
choice:
decided:
---

## Question

## Premises tried

## Members

## Ruling
```
