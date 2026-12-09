---
commissioned-by: spacedock@0.28.0
entity-type: review
id-style: slug
entity-label: review
entity-label-plural: reviews
trunk: main
extensions: [progress]
state: .spacedock-state
stages:
  defaults:
    concurrency: 2
    worktree: false
  states:
    - name: intake
      initial: true
    - name: review
      fresh: true
    - name: repair
    - name: closed
      terminal: true
  transitions:
    - from: intake
      to: review
      label: the head is pinned
    - from: review
      to: closed
      label: nothing left to fix
    - from: review
      to: repair
      label: findings to fix
    - from: repair
      to: intake
      label: a new head
---

# Review workflow

A repository adopts this file as `docs/review/README.md`. One review is one pull request, read until nothing material is left on its head. It is entered three ways: the Captain asks for a pull request to be reviewed, his own or a colleague's; a development task opens one after `verify` passes; or he asks for the comments already on a pull request to be dealt with. All three end in the same thing: one list of findings, each disposed of. What binds: PROTOCOL.md at the plugin root.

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

- **Outputs:** `repository`, `pr` and `head` read fresh from the host; the comments already on the pull request added to `## Findings` (`scripts/pr_comments.py`), each marked with whether it was written on this head.
- **Bad:** a head taken from someone's report.

### `review`

A fresh worker on a model of another family than the builder reads the change at `head`. For a colleague's pull request any model does.

- **Outputs:** its findings added to the list; then every finding given a class and a disposition by the first officer.
- **Good:** each finding quotes the line; the reviewer read the change, not the author's account of it.
- **Bad:** a finding that restates a preference; a disposition of `fix` for something outside the pull request's purpose.

No finding disposed `fix` or `his`: the review goes to `closed`. Otherwise to `repair`.

### `repair`

The findings disposed `fix` go back to whoever builds: the development task's `build` stage, or for a colleague's pull request a written reply he approves before it is posted (H2).

- **Outputs:** a new head, or for a colleague the draft reply; `round` plus one.

A new head returns to `intake`. The same finding surviving two rounds is the second time the same problem is met (PROTOCOL 10).

### `closed`

Terminal. `verdict: PASSED` when no finding is left to fix on `head`, with the comments read once more just before; `verdict: REJECTED` when the review is given up, with why. `findings` and `round` are final. For a development task this verdict is the pull request review that PROTOCOL H1 and 11 ask for. A pull request that carries a change of the method (a change card of the learning workflow) is not merged by the mechanism: leave it ready, with the first officer's recommendation on the review card, for his merge. Once the card is set `closed`, the first officer runs `python3 scripts/close_cleanup.py pr-<n> --remove --pr <n> --agents <the Paseo agent listing>` for the review's clones and agents and pastes its output into this card, never into a pull request. Every worker of a review keeps its scratch files, clones included, under `/tmp/de-pr-<n>/` (`/tmp/de-<slug>/` with the card's slug).

Before merging, read the project's root `AGENTS.md` and `CLAUDE.md` and its adopted workflow page for a rule requiring his word or his hand. Write `Project merge rule: <quoted line>` or `Project merge rule: none found` on the review card. If a rule applies, ask him and leave the pull request unmerged (PROTOCOL 11). The first officer merges with `${CLAUDE_PLUGIN_ROOT}/bin/de merge <owner>/<repo> <n> <reviewed head>`, which reads the title from the pull request, refuses one that `de check title` refuses, and merges by squash with the title and number as the one commit on the trunk and an empty body; the head is the full commit id. It exits 0 with the merge commit's id, 1 with one line when it refuses, 2 when it cannot run or cannot read GitHub's answer; after 1 or 2 the pull request is not merged another way, and after a 2 its state is read before a second try. Never paste a pull request's title into a shell command: the shell runs what is inside `$( )` or backticks. A merge commit or a rebase puts every branch commit into the release notes.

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
