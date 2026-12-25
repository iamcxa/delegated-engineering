# 0026. A piece is read only for what differs from the checked whole

Date: 2026-12-25

## Status

Accepted

## Context

Work the Captain had said yes to was checked as a whole and then read again, piece by piece, as if it were new. Repairs added behaviour that the next round had to check again. In a timed run on finished work of a real product, one look at the whole by two workers, least repairs and pieces read for their differences took 1 h 34 min, without pull requests, CI, merges or waiting. Both known serious faults were found and repaired. In a separate trial, two checkers given one right piece and three wrong ones judged all four correctly.

## Decision

**Words:** Captain, 2026-12-25, yes to the first officer's proposed scope (private decision record).

**Options considered:**
- One open look at the whole, least repairs, and pieces read only for what differs from it.
- Keep reading each piece again as a new change.

**Recommended:** One open look at the whole, least repairs, and pieces read only for what differs from it.

**Protects:**
- `workflows/dev/workflow/README.md` — how the whole is checked and repaired before a cut
- `workflows/review/workflow/README.md` — what the reviewer of a piece reads

This extends ADR 0021 and ADR 0022. Every piece still has a verifier who did not build it, a pull request review and CI on the exact version that is merged. When the task's work touches stored data, permissions or what cannot be undone, every one of its pieces is read in full; the first officer decides this on the card's cut list before the first piece is sent.

## Consequences

A fault the look at the whole misses is less likely to be caught at a piece. At the `complex` level each trial pair found both known serious faults, but not every small one; at a lower level one pair of two missed a serious one. A repair can still bring a fault of its own, so the same two workers check the repairs. Wanted behaviour that needs more than a least repair waits for its own task. Work that touches stored data, permissions or what cannot be undone saves no reading time on its pieces, not even on those that touch none of the three.
