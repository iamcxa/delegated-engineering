# 0002. A workflow of this method ships one engage skill and a skill for each dispatched stage

Date: 2026-12-08

## Status

Accepted

## Context

He asked for a council workflow and said what commissioning a workflow means in this method; he wanted one file in this repository to say it. The four workflows (`dev`, `plan`, `review`, `learn`) already had an entry skill each, but no file stated the rule, and nothing checked it.

## Decision

**Words:** 「當我講 commission 一個 workflow 的時候，在 delegated engineering 的定義就是一個 skill，然後把每一個階段的 skill 也都補好。我想要確定這個 delegated engineering 有一個檔案在寫這件事情。只要 commission 一個 workflow，一定要有一個 engage skill，然後每一個階段視情況也需要加入 skill。」 — the Captain, 2026-12-08, confirmed as restated in Progress question Q79 (answer A); the plan is `docs/plan/council.md`

**Options considered:**
- the engage skill hands the orchestration to `spacedock:first-officer` (chosen, Q84 A)
- leave the hand-off out of the rule until the plan workflow is planned

**Recommended:** leave the hand-off out (the first officer's recommendation in Q84; he chose otherwise)

**Protects:** none

Commissioning a workflow of this method means all of these, in `workflows/<name>/`:

1. The workflow page, `workflow/README.md`, commissioned with Spacedock.
2. One engage skill, `skills/<name>/SKILL.md`, named after the workflow. Invoking it is how anyone enters the workflow, and it hands the orchestration to `spacedock:first-officer` in one line: ``First officer: hand the orchestration of the project's `docs/<name>` workflow to `spacedock:first-officer`; ...``. His answer A to Progress question Q84 (2026-12-08) made this hand-off part of the rule.
3. A stage skill for each stage a dispatched worker does. A stage is dispatched when its frontmatter, or the stage defaults, set `fresh: true` or `worktree: true`. A stage the first officer does himself is covered by the engage skill and owes no skill of its own. This is the 「視情況」 of his words.
4. One line in the engage skill that maps each dispatched stage to its skill: `Stage skills: <stage> delegated-engineering:<skill>, ...`, or `Stage skills: none` when no stage is dispatched. A stage skill may live in another workflow's folder.
5. The skills folder listed in `.claude-plugin/plugin.json`.

`python3 scripts/workflow_check.py` checks every `workflows/*/` against this rule and prints `ok`, or one line per missing piece.

## Consequences

A new workflow cannot be half-commissioned without the check saying so. The check reads only this repository's `workflows/`; a project's adopted copy of a workflow page is not checked. The hand-off line says that the engage skill runs through `spacedock:first-officer`; how each workflow's stages are walked under it stays as each workflow page says, and `MAP.md` still leaves the deeper design of that wrapping to the planning of the plan workflow.
