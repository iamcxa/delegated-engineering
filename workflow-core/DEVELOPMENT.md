# Developing workflow-core

The [package README](README.md) shows how to use the editor from a web app.

Paseo shares the workflow editor with Review, a web app where people read and comment on a briefing in a workspace called a Room. The same editor opens read-only in the standalone HTML page that `de flow view` creates. All three use the same workflow page reader.

```sh
de flow view dev                     # writes one self-contained HTML page and opens it
de flow view dev --no-open --out dev.html
```

The browser page is read-only. Select a step to see its instructions, results and return destination. To change a workflow, use the Paseo editor or run `de flow` commands in the project. The page follows the browser’s colour preference.

## Output of `de flow show --json`

The command lists workflows under `workflows`. Naming a workflow adds `schema`, and `--keep-going` adds `unreadable`.

```
{ "schema": 1, "workflows": [ <workflow> ], "unreadable"?: [{ "path", "line" }] }
```

`schema` is `SHOW_SCHEMA` in `bin/de_flow.py` and `SCHEMA` in `browser/schema.js`. `readShown` refuses any other value.

The browser page from `de flow view <name>` reads `pages`, a map from each workflow’s README path to its original text. It opens the named workflow and includes the others so you can inspect both sides of a hand-off.

A workflow: `name`, `path`, `stages`, `lines` and, when its page states them, `description`, `input-carries`, `input-from`, `output-results`, `output-hands-back`, `load`, `on`, `inputs`, `outputs`, `defaults`, `end` (`{ good, bad: [{ when, at, resume }] }`).
A stage: `name` and, when stated, `title`, `description`, `skills` (a name or `{ skill, if }`), `if`, `gate`, `fresh`, `worktree`, `initial`, `terminal`, `feedback-to`, `rounds`, `on-limit`, `tell`, `calls`, `wait`, `on-result`, `results`, `with`, `steps`.
A line: `from`, `to`, `kind` (order, feedback-to or transition) and, for a transition, `label`.
At compile time, the comparison in `paseo-plugin/shared/flow.ts` checks the plugin’s Zod schemas against the types in `src/types.ts`. For `FlowReadResult`, it compares only the `shown` state.

## Editor actions

The editor previews changes with the shared writer. Paseo saves the ordered actions with `de flow apply`, which checks the original page digests before writing. Run `de flow apply --help` for the request format and the corresponding commands.

## Document writer

Run `node workflow-core/writer/cli.mjs` with Node.js 20.19.6 or later. It reads one JSON request on stdin. Supply `pages` keyed by project-relative workflow README paths, with each value its UTF-8 text or null for an absent page, and an ordered `actions` array. It returns a JSON object containing only changed entries under `pages`. A refused action exits 2, reports its zero-based index on stderr and leaves stdout empty. The module entry point is `batch({pages, actions})` in `writer/actions.mjs`. Its adjacent declaration describes the actions. `changedPages(before, after)` compares exact texts. `read({path, text})` in `writer/document.mjs` builds the model, and `problems(pages, workflow)` in `writer/problems.mjs` lists structural and hand-off issues for the supplied pages. Storage and permissions belong to the host. No installation step or third-party dependency is needed.

Run `npm ci --prefix workflow-core` before rebuilding the browser bundle. The editor bundle includes the YAML parser used to read skill front matter. Keep `LICENSE-yaml` in sync with the bundled parser. Run `npm run build:types --prefix workflow-core` after changing the host or writer types. Run `npm pack --ignore-scripts` from this directory to pack the editor and writer bundles with their declarations.

## Files

- `editor/screen.mjs` mounts the editor. The host supplies workflow pages and decides whether they can be edited.
- `browser/standalone.tsx` mounts the same screen in read-only mode with the README texts embedded by `de flow view`.
- `src/` includes the listing parser, types and earlier viewer and session used by tests.
- `dist/viewer.js` bundles the standalone entry point and the shared editor. Run `DE_VIEW_DEPS=<folder with esbuild, react, react-dom, react-native-web> node build.mjs` to rebuild the browser bundles. The build records their source hash in `dist/viewer.sources.sha256`.

Run `node workflow-core/build.mjs` from the repository root to package `src/` in `paseo-plugin/shared/workflow-core/`. The adjacent hash records those files. Run the same command with `--check` to detect drift without writing. Set `DE_VIEW_DEPS` to rebuild the browser bundle as well.

## Tests

Run `npm test` here for the writer, the shared editor and bundle freshness. `test/commands.test.js` compares each action in the catalogue with its command and replays the batch through `de flow apply`. The earlier viewer’s menu and command checks remain in `test/cli-agrees.test.js`. The browser walk in `../paseo-plugin/preview/accept-flow.mjs` exercises the current editor and the read-only HTML page.

The existing `plugin` CI job runs the writer tests, including version 5 decisions and whole-page fingerprints for LF, CRLF and missing final newlines. To regenerate the matrix fingerprints, unpack commit `fbec6f5a6032ff4733da82b2006eca2975a2aeb6` of this repository into a scratch directory. Run `node workflow-core/test/legacy-replay.mjs --record <unpacked directory>` from the current checkout and compare stdout with `workflow-core/test/legacy-v5.json`. The fixture generator uses local example pages and needs no network access. The Python unit shards exercise the CLI, publication failures and retry against real files.
