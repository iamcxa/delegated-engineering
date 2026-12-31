# 0037. Watch is a separate Paseo plugin

Date: 2026-12-30

## Status

Accepted. Supersedes the name and retained plugin ID in [ADR 0029](0029-the-de-panel-is-called-bridge-and-numbers-his-talks.md). Its talk numbering decision still applies.

## Context

People who use the side pane need to be able to install and update it independently of Fleet and the workflow editor.

## Decision

The side pane is **Watch** in every language. The Paseo plugin in `watch-plugin/` has ID `watch`. Its panel, header button, waiting pill and server watch for stopped agents belong together. After retirement of the Fleet explorer panel, only the workflow editor remains in `paseo-plugin/` under `watcher-activity`.

## Consequences

Watch and the workflow editor can run together. The installer leaves `watcher-activity` alone when its folder is readable and lacks `client/panel.tsx`, regardless of source.

If the file is present or the folder cannot be read, the installer guards against running both panes together. It removes this repository’s Git copy before installing or updating Watch only if a commit is recorded. For another source it stops and shows `paseo plugin remove watcher-activity`.

When replacing Watch installed from a local folder, the installer stops before removing either plugin if that folder is missing.

If a fresh `paseo plugin install` of Watch fails, the installer prints and runs the restore commands. For an old pane it removed, it restores the recorded commit and disables the pane again if it was disabled. For a local copy of Watch it removed, it reinstalls Watch from the original folder. If `paseo plugin update watch` fails, the installer stops without restoring the old pane.

All records keep their names and formats under `~/.local/state/delegated-engineering/pane/`. Watch reads existing answers, drafts, talks, linked replies and talk numbers in place. No migration or renumbering is needed.
