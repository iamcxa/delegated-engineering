---
claims:
  - bin/de
  - bin/de_*.py
---

# The `de` command

[Reference index](README.md) · [Architecture](../architecture.md)

`bin/de` is a Python entry point. Workflow pages and skills call `de merge`, `de check version`, `de check title`, `de check walk`, `de check handoff`, `de check map`, `de check docs`, `de progress` and `de dispatch model`; `install.sh` calls `de pages write`; `scripts/learn.py check` runs `de check rulings`, and with `--hook` `de check behind`. `de bp` and `de flow` are called by nothing under `workflows/`, `extensions/` or `skills/`: it is a command for a person or agent to run by hand. The `product-map` extension runs `product-map/cli/blueprint.mjs` directly; `de check map` and `de progress` run `scripts/de_map.mjs`, which imports `blueprint.mjs`, and `scripts/map_check.mjs` is a wrapper that runs `de_map.mjs check`. Other programs the pages call live in `scripts/` ([scripts-and-hooks.md](scripts-and-hooks.md)). `bin/de` finds the longest subcommand in its table `SUBCOMMANDS` that prefixes the arguments and runs it with the plugin root. Each subcommand is a module `bin/de_<name>.py`.

## Dispatch

- No arguments, `--help` or `-h`: prints the usage and the five exit-code lines to stdout, exit 0.
- An unknown subcommand: prints `Unknown subcommand. Run de --help.` and the usage to stderr, exit 1.
- A subcommand that raises `OSError`, `ValueError`, `KeyError`, `TypeError`, `AttributeError` or `subprocess.CalledProcessError` prints `de: <error>` to stderr and exits 2 when the first argument is `check`, `dispatch`, `merge`, `pages` or `flow`, and 1 for any other subcommand (`bp` and `progress`).

Holds:
- The longest matching prefix wins (`test_longest_matching_prefix_wins`); trailing arguments reach the subcommand (`test_subcommand_receives_trailing_arguments`).
- Unknown subcommand lists the help and exits 1 (`test_unknown_subcommand_lists_help_and_exits_one`).
- `--help` states the exit conventions (`test_help_lists_check_exit_convention`) and lists `check version` (`test_help_lists_check_version`).

## Subcommands

### `de check docs <base>..<head>`

Lists tracked Markdown pages whose claims match paths changed by the range, sorted by page path, as `Docs: <page> | rerun`, or `Docs: none`. A claim names a path; a directory claim covers everything under it. A `*` matches within one path segment; `**` has no special meaning. A page's front matter lists claims as indented `- ` items. Claims are read from the checked-out tree, so check out the head before running it. Exits 0 on success and 2 when the range or a page's claims cannot be read.

Holds: path, directory, glob and range behavior (`scripts.test_de_docs`).

### `de check tests <base>..<head>`

Checks added or changed assertions in test files for text read from a repository Markdown page, error sentences and printed text, and reports refused file and line locations; page text is identified by its source, not by matching a literal against page contents. It exits 0 when none are refused, 1 when any are refused, and 2 when the range or a file cannot be read. A `# reader: path` or `// reader: path` comment on the assertion line or preceding line names a non-test program that compares the text. The implementation is `bin/de_tests.py` and its tests are `scripts/test_de_tests.py`. A match on text read from a source file is refused as `text` when no program compares it. For a pull request use its branch point with the base branch as `<base>` and check out `<head>`.

### `de check title [<title>]`

Prints `ok` and exits 0 when the title matches `<type>[(<scope>)][!]: <text>`. The type is any run of characters other than whitespace, parentheses, `!` and `:`; it is not checked against a list of types. The scope is optional and may hold spaces and commas. Leading whitespace is accepted here. With no argument it reads standard input, which must be exactly one line. Otherwise it prints `not a title release-please can parse` and exits 1. Two or more arguments print `expected one title` to stderr and exit 2.

A change to the title rule (`valid_title` in `bin/de_title.py`) also changes `de merge`, which imports it.

Holds: the accepted and refused forms (`test_titles`); argument counts (`test_argument_counts`); standard input is read unchanged and must be one line (`test_stdin_title_is_read_unchanged`, `test_stdin_single_line_and_multiline`).

### `de check version`

