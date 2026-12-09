# ADR extension

Writes down his rulings that are hard to undo or bind later work, once, as ADRs, and reads them before a task is scoped, so the same thing is not put to him twice. The reading and writing rules, the template and the lint were brought in from `kc-adr` 0.2.2 and now live in this folder (skill `delegated-engineering:read-adr`, `references/adr-template.md`, `scripts/adr_lint.py`).

Listing `adr` under `extensions:` in the frontmatter of the development workflow page (`docs/dev/README.md`) is not enough by itself: the first officer must read this page and add each join below to the dispatch, or nothing runs.

The joins for reading, writing and verifying ADRs are now in the core plan and dev workflows. The template and lint remain in this extension.

- **Limits:** a ruling of his that nobody wrote down, and that the report calls `ADR: none owed`, is outside this check; the lint proves the records that exist, not that every ruling was recorded. the lint's own tests (`extensions/adr/scripts/test_adr_lint.py`) are not run by CI, which discovers tests under `scripts/` only. The embedded rules do not detect two accepted ADRs on one topic. A replacement ADR: The skill follows a replacement only when the old record's Status reads `Superseded by NNNN` and says never to edit an existing ADR; it does not say how that Status is changed, so that step is left open here.
