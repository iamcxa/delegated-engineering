---
commissioned-by: spacedock@0.28.0
entity-type: plan
id-style: slug
entity-label: plan
entity-label-plural: plans
trunk: main
extensions: [progress, product-map, anchor]
state: .spacedock-state
generated-from: delegated-engineering@0.14.0
input-carries: ["title"]
input-from: ["person", "learn/proposed"]
output-results: ["PASSED"]
output-hands-back: "the tasks filed in the dev workflow, listed on the plan card by slug"
description: "Take one goal from the Captain's words to a few small tasks that can each be built and accepted alone."
load:
  - file: "${{ plugin }}/PROTOCOL.md"
  - skill: "delegated-engineering:plan"
on:
  workflow_call:
    from:
      - flow: learn
        step: proposed
  workflow_dispatch: {}
inputs:
  title:
    description: "The goal, in one line."
outputs:
  results: ["PASSED"]
  description: "the tasks filed in the dev workflow, listed on the plan card by slug"
stages:
  defaults:
    concurrency: 1
    worktree: false
  states:
    - name: intent
      description: "The first officer restates what he wants and asks until aligned."
      skills: ["delegated-engineering:shape", "delegated-engineering:read-adr"]
      initial: true
    - name: cut
      description: "Cut the goal into the fewest tasks that each ship something he can accept."
      skills:
        - "delegated-engineering:shape"
        - "delegated-engineering:decision-records"
        - skill: "delegated-engineering:design-align"
          if: "a screen, or anything that must be seen to be judged, is involved"
    - name: try
      description: "A fresh worker of another model family runs the guesses; then he is asked one question."
      skills: ["delegated-engineering:try"]
      worktree: true
      fresh: true
      gate: true
      feedback-to: cut
      rounds: 2
      on-limit: ask
    - name: filed
      description: "The approved tasks exist in the dev workflow and the plan is archived."
      terminal: true
      calls: "dev"
      wait: false
      with:
        title: "each filed task, in one line"
      steps:
        - uses: product-map
          if: "extensions.product-map"
          at: before-archive
        - uses: anchor
          if: "extensions.anchor"
          at: before-archive
---

# Planning workflow

Architecture decision records (ADRs) are core to this workflow. Not every plan owes an ADR. One is owed when a ruling goes against an ADR in force, or sets a direction later work must respect that no ADR covers. A decision an ADR in force already settles is applied as `Precedent: ADR <n> — 「<Words line>」` and not asked again; a ruling that governs only this plan stays on its card; authority, a gate approval, a merge, an outward action, an irreversible change and money are always asked. At every gate the first officer follows `delegated-engineering:decision-records`.

A repository adopts this file as `docs/plan/README.md`. One plan takes one goal from the Captain's words to a few small tasks that can each be built and accepted alone. `intent` and `cut` are the first officer's own work with him; `try` is dispatched to a fresh worker. What binds: PROTOCOL.md at the plugin root.

## Stages

### `intent`

The first officer restates the request under PROTOCOL 4. Questions about what to build are as many as alignment needs. There is no gate at `intent`, and no separate confirmation is asked there. Before the signing package is approved at `try`, the first officer may cut the plan and dispatch scratch tests of untried contracts. That is planning, not a handoff to build. His confirmation of the intent comes with his answer to the signing package, before any build starts or is handed on.

- **Inputs:** his words. Before intent read ADRs in force with `delegated-engineering:read-adr`; apply each relevant ruling as `Precedent: ADR <n> — 「<Words line>」`. Engage `delegated-engineering:shape` for Jobs-to-be-Done and The Mom Test.
- **Outputs:** `## Intent` in the plan: the outcome in his words with where and when he said them; for whom and the example he gave; what he would do or see to say yes; the bound (time, cost, deadline) or "he set none"; what he does not want. Trace each statement to his words.
- **Good:** questions about his situation and what happened.
- **Bad:** a process question, a hypothetical "would you want", a solution, a data model or a date.

### `cut`

The goal is cut into the fewest tasks that each ship something he can accept. A milestone is one context (one result he understands, discusses and accepts in one look): one development task, one pull request and one acceptance, even when it changes different code.

