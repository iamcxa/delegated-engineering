# 0043. The page is the skeleton, the stage text is printed on entry

Date: 2027-01-02

## Status

Accepted

## Context

The development page carried the routing definition and the full instructions for every stage. A first officer entering one stage needed only its rules. The page also serves as the document the workflow editor reads and writes.

## Decision

**Words:** 「Q29 A: 注意要完全相容目前最新版的 workflow editor」 and 「Q28 A」 — the Captain, 2027-01-02

**Options considered:**

- Keep the development page as a skeleton and print the rules on entry to each stage.
- Keep a short page with side pages for the reader to open.
- Keep the long development page.

**Recommended:** Keep the development page as a skeleton and print the rules on entry to each stage.

**Protects:**
- `bin/de_flow.py` — load the shipped text by workflow and stage while reading routes and skills from the adopted page.

The page keeps the stage definitions and the editor's Inputs, Outputs, Good and Bad fields, with plain instructions for the terminal stage. A first officer runs `de flow route dev <stage>` before acting in the five stages before `done`. The `learn` text includes the closing rules. Routing `done` prints the route lines. A project's own stage instructions take precedence. The printed text replaces `${CLAUDE_PLUGIN_ROOT}` with the installed plugin's root. For dispatch, `--notes` writes the existing route and skill lines in a separate file and prints the shipped text on screen. A write that fails after opening a regular notes file removes that file, so the next dispatch cannot read incomplete notes.

## Consequences

Projects can edit their adopted page using the current workflow editor. New development pages need a plugin that ships the stage texts. A workflow or stage with no shipped text keeps its previous route output.
