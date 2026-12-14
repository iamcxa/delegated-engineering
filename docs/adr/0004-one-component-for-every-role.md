# 0004. One component for every role

Date: 2026-12-13

## Status

Accepted

## Context

A header was built twice, once for the home screen and once for the room, and the roles saw different ones. He ruled on it on 2026-12-12 while checking the two screens against each other.

## Decision

**Words:** 「header要永遠一樣，不一致的都要拔掉」「應該要連元件都是同一個」 — the Captain, 2026-12-12

**Options considered:**
- none — a direct instruction

**Recommended:** none — a direct instruction

**Protects:** none

A component is built once and rendered the same for every role. A difference between roles needs a named privacy reason, which he confirms; without one, the difference is removed. The design-align skill carries this as the default of its design ladder.

## Consequences

A design that shows a role a different component is a finding until its privacy reason is recorded. What would reopen this: a role whose needs the shared component cannot meet without leaking another role's data.