Compares the `version` of this plugin's `.claude-plugin/plugin.json` with the installed version for the current project (`CLAUDE_PROJECT_DIR`, else the working folder). It reads `installed_plugins.json` for a Claude install, and runs `codex plugin list --json` when the plugin root sits in the Codex plugin cache. A project install wins over a user install. Prints `running X, installed Y`. Exit 0 when equal or when no install record exists; exit 1 when they differ; exit 2 when the registry or the Codex list cannot be read.

Holds: `test_project_install_takes_precedence_over_user_install`, `test_missing_registry_is_no_install_record`, `test_malformed_registry_cannot_be_read`, `test_codex_list_failures_exit_two`.

### `de check walk <card> [<base>..<head>]`

Reads the task card's `## Scope` for lines `Walk: user | <criterion>` or `Walk: agent | <criterion>` and the last `## Stage Report: verify` section for `Walk run:` lines. Prints `ok` and exits 0 when every criterion has a matching `Walk run: <user|agent> | <where> | <evidence> | <criterion>` line, or a `Walk run: none | <reason> | <criterion>` line. Otherwise prints each unanswered criterion, exit 1. With a git range, it also runs `git diff --name-only --no-renames <range>` in the current directory, so a deleted or renamed file counts under its old and new names. When the card's `## Scope` owes no walk (no `Walk: user | <criterion>` or `Walk: agent | <criterion>` line) and has no `Walk: none (<reason>)` line with a non-empty reason, each changed page is printed, one per line, exit 1. The pages are a file named `SKILL.md`, `AGENTS.md`, `CLAUDE.md` or `PROTOCOL.md` at any depth, `workflows/<name>/workflow/README.md`, and `docs/<name>/README.md`. A card that owes a walk is judged by its `Walk run:` lines whatever the range changes. The diff runs with `--no-relative`, so a `diff.relative` setting cannot hide a page. A range git cannot read, a range without `..`, a range that changes no file, a changed path that is not valid UTF-8, no argument, an unreadable card, or more than two arguments: exit 2.

Holds: a criterion that itself contains `|` is always held (`test_pipe_criterion_is_held`); a `none` reason may contain ` | ` (`test_none_reason_contains_separator`); only the newest verify report counts (`test_newest_suffixed_report_with_walk`, `test_newest_suffixed_report_without_walk`); errors exit 2 (`test_errors`); each kind of page is held unless the scope answers (`test_each_kind_of_page_is_held_unless_the_scope_answers`, `test_one_line_per_changed_page`); pages outside the list are not (`test_pages_outside_the_list_are_not_held`); `none` needs a reason (`test_none_needs_a_reason`); a deleted or renamed page is held (`test_deleted_and_renamed_pages_are_held`); a `diff.relative` setting does not hide a page (`test_a_relative_diff_setting_does_not_hide_a_page`); a card that owes a walk is judged as before (`test_a_card_that_owes_a_walk_is_judged_by_its_walk_run_lines`); a range git cannot read, a range without `..`, a range that changes no file, or a third argument, exits 2 (`test_a_range_git_cannot_read_exits_two`, `test_a_bare_revision_is_not_a_range`, `test_a_range_that_changes_no_file_exits_two`, `test_more_than_two_arguments_exit_two`); the entry point passes the range (`test_entry_process_with_a_range`).

### `de check handoff <card>`

Reads the task card's `## Scope` for `Handoff: <direction|outcome> -> <task slug>` lines. Each, bare or as a `- ` bullet or `1. ` item, is answered by its own line outside `## Scope`: `Ran: <direction|outcome> | <who ran it> | <walk report path>`, the first field matching the `Handoff:` line's kind and the second not the card's frontmatter `builder:` (a card with no `builder:` answers nothing). Prints `ok` and exits 0 when every `Handoff:` line is answered or the scope has none. Otherwise prints each `Handoff:` line, exit 1. No argument, more than one argument or an unreadable card: exit 2.

Holds: `test_no_handoff_owed`, `test_owed_and_missing`, `test_owed_and_answered`, `test_ran_line_needs_who_and_path`, `test_ran_line_in_scope_does_not_answer`, `test_one_ran_line_does_not_answer_two_handoffs`, `test_ran_line_naming_the_builder_is_refused`, `test_blank_who_does_not_answer`, `test_builder_spelled_with_spaces_or_quotes_is_refused`, `test_card_without_a_builder_cannot_be_checked`, `test_bullet_and_numbered_handoff_lines_are_owed`, `test_unreadable_card`.

