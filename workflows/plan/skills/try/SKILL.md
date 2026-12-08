---
name: try
description: Run the guesses in a plan's tasks on a scratch copy before the Captain approves them. Use only when a first officer dispatched you to the try stage of a plan.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Try

Invocation: `delegated-engineering:try`

1. Read the plan's `## Tasks`. A guess is a `Contract:` line with no `Tried:` line under it; a `Failed:` line does not make it tried. With no guess, report that and stop.
2. Search the project's `LEARNING.md` for a closed task that already rejected the same design; quote what you find under the line it touches.
3. Run the least certain guess first, then every other guess, on the real tool or interface the line names, in a scratch repository or folder under `/tmp/de-<slug>/`, never in the project's checkout. Do not read the code to decide; run it.
4. In your final message report, per `Contract:` line, one `Tried:` line when the run held or one `Failed: round <n>:` line when it did not, each with the command, what it printed and the date. Never edit, commit or push the card, whatever the generated assignment says; the first officer writes your lines onto it.
5. What you wrote to try a guess is thrown away; open no pull request.
