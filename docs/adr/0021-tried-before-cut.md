# 0021. The built whole is tried before its pull request is opened

Date: 2026-12-23

## Status

Accepted

## Context

Approving a scope cannot show whether a person can finish the task. The build instructions opened a Draft on the first round, before anyone had to try the whole result.

## Decision

**Words:** Captain, 2026-12-23, yes to the first officer's proposal in conversation (private decision record).

**Options considered:**
- A: try the whole result on one branch before opening its pull request (chosen)
- B: keep opening the Draft on the first build

**Recommended:** A

**Protects:**
- `workflows/dev/workflow/README.md` — when the build can leave the task branch for review

The Captain tries a named commit during `build`. His yes identifies the commit for the Draft. Work he cannot see or use keeps the evidence path of ADR 0019.

## Consequences

Remarks can be tried together before review. A task may wait in build. Recording approval separately from the map's completion flag keeps an unmerged result from looking finished. How to prove that several pull requests reproduce the tried commit remains open.
