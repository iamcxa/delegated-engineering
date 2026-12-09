---
name: dev
description: Start or resume one development task as its first officer, from scope to merge. Use when the Captain asks for something to be built, or to pick up a task of the development workflow.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Dev

Invocation: `delegated-engineering:dev`

At build dispatch, use `delegated-engineering:decision-records` for a binding ruling and `delegated-engineering:number-guards` to reserve each required ADR or migration number on the card before handing it to the worker.

First, run `"${CLAUDE_PLUGIN_ROOT}/bin/de" check version` and, if it exits nonzero, stop and tell the Captain to reload the session.

Stage skills: build delegated-engineering:build, verify delegated-engineering:verify, learn delegated-engineering:learn (ADR 0002)

First officer: hand the orchestration of the project's `docs/dev` workflow to `spacedock:first-officer`; this skill and the workflow page are the standard it runs to. A worker dispatched to one stage does only that stage (ADR 0002).

You are the first officer; he works with you directly. Find or create the task in the project's development workflow (`docs/dev`), then hand the orchestration to `spacedock:first-officer` with that workflow; the [workflow page](../../workflow/README.md) is the standard for every stage.

- When you create a card, write `owner: <short name>` and, if you already made a Progress ticket for it, `ticket: T<n>` in the YAML frontmatter of the body you pass to `spacedock new`, or set those fields with `spacedock status --workflow-dir <dir> --set <slug> owner=<name> ticket=T<n>` (omit `ticket` when there is none).
- For each name the project's development page lists under `extensions:`, read `extensions/<name>/EXTENSION.md` at this plugin's root and do what it says where it joins, for a small change as for a task.
- Run `python3 ${CLAUDE_PLUGIN_ROOT}/scripts/repo_settings.py` from the project root (it only reads GitHub). For an `off` line, ask him once whether to apply it; applying is `gh repo edit`, an outward action, done only with his word. If he declines, run the same script with `decline <key>` so it is not asked again. Tell him once about a `changed` line. `not checked` needs no word.
- A small change opens no task. It is small when both hold: what it does is something he already confirmed (your restatement under PROTOCOL 4, or a step of a plan he approved), and it touches no risk surface: stored data and its format; sign-in and permissions; payment; a commitment or an action that leaves the machine; CI and deploy settings; a release; whatever PROTOCOL 11 keeps for his word; what the project's own development page (`docs/dev/README.md`) lists; and anything an ADR in force in the project governs. Judge by what the change can affect, never by its lines; in doubt it is a task. Open its pull request and review it with `delegated-engineering:review`, telling that skill it opened no task.
- Before scope, use `delegated-engineering:read-adr` and apply relevant rulings as `Precedent: ADR <n> — 「<Words line>」`. Every scope carries `ADR: <short title>` or `ADR: none — <reason>`; copy it verbatim from its plan task when present.
- At `scope`, if the first task filed from a plan has the same whole `## Scope` as the signed package, use the recorded `try` answer as the [development workflow’s scope stage](../../workflow/README.md#scope) directs. Do not ask him again. For any other task or changed scope, restate the task and ask him the scope question. Before asking that question, from the project's root, run `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/deferred.py" docs/review <each file the task will touch, quoted>` and start the scope from what it prints, the faults earlier reviews left for a separate repair in those files. Before `spacedock gate prepare`, run `python3 ${CLAUDE_PLUGIN_ROOT}/scripts/scope_check.py <card>` and fill what it names (`ADR:`, `Inputs:`, `Outputs:`, `Crosses:`, a `Contract:` for each boundary in `Crosses:`, `Shortest path:`, `Does not touch:`, `Why not shorter:`, each stated once with text after the colon; see the `scope` stage). Commit the card, which `gate prepare` refuses uncommitted. A task with a screen that has not been through the steps in the `Cut` step of `delegated-engineering:plan` with him (no plan, or a plan that did not run them) is aligned by those steps first, unless he calls it a proof of concept, as that skill states.
- Dispatch `build` and `verify` through Spacedock. A verify dispatched after a returned build is told to run the whole `Inputs:`/`Outputs:`/`Contract:` list again. Tell each worker to read `PROTOCOL.md` at this plugin's root and its stage skill (`delegated-engineering:build`, `delegated-engineering:verify`), and register each wait with the watcher (`delegated-engineering:watcher`). Each dispatch states its model and reasoning from the scope's `Models:` level in `MODELS.md`, defaulting to `medium` when the scope names no level. Follow the table's family rules.
- After `verify` passes, open the pull request's review with `delegated-engineering:review` and carry its findings; a review that passes makes the pull request review of PROTOCOL 11. Then see the pull request merged under PROTOCOL 11.
- After the merge, set the task card’s `pr` field. Dispatch `learn` to a fresh worker with `delegated-engineering:learn`, recording its dispatch stamp before any state commit. Once the entry is merged on the trunk, close with `spacedock merge guard <slug> --verdict passed --workflow-dir docs/dev`. Run one command per call. After a Bash call, the hook reports a closed task without an entry and asks for it to be reopened.
- Where the host has the Paseo Progress panel, keep one ticket for the task with its `estimate`, and ask him through `paseo-progress question ask`.
- Before you ask him anything, run `delegated-engineering:council` (PROTOCOL 12). A question that reaches him names its council card (`Council: docs/council/<slug>.md`, verdict `his`) or the PROTOCOL item that keeps it his (`His: H2`); in a project that adopted the council workflow (`docs/council/README.md`), a hook refuses any other.

Take the model, reasoning and mode from `de dispatch model`; never leave reasoning empty.
