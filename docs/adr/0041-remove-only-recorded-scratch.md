# 0041. DE removes only what it recorded, once the agent that made it is done with it

Date: 2026-12-31

## Status

Accepted

## Context

Agents clone and install into temporary folders that stay after their work ends, and nothing records who made them. A folder's name or age does not show whose it is or whether anyone still needs it. A day without a change does not show that either: work paused for a few days would lose its folder while the agent doing it is still there.

## Decision

**Words:** Captain, 2026-12-30, 2026-12-31 and 2027-01-01, answers to the first officer's questions on whose temporary data may be removed and when (private decision record).

**Options considered:**
- Remove only folders DE made and recorded, whole, following the Paseo agent that made them (chosen)
- Remove recorded folders after a day with no change inside, whoever made them
- From a recorded folder remove only what can be fetched or built again, and keep the rest
- Find leftover folders by name or age, whoever made them

**Recommended:** Follow the Paseo agent that made the folder: keep it while the agent is not archived, remove it a day after the archive, with 14 days without a change as the backstop; a folder made outside Paseo keeps the one-day rule, and one Paseo cannot be asked about is kept.

**Protects:**
- `bin/de_temp.py` — `judge`, which decides whether a recorded folder may be removed, and `remove_due`, which checks it again once it is renamed aside; `move`, the rename a folder makes either way, which replaces nothing; `remove_at`, which removes an emptied directory only while its name still holds it; `retire`, which deletes a record only after claiming it and reading the same bytes again; `check_worktree`, which counts a recorded worktree as inside only when the walk found it there

A sweep removes a folder only when a record made with the folder names it: a direct child of DE's scratch root, with the same device and inode. It then goes whole, uncommitted and unpushed work included. A folder made by a Paseo agent goes a day after that agent is archived; while the agent is not archived, or Paseo does not know it, only after 14 days with no change inside; and not at all while Paseo cannot be asked. A folder made outside Paseo goes after a day with no change inside. A folder changed within the last day stays. Before removing a due folder the sweep renames it aside, looks through it there and reads its record again, and removes it only if nothing changed and no hold appeared; otherwise it goes back. Neither move ever replaces anything: a folder whose path has been taken stays aside, and where the system has no such rename no folder is moved, so one still at its path is not removed, while one already set aside is still removed from there once due. Two losses are accepted. What a program already inside the folder writes while the sweep is doing that last check and the removal, or a hold set after the record was read, can be lost. And in the instant between the sweep or `de temp new` checking something and acting on it, what one of the same user's programs puts inside DE's private folders at the name DE is using is treated as DE's own, and can be removed then or later by the rule. Outside that instant, neither removes nor replaces what its check finds to be something else: an emptied directory goes only while its name still holds it, a record only while its bytes are those that were judged, and a line is taken back from the removal log only while the log ends in exactly that line, byte for byte. A folder goes only when each worktree that a repository inside it records was found in it by the look through it that decided: only what that look found in the folder makes one count as inside, at the cost of keeping a folder whose deleted worktree was not pruned. Whatever has no record, or has one that cannot be understood, is kept and listed. A record is never published over another, and goes with its folder: only once the folder is removed, or is at neither of its names, is the record renamed to a hidden name, read again there and deleted. All of DE's temporary resources on a host share one registry, and only the kind of a record decides which program may end it.

## Consequences

An agent must push or move out what it wants to keep. Folders made any other way are never removed. No command removes a folder on request and no timer is installed: the sweep runs when a scratch folder is made and when a session starts. Where Paseo cannot be asked, folders made by its agents accumulate until it can.
