---
commissioned-by: spacedock@0.28.0
entity-type: plan
id-style: slug
entity-label: plan
entity-label-plural: plans
trunk: main
extensions: [progress, product-map]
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
    - name: try
      worktree: true
      fresh: true
      gate: true
      feedback-to: cut
    - name: filed
      terminal: true
---

# Planning workflow

A repository adopts this file as `docs/plan/README.md`. One plan takes one goal from the Captain's words to a few small tasks that can each be built and accepted alone. `intent` and `cut` are the first officer's own work with him; `try` is dispatched to a fresh worker. What binds: PROTOCOL.md at the plugin root.

## Stages

### `intent`

The first officer restates what he wants and he confirms it (PROTOCOL 4).

- **Outputs:** `## Intent` in the plan: the outcome in his words with where and when he said them; for whom and the example he gave; what he would do or see to say yes; the bound (time, cost, deadline) or "he set none"; what he does not want.
- **Gate content:** the `## Intent` section. His approval means the understanding is right and cutting may start.
- **Bad:** a solution, a data model or a date.

### `cut`

The goal is cut into the fewest tasks that each ship something he can accept.

- **Outputs:** `## Tasks`: each with one outcome, how it is proved, and what it waits for; each also with `Inputs:`, `Outputs:`, `Crosses:` and one `Contract:` line per boundary in `Crosses:` as the development page's `scope` stage defines them (and `Order:` across more than one place); the first one small enough to finish in a day. Where a screen is involved, it is aligned with him before any build, step by step from the cheapest, as the plan skill (`delegated-engineering:plan`) says at `Cut`. Where anything else has to be seen to be judged and is not a screen, a clickable mock-up before any build.
- **Shortest path:** Before the tasks are tried or shown to him, the first officer writes three lines on the plan card above the task list, against the plan's end point: `Shortest path:` (the fewest tasks, in the order that reaches the end point), `Does not touch:` (what the cut leaves alone on purpose) and `Why not shorter:` (which task could be dropped or which order would be shorter, and why the end point would then not be reached); the lines are committed before the plan is set to `try`.
- **Guess:** a `Contract:` line with no `Tried:` line under it. A `Failed:` line under it does not make it tried.
- **Before `try`:** every `cut -> try`, first lap and later, is preceded by a committed stage report in this form, which Spacedock accepts:

  ```
  ## Stage Report: cut

  - DONE: tasks written from the intent
    evidence: `## Tasks` above

  ### Summary
  The task list is written.
  ```

- **Returned:** `cut` extends the tasks from the `Failed:` lines. A contract that is replaced stays as a `Was:` line with its `Failed:` line under it, and the replacement is a new `Contract:` line.
- **Bad:** a task whose proof is "tests pass"; more than seven tasks.

### `try`

A fresh worker on a model of another family than the one that cut, in its own worktree, runs the guesses before he is asked (`delegated-engineering:try`). A plan with no guess (every `Contract:` line has a `Tried:` line, or every task `Crosses:` none) passes `try` with nothing dispatched.

- **Labels:** a run that held is a `Tried:` line under its `Contract:` line; a run that did not hold is a `Failed: round <n>:` line under the `Contract:` it contradicts, never a `Tried:` line. Each holds the command, what it printed and the date.
- **Commit:** every change to the card is committed, inline: `git add <card> && git commit -m <message> -- <card>`; split-root: `spacedock state commit <slug> --workflow-dir <dir>`. A `status --set` leaves the card changed, so it is committed too.
- **Set to `try`:** after the committed stage report, every plan, with a guess or without, is set to `try` with `spacedock status --workflow-dir <dir> --set <slug> status=try` and committed.
- **Dispatch:** only when the tasks hold a guess, the first officer runs `echo "Run the guesses in the plan's tasks (delegated-engineering:try). Model: <model>. Report your Tried: and Failed: lines in your final message; never edit, commit or push the card." | spacedock dispatch build --workflow-dir <dir> --entity-path <card> --stage try --checklist-file - --stamp`. The first officer launches the worker on a model of another family than his own and names it as `<model>`; nothing checks the family, a known limit.
- **Outputs:** the worker reports its `Tried:` and `Failed:` lines in its final message and never edits, commits or pushes the card, whatever the generated assignment says; the first officer writes them onto the card (inline: the card in the project checkout; split-root: the card in the state checkout; never the worker's worktree copy). Before running, the worker looks in `LEARNING.md` for a closed task that already rejected the same design and quotes it, then runs the least certain guess first. What the worker wrote to try is thrown away and never enters a pull request.
- **Gate content:** the `## Tasks` list with its `Tried:` lines and the `Shortest path:`, `Does not touch:` and `Why not shorter:` lines above it, which a plan that was already past `cut` when they became required does not owe; the gate is not prepared while any `Contract:` line has no `Tried:` line. His approval files each task in the development workflow (`spacedock new <task-slug> --workflow-dir <dev-dir> < <body>`, committed, with the contract and `Tried:` lines copied verbatim into its `## Scope`; the plan's `Shortest path:`, `Does not touch:` and `Why not shorter:` lines are not copied, a task writes its own at `scope`), then `spacedock merge guard <plan-slug> --verdict passed --workflow-dir <dir>` makes the plan `filed`; a try worktree that was made is then removed with the first two commands under Returns.
- **Returns:** a guess that does not hold goes back to `cut`; the plan is at `cut` only when the card says so and that is committed. In order: the `Failed:` lines are written on the card; `git worktree remove --force .worktrees/spacedock-ensign-<slug>`; `git branch -D <slug>`; `spacedock status --workflow-dir <dir> --set <slug> worktree=`; `spacedock status --workflow-dir <dir> --set <slug> status=cut`; the commit. The next dispatch is then built from the current card.
- **Two rounds:** after the second failed round the first officer writes `Asked: <question ref>, <date>; both failed runs quoted` on the card, commits it, leaves the plan at `cut` and dispatches nothing until he answers: narrow or drop (PROTOCOL 5, 6).
- **Bad:** a `Tried:` line written from reading the code; a guess run on the real repository; a failed run written as `Tried:`.

### `filed`

Terminal. The tasks exist in the development workflow and the plan card lists them by slug, not by path. A filed plan is archived and leaves the plain listing: `spacedock status --workflow-dir <dir> --archived` shows it.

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

Shortest path:
Does not touch:
Why not shorter:
```
