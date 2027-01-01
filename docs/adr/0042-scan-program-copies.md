# 0042. The copy check judges program files only

Date: 2026-12-31

## Status

Accepted

## Context

Test fixtures repeat code to exercise specific cases. The copy check treated growth in those fixtures like growth in program code and refused otherwise usable changes.

## Decision

**Words:** Captain, 2026-12-31, “Q21 A” (translated answer: repair until usable and judge copy-paste in program files only, private decision record).

**Options considered:**
- A: judge copies in program files only (chosen)
- B: judge copies in test files as well
- C: leave the check unrepaired

**Recommended:** A

**Protects:**
- `bin/de_code.py` — exclude test files before the duplication scan

Apply the duplication check in [ADR 0030](0030-refuse-new-code-faults.md) to program files. Leave test files out of both sides before scanning, so a test copy cannot change which program copies the checker reports.

## Consequences

Tests may repeat blocks without a copy refusal. Test files still receive their existing fault and complexity checks, and the comparison still counts their ignore marks.
