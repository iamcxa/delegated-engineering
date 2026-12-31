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
  - workflow-core/package.json
  - workflow-core/package-lock.json
  - .github/scripts/verify-workflow-editor-release.sh
  - .github/workflows/*.yml
  - .github/CODEOWNERS
  - workflows/learn/LEARNING.template.md
  - OUTCOMES.md
  - .delegated-engineering.yaml
---

# Adoption

[Reference index](README.md) · [Architecture](../architecture.md)

A project adopts the method by installing one plugin and copying five workflow pages into its own repository. The plugin supplies the skills, `bin/de`, the scripts and the hooks; the pages supply the workflow rules, generated from the plugin and the project's settings file. This page says what is where and what changes together.

## The plugin

The plugin is this repository. Its name is `delegated-engineering`. The installer defaults to `de-next` from the `stable` branch. Set `DE_CHANNEL=edge` to install `de-edge` from `next`.

For Claude Code only, an edge install also adds one user-level timer that updates `de-edge` every hour: `claude plugin marketplace update de-edge`, then `claude plugin update delegated-engineering@de-edge --scope user`. Each run's output is appended to one log file, printed by the installer: `~/Library/Logs/delegated-engineering-edge-update.log` on macOS (a launchd agent, label `com.iamcxa.delegated-engineering.edge-update`, plist in `~/Library/LaunchAgents`), `~/.local/state/delegated-engineering/edge-update.log` on Linux (one crontab line tagged `de-edge-update-timer`). The timer carries the `PATH`, the `claude` path and, when set, the `CLAUDE_CONFIG_DIR` the installer saw. There is one timer for each user of a computer, so it updates the profile of the last edge install. Rerunning the edge install replaces it. The stable install removes it. To remove it by hand, run the command the edge install prints, which is one of:

    launchctl bootout gui/<uid>/com.iamcxa.delegated-engineering.edge-update 2>/dev/null; rm -f ~/Library/LaunchAgents/com.iamcxa.delegated-engineering.edge-update.plist

    crontab -l | grep -v -F de-edge-update-timer | crontab -

| Path | Holds |
| --- | --- |
| `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json` | plugin manifests: name, version, and the `skills` folders to load |
| `.claude-plugin/marketplace.json` | the marketplace entry, with a version |
| `workflows/<name>/` | per workflow: `workflow/README.md` (the page to copy) and `skills/` |
| `PROTOCOL.md`, `MODELS.md`, `OUTCOMES.md` | the agreement, the model table, the outcomes the work serves (read by `scripts/council.py brief`); read from the plugin root |
| `bin/`, `scripts/`, `hooks/` | see [de-command.md](de-command.md) and [scripts-and-hooks.md](scripts-and-hooks.md) |
| `extensions/<name>/` | optional joins to a workflow (below) |
| `watcher/` | the watcher skill, and a separate installer and runtime (`watcher/install.py`, `watcher/launch.py`, the `watcher/watcher` program); not described here |
| `workflow-core/` | shared workflow reader, document writer, viewer and editor. It also supplies the [npm package](../../workflow-core/README.md). Editing workflow pages with `de flow` requires Node.js 20.19.6 or later. |
| `watch-plugin/` | the Watch side pane for Paseo, plugin id `watch` |
| `paseo-plugin/` | Workflow editor only, plugin id `watcher-activity` |
| `blueprint-plugin/` | the Paseo plugin `blueprint`: each agent's Blueprint card in a side pane, a center tab and a composer pill; not described here |
| `product-map/` | Blueprint, a separate Node package with its own `install.sh` and changelog; the plugin loads one of its skills, `skills/blueprint/`, which says when to use the command |
| `install.sh` | one-line install of the plugin for Claude Code and Codex, Blueprint and, when `paseo` is on PATH, Watch |

The Claude manifest lists the folders `workflows/*/skills/`, `watcher/skills/`, `extensions/adr/skills/`, `extensions/anchor/skills/`, `product-map/skills/blueprint/` and `skills/`; the Codex manifest lists the same except `skills/`.

## What a project copies

- `workflows/<w>/workflow/README.md` to `docs/<w>/README.md` for `plan`, `dev`, `review`, `learn` and `council`.
- `workflows/learn/LEARNING.template.md` to `LEARNING.md` at the project root.
- A `.gitignore` beside each page with the line `.spacedock-state/`.

All eleven files are committed on the project's trunk before the first plan, because a dispatched worker's worktree holds only what is committed. A lesson that would change a skill, a workflow page or `PROTOCOL.md` goes back to this repository, never into the installed plugin copy or an adopted page.

## Pages are generated

Do not edit `docs/<w>/README.md`: an upgrade rewrites all five whole from the installed plugin's pages. A project setting goes in `.delegated-engineering.yaml` at the project root, committed with the pages:

| Key | Holds | Edit it |
| --- | --- | --- |
| `state` | where cards are kept, one value for all five workflows (`.spacedock-state` or `$inline`) | yes |
| `extensions` | per workflow, the list such as `dev: [progress]` | yes |
| `version` | the plugin version that last wrote the pages | no |
| `pages` | the digest of each page as written, by which a hand edit is noticed | no |

To upgrade, update the plugin and rewrite the pages in one line:

    curl -fsSL https://raw.githubusercontent.com/iamcxa/delegated-engineering/main/install.sh | DE_PROJECT=<path of the project> bash

With Codex and no Claude Code on PATH, the pages are written from the Codex install. Then commit the settings file and the pages. After editing a setting, `<plugin installPath>/bin/de pages write <path>` rewrites the pages without an upgrade (`claude plugin list --json` shows the `installPath`). The first run on a project without the settings file writes it from the `state:` and `extensions:` lines of the existing pages; each page also gains a `generated-from:` line.

An upgrade always overwrites the five pages. A page that was edited by hand, or written by a release this project never recorded, is first copied to `.delegated-engineering-backup/<UTC time>/<w>.README.md`, and `de pages write` prints the page, its backup path and its first differing line; the backup folder ignores itself (it holds a `.gitignore` of `*`), so git never lists it. The rewritten pages and `.delegated-engineering.yaml` are not committed: commit them on their own, before other work, as the command's last line says. Move what you need out of the backup into `.delegated-engineering.yaml` or back into the source repository. Only `state` and `extensions` survive in the settings: a changed `trunk:`, `adr-path:` or `migrations-path:` line is replaced by the plugin's, and it is in the backup. `--force` is accepted and does nothing ([de-command.md](de-command.md)).

The workflow editor and the old side pane share the plugin ID `watcher-activity`. Before installing or updating Watch, the installer checks the folder reported by `paseo plugin ls --json`. If the folder is readable and has no `client/panel.tsx`, the installer leaves the editor in place, whatever its source.

If the file exists or the folder cannot be read, the installer takes the same precautions as for the old side pane. Do not run both panes together. For a Git install from this repository, the installer requires a recorded commit before removing the old plugin. For another source, it stops and shows `paseo plugin remove watcher-activity`. Check the folder before removing anything.

If Watch was installed from a local folder, the installer checks that folder before removing either plugin. If the folder is missing, it stops. Restore the folder or run `paseo plugin remove watch` to drop the local installation, then rerun the installer.

If a fresh `paseo plugin install` of Watch fails, the installer prints and runs the applicable restore commands. It reinstalls any old pane it removed at the recorded commit and disables it again if it was disabled. If it removed a local copy of Watch, it reinstalls Watch from the original folder too. If a restore fails, retry the printed command. A failed `paseo plugin update watch` does not trigger restoration.

Use `DE_REF=<tag or branch> bash install.sh` to pin the plugin and Watch to a revision. The plugin ref must provide the selected channel's marketplace name. The installer re-registers a Claude Code marketplace whose source differs, including an older `de-next` registration on the default branch. For Codex it reads the registration before writing: from another source, a local folder included, or another ref, it changes nothing there and prints the line that removes the marketplace and the line that runs the installer again, both for the same `CODEX_HOME`, and settings recorded for that marketplace go with the removal. Claude's marketplace removal also drops saved options and project-scope installs for that marketplace. A commit SHA is unsupported as a Claude marketplace ref. Before it changes anything, the installer reads the marketplace file at the ref and stops when that file cannot be read or names the other channel. When replacing the Claude registration would remove a project or local install of any of its plugins, or a user install of another one, it leaves Claude Code as it is and prints what to run.

install.sh stops with the `claude plugin uninstall` command when the project also has a project-scope install of the plugin, which would take precedence over the updated one.

The installer no longer creates the old nightly learning timer. An upgrade leaves any existing Paseo schedule in place. To retire a legacy timer, find its `de-nightly-pass-<project>` schedule in Paseo and pause that schedule. The named-day debrief is still available in the learning skill.

This repository adopts itself: `docs/plan`, `docs/dev`, `docs/review`, `docs/learn`, `docs/council` and `LEARNING.md` are its own. The root `README.md` says they change only through the learning workflow; each page is generated from its source page and `.delegated-engineering.yaml` (check 1), so a change to a source page is followed by `bin/de pages write .`. `docs/adr/` holds its decision records ([0001](../adr/0001-small-change-by-what-it-affects.md), [0002](../adr/0002-a-workflow-ships-an-engage-skill-and-its-stage-skills.md)).

## Code and records

A page that says `state: .spacedock-state` keeps its cards outside the code repository: on the branch `spacedock-state/<workflow>` of a separate records repository, cloned at `docs/<workflow>/.spacedock-state`. A pull request to the code repository then carries code and method, not cards. A page that says `state: $inline` keeps cards beside the page. `scripts/state_root.py <workflow-dir>` prints which one a workflow uses. Task records (cards, stage reports, review content, walk evidence) stay in the records repository; a pull request body and every commit message carry what changed and the tests run, and nothing taken from a private record.

On every fresh clone, once per workflow, the state checkout is made with `git clone -b spacedock-state/<workflow> <records repository URL> docs/<workflow>/.spacedock-state` (root `README.md`, "Use in a project", also gives how to seed a project that has no records branch yet). Never `spacedock state init` for it: it fetches only from the code repository's `origin`. The scripts that read cards stop and name the clone command when the checkout is missing.

This repository is public. A home-folder path or a full agent id is refused in two places that each hold their own copy of the pattern: `scripts/private-markers.sh` (run by `.githooks/pre-push`, enabled per clone with `git config core.hooksPath "$(pwd)/.githooks"`) and `.github/workflows/private-markers.yml`. A change to the pattern goes in both.

## Extensions

An extension is a folder with an `EXTENSION.md` that says what it joins and how. A project turns one on by listing it under the workflow in `.delegated-engineering.yaml` (for example `dev: [roborev]`); the rewritten page then carries it in its `extensions:` line. For `roborev` the first officer must also read the page and add its joins to the dispatch, or nothing runs. `adr` needs no listing: its joins are in the core `plan` and `dev` pages.

| Extension | Joins | Needs |
| --- | --- | --- |
| `adr` | no join of its own: the reading, writing and lint joins are in the core `plan` and `dev` pages and need no `extensions:` listing; the folder holds the `read-adr` skill, the ADR template and `extensions/adr/scripts/adr_lint.py` | none beyond the plugin |
| `roborev` | dev `build` and small changes: a per-commit review | `roborev` on PATH and its daemon |
| `anchor` | the dev `learn` stage and plan filing: the first officer writes `<slug>/learning.md` beside the card with `delegated-engineering:anchor`, no learn worker is dispatched, and the close checks of `scripts/learn.py` read that file; `de close <slug>` applies an anchored development task’s practice, proposes repeated pain and syncs its linked map before archiving; this repository lists it for `dev` and `plan` | none beyond the plugin; the checks run from Claude Code hooks |
| `progress` | plan, dev, learn: mirrors cards to the Paseo Progress panel after each Bash call | `paseo-progress`, Claude Code hooks |
| `product-map` | plan filing: draws plans and tasks on a Blueprint map | Node 22.13 or later, `npm ci` in `product-map/` |
| `design-canvas` | plan `cut`: draws the story page, then mock-ups with two or three options and identity toggles, on the Paseo Design canvas; the calling card holds `First look:` before a mock-up is drawn; no project lists it | the Paseo `design_create` tool |

## Versions and release

The plugin version is held in four places: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, the plugin entry of `.claude-plugin/marketplace.json`, and the `.` entry in `.release-please-manifest.json`. Release Please updates all four from conventional commit titles on `main`; `CHANGELOG.md` is its output. A squash-merge title that release-please cannot parse drops the change from the changelog, which is why `bin/de check title` runs in `.github/workflows/pr-title.yml`.

CI runs the unit tests under `scripts/` in four parallel shards (`ci.yml`, each shard with Node.js 20.19.6 for workflow writes and after `python3 -m pip install pyyaml`), the `code` job, the title check, and the private-marker scan on a pull request, plus the test-assertion check when test files change. On every pull request into main, forks included, `.github/workflows/behaviour.yml` installs the PR checkout into an empty project with no secrets, runs `bin/de flow check` on the five workflows, and then runs its `Link a card and sync twice on a fresh project` step: `de setup blueprint` on that project, one linked task card, and `de check blueprint`, `de progress` and two `de blueprint sync` runs. The old names `de check map`, `de map sync` and `de setup map` run the same code for one release and print one line to stderr naming the new command. A separate model check runs for non-draft same-repository PRs using federated identity and four identifiers stored as `behaviour-model` environment secrets; fork PRs fail with a message to bring the branch into this repository. On a push to main, `.github/workflows/next.yml` runs the complete `scripts/` suite and the offline check on the pushed commit, then advances `next` after both pass. CI also runs path-filtered jobs for ADR, watcher, map, Blueprint and the Paseo plugins. A change to `.github/workflows/ci.yml` or `scripts/run_unit_shard.py` selects all five. The `plugin` job also runs on changes under `paseo-plugin/`, `watch-plugin/` or `workflow-core/`, or to `watcher/watcher`, `bin/de`, `bin/de_flow.py`, `bin/de_watch.py`, `bin/timeline.py`, `bin/de_fleet*.py`, `bin/de_walk.py` or `scripts/practice.py`. It installs PyYAML and runs `npm run check` in both `paseo-plugin/` and `watch-plugin/` (format, lint, import rules, complexity, duplication, types, then the tests), workflow-core tests and packaging check. A separate `panes` job runs the `blueprint-plugin/` tests and typecheck when `blueprint-plugin/`, `product-map/cli/`, `product-map/lib/` or `.github/workflows/ci.yml` changes. The stamp commit gives Claude a new `de-edge` version. The release-please workflow advances `stable` to the tag when a plugin release is created.

`.github/workflows/release-install.yml` runs when a plugin release is published, by hand with a tag, and on a pull request that changes it, `install.sh`, `bin/de_pages.py` or `bin/de_versions.py`: on a clean runner it installs the previous release, adopts a sample project, upgrades with the target's `install.sh`, and checks one plugin entry at the target's version, each page equal to what the target generates, and `spacedock state new` and `status` for all five workflows. On a release or a by-hand run a failure opens one issue naming the tag and the failed step. `bin/de check version` compares the running plugin with the installed one. A release, and any change to `PROTOCOL.md`, `hooks/`, `scripts/learn.py` or `workflows/learn/`, needs the Captain's first-hand word before merge (PROTOCOL 11; `.github/CODEOWNERS`). A version release does not when the project's root `AGENTS.md` names a scheduled release job, as this repository's names `.github/workflows/release-merge.yml`: once a day, or on a manual run, it merges the release pull request if every check on it passed. When the release pull request is behind `main`, the job first updates its branch with the App token, waits until the new head shows each check on the list in the workflow (`title`, `Learning measure tests`, `No home paths or full agent ids`, `changes`, `GitGuardian Security Checks`, `offline`, `model`; a new check that every release pull request runs must be added to that list by hand) and each non-skipped check the old head had, and every check on it passes, then merges the new head; a failed or missing check on the new head merges nothing.

The editor's npm package has its own Release Please manifest entry at `workflow-core` and tags of the form `workflow-editor-vX.Y.Z`. An editor feature or fix also releases the plugin, which runs the shared core. A plugin change outside `workflow-core/` releases the plugin alone. Generated release commits use a hidden `chore` section and do not propose another release by themselves. The combined release pull request keeps the same branch and merge checks. The editor version is written to its package and lock manifests and its changelog lives under `workflow-core/`.

For the first npm release:

1. After the Captain approves the public name and first publish, publish version 0.1.0 by hand from the reviewed commit before merging the package setup.
2. When 0.1.0 is on npm, register the trusted publisher for this repository and `release-please.yml` with direct `npm publish` enabled.
3. Merge the package setup and complete the first automated publish within two days of registering the trusted publisher. The editor's manifest entry starts at the already published 0.1.0. Release Please uses this version even without an editor tag. Until it has an editor release to use as a history boundary, it reads from the existing bootstrap commit. The setup adds an editor feature and proposes 0.2.0. The release mechanism creates `workflow-editor-v0.2.0` when it releases that version.

When Release Please creates an editor release, `check-editor` in `release-please.yml` tests the tagged checkout. `publish-editor` uses GitHub OIDC to publish it to npm after the checks pass. Both jobs require the tag, checkout SHA, release SHA and package version to agree. If publishing fails, rerun the publish job from the original run so it retains the release outputs. If the check job failed, rerun it with its dependent publish job.

## Checks

Run from the repository root. Each command runs a program or tests and passes on exit status 0.

1. `python3 -B -m unittest scripts.test_adopted_pages` prints `Ran 1 test`, `OK`: each `docs/<w>/README.md` equals what `.delegated-engineering.yaml` and `workflows/<w>/workflow/README.md` generate, at the version the file records.
2. `python3 -B -m unittest scripts.test_de -k test_project_install_takes_precedence_over_user_install -k test_missing_registry_is_no_install_record -k test_malformed_registry_cannot_be_read -k test_codex_list_failures_exit_two` prints `Ran 4 tests`, `OK`: `bin/de check version` and its exit codes.
3. `python3 -B -m unittest scripts.test_install` exits 0: the installer.
4. `bin/de check title 'feat: x'; echo $?` prints `ok`, then `0`: the title rule that `.github/workflows/pr-title.yml` runs.
5. `bash scripts/private-markers.sh` exits 0 on a clean tree: the scan that `.githooks/pre-push` runs. It proves only the clean case.

What no check covers: that every source page sets `state: .spacedock-state`; which `extensions:` the settings file lists; that the two plugin manifests differ only by `./skills/`; that the version is equal in the four places; the clone command in the root `README.md`; that `private-markers.sh` refuses (exit 1) a tree with a home path or full agent id.
