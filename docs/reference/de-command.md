---
claims:
  - bin/de
  - bin/de_*.py
---

# The `de` command

[Reference index](README.md) · [Architecture](../architecture.md)

`bin/de` is a Python entry point. The old names `de check map`, `de map sync` and `de setup map` run the same code for one release: each prints one line to stderr naming its new command (`de check blueprint`, `de blueprint sync`, `de setup blueprint`). Workflow pages and skills call `de merge`, `de check version`, `de check title`, `de check walk`, `de check handoff`, `de check blueprint`, `de check docs`, `de progress`, `de dispatch model` and `de fleet status`; `extensions/design-canvas/EXTENSION.md` calls `de check design-size`; `de blueprint sync` is called by no workflow page or skill, only twice by the `Link a card and sync twice on a fresh project` step of the `offline` job in `.github/workflows/behaviour.yml`; `de setup blueprint` is run by hand after an install or upgrade and by that same step; `install.sh` calls `de pages write` and `de dispatch model`; `scripts/learn.py check` runs `de check rulings`, and with `--hook` `de check behind`. `de bp` and `de flow` are called by nothing under `workflows/`, `extensions/` or `skills/`: it is a command for a person or agent to run by hand. The `product-map` extension runs `product-map/cli/blueprint.mjs` directly; `de check blueprint` and `de progress` run `scripts/de_map.mjs`, which imports `blueprint.mjs`, and `scripts/map_check.mjs` is a wrapper that runs `de_map.mjs check`. Other programs the pages call live in `scripts/` ([scripts-and-hooks.md](scripts-and-hooks.md)). `bin/de` finds the longest subcommand in its table `SUBCOMMANDS` that prefixes the arguments and runs it with the plugin root. Each subcommand is a module `bin/de_<name>.py`.

## Dispatch

- No arguments, `--help` or `-h`: prints the usage and the six exit-code lines to stdout, exit 0.
- An unknown subcommand: prints `Unknown subcommand. Run de --help.` and the usage to stderr, exit 1.
- A subcommand that raises `OSError`, `ValueError`, `KeyError`, `TypeError`, `AttributeError` or `subprocess.CalledProcessError` prints `de: <error>` to stderr and exits 2 when the first argument is `check`, `dispatch`, `merge`, `pages`, `flow` or `setup` (npm missing from `PATH`), and 1 for any other subcommand (`bp`, `progress`, `map` and `blueprint sync`).

Holds:
- The longest matching prefix wins (`test_longest_matching_prefix_wins`); trailing arguments reach the subcommand (`test_subcommand_receives_trailing_arguments`).
- Unknown subcommand lists the help and exits 1 (`test_unknown_subcommand_lists_help_and_exits_one`).
- `--help` states the exit conventions (`test_help_lists_check_exit_convention`) and lists `check version` (`test_help_lists_check_version`).

## Subcommands

### `de check docs <base>..<head>`

Lists tracked Markdown pages whose claims match paths changed by the range, sorted by page path, as `Docs: <page> | rerun`, or `Docs: none`. A claim names a path; a directory claim covers everything under it. A `*` matches within one path segment; `**` has no special meaning. A page's front matter lists claims as indented `- ` items. Claims are read from the checked-out tree, so check out the head before running it. Exits 0 on success and 2 when the range or a page's claims cannot be read.

Holds: path, directory, glob and range behavior (`scripts.test_de_docs`).

### `de check design-size <root>`

Reads the working tree, so untracked files count. Each folder directly under `<root>/design/` whose files add up to more than 1,000,000 bytes (symlinked files are not counted) is held unless `design/INDEX.md` has a row `| design/<slug> | <reason> |` for it with a non-empty reason. The index holds only headings, blank lines and table rows (a header and separator row are allowed); any other line, including a fenced block or an HTML comment, exits 2 with a message naming the line. For each held folder it prints `design/<slug>: <bytes> bytes; no reason in design/INDEX.md` and its three largest files with their sizes, exit 1. Otherwise, also when there is no `design/`, prints `ok`, exit 0. A missing `design/INDEX.md` names no reason. Only folders with no reason line are read: a folder that has a reason is skipped before its files are traversed, so it is not read even when unreadable. A board's size comes from file metadata, so a file that cannot be read is still counted and is not an error. Exit 2 for a root that is not a directory, a `design/` that cannot be listed or whose entries cannot be checked as folders, a `design/INDEX.md` that exists but cannot be read (a dangling symlink counts) or holds a line that is not a heading or table row, a read folder whose directories cannot be listed, or an argument count other than one.