- **Inputs:** the intent. A milestone a person already made on Blueprint is taken as one identified context, under the same one-task default and Split rule. A record is owed for a ruling that goes against an ADR in force, or for a direction later work must respect that no ADR covers (`delegated-engineering:decision-records`). Approval of something irreversible, money or an outward action is always asked and owes no ADR by itself. Engage `shape` for the Shape Up pitch and opportunity solution tree.
- **Outputs:** the pitch’s problem, appetite, solution, rabbit holes and no-gos. List owed ADRs on the plan card above `## Tasks`, each by its ruling and short title with no number, and assign each to exactly one task. Before the next gate is presented, the first officer records each owed ADR on the plan card: the ruling, its short title, his words and the task that will write it. The file lands in that task's build, at the latest before its merge. That task carries `ADR: <short title>`, copied verbatim into its development card scope. A task that owes none carries no `ADR:` line. In `## Tasks`, each task has the result it delivers, how it is proved, and what it waits for; each also with `Inputs:`, `Outputs:`, `Crosses:` and one `Contract:` line per boundary in `Crosses:` as the development page's `scope` stage defines them (and `Order:` across more than one place); a context too large for one task is split only through a `Split:` line with the size reason. Where a screen is involved, or anything else has to be seen to be judged, align it with `delegated-engineering:design-align`, as the plan skill says at `Cut`. Each task that builds that design carries its `Design:` line and its `Look:` line (`Look: <type family and weights>; <colour token names>; <breakpoints>`, tokens by name, never a literal hex), both copied verbatim into its development card scope. Above the task list, write one `Try: <criterion>` line for each yes-line of the intent, and two hand-off lines: `Handoff: direction -> <task slug>` (the task after which the main path first runs end to end) and `Handoff: outcome -> <last task slug>`. Write the `Handoff:` lines, and each `Try:` line as `Walk: user | <criterion>`, into the `## Scope` of the first task when a `Handoff:` line names it, so the scope he approves already holds them; for a later task write them into its entry under `## Tasks`. A `Try:` line goes to every task a `Handoff:` line names.
- **Shortest path:** Before the tasks are tried or shown to him, the first officer writes three lines on the plan card above the task list, against the plan's end point: `Shortest path:` (the fewest tasks, in the order that reaches the end point), `Does not touch:` (what the cut leaves alone on purpose) and `Why not shorter:` (which task could be dropped or which order would be shorter, and why the end point would then not be reached); the lines are committed before the plan is set to `try`.
- **Split:** each extra task for the same context carries its own `Split: <task> | <why it cannot be one>` line on the plan card, beside `Shortest path:`, `Does not touch:` and `Why not shorter:`; the reason is one of: an order that must ship first, a risk he approves apart, or a size verify cannot hold.
- **First task:** write its whole `## Scope` as it will be filed, against the development page’s `scope` stage, including its own `Shortest path:`, `Does not touch:` and `Why not shorter:`, not the plan-wide lines.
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
- **Good:** the pitch bounds the solution, and the tree links each task to a result.
- **Bad:** a task with no result or whose proof is "tests pass"; more than seven tasks.

### `try`

A fresh worker on a model of another family than the one that cut, in its own worktree, runs the guesses before he is asked (`delegated-engineering:try`). A plan with no guess (every `Contract:` line has a `Tried:` line, or every task `Crosses:` none) passes `try` with nothing dispatched.

