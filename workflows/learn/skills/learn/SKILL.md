---
name: learn
description: Write a closed task's learning entry from its records as a fresh dispatched worker that did not do the task, run the nightly pass over a day's work as a fresh worker, and, as first officer, read a running trial or open one proposed change of the method. Use when dispatched to the learn stage of a development task, when asked for the nightly pass, and when a change in the learning workflow is opened, read or closed.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Learn

Invocation: `delegated-engineering:learn`

Stage skills: none (ADR 0002)

First officer: hand the orchestration of the project's `docs/learn` workflow to `spacedock:first-officer`; this skill and the workflow page are the standard it runs to. A worker dispatched to one stage does only that stage (ADR 0002).

Package root: ${CLAUDE_PLUGIN_ROOT}

## The entry (a dispatched worker, at every task's `learn` stage)

In a project that lists `anchor` under `dev` in `.delegated-engineering.yaml`, this section is not used: no worker is dispatched to the `learn` stage, and the first officer writes the task's anchor with `delegated-engineering:anchor`.

You did not build, verify or review this task. Work from records, not from anyone's account of what happened.

1. Run `python3 <package>/scripts/learn.py entry <workflow dir> <slug>` and append what it prints at the end of the project's `LEARNING.md`, under `# Entries`. Change none of its numbers; a number it could not read stays `unknown`.
2. Read the records: the task card and its gate records, `git log` for the card (with a state checkout, `git -C docs/<w>/.spacedock-state log`, read from the main checkout's path even when you work in a task worktree) and for the pull request's branch, the review card's `## Findings`, and any notes the first officer committed beside its cards.
3. Run `python3 <package>/scripts/decision_ledger.py <state dir> --gaps <slug>`, where `<state dir>` is what `python3 <package>/scripts/state_root.py docs/<w>` prints for the task's workflow (the script reads that workflow page's `adr-path:`; pass `--adr <dir>` to override) and report each line it prints as a gap in your report, not in the entry: a Captain ruling with no `Ruling: <ref> | ADR: ...` mark naming it, a Captain gate reason with no usable declaration line, and a `Precedent:` that does not quote its ADR's Words line. Then read each Captain resolution of the closed card against its gate question (the question is in the briefing's `index.json`) and report one where an `Override:` line is missing where his choice differs from the stated recommendation; the script does not compare them. The script covers gate records only (its last line says so). Also read the closed card's sections that carry his words outside gates (feedback, first officer notes, `His rulings`, review dispositions that quote him): for each binding ruling there, look for an ADR file or a `Ruling: <ref> | ADR: <path, number or none — reason>` mark, and report each that has neither; an exchange the card does not record is outside what the records show. No lines before the coverage line and nothing found there is `no ADR gaps`; exit 2 is a failed check, reported as such.
4. Fill the two lines, each with the record it rests on (a file and line, a commit, a finding id):
   - `Hurt:` what cost time, a return or a question to him that the method could have prevented. `nothing` when the records show nothing.
   - `Skipped:` a step the method required that changed nothing in this task. `nothing` when there was none.
   - `Worked:` (optional) a practice to repeat, written above `Hurt:` as `Worked: <practice to repeat> — <record it quotes> — <pieces it shows on>`; no line when the records show none.
5. Commit `LEARNING.md` and report the entry's first line. Propose nothing, and change no skill, page or script.

## The nightly pass (a dispatched worker, on a timer or by hand)

You did none of the work you read. Follow "The nightly pass" in the [learning workflow](../../workflow/README.md): read each card folder from the commit the last digest names (`Read to:`) to the `HEAD` you record first, judge each changed plan, development, council and review card finished, returned, removed, in progress or Skipped, read the Progress questions and the host's project memory files since the last digest, and write `daily/<yyyy-mm-dd>.md` in the learning state checkout with its `Status: partial` first line and its `Read to:` lines, committed with plain git and pushed (or, with no remote, say so in your report); when that date's digest already exists, follow "Two runs on one date" in that section. A run for named days is a debrief, with its own window, file and `Worked:` lines as that section says. Every `Worked:` and `Hurt:` quotes a record. Open at most one change as that section says. Change no skill, page or script.

