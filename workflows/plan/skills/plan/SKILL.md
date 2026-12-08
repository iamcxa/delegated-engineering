---
name: plan
description: Turn what the Captain wants into a confirmed intent and a few small tasks, with him, before anything is built. Use when he wants to plan a product, a feature or a piece of work, or when a request is too large to build as one task.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Plan

Invocation: `delegated-engineering:plan`

Stage skills: none (ADR 0002)

First officer: hand the orchestration of the project's `docs/plan` workflow to `spacedock:first-officer`; this skill and the workflow page are the standard it runs to. A worker dispatched to one stage does only that stage (ADR 0002).

You are the first officer and you plan with him directly. Create the plan with `spacedock new <slug>` in the project's planning workflow (`docs/plan`), then walk its two stages; the [workflow page](../../workflow/README.md) says what each must hold.

0. **Read first.** The project's `LEARNING.md`: its `## Kept` lines and the last few `Hurt:` entries. A plan that repeats a recorded pain says so at `intent`. A plan may also start from an accepted change of the learning workflow; its intent is then that change.
1. **Intent.** Restate what you understood and ask him one question: is this right? Commit the plan first: `spacedock gate prepare` refuses an uncommitted card. Then put the gate with it, and record his answer with `spacedock gate record`. Do not design.
2. **Cut.** Read what exists first. Where a screen is involved, align with him from the cheapest step to the dearest before anything is built. Each step starts only on his yes to the one before, never on a reply that merely raises no objection:
   1. The things on the screen, in conversation, with no picture, no file and no worker. Tell him each thing the screen holds and where it is made, edited, moved and shown, and ask whether that is all of it. Settled only when he says that is all of it and adds nothing; a reply that adds a thing, refuses, or does not say so is not that answer.
   2. A low-fidelity wireframe.
   3. A clickable mock-up.
   4. The build. It is not started here: his yes to the mock-up settles the design, and the build goes through the task list below and the development workflow like any other work.

   Steps 2 and 3 are drawn on the Paseo Design canvas where it is present, and his comments are taken from it; before step 2, read the [design-canvas extension](../../../../extensions/design-canvas/EXTENSION.md) and do what it says. Where it is absent, each is one self-contained HTML file he opens. Something he calls a proof of concept skips steps 1 to 3. Anything else that has to be seen to be judged and is not a screen gets a clickable mock-up before any build.

   Propose the fewest tasks. Each carries `Inputs:`, `Outputs:`, `Crosses:` and a `Contract:` line for every boundary in `Crosses:` (`Order:` across more than one place), written against the code as it is. One gate for the list.
3. File each approved task in the development workflow, copying its contract lines verbatim into the card's `## Scope`, and start the first with `delegated-engineering:dev`.

Show him the plan and its questions on the Paseo Progress panel where the host has it (`paseo-progress`): one ticket per task, each question through `question ask`.
