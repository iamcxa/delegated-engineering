---
commissioned-by: spacedock@0.28.0
entity-type: review
id-style: slug
entity-label: review
entity-label-plural: reviews
trunk: main
extensions: [progress]
state: .spacedock-state
generated-from: delegated-engineering@0.18.0
input-carries: ["title", "pr"]
input-from: ["dev/review", "person"]
output-results: ["PASSED", "REJECTED"]
output-hands-back: "the pull request reviewed on its head, with one list of findings each disposed of"
description: "One pull request, read until nothing material is left on its head."
load:
  - file: "${{ plugin }}/PROTOCOL.md"
  - skill: "delegated-engineering:review"
on:
  workflow_call:
    from:
      - flow: dev
        step: review
  workflow_dispatch: {}
inputs:
  title:
    description: "The review, in one line."
  pr:
    description: "The pull request under review."
outputs:
  results: ["PASSED", "REJECTED"]
  description: "the pull request reviewed on its head, with one list of findings each disposed of"
stages:
  defaults:
    concurrency: 2
    worktree: false
  states:
    - name: intake
      description: "Pin the head, read fresh from the host, and take in the comments already there."
      initial: true
    - name: review
      description: "A fresh worker reads the change, from another model family than the builder except on a colleague's pull request; every finding gets a disposition."
      skills: ["delegated-engineering:review-diff"]
      fresh: true
    - name: repair
      description: "The findings disposed fix go back to whoever builds."
      calls: "dev"
      wait: false
      with:
        title: "the findings to fix, in one line"
    - name: closed
      description: "Verdict written after the comments are read once more; then merged or left for the Captain."
      terminal: true
  transitions:
    - from: intake
      to: review
      label: the head is pinned
    - from: review
      to: closed
      label: no finding disposed fix or his
    - from: review
      to: repair
      label: a finding disposed fix or his
    - from: repair
      to: intake
      label: a new head
---

# Review workflow

A repository adopts this file as `docs/review/README.md`. One review is one pull request, read until nothing material is left on its head. It is entered four ways: the Captain asks for a pull request to be reviewed, his own or a colleague's; a development task opens one after `verify` passes; a small change that opened no task comes straight here (the dev skill, `delegated-engineering:dev`, says what is small); or he asks for the comments already on a pull request to be dealt with. All four end in the same thing: one list of findings, each disposed of. What binds: PROTOCOL.md at the plugin root.

Reviewers outside this workflow (a review bot, a colleague) are never asked and never waited for. What they have already written on the pull request is read at `intake` and again before `closed`, and enters the same list.

## Schema

Frontmatter: `title`, `status`, `repository`, `pr`, `head` (the full commit id under review), `round` (starts at 1), `findings` (how many entered the list, all rounds), `verdict` (`PASSED` or `REJECTED`), `task` (the development task that opened it, or empty), `started`, `completed`.

## The list

`## Findings` holds every finding, from the local reviewer and from comments alike, one line each:

`F<n> | <source> | <class> | <file and line, or none> | <the quoted line or comment> | <disposition>`

- **class:** `bug`, `missing-proof`, `out-of-scope`, `unclear` or `risk`.
- **disposition:** `fix`; `declined: <reason>`; or `his: <question id>` when only he can decide (PROTOCOL 3, 5).

A finding with no quoted line or comment is dropped.

## Stages

### `intake`

The first officer pins what is reviewed.

<!-- see docs/adr/0022-one-task-for-the-checked-whole.md -->
<!-- see docs/adr/0026-a-piece-is-read-only-for-what-differs.md -->

For a piece on a task's cut list, name that task in `task:` and skip the no-task check for a small change.

- **Outputs:** `repository`, `pr` and `head` read fresh from the host; the comments already on the pull request added to `## Findings` (`scripts/pr_comments.py`), each marked with whether it was written on this head.
- **Bad:** a head taken from someone's report.

### `review`

A fresh worker on a model of another family than the builder reads the change at `head`. Choose the model and reasoning from the scope's `Models:` level in `MODELS.md` at the plugin root, or `medium` when there is no level. For a colleague's pull request any family may sit.