### `de check rulings`

Takes no argument (`expected no arguments` to stderr, exit 2). Lists the Captain's rulings that carry no ADR mark. It reads the main checkout's `docs/plan/.spacedock-state/rulings.md`, which must hold a `Baseline: Q<number>` line and a `Baseline-at: <timestamp>` line, runs `paseo-progress show` (10 seconds at most) for its `Answered` section, and walks every `docs/*/README.md` workflow's cards, active and archived. A mark is one physical line `Ruling: <ref> | ADR: <path or number>` or `Ruling: <ref> | ADR: none — <reason>`; a bare `none` is not a mark. It reports, one per line as `<ref> | <card>`: an answered Progress question numbered above the baseline with no `Ruling: Q<n>` mark (on the card whose gate reason begins with that `Q<n>`, else in the ledger file); a Captain gate resolution recorded after `Baseline-at` whose gate or resolution id no mark on its own card names; a council card with `verdict: ruled` decided after `Baseline-at` whose name (or `council:<name>`) no mark on the card or in the ledger names. Prints `ok`, exit 0, when none; exit 1 when it lists any; exit 2 when Progress, the ledger or a state checkout cannot be read. `scripts/learn.py check` runs it at session start when the ledger file exists and prints its result without failing the session.

Holds: an unmarked answered question is listed and a marked one is not (`test_unmarked_and_marked`); a missing or failing Progress is exit 2 (`test_missing_and_failing_progress`); a mark counts only on the asking card (`test_gate_mark_on_asking_card`, `test_mark_on_unrelated_card_does_not_clear`); gate records join by time (`test_gate_records_join_by_time`); a council card counts only when ruled and decided later (`test_council_card_counts_only_when_ruled_and_later`); `none` needs a reason (`test_none_mark_needs_a_reason`); the Progress wait is bounded (`test_r6_progress_is_bounded`, `test_r6_hook_wait_is_bounded`); a missing ledger is told at session start (`test_r9_missing_ledger_is_told`).

### `de check map --map <map-file> <task-card> [<task-card> ...]`

Runs `scripts/de_map.mjs check` with Node. Reads each task card's frontmatter `map:`, which must be a non-empty flow list of card ids (`map: [id, ...]`), and asks Blueprint (`product-map/cli/blueprint.mjs`) to `show` each id. Prints `<card>: ok` for each card whose ids all read. Exit 0 when every card is ok; 1 when an id cannot be read, or at once when the map itself cannot be read; 2 for bad usage, a card with no frontmatter or a malformed `map:`. Needs Node and the `yaml` package (`npm ci` in `product-map/`). `scripts/map_check.mjs` is the older entry point and runs the same check.

Holds: the new and the older entry point give the same results (`de check map and its legacy entry point preserve map-check results`); the check runs with the Node that started it, even with no executables on `PATH` (`standalone map check uses the running Node even without executables on PATH`). Both are Node tests in `scripts/de_map.test.mjs`, which CI does not run.

### `de progress --map <map-file> --cards <task-card-dir> --card <card-id>`

Runs `scripts/de_map.mjs progress` with Node. Prints the Blueprint card tree under the requested card, each with its level, acceptance state and status, with the active and archived task cards whose `map:` names a card joined under it; then a `not on the map` list and a `cards whose map: cannot be read` list when they are not empty. `--help` prints the usage. Exit 0; 1 on an error, including an unknown requested card.

Holds (Node tests in `scripts/de_map.test.mjs`, not run by CI): `progress joins active and archived tasks under ranked slices and keeps Blueprint rollups`; `progress exits 1 and names an unknown requested card`; `progress lists missing links, not valid links outside the requested subtree`; `progress reports unreadable card links and still prints valid tasks`.

### `de merge <owner/repo> <number> <head>`

Reads the pull request with `gh api`, then squash-merges it with `gh api -X PUT .../merge`, sending the head sha as the guard, the pull request title plus ` (#<number>)` as the commit title and an empty commit message. It prints the merge commit id.
- Exit 0: merged.
- Exit 1 with one line: the title fails the title check or has leading or trailing whitespace; the pull request head is not the given head; GitHub refuses with a message; or `merged` is false.
- Exit 2: wrong argument count or shape (the repository, a positive number, a 40-hex head), `gh` missing or timing out, or an answer that cannot be read. After a failed merge call it says the merge may have happened and the state must be read before a second try.

