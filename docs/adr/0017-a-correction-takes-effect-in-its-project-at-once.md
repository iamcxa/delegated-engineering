# 0017. A correction takes effect in its project at once

Date: 2026-12-22

## Status

Accepted

## Context

A correction to a working method can recur while the official learning workflow waits for another sighting. Applying it within the project gives the person an immediate change and a way to reverse it.

## Decision

**Words:** Captain, 2026-12-22, Q673, answer A (private decision record): take effect at once in the project, one-step undo, back to the official method only after it is seen again elsewhere.

**Options considered:**
- take effect at once in the project, with one-step undo, and feed the official method only after another sighting elsewhere (chosen)
- take effect only after verification

**Recommended:** take effect at once in the project, with one-step undo

**Protects:**
- `scripts/practice.py` — append immediately to the project's shared Git directory and retain the previous file

A correction that changes a repeatable method takes effect in its project when judged. New sessions in other worktrees read that practice. The message hook shows each pending addition once per session and records which sessions saw it; the next eligible message in a session already shown it removes that notice. A single-message session leaves it pending for another session. Undo removes the latest addition and its matching notice in one step. The hook passes the transcript path and size without reading it; only the detached worker reads it. Promotion to the official method follows the existing learning workflow after the same correction is seen elsewhere.

## Consequences

The project can act on a mistaken judgment before the person sees the notice. The previous practice file gives one undo; the judgment is local to the repository on this machine. The practice cannot override the protocol or permissions. Another sighting elsewhere may warrant promotion through learning.
