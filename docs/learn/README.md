---
commissioned-by: spacedock@0.28.0
entity-type: change
id-style: slug
entity-label: change
entity-label-plural: changes
trunk: main
extensions: [progress]
state: .spacedock-state
generated-from: delegated-engineering@0.9.0
input-carries: ["title", "rests_on", "expects"]
input-from: ["person", "outside: nightly pass"]
output-results: ["PASSED", "REJECTED"]
output-hands-back: "the change kept or reverted, with one line under Kept or Reverted of LEARNING.md, or a declined proposal archived with its ruling"
description: "One smallest change of how the work is done, ended kept or reverted on a number."
load:
  - file: "${{ plugin }}/PROTOCOL.md"
  - skill: "delegated-engineering:learn"
on:
  workflow_dispatch: {}
  schedule:
    - name: "nightly pass"
      cron: "0 1 * * *"
inputs:
  title:
    description: "The change, in one line."
  rests_on:
    description: "The LEARNING.md entries or cards it starts from."
  expects:
    description: "One number and its direction."
outputs:
  results: ["PASSED", "REJECTED"]
  description: "the change kept or reverted, with one line under Kept or Reverted of LEARNING.md, or a declined proposal archived with its ruling"
stages:
  defaults:
    concurrency: 1
    worktree: false
  states:
    - name: proposed
      description: "The council rules on the change, or he does when it touches what PROTOCOL keeps his."
      initial: true
      gate: true
      calls: "council"
      wait: true
      on-result: ["ruled=next", "his=next", "unavailable=next"]
      with:
        title: "the change's title"
        asked_by: "learn/<slug> of this change"
    - name: trial
      description: "The change is in force and tasks run under it."
    - name: closed
      description: "Kept or reverted on the expected number; a revert is a development task."
      terminal: true
      calls: "dev"
      wait: false
      with:
        title: "the revert, in one line"
---

# Learning workflow

A repository adopts this file as `docs/learn/README.md`. One change is one smallest change of how the work is done: one line of a skill, a workflow page or PROTOCOL.md added, changed or removed. It starts from entries of the project's `LEARNING.md`, which every development task writes at its `learn` stage, or from cards the nightly pass read, and it ends kept or reverted on a number. What binds: PROTOCOL.md at the plugin root.

The loop: a plan is cut into tasks; a task is built, verified and recorded; records become a change; an accepted change is itself planned and built like any other work, and the next plans and tasks run under it.

## Schema

Frontmatter: `title`, `status`, `started`, `completed`, `verdict` (`PASSED` kept, `REJECTED` reverted), `rests_on` (the `LEARNING.md` entries by task slug, or cards of the other workflows as `<workflow>/<slug>`), `expects` (one number and its direction: `minutes`, `returns`, `gate_attempts` or `findings`), `after` (how many closed tasks before it is read; five by default), `baseline` (the key of the last `LEARNING.md` entry when the trial began), `task` (the development task that made the change).

## Stages

### `proposed`

Before convening anything the first officer compares the change's paths with what PROTOCOL keeps his: PROTOCOL.md, `scripts/learn.py`, `hooks/`, `workflows/learn/` and a hard stop (H1 to H5). A change that touches any of them is taken to him at `proposed` as one Question (PROTOCOL 6), with no council. The comparison is made at intake and again before a ruling is applied: a change that touches any of them is applied from no council answer, whatever it was, and goes to him as one Question. Any other change is put to the council (PROTOCOL 12), which rules it in his place. Its card names the change in `asked_by` as `learn/<slug>` and has two fixed options, written by the first officer: A, adopt for trial; B, decline.

