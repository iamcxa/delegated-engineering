---
claims:
  - PROTOCOL.md
  - MODELS.md
  - workflows/*/workflow/README.md
  - workflows/*/skills/*/SKILL.md
  - workflows/dev/_mods/*.md
  - workflows/learn/LEARNING.template.md
  - watcher/skills/watcher/SKILL.md
  - skills/design-director/SKILL.md
  - agents/design-director.md
---

# Workflows

The method ships five workflows. Each is a Spacedock workflow: a page of stages, cards that move through them, and a first officer that runs the page. The page under `workflows/<name>/workflow/README.md` is the source; its frontmatter `stages:` list is the stage order. `PROTOCOL.md` is the agreement that binds all five. This chapter links to its items and does not restate them.

## The five

| Workflow | Entity | Stages in order | Skill that enters it |
| --- | --- | --- | --- |
| plan | plan | `intent`, `cut`, `try` (gate), `filed` | `delegated-engineering:plan` |
| dev | task | `scope` (gate), `build`, `verify`, `review`, `learn`, `done` | `delegated-engineering:dev` |
| review | review | `intake`, `review`, `repair`, `closed` | `delegated-engineering:review` |
| learn | change | `proposed` (gate), `trial`, `closed` | `delegated-engineering:learn` |
| council | council | `frame`, `check`, `deliberate`, `rule`, `done` | `delegated-engineering:council` |

## What each is for

- **plan** turns the Captain's words into a confirmed intent and a few small tasks. `try` runs each untried `Contract:` line in a fresh worker before the Captain sees the signing package. His approval at `try` also covers the first task's `## Scope`. Approved tasks are filed as dev cards.
- **dev** carries one task from a scope he approves to a merged pull request and a learning entry. The task card holds `## Scope` (outcome, proof, `Inputs:`, `Outputs:`, `Crosses:`, `Contract:` lines, shortest-path lines, `Models:`). `build` and `verify` run in worktrees; `verify` is a fresh worker of another model family than the build.
- **review** reads one pull request at a pinned head until no finding is left to fix. Every finding is one line in `## Findings` with a class and a disposition. The section "Rules of a round" in the review page governs how many rounds run and what blocks; the dev `verify` stage points to it.
- **learn** turns `LEARNING.md` entries into one smallest change of the method, runs it as a trial for a number of closed tasks, and keeps or reverts it on a measured number. The same page defines the nightly pass.
- **council** answers a question that is not the Captain's by PROTOCOL: three fresh members, one per model family, vote; `scripts/council.py tally` prints the ruling. A ruling is not the Captain's word ([PROTOCOL.md](../../PROTOCOL.md) item 12).

## How a task moves between workflows

```mermaid
flowchart LR
  P[plan: filed] -->|task cards| S[dev: scope]
  S --> B[build] --> V[verify] --> RV[dev: review]
  RV -->|opens| R[review workflow]
  R -->|verdict PASSED, merge| L[dev: learn]
  R -->|findings to fix| B
  V -->|rejected| B
  L -->|entry in LEARNING.md| LN[learn workflow]
  LN -->|accepted change, planned and built as a task| P
```

- `plan` files each approved task into the dev workflow with `spacedock new`; the plan is then archived.
- A dev task at `review` opens a review card for its pull request and waits for `verdict: PASSED`; after the merge it enters `learn`, where a fresh worker appends one entry to the project's `LEARNING.md`.
- A change that touches no risk surface skips the dev workflow and goes straight to review; the dev skill (`delegated-engineering:dev`) and [ADR 0001](../adr/0001-small-change-by-what-it-affects.md) define what is small.
- Any question a first officer would put to the Captain goes first to the council unless PROTOCOL keeps it his (H1 to H5, items 3, 4, 5, 11).

## Who decides what

- The Captain decides at the gates (`plan` at `try`, `dev` at `scope`, `learn` at `proposed`) and on anything PROTOCOL keeps first-hand: hard stops, a narrowing of scope, a release, a change to stored data that cannot be undone, a change to `PROTOCOL.md` or to the learning measure.
- A pull request that the mechanism has passed merges without his word (PROTOCOL H1 and item 11). The first officer merges it with `bin/de merge`.
- The council rules every other question without him; he may overturn it.
- A worker dispatched to one stage does only that stage and reports back; a first officer writes the card. A verifier or reviewer is never the builder and sits in another model family; `MODELS.md` holds the one table of models by level.

## Skills

ADR 0002 sets the shape of a workflow: one engage skill named after the workflow, and one stage skill for each dispatched stage (a stage with `fresh: true` or `worktree: true`). `scripts/workflow_check.py` checks it.

| Engage skill | Stage skills it names |
| --- | --- |
| `plan` | `try` (also `shape`, used at `intent` and `cut`) |
| `dev` | `build`, `verify`, `learn` (also `triage`, `number-guards`, `decision-records`) |
| `review` | `review-diff` |
| `learn` | none |
| `council` | `council-member` |

Beside the five: `delegated-engineering:watcher` (`watcher/skills/watcher/SKILL.md`) registers and verifies a Paseo watch, and `design-director` (`skills/design-director/SKILL.md`, agent in `agents/design-director.md`) reviews the pictures of a task whose surfaces include a screen. Neither holds a gate. `workflows/dev/_mods/triage.md` is a Spacedock mod that asks for a triage when an open card is not in the last report.

## Checks

Run from the repository root.

1. `ls workflows` prints `council`, `dev`, `learn`, `plan`, `review`, one per line.
2. `python3 -B scripts/workflow_check.py` prints `ok`.
3. `grep -c '^    - name: ' workflows/plan/workflow/README.md workflows/dev/workflow/README.md workflows/review/workflow/README.md workflows/learn/workflow/README.md workflows/council/workflow/README.md` prints one `<path>:<count>` line per file, with counts `4`, `6`, `4`, `3`, `5` in that order.
4. `grep -h 'gate: true' -B3 workflows/*/workflow/README.md | grep -c 'name:'` prints `3` (the three gated stages: `try`, `scope`, `proposed`).
5. `grep -c '^\*\*' PROTOCOL.md` prints `20` (five hard stops and fifteen numbered items).
6. `grep -h '^Stage skills:' workflows/*/skills/*/SKILL.md | wc -l` prints `5`.
