# workflow-core

The shared document writer, viewer and editor for workflows. The viewer draws the graph of its steps (nodes, loop lines, branch nodes, labels, start and end) and the sheet of a step. The Paseo plugin draws the same component in the middle of its flow screen; `de flow view` draws it alone in a plain browser.

```sh
de flow view dev                     # writes one self-contained HTML page and opens it
de flow view dev --no-open --out dev.html
```

The page writes nothing. An edit is a draft; the draft bar lists it as the exact command lines (`de flow loop dev verify --back-to build`) with a copy button. Run the lines in the project folder. `?theme=dark` or `?theme=light` picks the colours; with neither, the browser's choice.

## Data in: `de flow show --json <workflow>`, schema 1

```
{ "schema": 1, "workflows": [ <workflow> ], "unreadable"?: [{ "path", "line" }] }
```

`schema` is `SHOW_SCHEMA` in `bin/de_flow.py` and `SCHEMA` in `browser/schema.js`; `readShown` refuses any other value. `de flow view <name>` embeds every workflow of the project (a hand-off shows what the other workflow takes and returns) and opens the one named.

A workflow: `name`, `path`, `stages`, `lines` and, when its page states them, `description`, `input-carries`, `input-from`, `output-results`, `output-hands-back`, `load`, `on`, `inputs`, `outputs`, `defaults`, `end` (`{ good, bad: [{ when, at, resume }] }`).
A stage: `name` and, when stated, `title`, `description`, `skills` (a name or `{ skill, if }`), `if`, `gate`, `fresh`, `worktree`, `initial`, `terminal`, `feedback-to`, `rounds`, `on-limit`, `tell`, `calls`, `wait`, `on-result`, `results`, `with`, `steps`.
A line: `from`, `to`, `kind` (order, feedback-to or transition) and, for a transition, `label`.
`src/types.ts` states these as types; the plugin's zod schemas are checked against them at compile time (`sameTypes` in `paseo-plugin/shared/flow.ts`).

## Events out: operations

Each edit offered by the viewer is a `FlowAction` defined in the shared model. `operationArgs` gives the arguments of the one `de flow` command each stands for, `commandLine` the shell line. The plugin saves with the same function. Each resulting write command calls the document writer below.

## Document writer

Run `node workflow-core/writer/cli.mjs` with Node.js 20.19.6 or later. It reads one JSON request on stdin. Supply `pages` keyed by project-relative workflow README paths, with each value its UTF-8 text or null for an absent page, and an ordered `actions` array. It returns a JSON object containing only changed entries under `pages`. A refused action exits 2, reports its zero-based index on stderr and leaves stdout empty. The module entry point is `batch({pages, actions})` in `writer/actions.mjs`. Its adjacent declaration describes the actions. `changedPages(before, after)` compares exact texts. `read({path, text})` in `writer/document.mjs` builds the model, and `problems(pages, workflow)` in `writer/problems.mjs` lists structural and hand-off issues for the supplied pages. Storage and permissions belong to the host. No installation step or third-party dependency is needed.

Run `npm ci --prefix workflow-core` before rebuilding the browser bundle. The skill picker uses the YAML parser at build time to read SKILL.md front matter.

## Files

- `src/viewer.tsx` draws the graph and step sheet. Its external dependencies are React and React Native. Each host supplies an icon component.
- `src/` holds the draft session, graph layout, labels, menu choices, operations and types. These modules have no UI dependencies and can also run on the plugin server.
- `browser/standalone.tsx`, `browser/icons.tsx` and `browser/schema.js` adapt the shared viewer for `de flow view`.
- `dist/viewer.js` bundles the browser adapter and the shared viewer. Run `DE_VIEW_DEPS=<folder with esbuild, react, react-dom, react-native-web> node build.mjs` to rebuild it. A test checks `dist/viewer.sources.sha256` against both sets of sources.

Run `node workflow-core/build.mjs` from the repository root to package `src/` in `paseo-plugin/shared/workflow-core/`. The adjacent hash records those files. Run the same command with `--check` to detect drift without writing. Set `DE_VIEW_DEPS` to rebuild the browser bundle as well.

## The menus

Where a failing step goes, and what a waited-for result does, list every step. A step the tool would refuse (`de flow loop --back-to`, `de flow call --on` take only an earlier step) is disabled with its own reason: 就是這一步, or 只能回到前面的步驟. The first step has one line under the menu: 這是第一步，前面沒有步驟可以回. When a page states `end:` bad exits, 結束（沒達成） is listed as a disabled row, because no command writes `end:`.

## Tests

`npm test` here: the menus, the operations, the bundle's freshness, and `test/cli-agrees.test.js`, which runs `de flow loop` and `de flow call` on a scratch copy of `docs/dev` and checks that the enabled menu entries are exactly the ones the commands accept. `test/shots.mjs` takes screenshots (needs playwright-core and Chrome).

The existing `plugin` CI job runs the writer tests, including version 5 decisions and whole-page fingerprints for LF, CRLF and missing final newlines. To regenerate the matrix fingerprints, unpack commit `fbec6f5a6032ff4733da82b2006eca2975a2aeb6` of this repository into a scratch directory. Run `node workflow-core/test/legacy-replay.mjs --record <unpacked directory>` from the current checkout and compare stdout with `workflow-core/test/legacy-v5.json`. The fixture generator uses local example pages and needs no network access. The Python unit shards exercise the CLI, publication failures and retry against real files.
