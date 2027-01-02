After a compaction, run `de flow route dev verify` again.

# Verify

## When scope calls for a walk

For each `Walk: agent | <criterion>` line of the scope, the first officer dispatches, before the verifier, a new worker on the `medium` level (MODELS.md), not higher, given only what a real agent would get: the thing to be walked as installed, at a named commit or at its published address, and the request as its user would put it.

It saves that worker's whole report as `<task slug>/walk/<N>.md` beside the task card and gives the verifier the path.

## Before a cut

Check the whole tried commit with everything that will land, including any owed ADR. The verifier uses it and the reviewer reads the whole branch. Mark briefs `whole` for both the verifier and the `delegated-engineering:review-diff` reviewer. After any agent walk, dispatch them together: both take `complex` and neither built the change. For each run `"${CLAUDE_PLUGIN_ROOT}/bin/de" dispatch model --task <slug> --role verify --level complex --after <family of the build>`. Give them every way into each changed screen or command and what each could do before. Tell both to run and show any suspected loss of a person’s work even if the review rules would otherwise allow a note. For a piece, mark its verify brief `piece <n>`.

## When repairing the whole before a cut

Put the build skill’s whole-repair rule in each repair brief: on the whole branch, with no pull request, the least that stops the harm and no new automatic behaviour. The same two workers check only that each finding is gone at every way in and what the repair commits touch.

## Before every task leaves verify

Before the task leaves `verify` the first officer runs, from the task's worktree, `"${CLAUDE_PLUGIN_ROOT}/bin/de" check walk <card> <branch-point>..<head>` (`<branch-point>` is `git merge-base <trunk> HEAD`); anything but `ok` holds it. It also holds a task whose pull request changes a skill or workflow page (a `SKILL.md`, `AGENTS.md`, `CLAUDE.md` or `PROTOCOL.md`, a `workflows/<name>/workflow/README.md`, a `docs/<name>/README.md`) while its scope owes no walk. Exit 2 means the card or the range could not be read, the range is not `<base>..<head>`, or it changes no file: correct the card path, the range or the working directory (the check runs from the task's worktree), then run the check again.

## When a required walk line is missing

When verify is held for a missing walk, add `Walk: agent | <criterion>` or `Walk: user | <criterion>` to `## Scope` without asking the Captain again. For an agent walk, dispatch it and give its report to the verifier; for a user walk, the verifier makes it. Either way, get a new `Walk run:` line and rerun the check. If adding `Walk: none (<reason>)` at verify, ask him first.

## When scope has a Handoff line

A task whose scope has a `Handoff:` line has the plan's criteria walked here through the `Walk: user` lines the plan filed.

## When both workers pass the whole before a cut

Once both pass on the same commit and `de check walk` passes, record `Checked whole: <commit>` on the task card and enter `review`.

Next: `de flow route dev review`. On a return to `build`, run `de flow route dev build` first.
