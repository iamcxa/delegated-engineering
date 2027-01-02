---
name: verify
description: Check a built task against its scope as a fresh dispatched worker that did not build it. Use only when a first officer dispatched you to the verify stage of a development task.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Verify

Invocation: `delegated-engineering:verify`

## Pick the check

For `whole`, use the named branch commit as the head. On a repair, check the repairs only: that each finding is gone at every way in, and what the repair commits touch. Carry forward each `Walk run:` line that they do not touch. For `piece <n>`, run the three piece checks below in place of the ordinary proof, diff, walk and test assessment. Give the task slug for the review card’s `task:`. Otherwise use the full check. Confirm the named head against the pull request where there is one, and report its ID.

## When the card reserves a number, changes the database, or adds an ADR

Run the candidate check in `delegated-engineering:number-guards`: `python3 <package>/scripts/number_guards.py check --workflow-dir <main checkout>/docs/<w> --repo <candidate worktree> --task <card>` against the pull request head or the named whole commit. Report the exit code and any findings.

Run `python3 <package>/extensions/adr/scripts/adr_lint.py <adr folder> --since <base>`; for an owed ADR, add `--require <number>` on the whole and on the piece carrying it when the task is cut. A missing owed record or build report ADR line returns to build. Exit 1 returns to build; exit 2 is not a pass. A missing ADR folder is not applicable only if none is owed.

## Proof, diff and tests

Run the proof yourself. Test each `Inputs:` case against `Outputs:` and each `Contract:` line, one by one. After a returned build, run the whole list again except on repairs before a cut. On the first round, try previously unshown inputs and cases; on a repair, run the finding cases and probe the code the fix changed. Read the diff for work outside scope. Judge changed tests, proofs and findings under rule 1 of the review workflow page’s “Rules of a round”. Run `${CLAUDE_PLUGIN_ROOT}/bin/de check docs <base>..<head>` from the pull request base to its head. Include its output unchanged. Read each named page against that head; quote any sentence made false and any missing fact that belongs there, with the code or output proving it. Either blocks verification regardless of what rule 1 says about notes. The builder fixes it in the same pull request; the review’s own rules still apply. `Docs: none`, or a named page with nothing false or missing, needs no further action.

## When scope calls for a walk

- **Walk:** Run headless browser checks with `de browser <agent-browser arguments>` or wrap a browser script with `de browser run -- <command>`.

For each `Walk: agent | <criterion>`, read the first officer’s report at `<task slug>/walk/<N>.md`; treat each point where the worker stopped or guessed as a finding. Report `Walk run: agent | <the version, commit or address walked> | <evidence path> | <the criterion>`. If no walk was made or the report was not given to you, use `Walk run: none | <reason> | <the criterion>` and say which happened. For each `Walk: user | <criterion>`, walk the preview yourself as the user would, signed in where needed, never on production. For the method, name the installed plugin version as the preview. Save what you met beside the task card as `<task slug>/walk/<N>.md` and report `Walk run: user | <the version, commit or address walked> | <evidence path> | <the criterion>`.

## Measured screen

- **Measured screen:** for a ui task, one whose scope has a `Design:` line, the verifier measures the built screen against each artboard state of those boards, in a browser, from what each page renders (box sizes and computed style), not from source or by eye.

It measures only control and row heights, type size and weight, and the alignment lines a board names; nothing else gets a row, and colour and type family are judged by looking, for the scope's `Walk:` line.

Widths are the ones the scope's `Look:` line or the product names, its users' real devices.

A `Look:` line's breakpoints are such a naming: measure one width inside each range they mark, so every layout is measured, taking a width the product or the card names in that range and otherwise one beside the breakpoint (for one breakpoint, the width just below it and the breakpoint itself, or one pixel above it where the layout at the breakpoint is still the narrow one).

When neither names a width or a breakpoint, use the widths its context gives (the card, the product's records); only when no breakpoint, product width or context names any, 390 and 1440 px.

It saves this table as `<task slug>/design/measure-<N>.md` beside the task card, one row per state, width and measure, with `<element>` naming the element and what is measured:

```
  | <state> | <width> | <element> | board <px> | built <px> | recorded <where> |
  | --- | --- | --- | --- | --- | --- |
  ```

A value with no px unit, such as a font weight, is written as it is; an element or state on one side only is written `missing` on the other.

A difference over 1 px, a different value with no px unit, or a `missing` is a finding that blocks the verify pass, however pass 2a or a decline would rate it, unless the verifier finds a recorded reason for it: one in the scope, in a ruling on the card or in a decision record in force, not a worker's own explanation.

The verifier writes that reason in the row's last cell and keeps the row in the table.

Where a board says "same as <X>", the board itself lists X's live states (placement; phone, short and zoomed viewports; focus on Escape and on resize).

Before measuring, record a blocking finding when a board says "same as <X>" without that list. A board annotation or a walk of X does not replace the list.

Where the board lists them, the verifier walks the built screen against X in each state and gives each a row; a focus row names the focused element in both px cells.

A screen with signed-out or empty states has them drawn on its boards; one not drawn is a finding.

A measured row with an approved recorded reason is not a finding and pass 2a does not rate it; every other row that meets the measurement finding rule blocks. Capture the built screenshot and dispatch `delegated-engineering:design-director` for pass 2a with `Screenshots:` and `Measurements:` relative to the task folder, its absolute `Task folder:`, criteria naming the running screen and the product ADR folder (default `docs/adr`, or `none`). Save the unedited report as `design/validation-<N>.yaml`. In the stage report record `Built screen review:` and each `Built screen finding <n>:`: MAJOR is a finding; a row with a recorded reason is `Measured approved: <state> | <width> | <element> | <reason>`; a MINOR is `declined:` or `Needs decision:`. Before declining a MINOR, send pass 2b the report, proposed reasons, pictures, host component declarations and ADR folder. Save the rulings as `design/validation-declines-<N>.yaml`, record `Built screen decline check:`, and turn an overruled decline or decision into `Needs decision:`. Only the Captain’s quoted words waive the review: `Built screen review: waived 「<his words>」`.

## When verifying a piece: three checks

1. It matches its part of the checked whole plus the differences listed on the card.

Walk each listed difference and reuse the whole's walks for equal parts.

2. It works without later pieces.

Its pages promise nothing that needs them.

3. Its own tests and CI ran.

A failed check blocks the piece, whatever rule 1 of the review workflow page's "Rules of a round" says about notes.

## Report

Put the verdict on its own line using the page’s format. Quote the code or output for each finding and say whether it is material. Every finding carries `Cases: <test file or test patch> | <command and its failing output>`, using tests that fail on the current head and cover what a fix must hold (for a design choice, what the design must hold, not one patch). If no test can show it (for example prose, design or a private matter), use `Cases: none | <why>`. Never use a test that greps page words. Push nothing.

The first officer rules on a `Case declined:`, not the checker.

## Scratch

- **Scratch:** every worker makes any clone or install in a folder from `${CLAUDE_PLUGIN_ROOT}/bin/de temp new <slug>`; DE removes that folder, whole, once its maker is done with it: once your Paseo agent is archived and a day has passed since both the archive and the last change inside; while the agent is not archived, after 14 days with no change inside; never while Paseo cannot be asked about the agent; and, made outside Paseo, after a day with no change inside. So push or move out what must be kept. Its other scratch files (logs, diffs) stay under `/tmp/de-<slug>/`; nothing else of its own goes in `/tmp`.
