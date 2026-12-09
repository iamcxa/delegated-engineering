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

You did not build, verify or review this task. Work from records, not from anyone's account of what happened.

1. Run `python3 <package>/scripts/learn.py entry <workflow dir> <slug>` and append what it prints at the end of the project's `LEARNING.md`, under `# Entries`. Change none of its numbers; a number it could not read stays `unknown`.
2. Read the records: the task card and its gate records, `git log` for the card (with a state checkout, `git -C docs/<w>/.spacedock-state log`, read from the main checkout's path even when you work in a task worktree) and for the pull request's branch, the review card's `## Findings`, and any notes the first officer committed beside its cards.
3. Fill the two lines, each with the record it rests on (a file and line, a commit, a finding id):
   - `Hurt:` what cost time, a return or a question to him that the method could have prevented. `nothing` when the records show nothing.
   - `Skipped:` a step the method required that changed nothing in this task. `nothing` when there was none.
4. Commit `LEARNING.md` and report the entry's first line. Propose nothing, and change no skill, page or script.

## The nightly pass (a dispatched worker, by hand, one day)

You did none of that day's work. Follow "The nightly pass" in the [learning workflow](../../workflow/README.md): list the day's changed plan, council and review cards from the card folders' git history, judge each finished, returned, removed or Skipped, read the day's Progress questions and the host's project memory files written that day, and write `daily/<yyyy-mm-dd>.md` in the learning state checkout, committed with plain git and pushed (or, with no remote, say so in your report). Every `Hurt:` quotes a record. Open at most one change as that section says. Change no skill, page or script.

## The running trial (first officer)

When the project has a change in `trial` and the count in its `after` is reached, run `python3 <package>/scripts/learn.py numbers LEARNING.md --since <the key in its baseline>`, set the result beside what it expected, and close it as the [learning workflow](../../workflow/README.md) says. A readout marked inconclusive shows no harm at best; say that, not that it improved. A task that came back counts against the change whatever the other numbers say.

## One proposed change (first officer)

With no trial running, when the same `Hurt:` or `Skipped:` appears in the entries of two tasks, open one change with `spacedock new <slug>` in `docs/learn` and put it to the council at its `proposed` gate (a council card with `asked_by: learn/<slug>`, run as the council workflow says). A `Skipped:` seen twice is a proposal to delete that step: a removal is as good as an addition. The words of PROTOCOL.md and the skills together do not grow unless a number moved.

On the council's `ruled`, record the yes with `spacedock gate record <change> --decision approve --actor agent:first-officer --reason "<the council ruled it in his place>" --conn-quote "<the ruling line of the card>" --conn-source "docs/council/<slug>.md" --consume --workflow-dir docs/learn`; on `his` (a change touching PROTOCOL.md, the learning measure or a hard stop, PROTOCOL 11) put it to him as one Question and record his answer. On either yes the change becomes work like any other: one development task (`delegated-engineering:dev`), or a plan when it is more than one line (`delegated-engineering:plan`). Its pull request, once review has passed, is left ready for his merge with a recommendation, not merged. The trial starts when that task is done; its `baseline` is the key of the last entry at that moment.

## What this loop may not change by itself

`scripts/learn.py`, `hooks/` and `workflows/learn/` are the measure the loop is judged by. PROTOCOL 11 keeps a change to any of them for his first-hand word. A loop that can move its own measuring stick proves nothing.
