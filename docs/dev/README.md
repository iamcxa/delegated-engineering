---
commissioned-by: spacedock@0.28.0
entity-type: task
id-style: slug
entity-label: task
entity-label-plural: tasks
trunk: main
adr-path: docs/adr
migrations-path: none
extensions: [progress, anchor]
state: .spacedock-state
generated-from: delegated-engineering@0.18.0
input-carries: ["title"]
input-from: ["plan/filed", "learn/closed", "learn/proposed", "review/repair", "person"]
output-results: ["PASSED"]
output-hands-back: "the change merged on the trunk, with its committed anchor or its entry in LEARNING.md"
description: "One outcome he can accept: he approves the scope, tries the result, and it is merged."
load:
  - file: "${{ plugin }}/PROTOCOL.md"
  - skill: "delegated-engineering:dev"
on:
  workflow_call:
    from:
      - flow: plan
        step: filed
      - flow: learn
        step: closed
      - flow: learn
        step: proposed
      - flow: review
        step: repair
  workflow_dispatch: {}
inputs:
  title:
    description: "The task, in one line."
outputs:
  results: ["PASSED"]
  description: "the change merged on the trunk, with its committed anchor or its entry in LEARNING.md"
stages:
  defaults:
    concurrency: 2
    worktree: false
  states:
    - name: scope
      description: "The first officer states the task and its proof, and he confirms it."
      skills:
        - "delegated-engineering:read-adr"
        - "delegated-engineering:decision-records"
        - skill: "delegated-engineering:design-align"
          if: "a ui task"
      initial: true
      gate: true
    - name: build
      description: "A worker builds the whole outcome in its own worktree; he tries it when there is something to try."
      skills:
        - "delegated-engineering:build"
        - skill: "delegated-engineering:number-guards"
          if: "the task adds a migration or an ADR"
        - skill: "delegated-engineering:read-adr"
          if: "the scope owes an ADR"
        - skill: "delegated-engineering:decision-records"
          if: "a binding ruling applies"
        - skill: "delegated-engineering:design-align"
          if: "he remarks on look or motion"
      worktree: true
      steps:
        - uses: roborev
          if: "extensions.roborev"
          at: before-report
    - name: verify
      description: "Fresh workers who did not build it check the exact commit against the scope."
      skills:
        - "delegated-engineering:verify"
        - skill: "delegated-engineering:design-director"
          if: "the scope has a Design line"
      worktree: true
      fresh: true
      feedback-to: build
      rounds: 2
      on-limit: rethink
    - name: review
      description: "Each pull request is reviewed; findings to fix return to build. Then it is merged."
      skills: ["delegated-engineering:review"]
      calls: "review"
      wait: true
      on-result: ["PASSED=next", "REJECTED=build"]
      results: ["PASSED", "REJECTED"]
      with:
        title: "the task's title"
        pr: "the task's pull request"
    - name: learn
      description: "What the task taught is written down from its records."
      skills:
        - skill: "delegated-engineering:anchor"
          if: "the project uses the anchor extension"
        - skill: "delegated-engineering:learn"
          if: "the project does not use the anchor extension"
      fresh: true
    - name: done
      description: "The card is closed and archived; what the task left behind is cleaned up."
      terminal: true
---

# Development workflow

A repository adopts this file as `docs/dev/README.md`. One task is one outcome he can accept. He approves the scope and tries the result at `build` when there is something to try (PROTOCOL 8). What binds: PROTOCOL.md at the plugin root.

## Schema

Frontmatter: `title`, `status`, `started`, `completed`, `pr`, `estimate` (minutes, set at `scope`), `builder` (the worker that built it, written at build dispatch) and `captain_tried` (`yes|no`, see `build`). Nothing on the card counts anything: the task's numbers are derived at `learn` from commits, gate records, the pull request and the review card (`scripts/learn.py evidence`).

## Stages

This page gives what each stage takes, hands on and passes on. For the five stages before `done`, the first officer runs `de flow route dev <stage>` before acting in that stage, also when resuming a card or answering what comes next. The `learn` text includes the rules for closing the card. A rule a project writes here under a stage is its own and comes before the printed one. If the command prints no rules for one of those five stages, the installed DE is older than this page: update it before going on.

