The release pull request is merged by the scheduled release job `.github/workflows/release-merge.yml` (PROTOCOL 11). Do not merge it by hand; to release before its next scheduled run, run that workflow manually.

The edge publisher `.github/workflows/next.yml` advances `next` only after the unit tests and offline behaviour check pass on that main commit. See `docs/adr/0007-two-release-channels.md`.
