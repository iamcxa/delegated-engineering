# 0019. What a person can meet is done only after they try it

Date: 2026-12-22

## Status

Accepted

## Context

A merged task's walks establish the effect on its slice. The map also needs to distinguish work the owner can try from work completed on verification evidence alone.

## Decision

**Words:** Captain, 2026-12-22, Q696, answer A (private decision record).

**Options considered:**
- A: a slice a person can see or use waits until the owner tries it; internal work completes on verification evidence (chosen)
- Other options not recorded here.

**Recommended:** A

**Protects:**
- `scripts/de_map.mjs` — the state derived from a task's merged record, verification and walks

A slice a person can see or use is done only after the owner has tried it. It reads waiting until then. Work nobody can see is done on the verifier's evidence. A recorded owner try is sufficient evidence. Otherwise completion or waiting from the verifier’s evidence requires every linked task, excluding dropped tasks, to have a merged pull request, the current verify pass and every owed walk run; a task with no walk declaration stays in progress. Evidence-only completion can be lowered when another linked task is less advanced.

## Consequences

The map can show completed internal work without asking the owner to repeat a verifier's work. A user-facing slice remains waiting for the owner's try even after the task is archived.
