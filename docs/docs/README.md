---
commissioned-by: spacedock@0.28.0
entity-type: page_update
id-style: slug
entity-label: update
entity-label-plural: updates
trunk: main
state: .spacedock-state
description: "Keep the reference pages true of the trunk, one page after one merged change."
load:
  - file: "${{ plugin }}/PROTOCOL.md"
stages:
  defaults:
    concurrency: 2
    worktree: false
  states:
    - name: claim
      description: "The first officer opens the update when a reference page is false or incomplete on main."
      initial: true
    - name: run
      description: "A fresh worker that did not build the change updates the page from the trunk."
      worktree: true
      fresh: true
    - name: verify
      description: "A fresh worker that wrote neither checks each changed statement against the code."
      worktree: true
      fresh: true
      feedback-to: run
    - name: done
      description: "The pull request takes the review workflow and is merged; the card is closed."
      terminal: true
---

# Documentation workflow

Keeps the [reference pages](../reference/README.md) true of the trunk. One update is one reference page brought up to date after one merged change. He is not asked: an update is written, checked and merged by workers, and only a change that departs from what a page rules goes to him, as a decision record (`docs/adr/`), before the page is touched. What binds: PROTOCOL.md at the plugin root.

## Schema

Frontmatter: `title`, `status`, `started`, `completed`, `pr`, `page` (the reference page's path), `change` (the merged commit or pull request the update follows), `verdict` (set at `done`). A new card is made with `spacedock new <slug> --workflow-dir docs/docs` from a body whose frontmatter holds `title`, `status: claim`, `page` and `change`. The card is one file, `<slug>.md`, in this workflow's state checkout. The first officer makes it, sets its status at each stage and writes each stage's report on it from what the worker returned; a worker does not touch the card.

## Stages

### `claim`

The first officer opens the update when a reference page is found false or incomplete on main: at a release, or after a change whose verify did not catch it. A page its change's verify named is fixed by that change's builder in the same pull request; if it still reaches main false or incomplete, it gets a card like any other.

- **Outputs:** `page` and `change` set; one line saying what the change did to what the page governs. When the change departs from what the page rules and no decision record covers it, the card stops here and the departure goes to him as a decision record; the update resumes when it is accepted.
- **Good:** one page and one change on a card.
- **Bad:** a card opened for a page that is not false or incomplete on main; a card that names several pages.

### `run`

A fresh worker that did not build the change updates the page from what is on the trunk.

- **Inputs:** the page, the change's diff, the code and tests the page names.
- **Outputs:** a pull request changing only that page (and the reference index when a page is added or renamed): each statement the change made false is corrected, each new behaviour the page governs is stated once, and each new behaviour either gets a command under the page's `## Checks` or is named in that section's `What no check covers` line. A check runs a program or a test; none searches a page for words. The pull request body names the page, the change it follows and each statement changed.
- **Good:** every changed statement was read against the code, not against the change's description.
- **Bad:** restating what a workflow page or skill already says instead of linking to it; a statement copied from the pull request body.

### `verify`

A fresh worker that wrote neither the change nor the update checks it.

- **Inputs:** the update's pull request at its head; the trunk.
- **Outputs:** `Verdict: PASSED` or `Verdict: REJECTED` with the head; each changed statement checked against the code, with the symbol it was read against; every command under the page's `## Checks` run, with its exit status. A false statement, a failing check, or an update that does what a `Bad` line of `run` names sends the card back to `run`.
- **Good:** the verifier reads the code first and the page second.
- **Bad:** passing a statement because the pull request body says it is true.

### `done`

After `verify` passes, the update's pull request takes the review workflow like any other (`delegated-engineering:review`) and is merged on its `PASSED` with `de merge` at the reviewed head. The card is then closed with `spacedock merge guard <slug> --workflow-dir docs/docs --verdict passed`. A page that could not be made true because the code and another page disagree is closed with `--verdict rejected`, the disagreement recorded on the card and filed as a development task.

## Commit Discipline

- Commit status changes at dispatch and merge boundaries.
- Commit the card's body when a stage report is added.
