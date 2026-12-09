---
name: decision-records
description: Decide whether a ruling owes a decision record (ADR), apply the ADRs already in force, record how each gate ruling went against the recommendation, reserve the number and see that the worker lands it. Use at every gate of the plan and dev workflows; not for a change that settles nothing.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Decision records

Invocation: `delegated-engineering:decision-records`

Package root: ${CLAUDE_PLUGIN_ROOT}
`<package>` in this skill is this root; when your dispatch's scope notes carry a `Package root:` line that names another root, that root is `<package>`.

## Goal

A ruling that later work must follow is one numbered record in the repository, written once, in the stage that built it.

## Standard

1. A record is owed for a ruling, not for a description of a change.
2. Its number is reserved before the dispatch that writes it.
3. A draft carries no number; the landed record carries the reserved one.
4. Not every plan or task owes one. A ruling that goes against an ADR in force, or a direction later work must respect that no ADR covers, owes one; a ruling that governs only this task stays on the task. Approval of something irreversible, money or an outward action is always asked and owes no ADR by itself.
5. A decision an ADR in force already settles is applied, not asked again.

## How

### Decision records

In the candidate worktree, verify runs `python3 <package>/extensions/adr/scripts/adr_lint.py <adr-path> --since <base>` (README `adr-path:`, default `docs/adr`), which
requires every record the candidate added or changed, plus `--require <numbers>` for
each `ADR:` number the task's `## Number guards` reserves and any number the
build report names; exit 1 or a missing record returns through
feedback, exit 2 (a configuration error) to FO.
With no `<adr-path>` and no required number, verify states "not applicable: no decision-record folder".

### FO steps: decision records

Run these at every gate of the plan and dev workflows.

A ruling settled at a gate, in a worker report, or mid-stage feedback — a rule about
the product, a constraint, or a direction later work must respect — is landed as an
ADR before the next gate is presented, at latest before merge. A ruling
that governs only this task's own work stays in the task. In dev the scope names an ADR
by its ruling and the file's short title, with no number, on the task it belongs to; FO reserves the number when
it dispatches build (Number guards) and the build worker follows
`<package>/extensions/adr/skills/read-adr/writing.md` and writes
`<adr-path>/<reserved number>-<short-title>.md`. Dev has no verify gate: the checkpoint before merge is the review stage, and FO opens the review only on a passing or not-applicable ADR lint. A ruling made during review that owes an ADR goes back through build and verify before the merge. In plan, no file can be written before a number is reserved at build dispatch: at each plan gate FO instead records each owed ADR on the plan card before the next gate is presented, with the ruling, its short title, his words and the task that will write it. That task's build writes the file, at the latest before its merge.

A deferred user-facing capability belongs on
the product's journey map, not here.

A decision an accepted ADR already settles is not asked again: FO applies it and states it
in the gate summary as `Precedent: ADR <number> — 「<that ADR's Words line>」`, and he
may reopen it. An ADR with no Words line is quoted by the decision sentence it
applies, as `Precedent: ADR <number> (no Words line) — 「<that sentence>」`. Authority, a gate approval, a merge, an outward action, an
irreversible change and money are always asked, whatever an ADR says, and an ADR on one
of them is never a `Precedent:` line.

A Captain ruling is his reply to the question it settles, given after that question
was put. FO never records as his ruling: silence on a decision the question did not
state approval accepts, consent he gave earlier to a different question, or a choice
he raised but did not make. FO answers a question he asks at a gate before
dispatching on it, and returns a choice he raised to him rather than to a worker.

Before recommending a choice, read the ADRs in its area and the `Override:` lines in
the gate records (`git -C <workflow>/.spacedock-state grep -n 'Override:'`); when a past
ruling went against a similar recommendation, name it and follow it or say why not.

When he chooses differently from the recommendation, FO writes
`Override: recommended <option>; Captain chose <option>; area: <area>` in the gate
resolution reason, so later workers find past rulings with `git grep 'Override:'` in
the state checkout. A revise asking for what FO did not recommend, and his approval of a
recommendation FO revised after pushback, also owe one, on the task they concern.
Otherwise the reason carries `Recommendation: followed`. A declaration is a line that begins with `Override: ` (all three fields filled, no `<placeholder>`) or a line that is exactly `Recommendation: followed`; exactly one per reason, and a mention inside a sentence or a quote is not one. The reason also quotes the gate question as `answering 「<question>」`. Whoever records his answer, his own or delegated, runs the check before `gate record`. The script checks only that form; whether his choice differed from the recommendation is read by the learn worker from each resolution and its question.
FO writes the reason to a file and runs
`python3 <package>/scripts/decision_ledger.py --reason <file> --task <task>`; nonzero holds the record.

## Output

The reserved number in the task record and the record's path in the worker's report.

## Good and bad

Good: "ADR 0031 reserved; landed as docs/adr/0031-....md in build".
Bad: a record written after the merge from memory; two tasks holding one number.
