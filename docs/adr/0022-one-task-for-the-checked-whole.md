# 0022. The tried whole is checked before it is cut, and its pieces belong to one task

Date: 2026-12-24

## Status

Accepted

## Context

In two cuts on 2026-12-23 and 2026-12-24, checking pieces alone exposed faults late. Checking the whole first still missed a lost function on an older screen. The reviewers lacked a list of places that opened it. Separate task cards scattered the record of one outcome.

## Decision

**Words:** Captain, 2026-12-24, approved the first officer's proposed scope (private decision record).

**Options considered:**
- Check the whole first and keep its pieces on one task.
- Check each piece in isolation.

**Recommended:** Check the whole first and keep one task.

**Protects:**
- `workflows/dev/workflow/README.md` — when to cut and how to check the result
- `workflows/review/workflow/README.md` — which task owns a piece

This extends ADR 0021. Keep one pull request unless several pieces can ship alone. Verify and read the tried whole before cutting it. Each piece belongs to the original task and needs its own checks and pull request review.

## Consequences

Equal parts reuse the whole's walks. The final pass compares the checked whole with main. If main moved, it also compares the copy with main after the merge into the copy. The walk runs on main at the last merge commit. Learning still counts one pull request, the last.