Holds: a title is passed to `gh` as one literal argument, never through a shell (`test_shell_metacharacters_are_single_literal_arguments`, `test_special_prefixes_are_one_literal_argument`); a refused title or a moved head sends no PUT (`test_invalid_title_is_refused_without_put`, `test_moved_head_is_refused_without_put`, `test_leading_space_title_is_refused`); bad arguments exit 2 without running `gh` (`test_wrong_arguments_exit_two_without_gh`); a refusal exits 1 (`test_merge_refusal_exits_one`); an unreadable answer after a PUT exits 2 with the warning (`test_unreadable_successful_merge_warns_before_retry`).

### `de dispatch model --level <simple|medium|complex> --role <build|test|verify|review> --family <claude|codex|gemini>`

Prints one JSON line, `{"provider": "<provider>/<model id>", "settings": {"thinkingOptionId": "<reasoning>", "modeId": "<mode>"}}`. The model id and reasoning come from the cell of `MODELS.md` for that level row and family column, read as `<model id> at <reasoning>` (the column is found by the first word of its heading). One exception is in the code: for level `medium`, family `codex` and role `build` or `test`, the cell is ignored and the answer is the single backticked `gpt-6.1-terra at <reasoning>` in the prose of `MODELS.md`; zero or two such mentions is an error. The provider is `claude`, `codex` or `antigravity` (for `gemini`); the mode is `auto`, except `auto-review` for `codex`. `MODELS.md` also says that when Claude's quota is out the `claude-sonnet-5-5` cell and the first officer's `claude-opus-5-5` seat are dispatched through provider `antigravity`; the command does not do that and prints provider `claude` for the claude family. Exit 0 printed; 2 when `MODELS.md` is missing, repeats a level row, lacks the family, or the cell is not `<id> at <reasoning>`; 2 on bad flags.

Holds: the answers for three seats (`test_seats`); a cell without a reasoning is refused (`test_missing_reasoning_refuses`). `test_seats` asserts the current cells of `MODELS.md`, so changing those cells means changing that test.

### `de bp [<arguments>]`

No workflow page, extension or skill calls it. Runs the `blueprint` program found on `PATH` (installed by `product-map/install.sh`) with the given arguments, replacing the `de` process, so the exit code and output are `blueprint`'s. When `blueprint` is not on `PATH` it prints how to install it to stderr and exits 1.

Holds: arguments and exit code pass through (`test_bp_runs_blueprint_with_its_arguments_and_exit_code`); a closed pipe ends it as `blueprint` would (`test_bp_dies_of_sigpipe_like_blueprint_does`); the missing-program message (`test_bp_without_blueprint_says_how_to_install_it`).

### `de flow show [--json] [root]`, `add`, `stage add`, `loop`, `check`

No workflow page, extension or skill calls these; they are commands for a person or agent to run by hand. `[root]` is the project folder holding `docs/` (default: the current folder); a workflow is the page `docs/<workflow>/README.md` under it. A workflow or stage name matches `[a-z0-9][a-z0-9-]*[a-z0-9]`. `de flow`, `de flow --help` and `de flow -h` print the help of `bin/de_flow.py` (exit 0); an unknown word after `flow` prints `Unknown subcommand. Run de flow --help.` to stderr (exit 1).

