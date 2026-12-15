# workflow-view

A pure frontend for one workflow: it reads the data `de flow show --json <workflow>` prints, draws the steps and a sheet for each, and turns every edit into one `de flow` command. No Paseo import, no dependency, no build step.

```sh
de flow view dev            # writes one self-contained HTML page and opens it
de flow view dev --no-open --out dev.html
```

The page writes nothing. An edit is kept as an operation and listed at the bottom as the exact command line (`de flow loop dev verify --back-to build`); run the lines in the project folder. The page takes `?theme=dark` or `?theme=light`; with neither it follows the browser.

## Data: `de flow show --json`, schema 1

```
{ "schema": 1, "workflows": [ <workflow> ], "unreadable"?: [{ "path", "line" }] }
```

`schema` is the constant `SHOW_SCHEMA` in `bin/de_flow.py` and `SCHEMA` in `src/schema.js`; a change to a field's meaning raises it, and `readShown` refuses any other value.

A workflow: `name`, `path`, `stages`, `lines`, and, when its page states them, `description`, `input-carries`, `input-from`, `output-results`, `output-hands-back`, `load`, `on`, `inputs`, `outputs`, `defaults` and `end` (`{ good, bad: [{ when, at, resume }] }`).
A stage: `name` and, when stated, `title`, `description`, `skills` (a name or `{ skill, if }`), `if`, `gate`, `fresh`, `worktree`, `initial`, `terminal`, `feedback-to`, `rounds`, `on-limit`, `tell`, `calls`, `wait`, `on-result`, `results`, `with`, `steps`.
A line: `from`, `to`, `kind` (order, feedback-to or transition) and, for a transition, `label`.

## Operations

`src/operations.js` lists the operations; `operationArgs` gives the arguments of the one command each stands for, `commandLine` the shell line. The Paseo plugin saves with the same function.

## What is shared

- `src/labels.js`: the Chinese names of the shipped workflows, steps and skills (the plugin imports them).
- `src/choices.js`: the "where does a step go when it does not pass" menu. Every step is listed; a step `de flow loop --back-to` would refuse is disabled with the reason. `end:` bad exits add 結束（沒達成） as a disabled row, because no command writes `end:`.
- `src/operations.js`: operation to command.
- `src/draft.js`, `src/render.js`, `src/style.css`: the standalone page only.

## Tests

`npm test` here; `test/cli-agrees.test.js` runs `de flow loop` on a scratch copy of `docs/dev` and checks that the enabled menu entries are exactly the ones the command accepts. `test/shots.mjs` takes the screenshots (needs playwright-core and Chrome).
