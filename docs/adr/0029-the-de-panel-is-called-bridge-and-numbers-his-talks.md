# 0029. The DE panel is called Bridge and numbers his talks

Date: 2026-12-29

## Status

Accepted

## Context

The panel beside the Fleet panel was called DE, as the whole package is, so nobody could name it in a sentence. The name Bridge was free: it had belonged to a tab of the Fleet panel, which ADR 0010 made a view of `de fleet` and which shows as Fleet since; only `client/bridge.tsx` and older records still carry it.

A question, an activity and an output each have a number on their board, and a talk had none, so it could only be quoted. The record of talks holds an internal ID and drops old entries, so a number counted on the spot would move from one talk to the next. ADR 0028 lets the panel keep two files and says that a third would reopen it.

## Decision

**Words:** Captain, 2026-12-29, yes to the name and to the numbers, and in a second answer yes to storing the list of numbers (private decision record).

**Options considered:**
- the panel is called 艦橋 (Bridge), and it keeps a list of which talk has which number (chosen)
- it keeps the name DE, and a talk stays without a number
- a number is counted anew at every read

**Recommended:** the first option

**Protects:**
- `paseo-plugin/server/talk-numbers.ts` — gives a number once and never again, and never lets a fault hide a talk

**The name.** Bridge is the name of this panel alone: on its tab and on its button. The plugin's ID stays `watcher-activity` and the panel's stays `work`, so an installed copy and its settings go on. ADR 0006 and 0010 use the name for what is the Fleet panel now.

**What is stored.** `talk-numbers.json` in `~/.local/state/delegated-engineering/pane/` on the host, readable by the host's user alone: the ID of each talk and its number, and nothing of what was said. `talk-numbers.json.last` beside it holds the highest number given and is written first. While the list is written, `.new` and `.lock` stand beside it for a moment. A talk gets its number when the panel first lists it, in the order of asking, from one count for all projects of the host. It keeps it after the record drops the talk, and no other talk gets it. No `de` command reads the list.

**When something is wrong with it.** The talk stands without a number and the plugin's log says why. A list that is missing or cannot be read is set aside, if there is one, and another begins above the highest number; talks from before that moment stay without one, because nobody can tell which they had. Without the highest number too, a damaged list is left as it is and nothing new gets a number.

**How to delete it.** Remove `talk-numbers.json` and `talk-numbers.json.last` together. The count then begins at 1 again, over the talks that the record still holds. Nothing else depends on them.

## Consequences

- He can name a talk in any conversation, but an agent cannot look the number up: no command prints it.
- Numbers of one project have gaps where other projects took one.
- A store of anything he wrote, or a number that a command has to know, would reopen this.
