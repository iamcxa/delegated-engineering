# Delegated engineering, minimal

Architecture decision records (ADRs) are core to the method: planning and development read and apply rulings in force; planning names the ADRs owed and development writes them.

The Captain works with one first officer. Four workflows form one loop, a fifth, the council, decides in his place the questions that are not his, and PROTOCOL.md is the whole agreement, one page.

```mermaid
flowchart LR
  P[plan: intent, cut, try] -->|tasks| D[dev: scope, build, verify, review, learn]
  D <-->|findings and verdict| R[review: intake, review, repair, closed]
  D -->|one entry per task in LEARNING.md| L[learn: proposed, trial, closed]
  L -->|an accepted change is planned and built like any work| P
  C[council: frame, check, deliberate, rule]
  P -.->|a question not his| C
  D -.-> C
  R -.-> C
  L -.-> C
```

| Workflow | Page | Entry |
| --- | --- | --- |
| Plan | workflows/plan/workflow/README.md | `delegated-engineering:plan` |
| Dev | workflows/dev/workflow/README.md | `delegated-engineering:dev` |
| Review | workflows/review/workflow/README.md | `delegated-engineering:review` |
| Learn | workflows/learn/workflow/README.md | `delegated-engineering:learn` |
| Council | workflows/council/workflow/README.md | `delegated-engineering:council` |

The watcher (`delegated-engineering:watcher`) stands beside them. What is not built is in LATER.md.

Where each part lives and how the parts connect: [docs/architecture.md](docs/architecture.md).

## Install

    curl -fsSL https://raw.githubusercontent.com/iamcxa/delegated-engineering/main/install.sh | bash

It needs `git`, `node` 22.13 or later, `npm`, `python3`, `curl`, and `claude` or `codex` on PATH; if one is missing it says which and changes nothing.

The installer defaults to `de-next`, the marketplace on the `stable` branch. To install `de-edge` from `next`, run:

    curl -fsSL https://raw.githubusercontent.com/iamcxa/delegated-engineering/main/install.sh | DE_CHANNEL=edge bash

Both commands install the plugin for Claude Code and for Codex, whichever is on PATH, then Blueprint (the `blueprint` command) and the Watch side pane when Paseo is on PATH. Run the same command again to update. Codex gets no automatic update from the installer.

When switching by hand, uninstall your current user-scope plugin first with `claude plugin uninstall delegated-engineering@de-next --scope user` or `claude plugin uninstall delegated-engineering@de-edge --scope user`. Then choose a channel in Claude Code:

    /plugin marketplace add iamcxa/delegated-engineering#stable
    /plugin install delegated-engineering@de-next

    /plugin marketplace add iamcxa/delegated-engineering#next
    /plugin install delegated-engineering@de-edge

For a fresh install of the [Watch side pane](watch-plugin/README.md), run `paseo plugin install git:iamcxa/delegated-engineering:watch-plugin`. To replace the old side pane, use [the installer](docs/reference/adoption.md). Watch can run alongside the [workflow editor](paseo-plugin/README.md). The installer keeps any readable `watcher-activity` installation without `client/panel.tsx`. Use `de fleet status` for the watcher’s reports.

If you installed Watch from a local folder, keep that folder in place. The installer stops before removing either Paseo plugin if the folder is missing. If installing the Git copy fails, the installer tries to reinstall Watch from that folder and restore any old pane it removed.

Enable one copy of the plugin per project. The marketplace names let you choose the source, and both copies expose the same skills.

## Use in a project

Copy the five workflow pages to `docs/plan/README.md`, `docs/dev/README.md`, `docs/review/README.md`, `docs/learn/README.md` and `docs/council/README.md`, and `workflows/learn/LEARNING.template.md` to `LEARNING.md` at the project root. Beside each of the five pages add the line `.spacedock-state/` to a `.gitignore`, creating the file if it is not there. Commit all eleven files on the project's trunk before the first plan: a dispatched worker's worktree holds only what is committed.

The source pages declare `state: .spacedock-state` (split root): a workflow's cards live on the branch `spacedock-state/<workflow>` of the private repository `iamcxa/delegated-engineering-private`, cloned at `docs/<workflow>/.spacedock-state` (each `docs/<workflow>/.gitignore` ignores that path), so a pull request in this repository carries code and method, not cards. A page that says `state: $inline` keeps its cards beside the page. On every fresh clone, once per workflow (`dev`, `review`, `plan`, `learn`, `council`): `git clone -b spacedock-state/<workflow> https://github.com/iamcxa/delegated-engineering-private.git docs/<workflow>/.spacedock-state`. Never `spacedock state init` for this repository: it fetches only from `origin`, the code repository, and fails with `couldn't find remote ref`; a git worktree at that path makes `spacedock state commit` push to the code repository. The scripts here (`scope_check.py audit`, `close_cleanup.py`, `learn.py`, the triage check) stop and name the clone command when the checkout is missing, never reporting an empty result. To adopt split root for another workflow whose cards are already on the trunk, seed its branch with `git subtree split --prefix=docs/<workflow> -b spacedock-state/<workflow>` (not a squashed copy: `scripts/learn.py check` reads the card history) and, when the branch already exists on the records repository, join it with `git merge -s ours --allow-unrelated-histories <remote>/spacedock-state/<workflow>` so the push is a fast-forward; then remove the cards from the trunk. A project starting from nothing has no such branch to clone: in an empty scratch repository, `git commit --allow-empty -m "seed workflow state"`, then `git push <records repository> HEAD:refs/heads/spacedock-state/plan HEAD:refs/heads/spacedock-state/dev HEAD:refs/heads/spacedock-state/review HEAD:refs/heads/spacedock-state/learn HEAD:refs/heads/spacedock-state/council`, then, back in the project's own checkout, run the clone command above once per workflow with that records repository in place of the URL.

Do not edit the copied pages: an upgrade rewrites them whole. A project's settings (`state`, `extensions`) go in `.delegated-engineering.yaml` at its root, and `curl -fsSL https://raw.githubusercontent.com/iamcxa/delegated-engineering/main/install.sh | DE_PROJECT=<path> bash` upgrades the plugin and rewrites the pages ([adoption](docs/reference/adoption.md#pages-are-generated)). A lesson that would change a skill, a page or `PROTOCOL.md` comes back to this repository, not as an edit to the installed plugin copy. A project's `LEARNING.md` entries, one per closed task, stay in that project's `LEARNING.md`, under `# Entries`.

This repository is public. On every fresh clone, also run `git config core.hooksPath "$(pwd)/.githooks"` from the main checkout: an absolute path, so every worktree, whatever its branch, runs the main checkout's hook. The pre-push hook runs `scripts/private-markers.sh`, the same scan CI runs, on every commit the push makes readable, so a home-folder path or a full agent id is refused before it is readable on GitHub. `git push --no-verify` skips it; CI still runs.

## This repository uses itself

Its own work runs through the same five workflows: the adopted pages are under `docs/plan`, `docs/dev`, `docs/review`, `docs/learn` and `docs/council`, and its entries are in `LEARNING.md`. The pages under `workflows/` are the source that other projects copy; the copies under `docs/` change only through the learning workflow.