- **Outputs:** `## Change`: the exact line and file, and what it replaces or which `Hurt:` it answers; `rests_on`, `expects`, `after`.
- **Gate content:** the `## Change` section. A yes (his, or the council's ruling for A) files the change as a development task (or, when it is more than one line, as a plan). The first officer, not the quote, chooses the command by the option ruled.
  - Adopt (A, and only A): `spacedock gate record <change> --decision approve --actor agent:first-officer --reason "<the council ruled it in his place>" --conn-quote "<the ruling line of the card>" --conn-source "docs/council/<slug>.md" --consume --workflow-dir docs/learn`. The pull request that builds the change is left ready for his merge (the review workflow's `closed`).
  - Decline (B), three commands in order: `spacedock gate record <change> --decision hold --actor agent:first-officer --reason "<the council declined it>" --conn-quote "<the council's ruling line>" --conn-source "docs/council/<slug>.md" --workflow-dir docs/learn`; then `spacedock status --set <change> verdict=REJECTED --workflow-dir docs/learn`; then `spacedock status --archive <change> --workflow-dir docs/learn`. That leaves the card retired under `_archive/` with `status: proposed`, `verdict: REJECTED`, the hold and the ruling line on it. It was never in force, so nothing is reverted and the `closed` stage (a built change, kept or reverted) does not apply to it.
- **Bad:** two changes in one; a rule added with no line removed and no pain named; a change to how the numbers are computed or to the closing hook slipped in as an ordinary change.

### `trial`

The change is approved and, once built, in force; tasks run under it. One trial at a time per project. The approval already sets `status: trial`, but the trial has not begun while `task` and `baseline` are empty: the change is approved and not yet built. When its development task is done, `task` and `baseline` are written and the trial begins; `after` counts from there.

- **Outputs:** `task` and `baseline` recorded when the development task is done; after `after` closed tasks, `learn.py numbers --since <baseline>` beside what the change expected. Entries written before `returns` counted rejected rounds keep the old count (entries into build after the first), so a trial that spans that change compares the median on a common basis, not across the two.

### `closed`

Terminal. `verdict: PASSED` when the expected number moved, none got worse and no task came back: the change stays. `verdict: REJECTED` otherwise: the change is reverted by a development task and the numbers are written here. Either way one line goes under `## Kept` or `## Reverted` of `LEARNING.md`.

## Where a change lands

In this plugin's own repository (its root has `.claude-plugin/plugin.json` named `delegated-engineering`) a change is made where it is written, and nothing in this section applies. In any other project a change at `proposed` lands in one of two places.

- **The project's own way of working.** A line added, changed or removed in its root `AGENTS.md` or `CLAUDE.md`, built as a development task there; the council or the Captain rules it as above.
- **A plugin path** (a skill, a workflow page, `PROTOCOL.md`, a script, a hook). It is never changed in the project, whose pages are rewritten at upgrade. It goes to the Captain as one Question (PROTOCOL 6), because opening anything upstream is an outward action (H2). On his yes the project's agent opens a pull request on `iamcxa/delegated-engineering` from a fork, after `python3 -B -m unittest discover -s scripts -p 'test_*.py'` passed on it. The pull request carries no name, machine path, tracker id or record of the project; the `Hurt:` lines it answers are quoted without them. When it cannot open one (no fork, the tests fail, the change is more than one line), it opens an issue there with the same evidence.

## The nightly pass

Run by a fresh worker who did none of the work it reads, on a timer, or by hand.

**The timer.** `install.sh` with `DE_NIGHTLY_PROJECT=<project>` makes one schedule on a Paseo host: `paseo schedule create "<prompt>" --cron "0 1 * * *" --timezone <iana> --name de-nightly-pass-<project folder> --cwd <project> --provider claude/claude-sonnet-5-5 --thinking medium --archive-on-finish`; `DE_NIGHTLY_PROVIDER=<provider>/<model>` replaces the provider. Each run is a fresh agent in a workspace of its own, archived when the run ends, so it never shows as a workspace to review. The run tells nobody: it cannot name the project's first officer, and a ticket it adds lands under its own workspace. Its result stays in the records, the digest and any change at `proposed`; a first officer is told of a change no council card names by the session-start notice (`learn.py check --hook`: `First officer: put learn/<slug> to the council.`) and puts it to the council. A change waits until a first officer session starts. On a host without Paseo the install says so and the pass is run by hand.

**The window is kept by revision, not by time.** The pass reads three things.

- **Cards changed since the last digest.** The card folder of each of the plan, development (`docs/dev`), council and review workflows is the `entity_dir` printed by `spacedock status --boot --json --workflow-dir <dir>`. In each folder's repository the pass records `HEAD` before it reads anything, and reads the commits `git log <commit>..<HEAD recorded>` of that folder, where `<commit>` is the one the last digest names for that folder on its line `Read to: <workflow> <commit>`. With no earlier digest, it reads that day's commits instead (local time, 00:00:00 of today up to the recorded `HEAD`). When the last digest exists but has no `Read to:` line for the folder (a digest written before this rule), it reads every commit at or after 00:00:00 local of that digest's date up to the recorded `HEAD`: a digest's commit time cannot say what its author read, so at this one handover skipping nothing wins over reading nothing twice, and work that digest already covered may be read once more, never after it, because the new digest carries the markers. A card changed in two windows is in each, with what changed in that window. The last digest is the latest `daily/<yyyy-mm-dd>.md` of the learning workflow's card folder.
- **Progress questions answered since the last digest**, each with what the chosen option meant, not its letter. Read the host's record, `~/.local/state/paseo-progress/<worktree name>-<first 8 hex of the SHA-1 of the absolute worktree path>/progress.jsonl` (JSON lines): a `question.ask` line holds `id`, `title` and `options` (each with `letter` and `label`), a `question.answer` line holds `id` and `choice`, and both carry a `ts` in UTC and a `ws`. An answer is tied to its question by the pair `ws` and `id` (an ask with no `ws` serves every workspace), taking the latest `question.ask` with that pair before the answer. Times are compared as instants, never as dates: the window is the answers whose `ts` is after the `Questions to:` instant of the last digest and not after the instant the pass started. With no earlier digest the window starts at or after 00:00:00 local of today. When the last digest has no `Questions to:` line, the window starts at or after 00:00:00 local of that digest's date, for the same reason: an answer the old digest already read may be read once more at that handover. The meaning is the `label` of the option whose `letter` is the `choice`; an answer of a letter followed by words takes that letter, and free text with no letter is listed with no meaning claimed. `paseo-progress show` is only the fallback: it prints an answered question as title and letter, so take the option text from the card that cites it.
- **Memory files written since then on this machine** (by modification time) in the host's project memory folder, in the same window (modified after the `Questions to:` instant, or at or after 00:00:00 local of the digest's date at the handover or with no earlier digest, and not after the instant the pass started): `<host config folder>/projects/<the project's absolute path with each `/` and `.` written as `-`>/memory`, the host config folder being `$CLAUDE_CONFIG_DIR` or `~/.claude`. None is fine.

**What a card is.** Among the paths a commit changed, a card is a `<slug>.md` or `<slug>/index.md` directly in the card folder or under its `_archive/`, never `README.md`; every other path is not read. A card moved into `_archive/` is the same card (read at its new path); a card deleted and added again in one window is read as it stands at the recorded `HEAD`. A card is read as it stands at the recorded `HEAD`; a card that no longer exists there and is not under `_archive/` is **removed**, listed and not judged.

A candidate is **finished** when it is under `_archive/`, or its `status:` is a terminal stage of its workflow page, or its `status:` is `done` whatever the page's stages, or its body holds a verdict line (a line starting PASS, PASSED, REJECT or REJECTED under `## Verdict`, or such a whole sentence in the last paragraph, or its last paragraph says it merged, as a line `Merge ... merged as <7-40 hex>`), or its frontmatter holds a `verdict:` with a value (an empty `verdict:` is not one), or a heading line carries the verdict (`## Verdict: PASSED`), whatever its `status:` says. It is **returned** when the last gate `decision:` recorded on it in the window is `revise` (gate times are UTC: compare instants). A card approved in the window and not yet at a terminal stage is **in progress**: listed in one line and not judged. A card with no `status:` is judged by its verdict alone. A card none of these decides is written under `Skipped:` with the reason, never dropped. A pain seen only in Progress questions counts as a piece when two or more questions of the window show it.

**The digest** is `daily/<yyyy-mm-dd>.md` in the learning workflow's card folder (the local date the pass runs), under 80 lines per run section, its first line `Status: partial` (see "Two runs on one date"): what finished, returned, was removed and is in progress (`<workflow>/<slug>`), the questions (each by its id) and memories read, then one `Hurt:` line for each pain (the pain, the record it quotes, the pieces it shows on) and the `Skipped:` lines. It ends with one line `Read to: <workflow> <commit>` for each card folder it read, the `HEAD` recorded before reading, and one line `Questions to: <UTC instant>`, the instant the pass started, written on every run so the next window starts where this one ended. A window with no new commit, no new answer and no new memory file gets one line, says nothing changed, and repeats every `Read to:` line; its `Questions to:` is still the instant it started. It is not a card, and `spacedock state commit` refuses a path, so it is committed with plain git in that folder's repository and pushed to that checkout's remote. Where the checkout has no remote, the pass says so in its report and the commit stays local.

**Two runs on one date.** Every pass writes its digest with `Status: partial` as the first line, so a run made before its date ends leaves the day open. If `daily/<yyyy-mm-dd>.md` already exists for the local date and its first line is `Status: partial`, a later run that date reads on from the file's last `Read to:` and `Questions to:` lines, the same window as the next date's pass, and writes the same file. It appends a section headed `## Run <its Questions to: instant>`, under 80 lines, below the earlier content, which it never edits or shortens. The section holds every record its window reads (finished, returned, removed, in progress, or `Skipped:` with its reason) and ends with its own `Read to:` and `Questions to:` lines. A run never writes those lines past a record it did not write in its section; a record that does not fit starts a further section. A run that finds nothing new appends a section that says so and repeats each `Read to:` line. The cursor for the next run is the file's last `Read to:` line for each folder and its last `Questions to:` line. At most one change opens per date: a later run opens one only when no change was opened from that date's digest yet. A digest without the `Status: partial` first line (written before this rule) stops the run: no second digest, no change opened. A partial digest of an earlier date is not reopened; the next date's pass reads from its `Read to:` lines. What changed after any run is read by the next date's pass from the recorded commits, so no commit is read twice and none is skipped, whatever hour the pass runs. If a recorded commit is missing from its folder or is no longer an ancestor of `HEAD`, the pass stops before writing a digest and reports the folder and the commit.

When the same pain shows on two or more pieces, the pass opens at most one change at `proposed`: `spacedock new <slug> --workflow-dir <learn dir>` with the card body (`## Change`) on standard input, `rests_on` naming those cards as `<workflow>/<slug>` (a pain seen only in Progress questions names them as `progress/<question id>`), `expects` and `after` left empty; the card is committed with `spacedock state commit <slug> --workflow-dir <learn dir>`. It opens none when an open change, or the trial in force, already answers that pain. A trial already running does not stop it: the change waits at `proposed` for the council, or for him when it touches what PROTOCOL keeps his (see `proposed`).

**By hand, for named days (a debrief).** A fresh worker runs the same pass for a named local day or range, with these differences. The window is the days named, from 00:00:00 local of the first up to, not including, 00:00:00 after the last, for commits, answered questions and memory files alike; each card is read as it stands at the last commit of the window. The digest is `debrief/<yyyy-mm-dd>.md` (`debrief/<first>_<last>.md` for a range) in the learning workflow's card folder, never under `daily/`, so the next pass over `daily/` keeps its window. Before what finished and before any `Hurt:`, its first content lines are `Worked: <practice to repeat> — <record it quotes> — <pieces it shows on>`: a practice to repeat, with the record quoted verbatim and where it is (`Worked: nothing` when the records show none). If the last day is still in progress, write `Status: partial` after the `Worked:` lines. It ends with the `Read to:` and `Questions to:` lines of what it read. A later debrief of the same days reads on from a partial digest's last `Read to:` and `Questions to:` lines and adds its section to the same file, as "Two runs on one date" says for a nightly pass, with one exception: the lead (the `Worked:` lines and the `Status:` line above the first `Hurt:` line) may be rewritten when the new window supplies evidence. A `Worked: nothing` lead is replaced by the evidenced `Worked:` lines, which stand above every earlier `Hurt:` line. Everything below the lead stays append-only, so earlier evidence is kept. Once the last day is over, `Status: partial` becomes `Status: complete`, and a complete digest stops any further debrief of those days.

## Change template

```yaml
---
title: Change name here
status: proposed
started:
completed:
verdict:
rests_on:
expects:
after: 5
baseline:
task:
---

## Change
```
