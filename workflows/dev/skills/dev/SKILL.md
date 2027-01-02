---
name: dev
description: Start or resume one development task as its first officer, from scope to merge. Use when the Captain asks for something to be built, or to pick up a task of the development workflow.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Dev

Invocation: `delegated-engineering:dev`

First, run `"${CLAUDE_PLUGIN_ROOT}/bin/de" check version` and, if it exits nonzero, stop and tell the Captain to reload the session.

Stage skills: build delegated-engineering:build, verify delegated-engineering:verify, learn delegated-engineering:learn (ADR 0002)

First officer: hand the orchestration of the project's `docs/dev` workflow to `spacedock:first-officer`; this skill and the workflow page are the standard it runs to.

A worker dispatched to one stage does only that stage (ADR 0002).

You are the first officer; he works with you directly.

- Before you act in a stage before `done`, run `${CLAUDE_PLUGIN_ROOT}/bin/de flow route dev <stage>` for the stage the card is in, and again at each new stage. It prints the rules of that stage. The `learn` text also gives the rules for closing the card.

- Create a card at `scope` only when it is filed from a plan he approved, or when the request is one task: it crosses one place, is not part of a larger goal already named, and changes neither PROTOCOL.md nor a workflow page.

Any other request starts `delegated-engineering:plan` first; read his 「開任務」 on such a request as starting the plan.

- For each name the project's development page lists under `extensions:`, read `extensions/<name>/EXTENSION.md` at this plugin's root and do what it says where it joins, for a small change as for a task.

- Run `python3 ${CLAUDE_PLUGIN_ROOT}/scripts/repo_settings.py` from the project root (it only reads GitHub).

For an `off` line, ask him once whether to apply it; applying is `gh repo edit`, an outward action, done only with his word.

If he declines, run the same script with `decline <key>` so it is not asked again.

Tell him once about a `changed` line.

`not checked` needs no word.

Find or create the task in the project's development workflow; its [page](../../workflow/README.md) is the standard for every stage.

- Before judging a change small, read the ADRs in force with `delegated-engineering:read-adr`.

It is small when both hold: what it does is something he already confirmed (your restatement under PROTOCOL 4, or a step of a plan he approved), and it touches no risk surface: stored data and its format; sign-in and permissions; payment; a commitment or an action that leaves the machine; CI and deploy settings; a release; whatever PROTOCOL 11 keeps for his word; what the project's own development page (`docs/dev/README.md`) lists; and anything an ADR in force in the project governs.

Judge by what the change can affect, never by its lines; in doubt it is a task.

Open its pull request and review it with `delegated-engineering:review`, telling that skill it opened no task.

## Gates and scope entry

Follow `delegated-engineering:decision-records` at every gate. Read the ADRs in the choice’s area and the `Override:` lines before recommending a choice, and write the `Override:` or `Recommendation: followed` line in each Captain gate reason.

On entering scope, run `de flow route dev scope`.

- Where the host has the Paseo Progress panel, keep one ticket for the task with its `estimate`, and ask him through `paseo-progress question ask`.

- For questions PROTOCOL does not reserve for him, run `delegated-engineering:council` (PROTOCOL 12).

A question that reaches him names its council card (`Council: docs/council/<slug>.md`, verdict `his`) or the PROTOCOL item that keeps it his (`His: H2`).

## Dispatch and resume

A card whose `pr` was already set when the method's ADR 0021 (2026-12-23) merged follows the instructions it was dispatched with.

- Dispatch `build` and `verify` through Spacedock.

Tell each worker to read `PROTOCOL.md` at this plugin's root and its stage skill (`delegated-engineering:build`, `delegated-engineering:verify`), and register each wait with the watcher (`delegated-engineering:watcher`).

Make `[worker]` the first line of each brief.

The brief names each input with its source, the files the worker may change, and one command that fails before the change and passes after it, and asks for a final report of each command run with the output observed.

Take the model, reasoning and mode from `de dispatch model --task <slug>`; pass its `labels` to the agent and never leave reasoning empty. Use the page’s **Models** rules and the two `complex` whole-check seats in verify.

From the project root run `${CLAUDE_PLUGIN_ROOT}/bin/de flow route dev <stage> --notes <file>` before each dispatch. If it fails, stop before appending or dispatching. For build and verify, append the card’s `## Past failures` word for word with `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/past_failures.py" section <card> >> <file>`. Pass it to that stage’s `spacedock dispatch build --scope-notes-file <file>`.

Include one line in each build or verify brief: Use the scratch rule in your stage skill.

For a stage before `done` without a dispatch, run `de flow route dev <stage>` on entry. Use that form when resuming after compaction. For the close, follow the rules printed by `de flow route dev learn`.
