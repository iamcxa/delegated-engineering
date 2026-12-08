# Watcher panel (Paseo plugin)

The Paseo plugin `watcher-activity` adds two panels to a workspace:

- **值班 (Watcher):** what the watcher recorded: watches, waits, stops and the notices it queued. It reads the watcher's fixed state folder, `~/.local/state/delegated-engineering/watcher`, read-only, and never writes or locks there.
- **議會 (Council):** every finished council of the workspace's project, newest first. Each row shows when it was decided, which task raised it, the question, the decision, and where the decision was written back. It reads the council cards read-only from `docs/council/.spacedock-state/` (or `docs/council/`) under the project's root. A field a card does not record is shown as not recorded.

- **Install:** `paseo plugin install git:iamcxa/delegated-engineering:paseo-plugin` (`--ref <tag or commit>` selects the revision of the first install; a later `paseo plugin update` follows the default branch), or `paseo plugin install <this folder>` from a clean checkout after `npm ci`. Paseo builds a GitHub install without the development packages, so server code imports Paseo types only from `@getpaseo/plugin/server`. Check `paseo plugin logs watcher-activity` for `Plugin ready`. Replacing an installed copy is `paseo plugin remove watcher-activity` and then the install again.
- **Test:** `npm ci && npm test && npm run typecheck`. Node 24.
- **Preview:** `npm run preview` starts a separate Paseo daemon on synthetic fixtures (`preview/launch.zsh`). Stop it by the PID it prints. A preview never reads a real watcher folder.
