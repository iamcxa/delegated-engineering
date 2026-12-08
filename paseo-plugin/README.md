# Watcher panel (Paseo plugin)

A Paseo panel, `watcher-activity` (看守活動), that lists what the watcher recorded: watches, waits, stops and the notices it queued. It reads the watcher's fixed state folder, `~/.local/state/delegated-engineering/watcher`, read-only, and never writes or locks there.

- **Install:** `paseo plugin install <this folder>` from a clean checkout after `npm ci`. Check `paseo plugin logs watcher-activity` for `Plugin ready`. Replacing an installed copy is `paseo plugin remove watcher-activity` and then the install again.
- **Test:** `npm ci && npm test && npm run typecheck`. Node 24.
- **Preview:** `npm run preview` starts a separate Paseo daemon on synthetic fixtures (`preview/launch.zsh`). Stop it by the PID it prints. A preview never reads a real watcher folder.
