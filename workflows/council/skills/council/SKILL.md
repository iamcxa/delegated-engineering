---
name: council
description: Convene a council of three models to decide, in the Captain's place, a question the first officer would otherwise put to him. Use before asking him anything that falls inside what agents may decide.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Council

Invocation: `delegated-engineering:council`

Stage skills: deliberate delegated-engineering:council-member (ADR 0002)

First officer: hand the orchestration of the project's `docs/council` workflow to `spacedock:first-officer`; this skill and the workflow page are the standard it runs to. A worker dispatched to one stage does only that stage (ADR 0002).

You are the first officer. Before you ask him a question, run one council in the project's council workflow (`docs/council`); the [workflow page](../../workflow/README.md) says what each stage must hold.

A question that is his by PROTOCOL needs no council: a hard stop (H1 to H5), any question asked at a gate (the scope gate of a task, a gate of a plan; PROTOCOL 4), a narrowing of the scope (PROTOCOL 3 and 5), and the cases PROTOCOL 11 keeps for his first-hand word. Ask him directly with `His: <item>` in the background. One gate is not his: a change at the learning workflow's `proposed` gate, which comes here as `learn/<slug>` unless it touches what PROTOCOL keeps his.

1. **Frame.** `spacedock new <slug> --workflow-dir docs/council` with the template of the workflow page. Write the question exactly as you would have asked it. Run every premise a command can settle and record it in a `premise` block, `$ <command>` and then what it printed, as the workflow page gives. Fill `risk`, `places`, `undo`, `options`, then run `python3 ${CLAUDE_PLUGIN_ROOT}/scripts/council.py classify <card>` and write `class`. Commit the card.
2. **Check.** Set `status: check` and run `python3 ${CLAUDE_PLUGIN_ROOT}/scripts/council.py facts <card>`. Exit 1 means a premise is `contradicted`: back to Frame. Exit 2 names what to fix in `## Premises tried`. Exit 0: commit and go on.
3. **Deliberate.** Start the three members it printed, at the same time, each with the same prompt and none seeing another's answer. On a host with Paseo, one `create_agent` per member with its provider, model and thinking level, titled `[Council] <slug>`, in the project root. The prompt is exactly what `python3 ${CLAUDE_PLUGIN_ROOT}/scripts/council.py brief <card>` prints (the `delegated-engineering:council-member` steps with everything a member decides from), so each member answers in one turn. Wait for the finish notifications; do not poll. Write each answer under `## Members` in the form the workflow page gives. A member that fails or does not answer is retried once on the same model; a second failure, or a family whose quota is out, is written as `out — <why>` and the council rules on the remaining two votes; with fewer than two votes it cannot rule: set `verdict: unavailable`, write why under `## Ruling`, set `status: done`, and go to Act.
4. **Rule.** Run `python3 ${CLAUDE_PLUGIN_ROOT}/scripts/council.py tally <card>`; exit 2 names what to fix. Write `verdict`, `choice`, `decided` and `## Ruling`, set `status: done`, and commit. Archive the three members.
5. **Act.** `ruled`: do what the choice says, and tell him nothing unless he asks; the card is the record; where the workflow page of the asking card reserves the decision for him, the ruling is not applied and the question goes to him. `his` or `unavailable`: ask him with `paseo-progress question ask`, with `Council: docs/council/<slug>.md` in the background and, for `his`, the option the tally printed as your recommendation. Then write `applied_to`: where the decision went (the pull request, card or file for `ruled`; the question number it printed for `his` or `unavailable`), and commit the card.

A host without the three model families cannot convene the council: frame the card, set `verdict: unavailable` with the reason under `## Ruling`, set `status: done`, and go to Act.
