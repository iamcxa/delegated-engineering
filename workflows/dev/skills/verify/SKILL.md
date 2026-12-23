---
name: verify
description: Check a built task against its scope as a fresh dispatched worker that did not build it. Use only when a first officer dispatched you to the verify stage of a development task.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Verify

Invocation: `delegated-engineering:verify`

## Verification preflight

The standalone entry supplies this role and agreement for scoped readback of the
assignment and its evidence. Adopted task verification requires the trusted full
DE root. Use the entry’s **Package boundaries** preflight. A direct skill caller
uses the trusted full package root of the current skill and agreement. Set the
shell variable `de_root` to that root, and `base` and `head` to the confirmed
revisions for the assigned candidate. Run candidate checks from its checkout.
If the matching root, adopted page, or required skill or tool is unavailable,
report the missing prerequisite and hold the dependent check. Available
read-only evidence can still be inspected within the grant. Leave the verdict
unresolved until the required checks run on the same assigned candidate.

When the card reserves a number or the task changes the database or adds an ADR file, read
`workflows/dev/skills/number-guards/SKILL.md` in the full DE root and run its candidate check.
Set `adr_folder` to the task’s ADR directory in the candidate. Run
`python3 "$de_root/extensions/adr/scripts/adr_lint.py" "$adr_folder" --since "$base"`;
for an owed ADR add `--require` with the recorded number. A missing owed ADR or build report ADR line returns to build; exit 1 returns to build and exit 2 is not a pass. Report no ADR folder as not applicable only when none is owed.

1. Confirm the head you were told to check is the head of the pull request; say so with its id.
2. Run the proof in `## Scope` yourself, and test each `Inputs:` case against `Outputs:` and each `Contract:` line, one by one. When the build came back from an earlier verify, run the whole list again, not only what the fix touched. Then try to break the outcome: the inputs and cases the builder did not show.
When the dev card's scope names a design using `Design:`, measure it as the `Measured screen` bullet of the development workflow page's verify stage says, capture a screenshot of the built screen and dispatch `delegated-engineering:design-director` for pass 2a with `Screenshots:` relative to the task folder, `Measurements:` naming the measure table the same way, its absolute `Task folder:`, criteria naming the running screen, and the product ADR folder (default `docs/adr`, or `none`). Before measuring, a board that says "same as <X>" without X's live states listed on the board is a finding that blocks verify; record it and do not walk X in its place. Save the unedited report as `design/validation-<N>.yaml` and record `Built screen review:` and each `Built screen finding <n>:` in the stage report: a MAJOR maps to a finding; a table row whose last cell names a recorded reason is approved, not a finding, and you record it as `Measured approved: <state> | <width> | <element> | <reason>`; a MINOR maps to `declined:` or `Needs decision:`. Before declining a MINOR, dispatch pass 2b with the report, proposed reasons, pictures, host component declarations and ADR folder. Save the rulings as `design/validation-declines-<N>.yaml` and record `Built screen decline check:`; an overruled decline or decision becomes `Needs decision:`. Only the Captain's quoted words waive the review: `Built screen review: waived 「<his words>」`.

3. Read the diff for anything outside the scope. Run `"$de_root/bin/de" check docs "$base..$head"` from the pull request base to its head and paste its lines unchanged into the report. Read each page that `"$de_root/bin/de" check docs "$base..$head"` names against the code at the head: every sentence of that page that the change makes false, and every fact the change introduced that the page's own sections should state and do not, is a blocking finding, quoted with the code or output that shows it; the builder fixes it in the same pull request. `Docs: none`, and a named page with nothing false or missing, need nothing.
4. When the scope holds a `Walk: agent | <criterion>` line, read the walk report the first officer gives you (`<task slug>/walk/<N>.md`) and judge each point where its worker stopped or guessed as a finding. For each such line your report carries `Walk run: agent | <the version, commit or address walked> | <evidence path> | <the criterion>`, or `Walk run: none | <reason> | <the criterion>` when you were given no walk report. When the scope holds a `Walk: user | <criterion>` line, walk it yourself as he would meet it, signed in where that is needed, on the preview and never on production, save what you met as `<task slug>/walk/<N>.md`, and carry `Walk run: user | <the version, commit or address walked> | <evidence path> | <the criterion>`.
5. Look for tests and proofs this change adds or changes and judge them under rule 1 of the review workflow page's "Rules of a round". Judge each finding by those rules; the open-ended attack in step 2 is for the first round only. A finding under step 3 blocks whatever those rules say about notes.
6. Report `Verdict: PASSED` or `Verdict: REJECTED`, the head, and each finding with the quoted line or output and whether it is material. Under each finding sent back add `Cases: <test file or test patch> | <command and its failing output>`: tests that fail on the current head and cover what a fix must hold (for a design choice, what the design must hold, not one patch), or `Cases: none | <why>` when no test can show it (prose, design, a private matter), never a test that greps page words; push nothing; on the next round run those cases and attack only the code the fix added, and the first officer rules on a `Case declined:`, not the checker.

Take the model, reasoning and mode from `de dispatch model --task <slug>` for worker seats; pass its `labels` to the agent and never leave reasoning empty.
