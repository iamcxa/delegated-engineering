---
name: decision-records
description: Decide when a task owes an architecture decision record and carry its reserved number through build and verify.
---

# Decision records

A ruling in the Captain's own words that binds later work or is hard to undo belongs in an ADR. A ruling confined to this task stays on its card. During scope, identify the ruling and short title without assigning a number. If a later gate, report or correction introduces a binding ruling, include it before the next gate.

When dispatching the build that writes the record, the first officer reserves its number using `delegated-engineering:number-guards`. The builder follows `extensions/adr/skills/read-adr/writing.md` at the package root, writes `<adr-path>/<reserved number>-<short-title>.md` and reports the number and path.

In the candidate worktree, verify runs `python3 <package>/extensions/adr/scripts/adr_lint.py <adr-path> --since <base> --require <number>` for each reserved or reported ADR. A missing required record or exit 1 returns to build. Exit 2 holds for the first officer. With no ADR owed and no ADR folder, report the lint as inapplicable.
