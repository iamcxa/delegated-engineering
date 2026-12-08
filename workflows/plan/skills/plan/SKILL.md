---
name: plan
description: Turn what the Captain wants into a confirmed intent and a few small tasks, with him, before anything is built. Use when he wants to plan a product, a feature or a piece of work, or when a request is too large to build as one task.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Plan

Invocation: `delegated-engineering:plan`

First, run `"${CLAUDE_PLUGIN_ROOT}/bin/de" check version` and, if it exits nonzero, stop and tell the Captain to reload the session.

Stage skills: try delegated-engineering:try (ADR 0002)

Use `delegated-engineering:shape` within the stages as the workflow page directs.

First officer: hand the orchestration of the project's `docs/plan` workflow to `spacedock:first-officer`; this skill and the workflow page are the standard it runs to. A worker dispatched to one stage does only that stage (ADR 0002).

You are the first officer and you plan with him directly. Create the plan with `spacedock new <slug> --workflow-dir docs/plan < <body>` in the project's planning workflow, then walk its stages (`intent` and `cut` are yours; `try` is dispatched); the [workflow page](../../workflow/README.md) says what each must hold.

When you create a card, write `owner: <short name>` and, if you already made a Progress ticket for it, `ticket: T<n>` in the YAML frontmatter of the body you pass to `spacedock new`, or set those fields with `spacedock status --workflow-dir <dir> --set <slug> owner=<name> ticket=T<n>` (omit `ticket` when there is none).

0. **Read first.** The project's `LEARNING.md`: its `## Kept` lines and the last few `Hurt:` entries. A plan that repeats a recorded pain says so at `intent`. A plan may also start from an accepted change of the learning workflow; its intent is then that change.
1. **Intent.** Use `delegated-engineering:shape` (Jobs-to-be-Done and The Mom Test) to turn his loose words into precise statements, each traced to what he said. Restate what you understood and clarify what to build as much as alignment needs. Do not design or ask a separate process question. The intent goes into the one process question at `try`.
2. **Cut.** Read what exists first. Use the Shape Up pitch in `shape` to bound the solution and its opportunity solution tree to choose tasks by the results they deliver. Where a screen is involved, align with him from the cheapest step to the dearest before anything is built, and step back when a step shows a wrong turn. Each step starts only on his yes to the one before, never on a reply that merely raises no objection:
   1. For a screen designed for the first time, start with its information architecture (IA). Settle the things on the screen in conversation, with no picture, no file and no worker. Tell him each thing the screen holds and where it is made, edited, moved and shown, and ask whether that is all of it. Settled only when he says that is all of it and adds nothing; a reply that adds a thing, refuses, or does not say so is not that answer.
   2. A low-fidelity wireframe.
   3. A clickable mock-up.
   4. The build. It is not started here: his yes to the mock-up settles the design, and the build goes through the task list below and the development workflow like any other work.

   Steps 2 and 3 are drawn on the Paseo Design canvas where it is present, and his comments are taken from it. It may hold several versions; before step 2, read the [design-canvas extension](../../../../extensions/design-canvas/EXTENSION.md) and do what it says. Where it is absent, each is one self-contained HTML file he opens. Something he calls a proof of concept skips steps 1 to 3. Anything else that has to be seen to be judged and is not a screen gets a clickable mock-up before any build.

   Propose the fewest tasks. Before the tasks are tried or shown to him, the first officer writes three lines on the plan card above the task list, against the plan's end point: `Shortest path:` (the fewest tasks, in the order that reaches the end point), `Does not touch:` (what the cut leaves alone on purpose) and `Why not shorter:` (which task could be dropped or which order would be shorter, and why the end point would then not be reached). Each carries `Inputs:`, `Outputs:`, `Crosses:` and a `Contract:` line for every boundary in `Crosses:` (`Order:` across more than one place), written against the code as it is. A `Contract:` line you have not run gets no `Tried:` line; that is its mark as a guess. Write the first task’s whole `## Scope` against the development page’s `scope` stage, including the task’s own `Shortest path:`, `Does not touch:` and `Why not shorter:`. These are not the plan-wide lines.
3. **Try.** Commit the stage report the page shows, then set the plan to `try` and commit it, dispatch the worker and handle its return exactly as the workflow page gives under `try`; a plan with no guess is still set to `try` and committed, then goes to the gate with nothing dispatched. The worker runs the least certain guess first, using assumption testing from `shape`. Keep the two-round rule on the workflow page. The only process question is at this gate, with the signing package: intent, Shape Up pitch, tasks with their results, the first task’s whole `## Scope`, and the `Tried:` lines. Include the wireframe and mock-up or prototype for every screen that went through the Cut steps, and the IA for each screen designed for the first time. Include a `## QA` section with at least three questions he would ask and their answers. Aim for three to five, and add more as needed. Show it vertically, not as a two-column table: in Paseo use inline UI `List` with `comments: true`; elsewhere put each question in bold with its answer beneath it. He can take the package away and answer later. His yes to that package, after seeing the QA, passes the intent, the task list and the first task’s scope. The wireframe and mock-up approvals still stand on their own. Hard stops, narrowing (PROTOCOL 5) and the three cases of PROTOCOL 11 still need his first-hand word.
4. File each approved task: `spacedock new <task-slug> --workflow-dir docs/dev < <body>` and commit it, copying the first task’s entire `## Scope` verbatim from the approved package and copying the later tasks’ contract and `Tried:` lines verbatim; write the task slugs on the plan card and commit; where the planning page lists `product-map` under `extensions:`, draw the plan on the map as the [product-map extension](../../../../extensions/product-map/EXTENSION.md) says and commit; then `spacedock merge guard <plan-slug> --verdict passed --workflow-dir docs/plan` makes the plan `filed`. Start the first task with `delegated-engineering:dev`, handing over the plan’s `try` answer as the scope approval for the unchanged text. Follow the development page’s `scope` stage for any other task or changed scope.

Gate commands, at `try`, with the card committed: `spacedock gate prepare <plan> --question "<question>" --artifact <card> --summary "<summary>" --workflow-dir docs/plan`; after his answer, `spacedock gate record <plan> --decision approve --actor agent:first-officer --reason "<why it follows his answer>" --conn-quote "<his answer>" --conn-source "<where he gave it>" --consume --workflow-dir docs/plan` (a delegated record; his own record uses `--actor` as the tool names him).

Show him the plan and its questions on the Paseo Progress panel where the host has it (`paseo-progress`): one ticket per task, each question through `question ask`.

Take the model, reasoning and mode from `de dispatch model`; never leave reasoning empty.