Holds: the held folder and its largest files (`test_folder_over_the_limit_is_held_with_its_three_largest_files`); what releases a folder and what does not (`test_a_reason_in_the_index_releases_the_folder`, `test_a_row_without_a_reason_or_for_another_folder_does_not_release`); the index format (`test_anything_but_plain_table_rows_exits_two`, `test_the_error_names_the_line_number`, `test_an_html_comment_anywhere_in_the_index_exits_two_naming_its_line`); the limit (`test_a_folder_at_the_limit_passes`); exit 2 (`test_what_cannot_be_read_exits_two`).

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

`de check walk --json <card>` prints one JSON line, a list with one `{reader, criterion, status}` object for each owed `Walk:` criterion, `status` being `walked` (a `Walk run:` of the same reader and criterion), `declined` (a valid `Walk run: none` for it) or `outstanding`, by the same matching as the verdict above. Exit 0 once the card is read, 2 when it cannot be (or without exactly one card argument). The plain output and exit codes above are unchanged. Holds: `test_listing_marks_each_owed_criterion`, `test_listing_agrees_with_the_verdict`, `test_listing_needs_one_card`.

### `de check handoff <card>`

Reads the task card's `## Scope` for `Handoff: <direction|outcome> -> <task slug>` lines. Each, bare or as a `- ` bullet or `1. ` item, is answered by its own line outside `## Scope`: `Ran: <direction|outcome> | <who ran it> | <walk report path>`, the first field matching the `Handoff:` line's kind and the second not the card's frontmatter `builder:` (a card with no `builder:` answers nothing). Prints `ok` and exits 0 when every `Handoff:` line is answered or the scope has none. Otherwise prints each `Handoff:` line, exit 1. No argument, more than one argument or an unreadable card: exit 2.

Holds: `test_no_handoff_owed`, `test_owed_and_missing`, `test_owed_and_answered`, `test_ran_line_needs_who_and_path`, `test_ran_line_in_scope_does_not_answer`, `test_one_ran_line_does_not_answer_two_handoffs`, `test_ran_line_naming_the_builder_is_refused`, `test_blank_who_does_not_answer`, `test_builder_spelled_with_spaces_or_quotes_is_refused`, `test_card_without_a_builder_cannot_be_checked`, `test_bullet_and_numbered_handoff_lines_are_owed`, `test_unreadable_card`.

### `de check rulings`

Takes no argument (`expected no arguments` to stderr, exit 2). Lists the Captain's rulings that carry no ADR mark. It reads the main checkout's `docs/plan/.spacedock-state/rulings.md`, which must hold a `Baseline: Q<number>` line and a `Baseline-at: <timestamp>` line, runs `paseo-progress show` (10 seconds at most) for its `Answered` section, and walks every `docs/*/README.md` workflow's cards, active and archived. A mark is one physical line `Ruling: <ref> | ADR: <path or number>` or `Ruling: <ref> | ADR: none — <reason>`; a bare `none` is not a mark. It reports, one per line as `<ref> | <card>`: an answered Progress question numbered above the baseline with no `Ruling: Q<n>` mark (on the card whose gate reason begins with that `Q<n>`, else in the ledger file); a Captain gate resolution recorded after `Baseline-at` whose gate or resolution id no mark on its own card names; a council card with `verdict: ruled` decided after `Baseline-at` whose name (or `council:<name>`) no mark on the card or in the ledger names. Prints `ok`, exit 0, when none; exit 1 when it lists any; exit 2 when Progress, the ledger or a state checkout cannot be read. `scripts/learn.py check` runs it at session start when the ledger file exists and prints its result without failing the session.