- `show [--json]` reads `docs/*/README.md` under `[root]` and prints, for each page with a `stages:` block, its name and path, its stages in order with their fields, and its lines (order, `feedback-to`, transition); `--json` prints the same as data. It writes nothing. The values the reader takes unquoted are listed in `de flow --help`. Exit 0 printed (`no workflow under docs/` when none); 2 when a page holds a line the reader does not know (`file:line: text` on stderr, nothing on stdout) or cannot be read.
- `add <name>` writes a whole new page, `docs/<name>/README.md`, with two stages, `start` (`initial: true`) and `done` (`terminal: true`), and a `###` section for each, creating `docs/` and `docs/<name>/` when missing. It exits 2 when that page exists, whatever it holds, and removes any folder it created if the write fails.
- `stage add <workflow> <stage> [--after <stage>]` adds a state entry and a `### \`<stage>\`` section. The entry goes after the `--after` stage, or, without `--after`, before the first `terminal: true` stage (at the end when there is none). The section goes before the section of the stage that follows the new one, or, when that stage has none, at the end of the section of the stage before it; with neither it is refused. Exit 2 when the stage already exists as a state or a section, `--after` names no stage of the page or the terminal stage, or the stage name is one the reader cannot take unquoted (`true`, `yes`, `on`, a name starting with a digit). A heading is a stage's section only as `### \`<stage>\`` at the start of a line.
- `loop <workflow> <stage>` takes at least one of `--back-to <stage>`, `--rounds <n>`, `--on-limit ask|close-rejected` and `--tell <text>`. `--back-to` must name an earlier stage and sets `feedback-to`; `--rounds` is a whole number of 1 or more; `--tell` is one line (a line break anywhere is refused, white space at its ends is trimmed) and is the sentence of the `feedback-to` clause. A field is set in the state's entry, in place when it is there and after the entry's last property when not; each option leaves the other fields as they are, so `--back-to` alone keeps any `rounds` and `on-limit` already set, and makes a loop without a limit when none was, which `check` reports. For each field set (and `feedback-to` also for `--tell`) the clause `- **<field>:** \`<value>\`: <sentence>` is added at the end of the stage's section, or, when a clause is there, replaced in place if its leading backticked value (with none, its text) does not hold the field's value or, for `feedback-to`, `--tell` differs. The same arguments again change nothing and exit 0. A stage with no `feedback-to` and no `--back-to` is refused.
- `check <workflow>` prints `ok` and exits 0, or one line per problem and exits 1. Problems: the page does not read (not UTF-8, cannot be read, or a line the reader refuses); a stage with more than one section; a stage with a loop field and no section; `feedback-to` naming a stage that is missing or not earlier; `feedback-to` with neither `rounds` nor its clause, or neither `on-limit` nor its clause; `rounds` that is not a whole number of 1 or more; `on-limit` other than the two values; for each loop field, two clauses, no clause, a clause without its field, or a clause whose leading backticked value (with none, whose text) does not hold the value; a loop clause under a heading with no stage; and, when `spacedock` is on `PATH`, every line `spacedock status --validate --workflow-dir docs/<workflow>` prints, each prefixed `spacedock:`, unless its whole output is `VALID` with exit 0. Exit 2 for a missing workflow, a page with no `stages:` block or wrong arguments.

`add`, `stage add` and `loop` write the same way. They read the page with the reader of `show` first and change only lines (`add` writes its page whole). They refuse (exit 2, one line on stderr, nothing written) unless the new text reads as the old page plus the change and each clause written is found in that stage's own section. The new page is written to a temporary file in the same folder and renamed over the old one; line ends (LF or CRLF) are kept, and a page that mixes them or holds a lone carriage return is refused. Two writers at once are not guarded: the later write wins. Exit codes: 0 done, 1 `check` found a problem, 2 refused, cannot read or write, or wrong arguments.

Holds (`scripts.test_de_flow`): a workflow built by commands alone passes `check` and, where installed, `spacedock status --validate`; two projects built the same way give the same bytes and a rerun of `loop` changes nothing; a loop added to a copy of the adopted dev page adds lines inside that stage only; each refusal writes nothing (the tree before and after is equal); a killed write leaves the old page; `check` prints one line per damage; a clause cannot land outside its section.

### `de check behind <project>`

Run by `scripts/learn.py check --hook` at session start; exits 0 whatever it finds (only a wrong argument list exits 2). First, when `<project>` has all five `docs/<w>/README.md` pages and either no `.delegated-engineering.yaml` or one whose `version` is older than the running plugin's (compared as numbers), it runs the `pages write` code on `<project>` and prints `workflow pages rewritten from <old version or "copied pages"> to <running>`, plus `; old pages in <backup folder>` when a backup was made; it commits nothing. When the settings `version` is newer than the running plugin, the pages are left untouched and it prints `the workflow pages were written by <version>, newer than this plugin <running>; update the plugin`. `<project>` is the session's own git top level, so a session in a worktree rewrites that worktree's pages, not the main checkout's. A project without the five pages is left alone; an unreadable settings file or a failing write prints `workflow pages not rewritten: <reason>`. Second, when the running version is older than the highest `vX.Y.Z` tag of the public repository, it prints `Tell the Captain once: delegated-engineering <running> is behind <tag>; to update run <install command> | DE_PROJECT=<project> bash, then start a new session`. The tags come from `git ls-remote --tags` with a 3-second limit, run at most once a day: the time and the tag (empty when none could be read) are cached in `${XDG_STATE_HOME:-~/.local/state}/delegated-engineering/latest-release`. Offline, a timeout or a `git` failure prints nothing.

