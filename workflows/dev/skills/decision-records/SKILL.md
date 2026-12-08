---
name: decision-records
description: Decide whether a task owes a decision record (ADR), reserve its number, and see that the worker lands it. Use when a design or a ruling settles something later work must follow; not for a change that settles nothing.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Decision records

Invocation: `delegated-engineering:decision-records`

Package root: ${CLAUDE_PLUGIN_ROOT}
`<package>` in this skill is this root; when your dispatch's scope notes carry a `Package root:` line that names another root, that root is `<package>`.

## Goal

A ruling that later work must follow is one numbered record in the repository, written once, in the stage that built it.

## Standard

1. A record is owed for a ruling, not for a description of a change.
2. Its number is reserved before the dispatch that writes it.
3. A draft carries no number; the landed record carries the reserved one.

## How

### Decision records

In the candidate worktree, verify runs `python3 <package>/extensions/adr/scripts/adr_lint.py <adr-path> --since <base>` (README `adr-path:`, default `docs/adr`), which
requires every record the candidate added or changed, plus `--require <numbers>` for
each `ADR:` number the task's `## Number guards` reserves and any number the
build report names; exit 1 or a missing record returns through
feedback, exit 2 (a configuration error) to FO.
With no `<adr-path>` and no required number, verify states "not applicable: no decision-record folder".

### FO steps: decision records

A ruling settled at a gate, in a worker report, or mid-stage feedback — a rule about
the product, a constraint, or a direction later work must respect — is landed as an
ADR before the next gate is presented, at latest before merge. A ruling
that governs only this task's own work stays in the task. The scope names an ADR
by its ruling and the file's short title, with no number; FO reserves the number when
it dispatches build (Number guards) and the build worker follows
`<package>/extensions/adr/skills/read-adr/writing.md` and writes
`<adr-path>/<reserved number>-<short-title>.md`. FO presents the verify gate only on
a passing or not-applicable ADR lint. A deferred user-facing capability belongs on
the product's journey map, not here.

## Output

The reserved number in the task record and the record's path in the worker's report.

## Good and bad

Good: "ADR 0031 reserved; landed as docs/adr/0031-....md in build".
Bad: a record written after the merge from memory; two tasks holding one number.
