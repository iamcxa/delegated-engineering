# 0027. A command may write any field of a workflow page

Date: 2026-12-26

## Status

Accepted

## Context

A workflow page could not be built by `de flow` alone: no command wrote a page's `description`, `load`, entity names, `trunk`, `state` or stage defaults, a stage's `fresh`, `worktree`, `results` or `steps`, or an input's description, and `make` always ended at `done` with none of the `on`, `inputs` and `outputs` blocks. ADR 0008 allows a command one workflow-level line for each of four fields, and ADR 0012 adds the `on`, `inputs` and `outputs` blocks. The Captain was asked whether an agent should be able to build a complete workflow from nothing by command.

## Decision

**Words:** 「Q791 A」 — the Captain, 2026-12-26

**Options considered:**
- complete the commands first, and ask again about a skill that guides a person through creating a workflow (chosen)
- do neither, and keep setting the missing fields by hand
- complete the commands and build that skill straight after

**Recommended:** complete the commands first

**Protects:**
- `workflow-core/writer/actions.mjs` — `pageFields`, which writes the page's own fields
- `scripts/test_de_flow.py` — `FlowRebuild`, which rebuilds every workflow page under `docs/` by commands alone

A `de flow` command may patch any field a workflow page needs, in or outside `stages:`, through an action of the shared writer. It writes only the fields it is given, patches lines and keeps the page as the only state of the definition (ADR 0003). For the fields this record adds (the page's own fields, `fresh`, `worktree`, `results`, `steps` and input descriptions) it refuses a change that would drop a comment or a setting it does not know. Filling an empty `outputs` block writes both `results` and `description`: the half not given is what the page's `output-results` or `output-hands-back` line says, else empty. A page `make` writes starts with empty `on`, `inputs` and `outputs` blocks. This extends 0003, 0008 and 0012 and supersedes none.

## Consequences

A field added to the shipped pages needs a command that writes it, or the rebuild test fails. No `de flow` command sets `generated-from`, `extensions`, `adr-path` or `migrations-path`. `add` and `make` write `commissioned-by: de flow add` and `id-style: slug`, and no command changes either. `make` also gives a page and its first stage a `title`. Not built: removing a page field, renaming a stage of an existing page, and these fields on the editor's screen. A field that only a project's settings should decide would reopen this.
