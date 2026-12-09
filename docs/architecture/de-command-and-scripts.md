---
claims:
  - bin/*
  - scripts/*.py
  - scripts/*.mjs
  - scripts/*.sh
  - hooks/hooks.json
  - .githooks/pre-push
  - extensions/progress/sync.py
  - extensions/roborev/roborev_gate.py
  - extensions/adr/scripts/*.py
---

# The `de` command, scripts and hooks

The workflow pages call a small set of local programs. They are plain Python 3 (the standard library only), one Node script, and one shell script. A program prints its result to stdout and says why it refused in one line. Exit codes are part of each program's contract; a caller holds work on any non-zero exit.

## `bin/de`

`bin/de` is the one command a workflow page names. It finds the longest matching subcommand in the table `SUBCOMMANDS` and runs it with the plugin root. `bin/de --help` lists them. An unknown subcommand exits 1.

| Subcommand | What it does | Exit codes |
| --- | --- | --- |
| `de check title [<title>]` | prints `ok` when the title is `<type>(<scope>): <text>` that release-please can parse; reads one line from stdin when no argument | 0 pass, 1 refuses, 2 cannot read or run |
| `de check version` | compares the running plugin version in `.claude-plugin/plugin.json` with the installed one; prints both | 0 same or no install record, 1 differs (reload the session), 2 cannot read |
| `de check walk <card>` | prints `ok` when every `Walk:` line of the task's `## Scope` has a matching `Walk run:` line in the last verify stage report | 0 pass, 1 prints the unanswered criteria, 2 cannot read the card |
| `de merge <owner/repo> <n> <head>` | squash-merges a pull request through `gh api` when its title passes the title check and its head equals the reviewed head; prints the merge commit id | 0 merged, 1 refuses with one line, 2 cannot run or cannot read the answer |
| `de dispatch model --level --role --family` | prints the Paseo provider and settings JSON for a cell of `MODELS.md` | 0 printed, 2 missing or unreadable |
| `de bp ...` | runs the `blueprint` command from `product-map/` with the remaining arguments | 1 when `blueprint` is not on PATH |

Any `OSError`, `ValueError`, `KeyError`, `TypeError` or `AttributeError` raised inside a subcommand is printed as `de: <error>` and exits 2 for `check`, `dispatch` and `merge`, 1 otherwise. After a `de merge` exit 1 or 2 the pull request is never merged another way; after a 2 its state is read first.

## Scripts

Each lives in `scripts/` and has a `test_<name>.py` beside it. CI runs `python3 -B -m unittest discover -s scripts -p 'test_*.py'`.

| Script | For | Called by |
| --- | --- | --- |
| `learn.py` | the learning measure: `evidence` and `entry` derive a task's numbers from commits and cards; `numbers` gives medians over entries; `check` proves every closed task has a readable entry on the trunk; `guard` and `guard --after` are the hooks | dev `learn` stage, learn workflow, `hooks/hooks.json` |
| `council.py` | `classify` (simple or complex, and the three seats), `facts` (rerun premises), `brief` (the members' prompt), `tally` (the ruling), `guard` (refuses a question to the Captain that skipped the council) | council workflow, `hooks/hooks.json` |
| `scope_check.py` | `check` that a task's `## Scope` has its contract lines; `audit` over history; `guard` refuses `gate prepare` on a failing card | dev `scope` stage |
| `steps_check.py` | holds a message that asks the Captain to run or look at something whose steps nobody ran | dev `scope` gate |
| `number_guards.py` | `reserve` a migration or ADR number for a task; `check` a candidate against rules R1 to R8 | dev `build` (reserve), `verify` (check) |
| `close_cleanup.py` | lists, and with `--remove` deletes, the worktrees, branches and `/tmp/de-<slug>` files a closed task or review left, only when pushed and clean | dev `done`, review `closed` |
| `pr_comments.py` | prints the comments already on a pull request as finding lines | review `intake` |
| `deferred.py` | lists `## Deferred` faults of review cards for given files | dev skill |
| `repo_settings.py` | reads GitHub repository settings and compares them with the recommended list; changes nothing | dev skill |
| `state_root.py` | prints where a workflow keeps its cards and whether the backend is `single-root` or `split-root`; library for the scripts above | `learn.py`, `scope_check.py`, `close_cleanup.py`, `extensions/progress/sync.py` |
| `workflow_check.py` | checks that each workflow ships its engage skill and stage skills (ADR 0002) | maintainers |
| `map_check.mjs` | checks that the Blueprint card ids in a task card's `map:` list can be read | plan `try`, filing |
| `private-markers.sh` | exits 1 on a home-folder path or a full agent id in the tree or in one commit; prints only `file:line` | `.githooks/pre-push`, CI |

Common exit contract: 0 clean, 1 findings or refusal, 2 usage error, missing input or unreadable state. `learn.py guard` and the `guard` subcommands of `council.py` and `scope_check.py` read one tool call as JSON on stdin and exit 2 to refuse it.

Extension programs follow the same contract and are named by their `EXTENSION.md`: `extensions/progress/sync.py` mirrors cards to the Paseo Progress panel after each Bash call; `extensions/roborev/roborev_gate.py` runs one roborev review (0 clean, 1 findings, 2 bad arguments, 3 incomplete); `extensions/adr/scripts/adr_lint.py` lints ADR files (its tests are not run by CI).

## Hooks

`hooks/hooks.json` registers Claude Code hooks that run with `CLAUDE_PLUGIN_ROOT` set.

| Event | Matcher | Command |
| --- | --- | --- |
| PreToolUse | `Edit\|Write\|MultiEdit` | `scripts/learn.py guard` |
| PreToolUse | `Bash` and the two Paseo Progress tools | `scripts/council.py guard` |
| SessionStart | all | `scripts/learn.py check --hook` |
| PostToolUse | `Bash` | `extensions/progress/sync.py`, then `scripts/learn.py guard --after` |

A change to `hooks/`, `scripts/learn.py` or `workflows/learn/` needs the Captain's first-hand word before merge (PROTOCOL 11; `.github/CODEOWNERS`). The repository also has a git pre-push hook, `.githooks/pre-push`, enabled per clone with `git config core.hooksPath`; it runs `scripts/private-markers.sh` on every commit the push makes readable.

## Checks

Run from the repository root.

1. `bin/de --help | grep -c '^  '` prints `6`.
2. `printf '%s\n' 'docs(architecture): add a page' | bin/de check title` prints `ok`.
3. `printf '%s\n' 'not a title' | bin/de check title; echo $?` prints the refusal line, then `1`.
4. `bin/de dispatch model --level medium --role review --family claude` prints one JSON line starting `{"provider": "claude/`.
5. `grep -c '"command": ' hooks/hooks.json` prints `5`.
6. `ls scripts/*.py scripts/*.mjs scripts/*.sh | grep -vc '/test_'` prints `13`.