Holds: an unmarked answered question is listed and a marked one is not (`test_unmarked_and_marked`); a missing or failing Progress is exit 2 (`test_missing_and_failing_progress`); a mark counts only on the asking card (`test_gate_mark_on_asking_card`, `test_mark_on_unrelated_card_does_not_clear`); gate records join by time (`test_gate_records_join_by_time`); a council card counts only when ruled and decided later (`test_council_card_counts_only_when_ruled_and_later`); `none` needs a reason (`test_none_mark_needs_a_reason`); the Progress wait is bounded (`test_r6_progress_is_bounded`, `test_r6_hook_wait_is_bounded`); a missing ledger is told at session start (`test_r9_missing_ledger_is_told`).

### `de check blueprint --map <map-file> <task-card> [<task-card> ...]`

Runs `scripts/de_map.mjs check` with Node. Reads each task card's frontmatter `map:`, which must be a non-empty flow list of card ids (`map: [id, ...]`), and asks Blueprint (`product-map/cli/blueprint.mjs`) to `show` each id. Prints `<card>: ok` for each card whose ids all read. Exit 0 when every card is ok; 1 when an id cannot be read, or at once when the map itself cannot be read; 2 for bad usage, a card with no frontmatter or a malformed `map:`. Needs Node and the `yaml` package (`npm ci` in `product-map/`, which `de setup blueprint` runs). A leading `--help` or `-h` prints the usage and exits 0 before that preflight, so it needs no package. Before calling Node it runs `scripts/map_deps.mjs`, which resolves `yaml` and `@tldraw/tlschema` from `product-map/package.json` and checks each entry file (`bin/de_map_deps.py`); when either does not, it prints `de: the map packages are not installed; run `de setup blueprint`.` to stderr and exits 2. `scripts/map_check.mjs` is the older entry point and runs the same check.

Holds: the new and the older entry point give the same results (`de check blueprint and the old de check map preserve map-check results`); the check runs with the Node that started it, even with no executables on `PATH` (`standalone map check uses the running Node even without executables on PATH`). Both are Node tests in `scripts/de_map.test.mjs`, which CI's `map` job runs when the map files change.

### `de progress --map <map-file> --cards <task-card-dir> --card <card-id>`

Runs `scripts/de_map.mjs progress` with Node. Prints the Blueprint card tree under the requested card, each with its level, acceptance state and status, with the active and archived task cards whose `map:` names a card joined under it; then a `not on the map` list and a `cards whose map: cannot be read` list when they are not empty. `--help` prints the usage. Exit 0; 1 on an error, including an unknown requested card; 2 with the same one-line preflight message as `de check blueprint` when the map packages are not installed.

