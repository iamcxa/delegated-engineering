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
    - name: check
    - name: deliberate
      fresh: true
    - name: rule
    - name: done
      terminal: true
---

# Council workflow

A repository adopts this file as `docs/council/README.md`. One council takes one question the first officer would put to the Captain and either decides it in his place or hands it to him. It decides only what agents could already decide; a ruling of the council is not his word (PROTOCOL 1). What binds: PROTOCOL.md at the plugin root.

## Schema

Frontmatter: `title`, `status`, `started`, `completed`, `asked_by` (the task, review or plan it came from, or a change of the learning workflow as `learn/<slug>`), `risk` (`yes` when the answer touches a risk surface the dev skill lists or what an ADR in force governs), `places` (how many places the answer changes), `undo` (`easy` or `hard`), `options` (how many), `class`, `verdict` (`ruled`, `his`, or `unavailable` when the three members could not be convened), `choice` (the option ruled, or the option recommended to him), `decided` (when the tally ran), `applied_to` (where the decision went: the pull request, card or file it was written into when `ruled`, or the Progress question number when it was put to him).

## Stages

### `frame`

The first officer writes the question as he would have asked it.

- **Outputs:** `## Question` (title, question, options, recommendation, background); `## Premises tried`: every premise of the question a command can settle, each a line saying what it shows and a fenced block with the info string `premise` whose first line is `$ <command>` and whose other lines are exactly what it printed; the four classifier fields; `class` from `python3 ${CLAUDE_PLUGIN_ROOT}/scripts/council.py classify <card>`.
- **Bad:** a premise a command could settle, left untried; a field chosen to get a class; a question asked at a gate or one that narrows a scope, which is his and never comes here, except a change at the learning workflow's `proposed` gate, which comes here as `learn/<slug>` unless it touches what PROTOCOL keeps his (see the learning workflow's `proposed`).

### `check`

The premises are run again by a script, so the members decide from what is true now, not from what the first officer saw when he framed it.

- **Outputs:** `## Facts`, written by `python3 ${CLAUDE_PLUGIN_ROOT}/scripts/council.py facts <card>`: each premise run again in the project root, marked `holds` when it prints the same and `contradicted` with what it prints now.
- **Bad:** `## Facts` written or edited by hand.

A `contradicted` premise sends the card back to `frame`: the first officer rewrites the question, and the check runs again. His answered questions are not copied here; `council.py brief` reads every one from Progress when the members start.

### `deliberate`

Three fresh members, one from each of three model families, each decide as he would. `council.py classify` prints the seats from `MODELS.md` at the plugin root: `medium` for a simple question and `complex` for a complex question.

- **Outputs:** `## Members`: one line per member, `- <model> (<reasoning>): <option letter> — <reason>` or `- <model> (<reasoning>): his <PROTOCOL item>: <option letter> — <reason>`, the option it would recommend to him. A member whose family's quota is out, or that failed twice, is written `- <model> (<reasoning>): out — <why>`; the tally rules on the other two, and refuses fewer than two votes.
- **Good:** each member decided from the brief `council.py brief` prints: his outcomes, protocol, ADRs and answered questions verbatim, and the facts the check found, not the first officer's account of them.
- **Bad:** a member who saw another member's answer before giving its own.

### `rule`

The first officer runs `python3 ${CLAUDE_PLUGIN_ROOT}/scripts/council.py tally <card>` and writes what it prints.

- **Outputs:** `verdict`, `choice`, `decided`, and `## Ruling`: the tally line; for `his`, the option most members recommended is the recommendation carried into the question to him.
- **Bad:** a ruling the tally did not print.

`ruled`: the first officer acts on the choice and does not ask him. `his`: he asks him, naming the card. Either way, and for `unavailable`, he then writes `applied_to` (the pull request, card or file the choice went into; the Progress question number when it was put to him) and commits the card.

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
applied_to:
---

## Question

## Premises tried

## Facts

## Members

## Ruling
```
