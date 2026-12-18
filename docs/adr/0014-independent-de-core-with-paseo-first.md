# 0014. Independent DE Core with Paseo first

Date: 2026-12-17

## Status

Accepted

## Context

A returning first officer could pick up an obsolete skill or need a reminder to
load it. Project adoption and native host configuration vary across sessions.
The same assigned role needs the same agreement and recovery behavior on entry.

## Decision

**Words:** See the private decision record.

**Options considered:**
- Resolve the role in a standalone package and deliver through Paseo first.
- Depend on native host skill discovery for entry.

**Recommended:** Independent DE Core with Paseo first.

**Protects:**
- `src/core/entry/resolve.py` — the package resolves roles and the agreement.
- `paseo-plugin/entry/adapter.ts` — the host transports the checked entry.

The package owns version checks, role composition, the agreement and recovery
instructions. Paseo is the first adapter. Native integrations remain optional.
An assignment selects instructions and leaves authority unchanged.

## Consequences

A terminal and a host can compare the same role by digest without a project
configuration. The adapter still needs an explicit assignment and a supported
prompt channel. Delivery and recovery behavior need separate host trials.