**A piece on a task's cut list** is read only for what differs from the checked whole. Give the reviewer the piece's head and the commit it starts from, and from the task card the `Checked whole:` commit, the `Piece:` and `Left out:` lines and the listed differences. The reviewer runs `git diff <checked whole> <head>` and `git diff <start> <head>` and finds each place where the piece differs from its part of the whole. What another piece holds, what is left out on purpose and main's own changes do not count. It then reads each listed difference as it would read any change, and does not read the equal part again as new. A difference that is not listed, a lost part, or a page, text or test that promises what only a later piece brings is a finding that blocks, whatever rule 1 of "Rules of a round" says about notes. A piece that itself touches stored data, permissions or what cannot be undone is read in full, as any other pull request.

- **Outputs:** its findings added to the list; then every finding given a class and a disposition by the first officer. For a small change that opened no task, also `## Proof`: the smallest behavioural check that can fail, run by the reviewer on `head`, with what was run and what it did; and the reviewer's word on whether the change is small. A check that failed, or a change that is not small, is a finding. When the change is not small, the card is not closed: it waits at `repair`, a development task is opened that starts from what was done, and the card starts again at `intake` when that task reaches its `review` stage, on the head that task's verify passed, or, where cards sit inline, on a later head that adds only reports to the task's card (a card in a state checkout is never in a head); a head that differs in anything else is verified again first (PROTOCOL 9).
- **Good:** each finding quotes the line; the reviewer read the change, not the author's account of it. A finding carries `Cases: <test file or test patch> | <command and its failing output>`, tests that fail on `head` and cover what a fix must hold (for a design choice, what the design must hold, not one patch), or `Cases: none | <why>` when no test can show it, never a test that greps page words; the reviewer pushes nothing, and its next round runs those cases and attacks only the code the fix added.
- **Bad:** a finding that restates a preference; a disposition of `fix` for something outside the pull request's purpose.

No finding disposed `fix` or `his`: the review goes to `closed`. For a change that opened no task, a failed check or a not-small ruling is never declined. Otherwise to `repair`.

### `repair`

The findings disposed `fix` go back to whoever builds, each with its `Cases:` line, a `Case declined:` ruled on by the first officer: the development task's `build` stage, whoever made a small change that opened no task, or for a colleague's pull request a written reply he approves before it is posted (H2).

- **Outputs:** a new head, or for a colleague the draft reply; `round` plus one.

A new head returns to `intake`. Where the reviewer ruled a no-task change not small, a new head does not return the card; it waits at `repair` until the opened task reaches its `review` stage, when the card starts again at `intake` on the head that task's verify passed, or, where cards sit inline, on a later head that adds only reports to the task's card (a card in a state checkout is never in a head); a head that differs in anything else is verified again first (PROTOCOL 9). The same finding surviving two rounds is the second time the same problem is met (PROTOCOL 10).

### `closed`

