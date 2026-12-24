# 0023. The workflow editor reaches other hosts as a versioned npm package

Date: 2026-12-24

## Status

Accepted

## Context

ADR 0018 keeps the editor and document writer in one shared core. Review's local preview used a copy pinned to a commit. Each update required copying the files again.

## Decision

**Words:** 「要想辦法把它封裝成一個 SDK，可以安裝」, 「否則我如果更新了，那其他人不就要再複製一次嗎？」, 「可以一起設計一個上 NPM 的最好的做法，然後跟那個 session credential 那邊一起做」 — the Captain, 2026-12-24

**Options considered:**
- Release the shared editor and writer as an npm package and install it in Review's local preview.
- Keep distributing copies of the shared core pinned to a commit.

**Recommended:** Release the shared editor and writer as an npm package and install it in Review's local preview.

**Protects:**
- `.github/workflows/release-please.yml` — the editor release checks and publishes the package from the released commit.

Release Please tracks the npm version separately. An editor feature or fix also releases the plugin because the plugin runs the shared core. The first approved npm version is published by hand from the reviewed commit. Later npm releases use GitHub's identity for trusted publishing. Review's local preview takes its editor, writer and types from that package, with storage and permission checks in Review.

## Consequences

Hosts can install an archive locally and upgrade by choosing a newer version. The first public publish and the package's public name require separate approval. Automated editor releases have their own tags. The plugin's existing release tags continue to drive the stable branch.
