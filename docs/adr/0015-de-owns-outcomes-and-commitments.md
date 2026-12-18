# 0015. DE owns outcomes and commitments independently of host dashboards

Date: 2026-12-18

## Status

Accepted

## Context

A main first officer can lose access to a dashboard or reopen a conversation
before a promise has a work card. Card numbers identify neither a promise nor
its current delivery. The handover needs to retain the settled limits as well
as the next action and its owner.

## Decision

**Words:** See the private decision record.

**Options considered:**
- A. Build the integrated Core record, brief and main-FO entry in isolation.
- Keep recovery dependent on the conversation handover and host views.

**Recommended:** A. Build the isolated integration candidate.

**Protects:**
- `src/core/commitments.py` — project-scoped records and their read-only interpretation.
- `paseo-plugin/entry/adapter.ts` — separate dynamic data behind the trusted binding.

DE Core keeps the private project record and resolves commitments by project,
stable ID and revision. A withdrawal preserves the record history. A delivery
claim requires current linked work and delivery evidence. A missing or
conflicting source stays visible as unknown.

A trusted assignment binds one main FO to the project. The host appends
the brief separately after checking the independently pinned role entry.
Reading the brief grants no authority and triggers no work.

## Consequences

A new process can recover a commitment before a card exists. The operator
still supplies the private record and original evidence. The isolated
candidate requires independent verification and review before integration.