Terminal. `verdict: PASSED` when no finding is left to fix on `head`, with the comments read once more just before; `verdict: REJECTED` when the review is given up, with why. `findings` and `round` are final. For a development task this verdict is the pull request review that PROTOCOL H1 and 11 ask for; for a small change that opened no task it is that review too, and its card is the change's only record. Once the card is set `closed`, the first officer runs `python3 scripts/close_cleanup.py pr-<n> --remove --pr <n> --agents <the Paseo agent listing>` for the review's agents and any clone left under `/tmp/de-pr-<n>/`, and pastes its output into this card, never into a pull request. Every worker of a review makes any clone or install in a folder from `${CLAUDE_PLUGIN_ROOT}/bin/de temp new pr-<n>`; DE removes that folder, whole, once its maker is done with it: once your Paseo agent is archived and a day has passed since both the archive and the last change inside; while the agent is not archived, after 14 days with no change inside; never while Paseo cannot be asked about the agent; and, made outside Paseo, after a day with no change inside. So push or move out what must be kept. Its other scratch files stay under `/tmp/de-pr-<n>/` (`/tmp/de-<slug>/` with the card's slug).

Before merging, read the project's root `AGENTS.md` and `CLAUDE.md` and its adopted workflow page for a rule requiring his word or his hand. Write `Project merge rule: <quoted line>` or `Project merge rule: none found` on the review card. If a rule applies, ask him and leave the pull request unmerged (PROTOCOL 11). A pull request that carries a change of the method (a change card of the learning workflow) is likewise not merged: leave it ready, with the first officer's recommendation on the review card, for his merge. Any other pull request the first officer merges with `${CLAUDE_PLUGIN_ROOT}/bin/de merge <owner>/<repo> <n> <reviewed head>`, which reads the title from the pull request, refuses one that `de check title` refuses, and merges by squash with the title and number as the one commit on the trunk and an empty body; the head is the full commit id. It exits 0 with the merge commit's id, 1 with one line when it refuses, 2 when it cannot run or cannot read GitHub's answer; after 1 or 2 the pull request is not merged another way, and after a 2 its state is read before a second try. Never paste a pull request's title into a shell command: the shell runs what is inside `$( )` or backticks. A merge commit or a rebase puts every branch commit into the release notes.

## Rules of a round

These three rules bind every verifier and every reviewer, and the first officer who runs their rounds. They are written here once; the development workflow's `verify` stage, `delegated-engineering:verify`, `delegated-engineering:review` and `delegated-engineering:review-diff` point here, and no dispatch pastes them.

1. A finding blocks only on one of three grounds. One: it breaks a criterion or failure written in the task's `## Scope` before the build, with a failing test or a concrete reproduction. Two: it quotes a test or proof this change adds or changes that matches words a person or an agent reads, even if the scope's proof command runs it. Printed text may be compared exactly when another program, not an agent or a person, really reads it; a program comparing a copy with its source for sameness is not a match on words. Three: it quotes a test this change adds that cannot guard what it names (for example, the risk is an outside service's wording or behaviour, and the test's stand-in only copies it), or that guards a condition that is rare and whose failure would be seen and is bounded. Rare means the finding quotes the project's records (its CI runs, its incident notes) showing the condition at most once in its last 100 runs (where runs are not counted, in the last 30 days); with no record quoted the condition is not rare. Bounded means the finding names what stops the harm (a timeout, a red run that stops the pipeline, a re-run that passes), and the failure changes nothing stored, sends nothing and spends no money beyond the cost of the run and of its re-run. Such a test is removed, and one line beside the code (a comment; a file only where no code holds it) names the condition left untested and, where the test is removed on the rare ground, what bounds it. A test on the rare ground is removed also where the scope asks for it or its proof runs it; the finding then adds a note that proposes the change of scope. One exception: a test that cannot guard what it names, and is not on the rare ground, is kept whole where no other kept test runs the same behaviour of the code itself, and the same line then states the condition it does not guard; where another kept test runs that behaviour, it is removed. A test on the rare ground is removed even when it is the only test of its behaviour. Every other finding is a note, proposed as a known limit or a new task; it does not send the work back.
2. Two fix rounds at most. After round 2, the work merges if nothing blocks, except a pull request carrying a change of the method, which is left ready for his merge (see `closed`). If anything still blocks, the first officer first answers PROTOCOL 10's three questions on the card, before any last round or council; the answers may instead send the work back to `scope` to re-align, raise a question (the council first, PROTOCOL 12) or close it as rejected. If what blocks is findings that each name their own fix, the first officer runs one last round on exactly those findings and sends what is still left back to the same reviewer, each with a known-limit disposition; when the reviewer rules the verdict passed with those limits, the work merges and he is told in the impact statement, except a pull request carrying a change of the method, which is left ready for his merge with a recommendation. When the reviewer still rejects, or a finding that blocks needs a design change inside the scope, the first officer puts the question to the council (PROTOCOL 12) and he is asked only if its verdict is `his`. A finding that needs a narrower scope, or the waiving of a criterion written in the scope, goes to him (PROTOCOL 3 and 5); the council may not waive a scope criterion.
3. The open-ended attack is round 1 only. A later round checks the criteria and the findings still open, and a new attack-style finding there is a note.

Verify rounds and review rounds are counted separately, and rules 1 to 3 hold in each. For verify, "the reviewer" is the verifier: what is left after round 2 goes back to the same verifier for a ruling, then on to `review`. A review round is a `round` of the review card; a verify round is one verify stage report on the task's card (its cycle), round 1 being the first.

## Review template

```yaml
---
title: Review of PR number here
status: intake
repository:
pr:
head:
round: 1
findings: 0
verdict:
task:
started:
completed:
---

## Findings
```