- **Inputs:** the cut and its untried contracts. The worker uses assumption testing from `shape` to rank the guesses and runs the least certain first.
- **Labels:** a run that held is a `Tried:` line under its `Contract:` line; a run that did not hold is a `Failed: round <n>:` line under the `Contract:` it contradicts, never a `Tried:` line. Each holds the command, what it printed and the date.
- **Commit:** every change to the card is committed, inline: `git add <card> && git commit -m <message> -- <card>`; split-root: `spacedock state commit <slug> --workflow-dir <dir>`. A `status --set` leaves the card changed, so it is committed too.
- **Set to `try`:** after the committed stage report, every plan, with a guess or without, is set to `try` with `spacedock status --workflow-dir <dir> --set <slug> status=try` and committed.
- **Dispatch:** only when the tasks hold a guess, the first officer runs `echo "Run the guesses in the plan's tasks (delegated-engineering:try). Model: <model>. Report your Tried: and Failed: lines in your final message; never edit, commit or push the card." | spacedock dispatch build --workflow-dir <dir> --entity-path <card> --stage try --checklist-file - --stamp`. The first officer launches the worker on a model of another family than his own and names it as `<model>`; nothing checks the family, a known limit.
- **Outputs:** the worker reports its `Tried:` and `Failed:` lines in its final message and never edits, commits or pushes the card, whatever the generated assignment says; the first officer writes them onto the card (inline: the card in the project checkout; split-root: the card in the state checkout; never the worker's worktree copy). Before running, the worker runs the past-failures lookup (`scripts/past_failures.py`) on the files the tasks will touch and quotes a record that already rejected the same design, then runs the least certain guess first. What the worker wrote to try is thrown away and never enters a pull request.
- **Gate content:** the signing package, as one process question. Do not prepare it while any `Contract:` line has no `Tried:` line. Include:
  - `## Intent`, in his words made precise.
  - The Shape Up pitch: problem, appetite, solution (what is built and how), rabbit holes and no-gos. Include the story page and mock-up or prototype for every screen that went through `delegated-engineering:design-align`, and the IA for each screen designed for the first time.
  - `## Tasks` with each result and its `Tried:` lines. Keep the plan-wide `Shortest path:`, `Does not touch:`, `Why not shorter:` and any `Split:` lines above the list, except on a plan already past `cut` when those lines became required.
  - The first task’s whole `## Scope`, with its own shortest-path lines and `Tried:` lines as it will be filed.
  - Something he can play: a screen, a command or a file he can open, whatever the plan builds.
  - `## PR FAQ` for the plan signature. Write these five short answers, in this order, from his seat as the person signing the plan: (1) what starts when he signs and what it costs; (2) which choices signing closes off, and what it does not yet allow; (3) what could go wrong, what can be undone and how; (4) and (5) the two answers required by PROTOCOL 4. Write no sixth, and keep every material cost, risk and limit on authority visible in them. Show a vertical list, never a two-column table. In Paseo use inline UI `List` with `comments: true`. Elsewhere put each question on a bold line with its answer beneath it.

  He may take it away and answer later. A follow-up question leaves the gate open. Wait for his explicit approval before filing tasks or handing work on to build. His approval after seeing the PR FAQ passes the intent, the task list and the first task’s scope as shown. Story page and mock-up approvals stand on their own. Hard stops, narrowing (PROTOCOL 5) and the three cases of PROTOCOL 11 still need his first-hand word. Outward actions and merges follow the existing authority rules.
- **File:** file each approved task (`spacedock new <task-slug> --workflow-dir <dev-dir> < <body>`, committed). Copy the first task’s whole `## Scope` unchanged and use the plan’s `try` answer at its development `scope` stage. For later tasks copy each contract, `Tried:`, `Handoff:` and `Walk: user` line verbatim into its `## Scope`; those tasks still have their own scope question.

  When filing against a Blueprint map, use the `product-map` extension's filing steps (`npm ci` in the package's `product-map` directory first). For each task in `## Tasks`, take the `card.id` returned by `blueprint --map <map-file> add --parent <parent-id> --text <task-title> --key <task-slug> --apply`. Write it and any other Blueprint card IDs the task serves by hand in the task card's YAML frontmatter as `map: [<id>, ...]`, instead of adding a `Blueprint:` line to its scope. The `spacedock status --set` command writes a string, not a list. Run `"${CLAUDE_PLUGIN_ROOT}/bin/de" check blueprint --map <map-file> <task-card> [<task-card> ...]` on all the filed task cards. It prints `ok` for each card whose IDs Blueprint can read. On a nonzero exit, correct the task cards or map reference and rerun the check. Commit the task cards with their checked lists.

  Read progress with `de progress --map <map-file> --cards <dev-card-directory> --card <card-id>`; it prints the Blueprint state and status, joined to active and archived task cards.

  Where the project lists `anchor` under this workflow in `.delegated-engineering.yaml` (`extensions/anchor/EXTENSION.md` at the plugin root), the first officer then writes the plan's anchor, `<plan-slug>/learning.md` beside the plan card, with `delegated-engineering:anchor` and commits it: five sections (`## Friction`, `## What solved what`, `## Learned`, `## Mistakes`, `## Next time`) and no numbers line. A plan filed without it is refused before an Edit or Write sets `filed`, and reported after the call for reopening.

  Then `spacedock merge guard <plan-slug> --verdict passed --workflow-dir <dir>` makes the plan `filed`; remove a try worktree that was made with the first two commands under Returns.
- **Returns:** a guess that does not hold goes back to `cut`; the plan is at `cut` only when the card says so and that is committed. In order: the `Failed:` lines are written on the card; `git worktree remove --force .worktrees/spacedock-ensign-<slug>`; `git branch -D <slug>`; `spacedock status --workflow-dir <dir> --set <slug> worktree=`; `spacedock status --workflow-dir <dir> --set <slug> status=cut`; the commit. The next dispatch is then built from the current card.
- **Two rounds:** after the second failed round the first officer writes `Asked: <question ref>, <date>; both failed runs quoted` on the card, commits it, leaves the plan at `cut` and dispatches nothing until he answers: narrow or drop (PROTOCOL 5, 6).
- **Good:** the least certain guess is tried first, its evidence reaches the package, and the intent, tasks and first scope go to him together.
- **Bad:** a `Tried:` line written from reading the code; a guess run on the real repository; a failed run written as `Tried:`; a separate process question for a part of the package.

### `filed`

Terminal. A filed plan is archived and leaves the plain listing: `spacedock status --workflow-dir <dir> --archived` shows it.

- **Inputs:** the approved signing package. Do not engage `shape` here.
- **Outputs:** the tasks exist in the development workflow, and the plan card lists them by slug, not by path.
- **Good:** the first task’s unchanged scope is covered by the recorded `try` answer.
- **Bad:** using that answer for a later task or a changed scope.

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