Holds (Node tests in `scripts/de_map.test.mjs`, run by CI's `map` job when the map files change): `progress joins active and archived tasks under ranked slices and keeps Blueprint rollups`; `progress exits 1 and names an unknown requested card`; `progress lists missing links, not valid links outside the requested subtree`; `progress reports unreadable card links and still prints valid tasks`.

### `de blueprint sync --map <map-file> --cards <task-card-dir> [--apply] [--service <url>]`

Runs `scripts/de_map.mjs sync` with Node; a leading `--help` or `-h` prints its usage and exits 0 before the package preflight. Reads every task card in the folder and its `_archive` whose frontmatter has `map: [card-id, ...]` and works out the state of each linked Blueprint leaf card: stage `build`, `verify` or `review` is `in-progress`; stage `scope` is `not-started`; `pr: pr-merge:N` is judged by `bin/de check walk --json <task card>` (the one walk rule; sync keeps none of its own): `agent-observed` only when every owed `Walk:` criterion is `walked` and at least one is owed; otherwise `in-progress` and listed under `缺走查` with walked/owed (`0/0` included; `declined` is not walked); `captain_tried: yes` is `person-observed`. A card linked by several tasks takes the least advanced of them. Without `--apply` it prints the planned changes and writes nothing. With `--apply` it sets each state through `blueprint edit --state ... --revision N --apply` (state and revision both come from one `edit` preview, so another edit between sync's reads makes the write refused as stale, or an `unchanged` preview, and is not overwritten; `sync decides from the snapshot its write uses…`) and prints what it changed. It never lowers a card that is `done` or `person-observed`; it skips and lists a parent card, a card not on the map, and a card whose state is `waiting` or higher than the records say. `--service` is passed on to `blueprint edit` (the address of the map's canvas). Exit 0 when it ran, including with nothing to change; 1 when the map cannot be read or a write failed; 2 on missing `--map` or `--cards`, or with the same one-line preflight message as `de check blueprint` when the map packages are not installed. Needs Node and `npm ci` in `product-map/` (`de setup blueprint`). Run it against a real map only with Blueprint's canvas for that map in view: with no `--service` and a canvas running, writes go through it.

Holds (Node tests in `scripts/de_map.test.mjs`): each rule yields its state and the 缺走查 list; a second `--apply` writes nothing and no `--apply` leaves the map bytes unchanged; the least advanced state wins; `done` and `person-observed` stay, and a parent, a missing id and a hand-set `waiting` or too-high state are listed; a task whose `status:` or scope walk lines cannot be read is listed, not dropped; what counts as walked is only what the `de check walk --json` listing says (`sync progress is the count of criteria de check walk lists as walked`).

### `de setup blueprint`

Runs `npm ci --omit=dev --no-audit --no-fund` in this plugin's `product-map/` and exits with npm's exit code, so npm's output is the output. It is the command the map preflight names; run it once after installing or upgrading the plugin, since each version has its own cache folder. Any argument other than a leading `--help` or `-h` exits 2 with nothing run; `--help` or `-h` prints the usage and exits 0 without starting npm.

Holds (`scripts/test_de_setup_blueprint.py`): npm runs in `product-map/` with exactly those flags and its exit code returns (`test_setup_blueprint_runs_npm_ci_in_product_map_and_returns_its_code`); an argument is refused (`test_setup_blueprint_refuses_arguments`); with the packages missing the three map commands exit 2 with one line and Node is not started (`test_missing_packages_stop_each_command_before_node`, `test_one_missing_package_is_enough_to_stop`); with them present each runs Node as before (`test_present_packages_run_node_as_before`).

### `de merge <owner/repo> <number> <head>`

Reads the pull request with `gh api`, reads GitHub's comparison of its base branch with the head, then squash-merges it with `gh api -X PUT .../merge`, sending the head sha as the guard, the pull request title plus ` (#<number>)` as the commit title and an empty commit message. It prints the merge commit id.
- Exit 0: merged.
- Exit 1 with one line: the title fails the title check or has leading or trailing whitespace; the pull request head is not the given head; the head is behind its base branch by one commit or more (the branch must be brought up to date with its base and the checks run again on the new head); GitHub refuses with a message; or `merged` is false.
- Exit 2: wrong argument count or shape (the repository, a positive number, a 40-hex head), `gh` missing or timing out, or an answer that cannot be read, the base branch name or the comparison included. After a failed merge call it says the merge may have happened and the state must be read before a second try.

Holds: a title is passed to `gh` as one literal argument, never through a shell (`test_shell_metacharacters_are_single_literal_arguments`, `test_special_prefixes_are_one_literal_argument`); a refused title, a moved head, a head behind its base or an unreadable comparison sends no PUT (`test_invalid_title_is_refused_without_put`, `test_moved_head_is_refused_without_put`, `test_leading_space_title_is_refused`, `test_head_behind_base_is_refused_without_put`, `test_unreadable_comparison_exits_two_without_put`); bad arguments exit 2 without running `gh` (`test_wrong_arguments_exit_two_without_gh`); a refusal exits 1 (`test_merge_refusal_exits_one`); an unreadable answer after a PUT exits 2 with one line on stderr (`test_unreadable_successful_merge_exits_two_with_one_line`).

### `de dispatch model`

Prints one JSON line, `{"provider": "<provider>/<model id>", "settings": {"thinkingOptionId": "<reasoning>", "modeId": "auto"}}`. The provider is `claude`, `codex` or `antigravity` (Gemini). The caller handles Claude quota routing as described in [MODELS.md](../../MODELS.md).

Pass `--project <root>` to read that project's `.delegated-engineering.yaml`. Without it, nightly reads `DE_NIGHTLY_PROJECT`, or the current directory when that is unset; every other role reads the root of the git work tree that holds the current directory, or the current directory outside git. A missing file or missing `cost:` means `standard`. Set `cost: low` to use the next cheaper row with its own reasoning for every seat except verify and the first officer. Simple stays simple. Medium and complex builds and tests have a medium floor. A repeated or invalid cost exits 2.

For a later small build or test fix on a complex task pass `--small-fix` with the original scope level. This gives medium even at low cost. For example, `de dispatch model --project . --role build --family codex --level complex --small-fix` uses the medium Codex build note.

- Use `--level simple|medium|complex --role build|test|verify|review|council|fo --family claude|codex|gemini`. The resolver finds the family by column heading and reads the model and reasoning together. For a Codex build or test that resolves to medium it uses the behaviour-fixed note unless given `--loose`. Verify and review use the row. Council requests medium for a simple question and complex for a complex one.
- `--role fo` uses the first officer's note at standard cost. At low cost it keeps the same seat, whatever `--level`. The four backticked pairs give the preferred Claude, Codex, Gemini and optional Claude seats in that order. Pass the optional Claude id with `--model` to select it.
- `--role nightly` takes no level or family. It starts at the medium Claude cell and applies project cost after resolving any override. `--override <provider>/<model>` selects a table cell as described in [Adoption](adoption.md).
- `--model <id>` and `--reasoning <reasoning>` check the selected seat. A mismatch exits 2 without a selection, as do invalid arguments, a missing table, repeated level, missing or repeated family, or unreadable required cell or note. Success exits 0.

Holds: `test_project_cost_matrix` covers project settings and fix rounds. `test_seats` and `test_recorded_exceptions` check current seats. `test_missing_reasoning_refuses` and `test_selection_checks_current_model_effort_and_role` cover an incomplete cell, changed rows and notes, stale or unknown ids, wrong reasoning and a build exception requested for review.

### `de bp [<arguments>]`

No workflow page, extension or skill calls it. Runs the `blueprint` program found on `PATH` (installed by `product-map/install.sh`) with the given arguments, replacing the `de` process, so the exit code and output are `blueprint`'s. When `blueprint` is not on `PATH` it prints how to install it to stderr and exits 1.

Holds: arguments and exit code pass through (`test_bp_runs_blueprint_with_its_arguments_and_exit_code`); a closed pipe ends it as `blueprint` would (`test_bp_dies_of_sigpipe_like_blueprint_does`); the missing-program message (`test_bp_without_blueprint_says_how_to_install_it`).

### `de flow`

No workflow page, extension or skill calls it; a person or agent runs it by hand, and the Paseo plugin's workflow editor panel runs it for each action on the screen.

```
de flow show [--json] [--keep-going] [root]
de flow add <name> [root]
de flow stage add <workflow> <stage> [--after <stage>] [root]
de flow loop <workflow> <stage> [--back-to <stage>] [--rounds <n>] [--on-limit ask|close-rejected] [--tell <text>] [root]
de flow io <workflow> [--carries a,b] [--from who]... [--results A,B] [--hands-back text] [root]
de flow call <workflow> <stage> (--to <workflow> [--wait|--no-wait] [--on RESULT=stage|next]... | --none) [root]
de flow check <workflow> [root]
```

Exit codes: 0 done, 1 `check` found a problem, 2 refused, cannot read or write, or wrong arguments. Run `de flow --help` for command usage.

`show --json` prints `{"workflows": [{"name", "path", "stages", "lines"}]}`. A stage with `feedback-to` whose section holds a `- **feedback-to:**` bullet also carries `"tell"`, the sentence of that bullet after its leading value (the whole bullet text when it leads with no value); a stage without the bullet gets no `tell` from its section, and neither does one whose bullet is exactly the sentence `loop --back-to` writes when no `--tell` was given. A stage may also store a field of its own named `tell`. Text output prints it as any other field. `--json` without `--keep-going` prints that stored field as it is, of whatever type, and the bullet's sentence only when the stage stores none, so there `tell` can be either. `--json --keep-going` leaves the stored field out: a stage's `tell` is then the bullet's sentence or absent. With `--keep-going`, a page the reader refuses, or one that cannot be opened or decoded, does not stop the listing: the other workflows are printed as without the flag, the exit code is 0, and that page is named with the line `show` prints for it without the flag, in `--json` as a top-level `"unreadable": [{"path", "line"}]` (empty when every page reads) and in text on stderr. Without `--keep-going` such a page still exits 2 with nothing on stdout. The text output prints each stage's own fields and never the extracted `tell`. The Paseo plugin's workflow editor panel calls `de flow show --json --keep-going`, `de flow check`, `add`, `stage add` and `loop`, one command per action. A `[root]` that is not a folder exits 2. The fields `io` writes are keys of the workflow object, and those `call` writes are keys of the stage.

Holds (`scripts.test_de_flow`): with one refused page among three, `--keep-going` lists the other two as a project without that page lists them and names the refused page with its line, and does the same for a page with no read permission and for one that is not UTF-8; the text output and `--json` keep a stage's own `tell` field, text or number, beside a written bullet, while `--json --keep-going` carries the bullet's sentence; with `--keep-going` a stored `tell` field, text or number, is left out when there is no bullet or only the bullet `--back-to` writes, and a written bullet is carried; a `--tell` text is carried as `tell`, a second one replaces it, a bullet edited by hand is carried as found, and a stage with no bullet, or with the bullet `--back-to` writes by itself, has none; the usage line printed for a wrong option names `--keep-going` only when that option was given; a root that is a file or does not exist exits 2 (`test_show_refuses_a_root_that_is_not_a_folder`); a page with every field of `io` and `call`, rebuilt by commands from what `show --json` prints, has the same bytes (`test_a_page_with_every_field_replays_to_the_same_bytes`); each bad hand-off is one line of `check` (`test_check_prints_one_line_for_each_bad_hand_off`); a field that is not flat is refused (`test_fields_that_are_not_flat_are_refused`).

### `de check behind <project>`

Run by `scripts/learn.py check --hook` at session start; exits 0 whatever it finds (only a wrong argument list exits 2). First, when `<project>` has all five `docs/<w>/README.md` pages and either no `.delegated-engineering.yaml` or one whose `version` is older than the running plugin's (compared as numbers), it runs the `pages write` code on `<project>` and prints `workflow pages rewritten from <old version or "copied pages"> to <running>`, plus `; old pages in <backup folder>` when a backup was made, then `; commit them on their own, before other work`; it commits nothing. When the settings `version` is newer than the running plugin, the pages are left untouched and it prints `the workflow pages were written by <version>, newer than this plugin <running>; update the plugin`. `<project>` is the session's own git top level, so a session in a worktree rewrites that worktree's pages, not the main checkout's. A project without the five pages is left alone; an unreadable settings file or a failing write prints `workflow pages not rewritten: <reason>`. Second, when the running version is older than the highest `vX.Y.Z` tag of the public repository, it prints `Tell the Captain once: delegated-engineering <running> is behind <tag>; to update run <install command> | DE_PROJECT=<project> bash, then start a new session`. The tags come from `git ls-remote --tags` with a 3-second limit, run at most once a day: the time and the tag (empty when none could be read) are cached in `${XDG_STATE_HOME:-~/.local/state}/delegated-engineering/latest-release`. Offline, a timeout or a `git` failure prints nothing.

Holds (`scripts.test_de_behind`): an older settings version rewrites the pages and names both versions; no settings file with five pages generates them and names the backup of an edited page; current settings write nothing; newer settings leave the pages byte-identical and print one line; a two-digit minor compares as a number; no pages write nothing; a behind plugin prints the notice for the highest tag; a current plugin prints nothing; a failing or hanging `git` prints nothing; a second call within a day does not run `git` and an older cache does; a failing `pages write` prints one line; the rewrite line ends with the commit advice. `scripts.test_learn`: a worktree session rewrites its own pages, not the main checkout's.

### `de pages write <project>`

Writes `<project>/docs/<w>/README.md` for `plan`, `dev`, `review`, `council` and `learn` whole from the plugin's `workflows/<w>/workflow/README.md`, filling in `state` and `extensions` from `<project>/.delegated-engineering.yaml` and a `generated-from: delegated-engineering@<version>` line. With no settings file it reads those two settings from the existing pages. It preserves an explicit top-level `cost: standard` or `cost: low` in the settings file and rejects an invalid cost before writing pages or backups. The other settings are `version`, `state`, `extensions` per workflow and `pages`, a digest of each written page. Every page is replaced. A page that neither matches its recorded digest nor, with none recorded, equals the plugin's page with the settings filled in is first copied byte for byte to `<project>/.delegated-engineering-backup/<UTC time>/<w>.README.md`, and the command prints the page, its backup path and its first differing line, and writes `<project>/.delegated-engineering-backup/.gitignore` holding `*` so git sees nothing in the backup folder. When it wrote any page or the settings file it ends with `commit the workflow pages and .delegated-engineering.yaml on their own, before other work`; it commits nothing. `--force` is accepted and does nothing. Exit 0 written or already current; 2 when a page is missing and there is no settings file, the pages name different `state:` values, the settings file or a page's front matter cannot be read, a page or the settings file links outside the project, the backup folder or its `.gitignore` is a symbolic link, or the arguments are wrong.

Holds (`scripts.test_de_pages`): the settings written from the pages, a second run changes nothing, a hand edit or an older release's page is overwritten, backed up byte for byte and named with its first differing line, an unchanged page makes no backup, a backup stays out of `git status` and `git add -A` while the pages show as modified, the commit line ends a run that wrote and not one that did not, a new release replaces a page and keeps the settings, unreadable input writes nothing, a link out of the project and a backup folder or `.gitignore` that is a link are not followed, and `spacedock status` reads each generated page (skipped where `spacedock` is not installed).

### `de fleet status [--json]`

Reads the watcher's fleet and prints it: each open card with its workflow, slug, stage, seat, whether the watcher's tick judges it stopped (and its quiet minutes) and whether it waits on `until`; the closed cards no seat was told about; and what could not be read, with its place. It reads the fixed folders `~/.config/delegated-engineering/watcher` and `~/.local/state/delegated-engineering/watcher` unless `WATCHER_CONFIG_DIR` or `WATCHER_INSTALL_STATE` is set, and writes nothing; the watcher's log is collected into `failed`. `--json` prints `{projects, tick, failed}`, and its `closed` list holds every closed card with its owner; otherwise a text rendering, which prints the total count of closed cards and lists only the closed cards with no seat, with no owner. Exit 0; 2 for other arguments.

Any other `de fleet <verb>` runs `watcher/watcher <verb>` with the same arguments and fixed-folder defaults, and returns its exit code. `skills/main-fo` reads `de fleet status --json` alone.

Holds (`scripts/test_de_watch.py`): the tick and status judge the same cards stopped (`test_the_tick_and_status_judge_the_same_cards_stopped`); status writes nothing and the log lands in `failed` (`test_status_writes_nothing_and_the_watcher_log_lands_in_failed`); the fixed-folder default (`test_the_fixed_folders_are_the_default_when_no_folder_variable_is_set`); the folders equal the installer's (`test_the_fixed_folders_match_the_installer`); a malformed project entry, card or closed row names its place (`test_a_malformed_project_entry_or_closed_card_is_a_failure_with_its_place`, `test_a_non_object_card_row_names_its_workflow`, `test_a_closed_row_with_an_empty_completion_names_workflow_and_slug`); another verb matches the watcher's output and exit code (`test_any_other_fleet_verb_is_the_watcher_command_with_its_exit_code`).

## The loop of a stage

When a review rejects a stage's work, it returns to an earlier stage. These fields say where it goes, how many returns are allowed, and what happens when they run out. An entry marked "(not yet accepted by `de flow`)" is not yet in `de flow`; the test in `scripts/test_loop_standard.py` leaves it out of the comparison until `de flow` accepts it.

- `feedback-to`: the stage the work returns to. That stage's builder does the returned work.
- `rounds`: the number of returns allowed before `on-limit` applies.
- `last-round` (not yet accepted by `de flow`): one extra return, only on findings that each name their fix; what is left goes back to the same reviewer as known limits.
- `on-limit`: what happens when the returns are used up. Values:
  - `ask`: the first officer asks the Captain and waits for his answer.
  - `council` (not yet accepted by `de flow`): the question is handed to the council workflow and the stage waits for its verdict; a `his` verdict is put to the Captain.
  - `close-rejected`: the card closes as rejected, without asking.

## A workflow's input, output and hand-offs

A workflow says what it takes in and what it hands back, and a stage may hand its work to another workflow. `de flow io` writes the first four fields, at the top level of the page's front matter; `de flow call` writes the other three, on the stage. Each field has one type, given in its entry: a text, `true` or `false`, or a list of texts in `[ ]`. A value of another type is refused, and so is a nested value or a list written one item per line.

- `input-carries` (list of texts): the card fields a new card must have when it is opened, each a name starting with a letter or `_`, then letters, digits, `_` or `-`. `de flow` records them and does not enforce them when a card is opened. `--carries ''` writes an empty list.
- `input-from` (list of texts): who may open a card, each `<workflow>/<stage>`, `person`, `any`, or `outside: <name>`. `--from ''` exits 2.
- `output-results` (list of texts): the result values a card can end with, each a name starting with a letter; empty when it has none. `--results ''` writes an empty list.
- `output-hands-back` (one text, no line break): what the workflow leaves when a card ends; `outside: <name>` names a place outside the project. It is not a list. `--hands-back ''` exits 2.
- `calls` (text): the workflow this stage opens a card in, by its lower-case name.
- `wait` (`true` or `false`): `true` when the stage holds until that card ends and reads its result; `false` when the stage is done once the card is opened.
- `on-result` (list of texts): for a waiting call only, what each result does, one `RESULT=next` or `RESULT=<earlier stage>` each. `next` is a literal word: `RESULT=next` goes on, and a stage named `next` cannot be a return target. `RESULT=<earlier stage>` returns there. `call` refuses a stage at or after this one; `check` does not test a hand-edited target.

`calls`, `wait` and `on-result` are reserved for a stage's hand-off: a stage that holds one of them in another shape (for example `calls: [audit]`) is refused by `show`, and `check` names its line. `io` has no form that removes a field; `call --none` removes a stage's hand-off.

`de flow check <workflow>` prints one line for each of these: the called workflow does not exist (or cannot be read); its `input-from` holds neither `<workflow>/<stage>` of the caller nor `any`; an `on-result` result is not in its `output-results`; a waiting call leaves one of its results unanswered. It does not ask for a bullet beside `feedback-to`, `rounds` or `on-limit`, nor for `rounds` or `on-limit` beside `feedback-to`; a loop bullet that is there must still match its field.

## Checks

Run from the repository root. Each command runs a program or tests and passes on the exit status named. A test command also prints `Ran N tests` and `OK`; with `-k` it would print `Ran 0 tests` if a name matched nothing, so read the count.

1. `bin/de check title a b; echo $?` prints `expected one title` to stderr, then `2`.
2. `printf '%s\n' 'feat(a b)!: x' | bin/de check title; echo $?` prints `ok`, then `0`.
3. `python3 -B -m unittest scripts.test_de_title scripts.test_de_walk scripts.test_de_merge scripts.test_de_dispatch` prints `Ran 51 tests`, `OK`.
4. `python3 -B -m unittest scripts.test_de -k test_longest_matching_prefix_wins -k test_unknown_subcommand_lists_help_and_exits_one -k test_help_lists_check_exit_convention -k test_help_lists_check_version -k test_bp_without_blueprint_says_how_to_install_it -k test_project_install_takes_precedence_over_user_install` prints `Ran 6 tests`, `OK`.
5. `python3 -B -m unittest scripts.test_de_rulings` prints `Ran 26 tests`, `OK`.
6. `python3 -B -m unittest scripts.test_de_docs` runs the documentation check tests.
7. `node --test scripts/de_map.test.mjs` exits 0 with `tests 20`, `pass 20`, `fail 0` (needs `npm ci` in `product-map/`).
8. `python3 -B -m unittest scripts.test_de_pages` prints `Ran 9 tests`, `OK`.
9. `python3 -B -m unittest scripts.test_de_design_size` prints `Ran 13 tests`, `OK` (run on Python 3.11.14 and 3.15.0).

What no check covers: that `--help` lists `check walk`, `check rulings`, `check docs`, `progress` and the merge exit-code line (the two help tests cover `check version` and the check exit convention only), and that nothing under `workflows/`, `extensions/` or `skills/` calls `de bp`. The `--help` exit of `blueprint sync` runs real Node (`sync --help exits 0 and a missing flag exits 2` in `scripts/de_map.test.mjs`). The `--help` exit of `check blueprint` is asserted against a stub Node that records the forwarded call, and `setup blueprint --help` runs the real setup path with npm stubbed and asserts no npm call (`test_help_forwards_to_the_script_or_skips_npm_for_each_name` in `scripts/test_de_setup_blueprint.py`); no test runs the real Node help for `check blueprint`.
