# 0041. DE removes only what it recorded, a day after its last change

Date: 2026-12-31

## Status

Accepted

## Context

Agents clone and install into temporary folders that stay after their work ends, and nothing records who made them. A folder's name or age does not show whose it is or whether anyone still needs it.

## Decision

**Words:** Captain, 2026-12-30 and 2026-12-31, answers to the first officer's questions on whose temporary data may be removed and when (private decision record).

**Options considered:**
- Remove only folders DE made and recorded, whole, after a day with no change inside (chosen)
- From a recorded folder remove only what can be fetched or built again, and keep the rest
- Find leftover folders by name or age, whoever made them

**Recommended:** Remove only folders DE made and recorded, whole, after a day with no change inside.

**Protects:**
- `bin/de_temp.py` — `judge`, which decides whether a recorded folder may be removed

A sweep removes a folder only when a record made with the folder names it: a direct child of DE's scratch root, with the same device and inode. It then goes whole after 24 hours with no change inside, uncommitted and unpushed work included. Whatever has no record, or has one that cannot be understood, is kept and listed. All of DE's temporary resources on a host share one registry, and only the kind of a record decides which program may end it.

## Consequences

An agent must push or move out what it wants to keep. Folders made any other way are never removed. No command removes a folder on request and no timer is installed: the sweep runs when a scratch folder is made and when a session starts.
