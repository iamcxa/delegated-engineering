# 0029. The DE panel is called Bridge and numbers his talks

Date: 2026-12-29

## Status

Accepted

**2026-12-31.** The Fleet explorer and `client/bridge.tsx` have been removed. The workflow editor remains under `watcher-activity` as decided in [ADR 0037](0037-watch-is-a-separate-paseo-plugin.md).

## Context

The panel beside the Fleet panel was called DE, as the whole package is, so nobody could name it in a sentence. The name Bridge was free: it had belonged to a tab of the Fleet panel, which ADR 0010 made a view of `de fleet` and which shows as Fleet since; only `client/bridge.tsx` and older records still carry it.

A question, an activity and an output each have a number on their board, and a talk had none, so it could only be quoted. The record of talks holds an internal ID and drops old entries, so a number counted on the spot would move from one talk to the next. ADR 0028 lets the panel keep two files and says that a third would reopen it.

## Decision

**Words:** Captain, 2026-12-29, yes to the name and to the numbers, and in a second answer yes to storing the list of numbers. On 2026-12-30 he ruled that the name is the English word (private decision record).

**Options considered:**
- the panel is called Bridge, and it keeps a list of which talk has which number (chosen)
- it keeps the name DE, and a talk stays without a number
- a number is counted anew at every read

**Recommended:** the first option

**Protects:**
- `paseo-plugin/server/talk-numbers.ts` — gives a number once and never again, and never lets a fault hide a talk

**The name.** Bridge is the name of this panel alone: on its tab and on its button, in the Chinese interface too. The plugin's ID stays `watcher-activity` and the panel's stays `work`, so an installed copy and its settings go on. ADR 0006 and 0010 use the name for what is the Fleet panel now.

**What is stored.** `talk-numbers.json` in `~/.local/state/delegated-engineering/pane/` on the host, readable by the host's user alone: the ID of each talk and its number, and nothing of what was said. `talk-numbers.json.last` beside it holds the highest number given and is written first. After a loss the list also holds the time from which it counts again. While the list is written, a `.new` file stands beside it for a moment, and a `.lock-` file of each host that wants to write. A host that sees the `.lock-` file of another running one gives no number and tries again at the next read. However long a host stops while it writes, nobody writes meanwhile; the file of one that no longer runs is removed. A host is known by its process number alone. So when one crashes while it writes and another program gets that number, no new talk gets a number until that program ends. He can end that sooner without losing a number: delete the `.lock-` file with that process number in its name, and leave the other two files. A talk gets its number when the panel first lists it, in the order of asking, from one count for all projects of the host. It keeps it after the record drops the talk, and no other talk gets it. No `de` command reads the list.

**When something is wrong with it.** The talk stands without a number and the plugin's log says why. A file that cannot be opened, for want of a permission for example, is left as it is: the talks stand without a number until it can be read again. A list that is missing, cannot be parsed or has one number twice is set aside, if there is one, and another begins above the highest number; talks from before that moment stay without one, because nobody can tell which they had. A highest number counts only as one whole number of 1 or more. Where the new talks would need one beyond 9007199254740991, the largest that is sure to differ from the next, no number is written and they stand without one; a damaged list may have been set aside before that, with the time from which a new one counts. Where it does not count, a list that is whole and not empty tells it too. Where that does not help either, nobody knows which numbers were given: the files are left as they are, those talks stand without a number and nothing new gets one, until he deletes the files as below.

**How to delete it.** Remove `talk-numbers.json` and `talk-numbers.json.last` together. The count then begins at 1 again, over the talks that the record still holds, so a number he wrote down before may then name another talk. Nothing else depends on them.

## Consequences

- He can name a talk in any conversation, but an agent cannot look the number up: no command prints it.
- Numbers of one project have gaps where other projects took one.
- A store of anything he wrote, or a number that a command has to know, would reopen this.
