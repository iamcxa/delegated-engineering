---
commissioned-by: spacedock@0.28.0
entity-type: council
id-style: slug
entity-label: council
entity-label-plural: councils
trunk: main
state: .spacedock-state
generated-from: delegated-engineering@0.8.0
input-carries: ["title", "asked_by"]
input-from: ["any"]
output-results: ["ruled", "his", "unavailable"]
output-hands-back: "the ruling, or the question put to him, with where the decision went"
description: "One question the first officer would put to the Captain, decided in his place or handed to him."
load:
  - file: "${{ plugin }}/PROTOCOL.md"
  - skill: "delegated-engineering:council"
on:
  workflow_call:
    from:
      - any
inputs:
  title:
    description: "The question in one line."
  asked_by:
    description: "The task, review, plan or learn/<slug> change it came from."
outputs:
  results: ["ruled", "his", "unavailable"]
  description: "the ruling, or the question put to him, with where the decision went"
stages:
  defaults:
    concurrency: 2
    worktree: false
  states:
    - name: frame
      description: "The first officer writes the question, its premises and the classifier fields."
      initial: true
    - name: check
      description: "A script runs the premises again; a contradicted one sends the card back to frame."
    - name: deliberate
      description: "Three fresh members, one per model family, each answer without seeing the others."
      skills: ["delegated-engineering:council-member"]
      fresh: true
    - name: rule
      description: "The tally decides; the first officer acts on it or asks him."
    - name: done
      description: "Terminal."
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

Three fresh members initially sit, one from each model family, and each decides as he would. `council.py classify` prints the seats from `MODELS.md` at the plugin root: `medium` for a simple question and `complex` for a complex question.

Dispatch each council seat in Paseo permission mode `auto`, as printed by `council.py classify`.

- **Outputs:** `## Members`: one line per member, `- <model> (<reasoning>): <option letter> — <reason>` or `- <model> (<reasoning>): his <PROTOCOL item>: <option letter> — <reason>`, the option it would recommend to him. When Claude's quota is out, use the Antigravity route for the same seat if `MODELS.md` gives one. When a seat's quota is out after any route `MODELS.md` gives it, or it failed twice, record it as `- <model> (<reasoning>): out — <why>`, then its replacement as `- <model> (<reasoning>) for <out model>: <answer> — <reason>`; the replacement uses the other council row's reasoning and must be a different family from the out seat and a model not already sitting. Record a failed replacement with the same `for <out model>` line and `out — <why>` as its answer. It does not vote or fill the seat. The tally counts a replacement vote in place of the out seat and requires votes from at least two model families.
- **Good:** each member decided from the brief `council.py brief` prints: his outcomes, protocol, ADRs and answered questions verbatim, and the facts the check found, not the first officer's account of them.
- **Bad:** a member who saw another member's answer before giving its own.

He may name one key seat by agent type in his own memory, not in the repository. Use it only with a separate private state checkout (split-root state), since an inline card would commit the agent type to the project repository. If named, the first officer seats it beside the three members with the same brief, without showing it their answers. Under `## Members`, record `- key <agent type>: <option> — <reason>`, `- key <agent type>: his <PROTOCOL item>: <option> — <reason>`, or `- key <agent type>: out — <why>` if it cannot answer. This seat does not vote. Its `his` answer or dissent hands a ruling back with its reason. If the three already hand back, keep their result and add the key seat's reason when it names a PROTOCOL item or differs from their recommendation. An out record leaves the three members' result intact and the tally notes the absence under `## Ruling`.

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
