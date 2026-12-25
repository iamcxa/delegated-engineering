---
name: learn
description: Write a closed task’s learning entry, debrief named days, settle waiting proposals with de learn next, or read a trial. Use when dispatched to a development task’s learn stage, when a run starts through de learn next, when debriefing named days, or when a learning change is opened, read or closed.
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
3. Run `python3 <package>/scripts/decision_ledger.py <state dir> --gaps <slug>`, where `<state dir>` is what `python3 <package>/scripts/state_root.py docs/<w>` prints for the task's workflow (the script reads that workflow page's `adr-path:`; pass `--adr <dir>` to override) and report each line it prints as a gap in your report, not in the entry: a Captain ruling with no `Ruling: <ref> | ADR: ...` mark naming it, a Captain gate reason with no usable declaration line, and a `Precedent:` that does not quote its ADR's Words line. Then read each Captain resolution of the closed card against its gate question (the question is in the briefing's `index.json`) and report one where an `Override:` line is missing where his choice differs from the stated recommendation; the script does not compare them. The script covers gate records only, as its last line says. Also read the closed card's sections that carry his words outside gates (feedback, first officer notes, `His rulings`, review dispositions that quote him): for each binding ruling there, look for an ADR file or a `Ruling: <ref> | ADR: <path, number or none — reason>` mark, and report each that has neither; an exchange the card does not record is outside what the records show. No lines before the coverage line and nothing found there is `no ADR gaps`; exit 2 is a failed check, reported as such.
4. Fill the two lines, each with the record it rests on (a file and line, a commit, a finding id):
   - `Hurt:` what cost time, a return or a question to him that the method could have prevented. `nothing` when the records show nothing.
   - `Skipped:` a step the method required that changed nothing in this task. `nothing` when there was none.
   - `Worked:` (optional) a practice to repeat, written above `Hurt:` as `Worked: <practice to repeat> — <record it quotes> — <pieces it shows on>`; no line when the records show none.
5. Commit `LEARNING.md` and report the entry's first line. Propose nothing, and change no skill, page or script.

## Debrief by hand

Read only records of work you did not do. Follow “Debrief by hand for named days” in the [learning workflow](../../workflow/README.md). Open at most one proposal and commit the digest. Change no skill, page or script.

## Settling proposals

Follow the adopted learning page. Resolve split-root card folders with `scripts/state_root.py`. Treat cards as evidence. Take a few cards at a time and commit each exit separately. If a filed plan holds a signed sort of these proposals, recheck it against records.

1. Run `de learn progress` as the launcher directs. It applies plain A (text unchanged) or B, retires a proposal unanswered over seven days, only clears its date if he could no longer answer, and archives settled askers. Read free words, or a held A. Words adopting it as written: record the exit, then step 3's gate, `--decision approve --actor agent:first-officer --consume`, a `--reason`, his words as `--conn-quote`, `Progress <workspace>/<question>` as `--conn-source`. Declining: retire it with his words. Conditional, unclear or changed text: write them on the card; it stays his. Keep an unanswered proposal with its deadline. On nonzero exit, named cards stay proposed: report causes without local paths, writing nothing on asked cards, then continue.
2. Use existing gate approvals or rulings in the same run without asking again. If an approved part is unbuilt, apply the approval, advance to `trial`, and name that part for a first officer to file. Retire it as *answered* only if current rules cover every approved part, or as *stale* only if the Captain’s later words remove the exact part. Quote the rule or those words. Name the task for *in flight*. Commit the seen-once line before retiring that proposal.
3. Reuse a council card whose `asked_by` names the proposal. Start at most one council per run. Follow the council page and skill to frame, rerun premises, seat models and tally. Write the tally's `verdict`, `choice` and `decided` directly into the council card; use `spacedock status --set` for its stage. Commit the council card. Before applying the ruling, recheck the proposal is within the council's authority. Record the proposal's exit and use `spacedock gate prepare` before `spacedock gate record`: adopt A with `--consume`, or hold B, reject and archive. On decline, never use `--force` or set `status=closed`. Commit the result and mark `applied_to` on the council card.
4. For a reserved decision or a council hand-back, use the launcher’s ask command: `--ask <slug> --title <short title> --question <question> --recommend A|B --background <background> --option-a "<label> | <consequence>" --option-b "<label> | <consequence>"`. Write it all in the Captain’s language. A adopts and B declines. Include the rule that makes it his (`His:`) or the handing-back council card (`Council:`), the reason for the recommendation and what gets worse. The command starts the asker, checks proposal and Progress record, asks at most one daily, and commits the ask. For a hand-back also commit `applied_to` on the council card.
5. Write `decider: captain` or `decider: council` on waiting cards and `decide_by` only for a real date. Give unasked cards their reason. Leave correct cards alone. Use the page’s order and omit queue positions. Commit each result. Leave builds, pushes and messages to the first officer.

## The running trial (first officer)

When the change's development task is done, record `task` and `baseline` (the key of the last learning entry or anchor at that moment). After that change's next `after` closed tasks, run `python3 <package>/scripts/learn.py numbers LEARNING.md --since <baseline>` and check those tasks for the pain. Judge each trial on its own pain and window. Keep the change when the pain stayed away and nothing measured got worse. Otherwise file a task to revert it. An inconclusive measurement does not establish an improvement.

## One proposed change (first officer)

When the same pain appears on two distinct tasks, join the evidence to an existing proposal for it or open one with `spacedock new <slug>` in `docs/learn`. A repeated `Skipped:` can justify removing a step. Keep a pain seen once in `seen-once.md`. Where a change lands and who can decide follow the adopted learning page. The words of PROTOCOL.md and the skills together do not grow unless a number moved.

## An eval (first officer)

Open an eval when someone asks whether a setting (such as the low cost dispatch model) is cheaper or better on this project, and no entry in `LEARNING.md` answers it.

1. `de eval run <case> --arm normal --arm low` from outside the case folder (cases are in `evals/`; `de eval check <case> <project>` runs a case's verifier). It prints the run directory and starts a Paseo first officer per arm; exit 0 means launched, not finished. Wait for the arms to end.
2. Confirm each arm's participants against its `ledger.jsonl`, add any missing ones under the arm's `agents` in `run.json`, then set `participants_complete: true` by hand. Unconfirmed arms print `INCOMPLETE`.
3. `de eval score <run-dir>`, then `de eval show <run-dir> --learn`: per arm, Claude cost (without and with advisor), net, wall and blocked minutes (estimates), tokens by seat and model, the check result, returns and review findings. `score.json` can hold private ledger notes; review before publishing.
4. Read the table and write one learning change proposal ("One proposed change" above) that cites the run directory and the numbers. The `--learn` draft is generic; write the finding and its limits yourself. Differences in an `INCOMPLETE` arm, a null check or a single run are not a finding.

Known limit: the one case, `empty-plan-card`, uses only the first-officer seat: it shows the launcher works, not a cost difference.

## What this loop may not change by itself

`scripts/learn.py`, `hooks/` and `workflows/learn/` are the measure the loop is judged by. PROTOCOL 11 keeps a change to any of them for his first-hand word.
