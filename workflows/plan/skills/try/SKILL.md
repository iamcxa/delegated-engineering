---
name: try
description: Run the guesses in a plan's tasks on a scratch copy before the Captain approves them. Use only when a first officer dispatched you to the try stage of a plan.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Try

Invocation: `delegated-engineering:try`

1. Read the plan's `## Tasks`. A guess is a `Contract:` line with no `Tried:` line under it; a `Failed:` line does not make it tried. With no guess, report that and stop.
2. From the project's root (the main checkout, not your worktree, which has no state checkout), run `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/past_failures.py" list docs/review <each file the plan's tasks will touch, quoted>` and open each line that may bear on a guess with `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/past_failures.py" show <ref>`. When one already rejected the same design, quote it under the line it touches.
3. Run the least certain guess first, then every other guess, on the real tool or interface the line names, in a scratch repository or folder, never in the project's checkout: make any clone or install in a folder from `${CLAUDE_PLUGIN_ROOT}/bin/de temp new <slug>`; DE removes that folder, whole, once its maker is done with it: once your Paseo agent is archived and a day has passed since both the archive and the last change inside; while the agent is not archived, after 14 days with no change inside; never while Paseo cannot be asked about the agent; and, made outside Paseo, after a day with no change inside. So push or move out what must be kept. Its other scratch files stay under `/tmp/de-<slug>/`. Do not read the code to decide; run it.
4. In your final message report, per `Contract:` line, one `Tried:` line when the run held or one `Failed: round <n>:` line when it did not, each with the command, what it printed and the date. Never edit, commit or push the card, whatever the generated assignment says; the first officer writes your lines onto it.
5. What you wrote to try a guess is thrown away; open no pull request.
