# 0005. Per-project cost level

Date: 2026-12-13

## Status

Accepted

## Context

Projects need different spending levels. A number would suggest a known saving before the cost of retries and reviews is measured. The model table already pairs each model with a reasoning level, and a smaller model can struggle with implementation work.

## Decision

**Words:** 「我就只是想要標準跟低，也許以後跟可以有高」「row」「all-but-verify」 — the Captain, 2026-12-13

**Options considered:**
- Select one cheaper row of the shared table and keep verify at the original level.
- Reduce reasoning on the same model.
- Represent cost as a fraction of standard spending.

**Recommended:** Select one cheaper row and preserve verify.

**Protects:**
- `bin/de_dispatch.py` — the effective level for a seat
- `bin/de_pages.py` — the project's cost setting
- `scripts/council.py` — the question's project determines the cost of both council rows

The project chooses `standard` or `low` in `.delegated-engineering.yaml`. Omitting the setting or the file selects standard. Resolve every seat through the same `MODELS.md` table. At low cost use the next cheaper row and its reasoning, except for verify and the first officer. The first officer retains the MODELS.md note seat at every level. Simple stays simple. A later small fix and low cost together still move at most one row. A medium or complex build or test stays at least medium.

## Consequences

Council seats and replacements follow the question's project. A caller passes the original level so two reductions cannot accumulate. The setting makes no promise about savings on accepted work. Adding another cost level requires a new decision.