## The running trial (first officer)

When the project has a change in `trial` with its `baseline` written (an empty `baseline` is approved and not yet built) and the count in its `after` is reached, run `python3 <package>/scripts/learn.py numbers LEARNING.md --since <the key in its baseline>`, set the result beside what it expected, and close it as the [learning workflow](../../workflow/README.md) says. The command reads the entries of `LEARNING.md` and then the numbers lines of the development anchors, so a baseline key from either is found. A readout marked inconclusive shows no harm at best; say that, not that it improved. A task that came back counts against the change whatever the other numbers say.

## One proposed change (first officer)

With no trial running, when the same `Hurt:` or `Skipped:` appears in the entries of two tasks, open one change with `spacedock new <slug>` in `docs/learn`. A `Skipped:` seen twice is a proposal to delete that step: a removal is as good as an addition. The words of PROTOCOL.md and the skills together do not grow unless a number moved.

Then follow "`proposed`" in the [learning workflow](../../workflow/README.md): a change touching PROTOCOL.md, `scripts/learn.py`, `hooks/`, `workflows/learn/` or a hard stop goes to him at once as one Question, with no council; any other goes to the council as a card with `asked_by: learn/<slug>` and two options written by you (A adopt for trial, B decline). Before running either command, compare the change's paths again with what PROTOCOL keeps his (PROTOCOL.md, `scripts/learn.py`, `hooks/`, `workflows/learn/`, a hard stop). The comparison is made at intake and again before a ruling is applied: a change that touches any of them is applied from no council answer, whatever it was, and goes to him as one Question. Only otherwise, on `ruled A` run the approve command and on `ruled B` run the three decline commands (hold, `status --set verdict=REJECTED`, `status --archive`), never `--force` and never `status=closed`; the option ruled chooses the command, not the quote. A council that answers `his` or `unavailable` sends it to him. The exact commands are on that page.

Where the change lands follows "Where a change lands" in the [learning workflow](../../workflow/README.md).

On a yes the change becomes work like any other: one development task (`delegated-engineering:dev`), or a plan when it is more than one line (`delegated-engineering:plan`). Its pull request, once review has passed, is left ready for his merge with a recommendation, not merged. The card reads `trial` from the approval, but the trial begins only when that task is done: then write `task` and `baseline` (the key of the last entry at that moment). A trial card whose `baseline` is empty is approved and not yet built; read no numbers from it.

## An eval (first officer)

Open an eval when someone asks whether a setting (for example the low cost dispatch model) is cheaper or better on this project, and no entry in `LEARNING.md` answers it. Do not open one to settle a question the entries already settle.

1. `de eval run <case> --arm normal --arm low` from outside the case folder (cases are in `evals/`; `de eval check <case> <project>` runs a case's verifier). It prints the run directory and starts a Paseo first officer per arm; exit 0 means launched, not finished. Wait for the arms to end.
2. Confirm each arm's participants against its `ledger.jsonl`, add any missing ones under the arm's `agents` in `run.json`, then set `participants_complete: true` by hand. Unconfirmed arms print `INCOMPLETE`.
3. `de eval score <run-dir>`, then `de eval show <run-dir> --learn`: per arm, Claude cost (without and with advisor), net, wall and blocked minutes (estimates), tokens by seat and model, the check result, returns and review findings. `score.json` can hold private ledger notes; review before publishing.
4. Read the table and write one learning change proposal ("One proposed change" above) that cites the run directory and the numbers. The `--learn` draft is one generic line; write the finding and its limits yourself. Differences in an `INCOMPLETE` arm, a null check or a single run are not a finding.

Known limit: the only case so far, `empty-plan-card`, uses just the first-officer seat, so it shows the launcher works, not a cost difference between arms.

## What this loop may not change by itself

`scripts/learn.py`, `hooks/` and `workflows/learn/` are the measure the loop is judged by. PROTOCOL 11 keeps a change to any of them for his first-hand word. A loop that can move its own measuring stick proves nothing.
