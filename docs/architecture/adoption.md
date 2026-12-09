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
---

# Adoption

A project adopts the method by installing one plugin and copying five workflow pages into its own repository. The plugin supplies the skills, `bin/de`, the scripts and the hooks; the copied pages supply the project's own workflow state and rules. This chapter says what is where and what changes together.

## The plugin

The plugin is this repository. Its name is `delegated-engineering`; its marketplace is named `de-next`.

| Path | Holds |
| --- | --- |
| `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json` | plugin manifests: name, version, and the `skills` folders to load |
| `.claude-plugin/marketplace.json` | the marketplace entry, with a version |
| `workflows/<name>/` | per workflow: `workflow/README.md` (the page to copy) and `skills/` |
| `PROTOCOL.md`, `MODELS.md`, `OUTCOMES.md` | the agreement, the model table, the outcomes the work serves; read from the plugin root |
| `bin/`, `scripts/`, `hooks/` | see [de-command-and-scripts.md](de-command-and-scripts.md) |
| `extensions/<name>/` | optional joins to a workflow (below) |
| `watcher/`, `paseo-plugin/` | the watcher skill and the Paseo panel plugin `watcher-activity` |
| `product-map/` | Blueprint, a separate Node package with its own `install.sh` and changelog |
| `install.sh` | one-line install of the plugin, Blueprint and, when `paseo` is on PATH, the panel |

The Claude manifest lists the folders `workflows/*/skills/`, `watcher/skills/`, `extensions/adr/skills/` and `skills/`; the Codex manifest lists the same except `skills/`.

## What a project copies

- `workflows/<w>/workflow/README.md` to `docs/<w>/README.md` for `plan`, `dev`, `review`, `learn` and `council`.
- `workflows/learn/LEARNING.template.md` to `LEARNING.md` at the project root.
- A `.gitignore` beside each page with the line `.spacedock-state/`.

All eleven files are committed on the project's trunk before the first plan, because a dispatched worker's worktree holds only what is committed. The copies belong to the project and it may change them. A lesson that would change a skill or `PROTOCOL.md` goes back to this repository, never into the installed plugin copy. A copy may list `extensions:` in its frontmatter; the source pages list none.

This repository adopts itself: `docs/plan`, `docs/dev`, `docs/review`, `docs/learn`, `docs/council` and `LEARNING.md` are its own copies. `docs/adr/` holds its decision records ([0001](../adr/0001-small-change-by-what-it-affects.md), [0002](../adr/0002-a-workflow-ships-an-engage-skill-and-its-stage-skills.md)).

## Code and records

A page that says `state: .spacedock-state` keeps its cards outside the code repository: on the branch `spacedock-state/<workflow>` of a separate records repository, cloned at `docs/<workflow>/.spacedock-state`. A pull request to the code repository then carries code and method, not cards. A page that says `state: $inline` keeps cards beside the page. `scripts/state_root.py <workflow-dir>` prints which one a workflow uses. Task records (cards, stage reports, review content, walk evidence) stay in the records repository; a pull request body carries what changed and the tests run.

This repository is public. `scripts/private-markers.sh` rejects a home-folder path or a full agent id, in CI (`.github/workflows/private-markers.yml`) and in `.githooks/pre-push`.

## Extensions

An extension is a folder with an `EXTENSION.md` that says what it joins and how. A project turns one on by listing it under `extensions:` in the frontmatter of the workflow pages it wants. For `adr` and `roborev` the first officer must also read the page and add each join to the dispatch.

| Extension | Joins | Needs |
| --- | --- | --- |
| `adr` | dev `scope`, `build`, `verify`: reads ADRs in force, writes one for a hard-to-undo ruling, lints it | none beyond the plugin |
| `roborev` | dev `build` and small changes: a per-commit review | `roborev` on PATH and its daemon |
| `progress` | plan, dev, learn: mirrors cards to the Paseo Progress panel after each Bash call | `paseo-progress`, Claude Code hooks |
| `product-map` | plan filing: draws plans and tasks on a Blueprint map | Node 22.13 or later, `npm ci` in `product-map/` |
| `design-canvas` | plan `cut`: draws wireframes on the Paseo Design canvas; no project lists it | the Paseo `design_create` tool |

## Versions and release

One version, `0.3.0` at this writing, is held in four places: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, the plugin entry of `.claude-plugin/marketplace.json`, and `.release-please-manifest.json`. release-please updates all four from conventional commit titles on `main`; `CHANGELOG.md` is its output. A squash-merge title that release-please cannot parse drops the change from the changelog, which is why `bin/de check title` runs in `.github/workflows/pr-title.yml`.

CI runs three checks on a pull request: the unit tests under `scripts/` (`ci.yml`), the title check, and the private-marker scan. `bin/de check version` compares the running plugin with the installed one. A release, and any change to `PROTOCOL.md`, `hooks/`, `scripts/learn.py` or `workflows/learn/`, needs the Captain's first-hand word before merge (PROTOCOL 11; `.github/CODEOWNERS`).

## Checks

Run from the repository root.

1. `for w in plan dev review learn council; do test -f docs/$w/README.md && test -f workflows/$w/workflow/README.md && echo $w; done | wc -l` prints `5`.
2. `grep -h '"version"' .claude-plugin/plugin.json .codex-plugin/plugin.json | sort -u | wc -l` prints `1`, and `cat .release-please-manifest.json` prints a `"."` entry with the same version.
3. `ls extensions/*/EXTENSION.md | wc -l` prints `5`.
4. `grep -l '^state: .spacedock-state' workflows/*/workflow/README.md | wc -l` prints `5`.
5. `python3 -B -c "import json;print(json.load(open('.claude-plugin/plugin.json'))['name'], json.load(open('.claude-plugin/marketplace.json'))['name'])"` prints `delegated-engineering de-next`.
6. `ls workflows/learn/LEARNING.template.md LEARNING.md` prints both paths.
