# 0012. Workflow pages carry GitHub Actions-style keys

Date: 2026-12-15

## Status

Accepted

## Context

A workflow's rules were half fields and half prose. Nothing checked the prose, the workflow editor could not say where a card comes from, and two workflows that hand work to each other were checked on results only: no page stated what a caller passes. A trial on 2026-12-15 wrote the six workflows in GitHub Actions-style keys: `spacedock status --validate` accepted the nested keys as they stood, and the reader of `de flow` refused all six pages. The Captain was asked where the format lives and chose the page, with the reader taught to read it.

## Decision

**Words:** 「直接擴充 Spacedock 的 YAML」 — the Captain, 2026-12-15

**Options considered:**
- nested keys in the page's front matter, with `de flow` taught to read them (chosen)
- flat, quoted keys in the front matter, with no reader change
- a new file that generates the page

**Recommended:** not recorded

**Protects:**
- `bin/de_flow.py` — `read_block` reads the nested keys itself; no YAML library is assumed, and a YAML 1.1 loader would read `on:` as `true`

A shipped workflow's page states, in its own front matter and in GitHub Actions-style keys, who opens a card (`on`), what the workflow takes in and returns (`inputs`, `outputs`), what a stage passes to the workflow it calls (`with`), what loads first (`load`), the skills of a stage, where an extension joins a stage (`steps`) and a description of the workflow and of each stage. The documentation page, which declares no input, states only `load` and descriptions. There is no second definition file, Spacedock is not changed, and the keys Spacedock or `de flow route` reads keep their names.

## Consequences

This stays inside ADR 0003: the page is still the only state of a definition. It extends ADR 0008: `de flow openers`, `link`, `unlink`, `delete` and `io` may also patch the lines of the `on:` block. The extension covers the `inputs` and `outputs` blocks too: `de flow io` may patch their lines. The four lines `de flow io` writes under ADR 0008 (`input-carries`, `input-from`, `output-results`, `output-hands-back`) say part of the same thing as `inputs`, `on` and `outputs` and stay, because the hand-off check and the editor read them; `de flow check` reports a pair that disagrees. A `with` is checked against the called page's `inputs`; a stage with no `with` is not checked. Not expressible yet: who runs a stage, several hand-offs on one stage, named outputs and conditions a program evaluates. Removing the four flat lines would reopen this.
