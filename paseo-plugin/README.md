# Watcher panel (Paseo plugin)

The Paseo plugin `watcher-activity` adds the **值班 (Watcher)** workspace panel: what the watcher recorded: watches, waits, stops and the notices it queued. It reads the watcher's fixed state folder, `~/.local/state/delegated-engineering/watcher`, read-only, and never writes or locks there.

The **議會 (Council)** tab reads committed cards and their history, including active cards, for this project or all projects on the panel host. Activity combines watcher records with card events for the selected day (today when no date is selected). Enter a date to open a day that has no watcher records.

Card reading needs `python3`, `git`, `spacedock` and Ruby with Psych on the plugin host. Run `python3 scripts/timeline.py <project-root> --day YYYY-MM-DD --json` to read one day's card events without the plugin. Stage events carry `returned: true` for backward moves or an explicit `feedback-to` move. Run `python3 scripts/timeline.py <project-root> types --json` to list adopted workflows, their ordered states and their feedback targets. Retired workflows are not listed, but their events remain readable while their committed card history is available locally.

- **Install:** the repository's `install.sh` (see the root README), or `paseo plugin install git:iamcxa/delegated-engineering:paseo-plugin` (`--ref <tag or commit>` selects the revision of the first install; a later `paseo plugin update` follows the default branch), or `paseo plugin install <this folder>` from a clean checkout after `npm ci`. Paseo builds a GitHub install without the development packages, so server code imports Paseo types only from `@getpaseo/plugin/server`. Check `paseo plugin logs watcher-activity` for `Plugin ready`. Replacing an installed copy is `paseo plugin remove watcher-activity` and then the install again.
- **Test:** `npm ci && npm test && npm run typecheck`. Node 24.
- **Preview:** `npm run preview` starts a separate Paseo daemon on synthetic fixtures (`preview/launch.zsh`). Stop it by the PID it prints. A preview never reads a real watcher folder.

For a browser proof without installing a plugin or running a daemon, run `node preview/accept-council.mjs`. Set `WATCHER_PREVIEW_DEPS` to a directory containing matching React/React DOM, React Native Web, esbuild and Playwright Core, and set `WATCHER_CHROME_BIN` for a local Chromium executable. Set `WATCHER_DESIGN_HTML` to also compare styles with a reference board.
