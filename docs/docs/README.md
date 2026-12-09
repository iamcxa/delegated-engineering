---
commissioned-by: spacedock@0.28.0
entity-type: page_update
id-style: slug
entity-label: update
entity-label-plural: updates
trunk: main
state: .spacedock-state
stages:
  defaults:
    concurrency: 2
    worktree: false
  states:
    - name: claim
      initial: true
    - name: run
      worktree: true
      fresh: true
    - name: verify
      worktree: true
      fresh: true
      feedback-to: run
    - name: done
      terminal: true
---

# Documentation workflow

Keeps the [reference pages](../reference/README.md) true of the trunk. One update is one reference page brought up to date after one merged change. He is not asked: an update is written, checked and merged by workers, and only a change that departs from what a page rules goes to him, as a decision record (`docs/adr/`), before the page is touched. What binds: PROTOCOL.md at the plugin root.

## Schema

Frontmatter: `title`, `status`, `started`, `completed`, `pr`, `page` (the reference page's path), `change` (the merged commit or pull request the update follows), `verdict` (set at `done`). A new card is made with `spacedock new <slug> --workflow-dir docs/docs` from a body whose frontmatter holds `title`, `status: claim`, `page` and `change`.

## Stages

### `claim`

The first officer opens the update when a merged change touches a path a page lists under `claims:`.

- **Outputs:** `page` and `change` set; one line saying what the change did to what the page governs. When the change departs from what the page rules and no decision record covers it, the card stops here and the departure goes to him as a decision record; the update resumes when it is accepted.
- **Good:** one page and one change on a card.
- **Bad:** a card opened for a change that touches none of the page's claimed paths; a card that names several pages.

### `run`

A fresh worker that did not build the change updates the page from what is on the trunk.

- **Inputs:** the page, the change's diff, the code and tests the page names.
- **Outputs:** a pull request changing only that page (and the reference index when a page is added or renamed): each statement the change made false is corrected, each new behaviour the page governs is stated once, and each claim under "what must hold" names the test or program that proves it or is listed under what no check covers. A check runs a program or a test; none searches a page for words.
- **Good:** every changed statement was read against the code, not against the change's description.
- **Bad:** restating what a workflow page or skill already says instead of linking to it; a statement copied from the pull request body.

### `verify`

A fresh worker that wrote neither the change nor the update checks it.

- **Inputs:** the update's pull request at its head; the trunk.
- **Outputs:** `Verdict: PASSED` or `Verdict: REJECTED` with the head; each changed statement checked against the code; every command under the page's `## Checks` run, with its exit status. A false statement or a failing check sends the card back to `run`.
- **Good:** the verifier reads the code first and the page second.
- **Bad:** passing a statement because the pull request body says it is true.

### `done`

After `verify` passes, the update's pull request takes the review workflow like any other (`delegated-engineering:review`) and is merged on its `PASSED` with `de merge` at the reviewed head. The card is then closed with `spacedock merge guard <slug> --workflow-dir docs/docs --verdict passed`. A page that could not be made true because the code and another page disagree is closed with `--verdict rejected`, the disagreement recorded on the card and filed as a development task.

## Commit Discipline

- Commit status changes at dispatch and merge boundaries.
- Commit the card's body when a stage report is added.