<!-- see docs/adr/0021-tried-before-cut.md -->
<!-- see docs/adr/0022-one-task-for-the-checked-whole.md -->
<!-- see docs/adr/0026-a-piece-is-read-only-for-what-differs.md -->

### `scope`

The first officer runs first: `de flow route dev scope`.

The Captain confirms `## Scope` at the gate unless he already approved the first task’s whole, unchanged scope in the plan’s signing package. Approval starts the build.

- **Inputs:** his request, or a task filed from a plan he approved.
- **Outputs:** `## Scope`: the outcome, how it is proved (a program run and what it does, or a walk), what is not included, and `estimate`.
- **Good:** the scope check prints `ok` and every boundary in `Crosses:` has its `Contract:` line.
- **Bad:** a proof nobody can run; a change across two places with no `Contract:` line for the boundary.

### `build`

The first officer runs first: `de flow route dev build`.

If there is nothing the Captain can see or use, open one Draft after the first build without asking him (ADR 0019, 2026-12-22). Otherwise, ask him to try the checked commit by name (PROTOCOL 8) and stay in `build` until his yes. With no answer, follow PROTOCOL 7.

One pull request is the default. Cut a tried commit when several pieces can ship alone; parts that need each other count as one. For a cut, enter `verify` without a Draft or `pr`.

- **Inputs:** the card’s `## Scope`; on a return, the findings.
- **Outputs:** the change and the recorded output of the proof from `## Scope`.
- **Good:** what exists was read first and reused; nothing added that the scope does not ask for.
- **Bad:** work outside the scope; a proof described and not run.

### `verify`

The first officer runs first: `de flow route dev verify`.

A fresh worker checks the exact head against `## Scope` (PROTOCOL 9). The verifier runs the proof and tries to break the outcome. A rejection returns to `build` without asking him and adds one to `returns`. The rules of a round (the section "Rules of a round" of the review workflow page) govern it: what blocks, how many rounds, and what happens after round 2.

- **Inputs:** the exact head and the card’s `## Scope`.
- **Outputs:** `Verdict: PASSED` or `Verdict: REJECTED` and the checked head.
- **Good:** it ran the proof itself and tried to break the outcome.
- **Bad:** a verdict from reading the builder's report.

### `review`

The first officer runs first: `de flow route dev review`.

For every verified pull request, open a review with `delegated-engineering:review` and wait for its verdict; this satisfies the review in PROTOCOL 11. Carry its findings: any that need a fix, including on a piece, send the task to `build`. With a pass, see the pull request through CI and merge under PROTOCOL 11.

- **Inputs:** each verified pull request.
- **Outputs:** each review's slug and `verdict: PASSED`.
- **Good:** the reviewer did not build it and is of another model family.
- **Bad:** a review by the worker that built it, or on the builder's model family.

### `learn`

The first officer runs first: `de flow route dev learn`.

- **Inputs:** the card and its records, after the last pull request merged.
- **Outputs:** the committed anchor, or the entry merged on the trunk.
- **Good:** each line rests on a quoted record.
- **Bad:** a number typed by hand; `Hurt:` written from the first officer's account instead of the records; an entry before the last pull request merges.

### `done`

The rules for closing are printed by `de flow route dev learn`.

The guard sets `completed` and archives the card.

## Small changes

A small change opens no task here.

It goes straight to the review workflow: a branch, a pull request, one review, and that review's card is its record.

What is small is defined in the dev skill (`delegated-engineering:dev`), so every project has the same rule whatever its copy of this page says.

The reviewer may say a change is not small; it then becomes a task, and what was done is where that task starts.

This project's own risk surfaces, beside the ones the dev skill names and the ADRs in force: none listed.

## Models

Take the model and reasoning from the level in the scope's `Models:` line using `MODELS.md` at the plugin root.

If no level is named, use `medium`.

A later small fix round follows the fix-round rule in `MODELS.md`.

- Dispatch the build on Codex first.

- Verify and review run in another family than the build (PROTOCOL 9).

## Task template

```yaml
---
title: Task name here
status: scope
started:
completed:
pr:
estimate:
---

## Scope

Aligned first:
Proofs:
Inputs:
Outputs:
Crosses:
Contract:
Order:
Shortest path:
Does not touch:
Why not shorter:
Models:
```
