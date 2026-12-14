---
name: main-fo
description: Report what the fleet is doing from one command, `de fleet status`: open cards with their seats, what the watcher's tick judges stopped, and what closed with no seat told. Use when the Captain asks what the fleet is doing, or before you act on what is stopped.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Main first officer

Invocation: `delegated-engineering:main-fo`

Run `${CLAUDE_PLUGIN_ROOT}/bin/de fleet status --json` and report from its output alone. Do not rebuild a verdict from `spacedock status`, the card files or the panel: the command asks the same function the watcher's tick asks.

Read the output per project:

- `open`: every open card with its `owner` (the seat), `quiet_minutes`, `stopped` and `waiting`. `stopped: true` is the tick's verdict. `stopped: null` means the tick does not judge that card (a gate or initial stage, or a workflow the project does not list); say it is not judged, never that it is moving.
- `closed`: cards completed with their `completed` time, `pr` and `verdict`; `no_seat` lists the closed cards that name no `owner`, which no seat was told about.
- `failed`: anything the command could not read, with its place. Report each one first, as it is: a card or entry that failed is not part of the counts.
- `tick`: when the tick last finished and its result; an old or missing `finished` means nothing is judging.

Answer in this order: what failed, what is stopped and who owns it, what waits, what closed with no seat, then the rest. The command only reads; to act on a stopped card, use the card's seat or the watcher's own verbs (`de fleet ...` runs the watcher command).
