# 0020. A component has one IA for every place, role and state

Date: 2026-12-23

## Status

Accepted

## Context

Screen-level IA alone can leave a shared component's rules undocumented: each task designs the screen in front of it, and the component's other states and roles drift apart.

## Decision

**Words:** 「A」 — the Captain, 2026-12-23, approving the first-use rule below.

**Options considered:**
- A: the first work that shows a component writes its IA, and each later work reads and updates it (chosen)
- B: the IA is written when the component appears a second time; the first work is faster and the second pays for both
- C: no rule

**Recommended:** A

**Protects:** none

A component's IA is one page listing every place, role and state it appears in, and one set of rules that covers them all. The design-align skill asks for it at the first step of the ladder. Any new component rule is settled in that page before the state is drawn or built. The page is owed from the first use; its entry in the IA index is owed once a design folder shows the component. Each item has one condition that decides whether it shows. Later work reads the page first and updates whatever its change makes incomplete or wrong. This extends 0004, which rules that a component is the same for every role.

## Consequences

The first use of a component costs one short page. The page claims the component's source files, so the docs check names it when they change; no check proves that a first page was written. What would reopen this: pages that nobody reads before changing the component.
