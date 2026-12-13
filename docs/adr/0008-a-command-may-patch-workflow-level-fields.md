# 0008. A command may also patch workflow-level fields, outside the stages

Date: 2026-12-14

## Status

Accepted

## Context

ADR 0003 says a `de flow` command changes the page "by patching lines inside one stage's entry and its `###` section". The `de flow io` command sets the workflow's input and output fields, `input-carries`, `input-from`, `output-results` and `output-hands-back`. Each is one line in the front matter, before `stages:`, outside any stage's entry. A council of three models ruled on this, three of three, verdict B, on 2026-12-14.

## Decision

**Words:** 「ruled B (3 of 3)」 — the council of three models, 2026-12-14

**Options considered:**
- B: a new record that extends 0003; a command may also patch one workflow-level line outside `stages:` (chosen)
- A: no record; 0003's "inside one stage's entry" described the only fields that existed
- C: ask the Captain, since changing what an accepted record allows is his

**Recommended:** B — recommended by all three council members

**Protects:** none

Besides patching lines inside one stage's entry and its `###` section, a `de flow` command may patch, for each workflow-level front-matter field it sets, one line outside `stages:`: `input-carries`, `input-from`, `output-results` or `output-hands-back`. It reads the page with the reader of `de flow show`, writes the whole result or nothing, and keeps no copy of the definition anywhere else. ADR 0003 stays in force otherwise. This record extends 0003 and does not supersede it.

## Consequences

A command that sets these four fields changes one front-matter line for each field it sets, and no stage entry. A reader of the one-state rule now has two places a command may touch: a stage's entry and the front matter, and each has its own allowance. Not built: a command that removes one of these fields, and any allowance for a field outside these four. A command that patches more than one line outside `stages:` for one field, or a field that cannot be one front-matter line, would reopen this.
