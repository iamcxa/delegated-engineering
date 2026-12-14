---
name: build
description: Build one scoped task as a dispatched worker and open its Draft pull request. Use only when a first officer dispatched you to the build stage of a development task.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Build

Invocation: `delegated-engineering:build`

Use each reserved number from the card's `## Number guards`. For an owed ADR, write it using `delegated-engineering:number-guards` and the `writing.md` of `delegated-engineering:read-adr`, then follow `delegated-engineering:decision-records` and report `ADR: <number>` and its path; otherwise report `ADR: none owed`. The record carries the decider's own words, the options considered and the option recommended in its Decision; an older record the change touches without a `**Recommended:**` line takes `**Recommended:** not recorded`.

1. Read the task's `## Scope` at the card path the dispatch gives you (with a state checkout, `docs/<w>/.spacedock-state/<slug>.md` in the main checkout, never a copy in your worktree; the card is not part of your pull request) and, when you were sent back, the verifier's findings. Fix what is material; say which findings you decline and why.
2. Read what exists before adding anything; reuse it, including the ADRs in force that govern the files or behaviour, named in your report or `none`.
3. Write tests under rule 1 of the review workflow page's "Rules of a round". Build the outcome and nothing else. Run the proof named in the scope and paste its real output into your report. When the scope carries a generated-contract line, run its search before pushing and leave nothing it finds except the uses the scope names.
4. From the repository root, run `${CLAUDE_PLUGIN_ROOT}/bin/de check tests <branch-point>..<head>` on the pull request range from its branch point with the base branch before opening it; a refusal identifies a test matching page words, an error sentence or printed text, so replace it with an assertion on program behavior (exit status, parsed data or a file effect), or for printed text compared by another program add a `reader:` marker, following rule 1 of the review workflow page’s "Rules of a round".
5. Commit, push the branch and open a Draft pull request. Report: what changed, each command you ran with the output you observed (the proof's among them), what you did not do. Write the title and body as the development page's `Pull request text` bullet says, and run `printf '%s\n' '<title>' | ${CLAUDE_PLUGIN_ROOT}/bin/de check title` until it prints `ok` before opening the pull request.
6. Evidence: process records (task and review cards, stage reports, interview notes, real review content, host names, other people's names) stay in this private repository. The pull request body and every commit message carry what changed and the tests run, and nothing taken from a private record: no decision, finding or task id, no count or date from a card, no incident told from a card. A learning entry's own pull request is the one exception, as the review page states it. Attach an image only when the change is seen on a screen, made with demo data, at most 5 per task, 200 KB each, kept in the task's folder (in the state checkout when the workflow has one; the pull request head carries no card). Keep your scratch files under `/tmp/de-<slug>/`.

Take the model, reasoning and mode from `de dispatch model --task <slug>` for worker seats; pass its `labels` to the agent and never leave reasoning empty.
