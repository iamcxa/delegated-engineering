---
name: build
description: Build one round of a scoped task on its branch. Use only when a first officer dispatches you to build a development task or make one of its pieces.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Build

Invocation: `delegated-engineering:build`

The worker builds in its own worktree.

## When an ADR is owed

Use each reserved number from the card’s `## Number guards`. For an owed ADR, write it with its reserved number using `delegated-engineering:number-guards` and `writing.md` in `delegated-engineering:read-adr`, then follow `delegated-engineering:decision-records`. Report `ADR: <number>` and its path, or `ADR: none owed`. Commit an owed record before the whole is checked for a cut. Include the decider’s own words, the options considered and the recommended option in the Decision. When an older record touched by the change has no recommendation, add `**Recommended:** not recorded`.

## Build and report

Read the task’s `## Scope` and any `Captain tried:` line at the dispatched card path. With a state checkout, use `docs/<w>/.spacedock-state/<slug>.md` in the main checkout. The card stays out of the pull request. Read what exists, including applicable ADRs, before adding anything; reuse it, identify those ADRs in the report or say `none`, and stay within scope. Write tests under rule 1 of the review workflow page’s “Rules of a round”. Build the whole outcome on the task branch unless assigned a piece or repair. Run the scope proof and paste the real output into your report. If the scope carries a generated-contract line, run its search before pushing; leave only the uses the scope names. Commit before checking the range.

From the repository root, run `${CLAUDE_PLUGIN_ROOT}/bin/de check tests <branch-point>..<head>` against the range from its branch point with the base branch before opening a pull request. A refusal identifies a test that matches page words, an error sentence or printed text. Use an assertion on behaviour (exit status, parsed data or a file effect), or add the `reader:` marker for printed text consumed by another program, under rule 1.

For the whole before a try, push and report the exact commit. Follow the workflow page’s first-build and try decision for opening a Draft. If sent only to open a single Draft after his yes, check that the head is the recorded commit. If it differs, stop and report it. Otherwise run the range check above and open the Draft from that commit, without changing it. Report any failure.

Report what changed, the exact commit, every command with output including the proof, and what you did not do.

## Returns

On return from verify or review, read the findings, fix what is material, and commit and push on the existing pull request branch or, before a cut, the whole branch. For a finding after the last merge of a cut, branch from main, use its new `Piece:` line, push, open a Draft against main, and report the exact commit.

Run the verify and review findings’ `Cases:`. Report what you decline and why, using `Case declined: <why>`. See the first officer’s handover instructions for disposition.

## When repairing the whole before a cut

For work that will be cut, a repair after the look at the whole does the least that stops the harm: put back what the old version did, refuse, or ask the person.

It adds no new automatic behaviour.

The builder lists in its report every way in, screens and commands, that reaches the same text or setting, and stops the harm at each.

Name in your report anything whose wanted behaviour needs more, for the first officer to file separately.

## When making a piece

Create its own branch from the start on its `Piece:` line. Take only its part of the commit on the `Checked whole:` line and its listed differences. Run the range check, push, and open a Draft against main. If it starts from another piece, wait until that piece is open or merged before opening the Draft.

## Pull request text

- **Pull request text:** The title is `<type>(<scope>): <what changes>`: a type release-please reads (`feat`, `fix`, `perf`, `revert`, `docs`, `style`, `refactor`, `test`, `build`, `ci`, `chore`), taken from what the change does and not from the branch name; the scope a module name or, where the project tracks issues, the one issue it closes; lower case, imperative, no full stop, 70 characters at most.

A subject release-please cannot parse drops the change from every changelog with no sign, so before the pull request is opened `printf '%s\n' '<title>' | ${CLAUDE_PLUGIN_ROOT}/bin/de check title` must print `ok`, and each commit subject that will reach the trunk has the same shape.

A title holding a single quote is written to a file and passed as `de check title < <file>`.

State what changed and the tests run. Follow the project’s `.github/PULL_REQUEST_TEMPLATE.md` where it has one; otherwise give the test output and known limits in the body as well.

Each number or claim in it names the command and date that produced it.

A change of more than 100 lines also holds `## Notes for the reviewer`: four to eight lines on what a reviewer cannot infer from the diff (a choice between designs, a deliberate fallback, a link between files), none on what reads plainly.

A commit message that says always, never, only or exactly names the mechanism that makes it so, and carries the sign-off where the project requires one.

## Evidence

- **Evidence:** process records (task and review cards, stage reports, interview notes, real review content, host names, other people's names) stay in this private repository.

An image is attached only when the change is seen on a screen, is made with demo data, and at most 5 per task, 200 KB each, kept in the task's folder (in the state checkout when the workflow has one; the pull request head carries no card).

## Scratch

- **Scratch:** every worker makes any clone or install in a folder from `${CLAUDE_PLUGIN_ROOT}/bin/de temp new <slug>`; DE removes that folder, whole, once its maker is done with it: once your Paseo agent is archived and a day has passed since both the archive and the last change inside; while the agent is not archived, after 14 days with no change inside; never while Paseo cannot be asked about the agent; and, made outside Paseo, after a day with no change inside.

So push or move out what must be kept.

Its other scratch files (logs, diffs) stay under `/tmp/de-<slug>/`; nothing else of its own goes in `/tmp`.
