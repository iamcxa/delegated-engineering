---
name: verify
description: Check a built task against its scope as a fresh dispatched worker that did not build it. Use only when a first officer dispatched you to the verify stage of a development task.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Verify

Invocation: `delegated-engineering:verify`

When the card reserves a number or the task changes the database or adds an ADR file, run the candidate check in `delegated-engineering:number-guards`. Run `python3 <package>/extensions/adr/scripts/adr_lint.py <adr folder> --since <base>`; for an owed ADR add `--require <number>`. A missing owed ADR or build report ADR line returns to build; exit 1 returns to build and exit 2 is not a pass. Report no ADR folder as not applicable only when none is owed.

1. Confirm the head you were told to check is the head of the pull request; say so with its id.
2. Run the proof in `## Scope` yourself, and test each `Inputs:` case against `Outputs:` and each `Contract:` line, one by one. When the build came back from an earlier verify, run the whole list again, not only what the fix touched. Then try to break the outcome: the inputs and cases the builder did not show.
When the dev card's scope names a design using `Design:`, capture a screenshot of the built screen and dispatch `delegated-engineering:design-director` for pass 2a with `Screenshots:` relative to the task folder, its absolute `Task folder:`, criteria naming the running screen, and the product ADR folder (default `docs/adr`, or `none`). Save the unedited report as `design/validation-<N>.yaml` and record `Built screen review:` and each `Built screen finding <n>:` in the stage report: a MAJOR maps to a finding, a MINOR to `declined:` or `Needs decision:`. Before declining a MINOR, dispatch pass 2b with the report, proposed reasons, pictures, host component declarations and ADR folder. Save the rulings as `design/validation-declines-<N>.yaml` and record `Built screen decline check:`; an overruled decline or decision becomes `Needs decision:`. Only the Captain's quoted words waive the review: `Built screen review: waived 「<his words>」`.

3. Read the diff for anything outside the scope. Run `${CLAUDE_PLUGIN_ROOT}/bin/de check docs <base>..<head>` from the pull request base to its head and paste its lines unchanged into the report. These lines are not findings and do not change the verdict; `rerun` names a possibly outdated page for the first officer to act on after merge.
4. When the scope holds a `Walk: agent | <criterion>` line, read the walk report the first officer gives you (`<task slug>/walk/<N>.md`) and judge each point where its worker stopped or guessed as a finding. For each such line your report carries `Walk run: agent | <the version, commit or address walked> | <evidence path> | <the criterion>`, or `Walk run: none | <reason> | <the criterion>` when you were given no walk report. When the scope holds a `Walk: user | <criterion>` line, walk it yourself as he would meet it, signed in where that is needed, on the preview and never on production, save what you met as `<task slug>/walk/<N>.md`, and carry `Walk run: user | <the version, commit or address walked> | <evidence path> | <the criterion>`.
5. Look for tests and proofs this change adds or changes and judge them under rule 1 of the review workflow page's "Rules of a round". Judge each finding by those rules; the open-ended attack in step 2 is for the first round only.
6. Report `Verdict: PASSED` or `Verdict: REJECTED`, the head, and each finding with the quoted line or output and whether it is material. Under each finding sent back add `Cases: <test file or test patch> | <command and its failing output>`: tests that fail on the current head and cover what a fix must hold (for a design choice, what the design must hold, not one patch), or `Cases: none | <why>` when no test can show it (prose, design, a private matter), never a test that greps page words; push nothing; on the next round run those cases and attack only the code the fix added, and the first officer rules on a `Case declined:`, not the checker.

Take the model, reasoning and mode from `de dispatch model`; never leave reasoning empty.
