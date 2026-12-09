---
claims:
  - README.md
  - install.sh
  - .claude-plugin/plugin.json
  - .claude-plugin/marketplace.json
  - .codex-plugin/plugin.json
  - docs/*/README.md
  - extensions/*/EXTENSION.md
  - release-please-config.json
  - .release-please-manifest.json
  - CHANGELOG.md
  - .github/workflows/*.yml
  - .github/CODEOWNERS
  - LEARNING.md
  - OUTCOMES.md
---

# Adoption

[Reference index](README.md) · [Architecture](../architecture.md)

A project adopts the method by installing one plugin and copying five workflow pages into its own repository. The plugin supplies the skills, `bin/de`, the scripts and the hooks; the copied pages supply the project's own workflow state and rules. This page says what is where and what changes together.

## The plugin

The plugin is this repository. Its name is `delegated-engineering`; its marketplace is named `de-next`.

| Path | Holds |
| --- | --- |
| `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json` | plugin manifests: name, version, and the `skills` folders to load |
| `.claude-plugin/marketplace.json` | the marketplace entry, with a version |
| `workflows/<name>/` | per workflow: `workflow/README.md` (the page to copy) and `skills/` |
| `PROTOCOL.md`, `MODELS.md`, `OUTCOMES.md` | the agreement, the model table, the outcomes the work serves (read by `scripts/council.py brief`); read from the plugin root |
| `bin/`, `scripts/`, `hooks/` | see [de-command.md](de-command.md) and [scripts-and-hooks.md](scripts-and-hooks.md) |
| `extensions/<name>/` | optional joins to a workflow (below) |
| `watcher/` | the watcher skill, and a separate installer and runtime (`watcher/install.py`, `watcher/launch.py`, the `watcher/watcher` program); not described here |
| `paseo-plugin/` | the Paseo panel plugin `watcher-activity`; not described here |
| `product-map/` | Blueprint, a separate Node package with its own `install.sh` and changelog |
| `install.sh` | one-line install of the plugin, Blueprint and, when `paseo` is on PATH, the panel |

The Claude manifest lists the folders `workflows/*/skills/`, `watcher/skills/`, `extensions/adr/skills/` and `skills/`; the Codex manifest lists the same except `skills/`.

## What a project copies

- `workflows/<w>/workflow/README.md` to `docs/<w>/README.md` for `plan`, `dev`, `review`, `learn` and `council`.
- `workflows/learn/LEARNING.template.md` to `LEARNING.md` at the project root.
- A `.gitignore` beside each page with the line `.spacedock-state/`.

All eleven files are committed on the project's trunk before the first plan, because a dispatched worker's worktree holds only what is committed. The copies belong to the project and it may change them. A lesson that would change a skill or `PROTOCOL.md` goes back to this repository, never into the installed plugin copy. A copy may list `extensions:` in its frontmatter; the source pages list none.

This repository adopts itself: `docs/plan`, `docs/dev`, `docs/review`, `docs/learn`, `docs/council` and `LEARNING.md` are its own copies. The root `README.md` says they change only through the learning workflow; each copy equals its source page except for its `extensions:` line (check 1). `docs/adr/` holds its decision records ([0001](../adr/0001-small-change-by-what-it-affects.md), [0002](../adr/0002-a-workflow-ships-an-engage-skill-and-its-stage-skills.md)).

## Code and records

A page that says `state: .spacedock-state` keeps its cards outside the code repository: on the branch `spacedock-state/<workflow>` of a separate records repository, cloned at `docs/<workflow>/.spacedock-state`. A pull request to the code repository then carries code and method, not cards. A page that says `state: $inline` keeps cards beside the page. `scripts/state_root.py <workflow-dir>` prints which one a workflow uses. Task records (cards, stage reports, review content, walk evidence) stay in the records repository; a pull request body and every commit message carry what changed and the tests run, and nothing taken from a private record.

On every fresh clone, once per workflow, the state checkout is made with `git clone -b spacedock-state/<workflow> <records repository URL> docs/<workflow>/.spacedock-state` (root `README.md`, "Use in a project", also gives how to seed a project that has no records branch yet). Never `spacedock state init` for it: it fetches only from the code repository's `origin`. The scripts that read cards stop and name the clone command when the checkout is missing.

This repository is public. A home-folder path or a full agent id is refused in two places that each hold their own copy of the pattern: `scripts/private-markers.sh` (run by `.githooks/pre-push`, enabled per clone with `git config core.hooksPath "$(pwd)/.githooks"`) and `.github/workflows/private-markers.yml`. A change to the pattern goes in both.

## Extensions

An extension is a folder with an `EXTENSION.md` that says what it joins and how. A project turns one on by listing it under `extensions:` in the frontmatter of the workflow pages it wants. For `roborev` the first officer must also read the page and add its joins to the dispatch, or nothing runs. `adr` needs no listing: its joins are in the core `plan` and `dev` pages.

| Extension | Joins | Needs |
| --- | --- | --- |
| `adr` | no join of its own: the reading, writing and lint joins are in the core `plan` and `dev` pages and need no `extensions:` listing; the folder holds the `read-adr` skill, the ADR template and `extensions/adr/scripts/adr_lint.py` | none beyond the plugin |
| `roborev` | dev `build` and small changes: a per-commit review | `roborev` on PATH and its daemon |
| `progress` | plan, dev, learn: mirrors cards to the Paseo Progress panel after each Bash call | `paseo-progress`, Claude Code hooks |
| `product-map` | plan filing: draws plans and tasks on a Blueprint map | Node 22.13 or later, `npm ci` in `product-map/` |
| `design-canvas` | plan `cut`: draws wireframes on the Paseo Design canvas; no project lists it | the Paseo `design_create` tool |

## Versions and release

One version, `0.4.0` at this writing, is held in four places: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, the plugin entry of `.claude-plugin/marketplace.json`, and `.release-please-manifest.json`. release-please updates all four from conventional commit titles on `main`; `CHANGELOG.md` is its output. A squash-merge title that release-please cannot parse drops the change from the changelog, which is why `bin/de check title` runs in `.github/workflows/pr-title.yml`.

CI runs the unit tests under `scripts/` (`ci.yml`), the title check, and the private-marker scan on a pull request, plus the test-assertion check when test files change. `bin/de check version` compares the running plugin with the installed one. A release, and any change to `PROTOCOL.md`, `hooks/`, `scripts/learn.py` or `workflows/learn/`, needs the Captain's first-hand word before merge (PROTOCOL 11; `.github/CODEOWNERS`). A version release does not when the project's root `AGENTS.md` names a scheduled release job, as this repository's names `.github/workflows/release-merge.yml`: once a day, or on a manual run, it merges the release pull request if every check on it passed.

## Checks

Run from the repository root. Each command runs a program or tests and passes on exit status 0.

1. `python3 -B -m unittest scripts.test_adopted_pages` prints `Ran 1 test`, `OK`: each `docs/<w>/README.md` equals `workflows/<w>/workflow/README.md` apart from its `extensions:` line.
2. `python3 -B -m unittest scripts.test_de -k test_project_install_takes_precedence_over_user_install -k test_missing_registry_is_no_install_record -k test_malformed_registry_cannot_be_read -k test_codex_list_failures_exit_two` prints `Ran 4 tests`, `OK`: `bin/de check version` and its exit codes.
3. `python3 -B -m unittest scripts.test_install` exits 0: the installer.
4. `bin/de check title 'feat: x'; echo $?` prints `ok`, then `0`: the title rule that `.github/workflows/pr-title.yml` runs.
5. `bash scripts/private-markers.sh` exits 0 on a clean tree: the scan that `.githooks/pre-push` runs. It proves only the clean case.

What no check covers: that every source page sets `state: .spacedock-state`; which `extensions:` a copy lists; that the two plugin manifests differ only by `./skills/`; that the version is equal in the four places; the names `delegated-engineering` and `de-next`; and the clone command in the root `README.md`; that `private-markers.sh` refuses (exit 1) a tree with a home path or full agent id.
