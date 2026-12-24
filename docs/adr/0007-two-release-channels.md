# 0007. Two release channels: stable and edge

Date: 2026-12-13

## Status

Accepted

## Context

Claude Code uses the plugin's version to detect an update. Adopters need a stable default that follows the daily release. Maintainers need to pick up changes from main once CI has tested them.

## Decision

**Words:** 「測試過了就發 next 或是 beta，然後每天一個正式版這樣子。beta 或是 next，中間這個可以有非常多個版本。」 — the Captain, 2026-12-13

**Options considered:**
- Serve the daily release as stable and green main builds as edge.
- Serve the daily release as the single channel.

**Recommended:** Serve the daily release as stable and green main builds as edge.

**Protects:**
- `.github/workflows/next.yml` — green main builds publish the stamped edge version.
- `.github/workflows/release-please.yml` — stable advances to the tag of a created plugin release.

`de-edge` follows `next`. Unit tests and the offline behaviour check run on the same main commit before publication. The publisher takes its tree from that commit, stamps the two Claude manifests and uses the previous stamp as an additional parent so each publish fast-forwards. It skips a commit when the published main commit already contains it.

`de-next` follows `stable`. The daily release process advances this branch to the published plugin tag. Installers choose stable by default and choose edge with `DE_CHANNEL=edge`. Edge versions sort after the preceding stable release and before the corresponding plain version.

## Consequences

Claude Code can detect each edge update. Stable installs stay on the release tag until a later release moves the branch. The watcher uses one user-scope channel at a time. When switching channels, the installer updates the selected channel and then uninstalls the previous user-scope copy.
