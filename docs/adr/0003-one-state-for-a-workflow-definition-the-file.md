# 0003. One state for a workflow definition: the file; a screen action and a command give the same file

Date: 2026-12-12

## Status

Accepted

## Context

A workflow's definition is its page, `docs/<name>/README.md`, read by Spacedock and by `de flow show`. A screen that builds workflows and an agent that runs `de flow` commands would each need to change that page, and nothing said which of them owns the definition. He ruled on it in Progress question Q394 (2026-12-12), where he asked for the start from an empty project.

## Decision

**Words:** 「使用者建出新的 workflow 這件事情跟 agent 用 CLI 建，結果要是一樣的」 — the Captain, Progress question Q394, 2026-12-12

**Options considered:**
- none — a direct instruction

**Recommended:** none — a direct instruction

**Protects:** none

The only state of a workflow definition is the page file. A screen action and a `de flow` command that mean the same thing write the same bytes into it, and neither keeps a copy of the definition anywhere else. A command changes the page by patching lines inside one stage's entry and its `###` section, after reading the page with the reader of `de flow show`, and never by writing the page out again; it writes the whole result or nothing.

## Consequences

A screen for building workflows has no storage of its own: it calls the commands, or writes what they write. A definition that cannot be read by the reader cannot be edited by a command until it is fixed by hand. What would reopen this: a definition that needs state the page cannot hold.
