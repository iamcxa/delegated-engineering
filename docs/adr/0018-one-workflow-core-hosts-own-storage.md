# 0018. One workflow core, hosts own storage

Date: 2026-12-22

## Status

Accepted

## Context

DE and Review need to draw and edit the same workflow document. ADR 0003 establishes the workflow page as the definition.

## Decision

**Words:** 「流程編輯器的核心它必須是一個公用文件，可以被 Review 消費，也可以被我們目前正在做的 DE 消費」 — the Captain

**Options considered:**
- none — a direct instruction

**Recommended:** none — a direct instruction

**Protects:**
- `workflow-core/build.mjs` — the editor is packaged from the shared core

DE and Review share one workflow core kept in this repository. Both store the workflow page (README). Each host owns its storage and permissions.

## Consequences

The drawing, model and edits can be shared across hosts. Each host decides who may read or write its workflow pages.