Holds (`scripts.test_de_behind`): an older settings version rewrites the pages and names both versions; no settings file with five pages generates them and names the backup of an edited page; current settings write nothing; newer settings leave the pages byte-identical and print one line; a two-digit minor compares as a number; no pages write nothing; a behind plugin prints the notice for the highest tag; a current plugin prints nothing; a failing or hanging `git` prints nothing; a second call within a day does not run `git` and an older cache does; a failing `pages write` prints one line. `scripts.test_learn`: a worktree session rewrites its own pages, not the main checkout's.

### `de pages write <project>`

Writes `<project>/docs/<w>/README.md` for `plan`, `dev`, `review`, `council` and `learn` whole from the plugin's `workflows/<w>/workflow/README.md`, filling in `state` and `extensions` from `<project>/.delegated-engineering.yaml` and a `generated-from: delegated-engineering@<version>` line. With no settings file it reads those two settings from the existing pages. It then writes the settings file: `version`, `state`, `extensions` per workflow and `pages`, a digest of each written page. Every page is replaced. A page that neither matches its recorded digest nor, with none recorded, equals the plugin's page with the settings filled in is first copied byte for byte to `<project>/.delegated-engineering-backup/<UTC time>/<w>.README.md`, and the command prints the page, its backup path and its first differing line. `--force` is accepted and does nothing. Exit 0 written or already current; 2 when a page is missing and there is no settings file, the pages name different `state:` values, the settings file or a page's front matter cannot be read, a page or the settings file links outside the project, or the arguments are wrong.

Holds (`scripts.test_de_pages`): the settings written from the pages, a second run changes nothing, a hand edit or an older release's page is overwritten, backed up byte for byte and named with its first differing line, an unchanged page makes no backup, a new release replaces a page and keeps the settings, unreadable input writes nothing, a link out of the project is not followed, and `spacedock status` reads each generated page (skipped where `spacedock` is not installed).

## Checks

Run from the repository root. Each command runs a program or tests and passes on the exit status named. A test command also prints `Ran N tests` and `OK`; with `-k` it would print `Ran 0 tests` if a name matched nothing, so read the count.

1. `bin/de check title a b; echo $?` prints `expected one title` to stderr, then `2`.
2. `printf '%s\n' 'feat(a b)!: x' | bin/de check title; echo $?` prints `ok`, then `0`.
3. `python3 -B -m unittest scripts.test_de_title scripts.test_de_walk scripts.test_de_merge scripts.test_de_dispatch` prints `Ran 41 tests`, `OK`.
4. `python3 -B -m unittest scripts.test_de -k test_longest_matching_prefix_wins -k test_unknown_subcommand_lists_help_and_exits_one -k test_help_lists_check_exit_convention -k test_help_lists_check_version -k test_bp_without_blueprint_says_how_to_install_it -k test_project_install_takes_precedence_over_user_install` prints `Ran 6 tests`, `OK`.
5. `python3 -B -m unittest scripts.test_de_rulings` prints `Ran 26 tests`, `OK`.
6. `python3 -B -m unittest scripts.test_de_docs` runs the documentation check tests.
7. `node --test scripts/de_map.test.mjs` exits 0 with `tests 6`, `pass 6`, `fail 0` (needs `npm ci` in `product-map/`).
8. `python3 -B -m unittest scripts.test_de_pages` prints `Ran 9 tests`, `OK`.

What no check covers: that `--help` lists `check walk`, `check rulings`, `check map`, `check docs`, `progress` and the merge exit-code line (the two help tests cover `check version` and the check exit convention only), and that nothing under `workflows/`, `extensions/` or `skills/` calls `de bp`.
