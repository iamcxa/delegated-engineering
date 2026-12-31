---
name: build
description: Build one round of a scoped task on its branch. Use only when a first officer dispatches you to build a development task or make one of its pieces.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Build

Invocation: `delegated-engineering:build`

Use each reserved number from the card's `## Number guards`. For an owed ADR, write it using `delegated-engineering:number-guards` and the `writing.md` of `delegated-engineering:read-adr`, then follow `delegated-engineering:decision-records` and report `ADR: <number>` and its path; otherwise report `ADR: none owed`. For work that will be cut, commit the record before the whole is checked. The record carries the decider's own words, the options considered and the option recommended in its Decision; an older record the change touches without a `**Recommended:**` line takes `**Recommended:** not recorded`.

1. Read the development page’s `build` stage, then the task's `## Scope` and any `Captain tried:` line at the card path the dispatch gives you (with a state checkout, `docs/<w>/.spacedock-state/<slug>.md` in the main checkout, never a copy in your worktree; the card is not part of your pull request) and, when you were sent back, the verifier's or reviewer's findings. Fix what is material; say which findings you decline and why. For work that will be cut, follow the repair rule under **Returns** in the [development page](../../workflow/README.md#build), and name in your report any wanted behaviour that needs more, for the first officer to open as its own task.
   When sent just to open a single Draft after his yes, check that the branch head matches the recorded commit. If it differs, stop and report it. Otherwise skip to step 4 and report any failure without changing that commit.
   When sent to make a piece, create its own branch from the start on its `Piece:` line. Apply only that piece's part of the commit on the `Checked whole:` line and its listed differences. Run step 4, then follow the piece case in step 5.
2. Read what exists before adding anything; reuse it, including the ADRs in force that govern the files or behaviour, named in your report or `none`.
3. Write tests under rule 1 of the review workflow page's "Rules of a round". Build the whole outcome on the task branch. On a return, pick the branch under **Returns** in the [development page](../../workflow/README.md#build). Run the proof named in the scope and paste its real output into your report. When the scope carries a generated-contract line, run its search before pushing and leave nothing it finds except the uses the scope names. Commit before checking the range.
4. From the repository root, run `${CLAUDE_PLUGIN_ROOT}/bin/de check tests <branch-point>..<head>` on the pull request range from its branch point with the base branch before opening it; a refusal identifies a test matching page words, an error sentence or printed text, so replace it with an assertion on program behavior (exit status, parsed data or a file effect), or for printed text compared by another program add a `reader:` marker, following rule 1 of the review workflow page’s "Rules of a round".
5. Follow the development page for this round:
   - For a piece made at the cut, push its branch and open a Draft against main.
   - For a fix after the last merge of a cut, use its own `Piece:` line. Push its branch, open a Draft against main and report its exact commit.
   - If the pull request is already open, push the fixes to it and report back.
   - Otherwise, if a try is owed and the card has no `Captain tried:` line, push and report the exact commit. Open no pull request.
   - If opening a single Draft after his yes, use the commit on that line without another commit. If no try is owed, push and open the Draft after the first build.
   - Report what changed, the exact commit, each command with its output (including the proof) and what you did not do. For a Draft, write the title and body as the development page's `Pull request text` bullet says, and run `printf '%s\n' '<title>' | ${CLAUDE_PLUGIN_ROOT}/bin/de check title` until it prints `ok` before opening the pull request.
6. Evidence: process records (task and review cards, stage reports, interview notes, real review content, host names, other people's names) stay in this private repository. The pull request body carries what changed and the tests run. Attach an image only when the change is seen on a screen, made with demo data, at most 5 per task, 200 KB each, kept in the task's folder (in the state checkout when the workflow has one; the pull request head carries no card). Make any clone or install in a folder from `${CLAUDE_PLUGIN_ROOT}/bin/de temp new <slug>`; DE removes that folder, whole, once its maker is done with it: once your Paseo agent is archived and a day has passed since both the archive and the last change inside; while the agent is not archived, after 14 days with no change inside; never while Paseo cannot be asked about the agent; and, made outside Paseo, after a day with no change inside. So push or move out what must be kept. Keep your other scratch files under `/tmp/de-<slug>/`.

Take the model, reasoning and mode from `de dispatch model --task <slug>` for worker seats; pass its `labels` to the agent and never leave reasoning empty.
