---
claims:
  - scripts/*.py
  - scripts/*.mjs
  - scripts/*.sh
  - hooks/hooks.json
  - .githooks/pre-push
  - extensions/progress/sync.py
  - extensions/roborev/roborev_gate.py
  - extensions/adr/scripts/*.py
---

# Scripts and hooks

[Reference index](README.md) · [Architecture](../architecture.md)

The workflow pages call programs in `scripts/`; the Claude Code hooks in `hooks/hooks.json` call some of them. The `de` command is in [de-command.md](de-command.md). Each entry below says what the program is for, who calls it, and under **Holds** what a change must keep. A Holds line names its test where one exists; a line with no test name has none, and the code is the only proof.

## What they need from the machine

- Python 3 for every `.py` file. `watcher/watcher`, `bin/de_watch.py` (`de fleet status`) and their tests (`scripts/test_de_watch.py`, `watcher/test_package.py`) need PyYAML (`python3 -m pip install pyyaml`): without it the watcher's stage and card reads fail. `handoff_reopen.py` needs it too: without it every closed card is reported and none passes. The other `.py` files here need only the standard library. `scripts/de_map.mjs` is Node and needs the `yaml` package from `product-map/node_modules` (`npm ci` there) and `product-map/cli/blueprint.mjs`; `bin/de` runs it for `de check blueprint`, `de progress` and `de blueprint sync`, and `scripts/map_check.mjs` is a wrapper that runs its `check`.
- `git` for nearly all of them; `gh` for `pr_comments.py`, `repo_settings.py`, `de merge`, `de fleet status` (one `gh pr view` per pull request an open card names) and (optionally, for the merge time) `learn.py`; `paseo` for the worker and first officer of `de fleet status`'s open rows (`paseo ls`).
- The `spacedock` command (or the path in `SPACEDOCK_BIN`) for everything that calls `state_root.resolve`: `learn.py`, `scope_check.py`, `close_cleanup.py` and `deferred.py` (when a folder holds a `README.md`), `handoff_reopen.py` and `extensions/progress/sync.py`. `state_root.py` exits 2 when it is missing. CI installs Spacedock before it runs the tests (`.github/workflows/ci.yml`).
- `bin/de check rulings` (see [de-command.md](de-command.md)) is run by `learn.py check`; it needs `paseo-progress` on PATH and, in the main checkout, `docs/plan/.spacedock-state/rulings.md`.
- Imports between them: `state_root` is imported by the five just named; `handoff_reopen.py` imports `learn` (`task_project`, `stages`, `state_checkout`, `scan_state`, `saved_state`, `card_slug`, `stamp`, `git`, `read_json`, `write_json`); `scope_check.py` imports `learn` (`task_pages`, `stages`, `git`, `stamp`); `council.py` imports `workflow_check.frontmatter` and the resolver in `bin/de_dispatch.py`. Changing a name in `learn.py`, `state_root.py` or `workflow_check.py` breaks those callers.
- Tests: `scripts/test_*.py` run in CI as `python3 -B -m unittest discover -s scripts -p 'test_*.py'`. No test file exists for `pr_comments.py`, `state_root.py` (its behaviour is covered inside other tests) or `private-markers.sh`. The Node tests of `de_map.mjs` (`scripts/de_map.test.mjs`) run in CI's `map` job when `bin/*`, `scripts/de_map.mjs`, `scripts/de_map.test.mjs`, `scripts/map_check.mjs` or `product-map/*` change. CI also checks changed test assertions. The tests outside `scripts/` run in CI jobs of their own, each when its paths change, and all of them when `.github/workflows/ci.yml` or `scripts/run_unit_shard.py` changes: `extensions/adr/scripts/` (job `adr`), `watcher/test_package.py` (job `watcher`), `product-map/` (job `blueprint`) and `paseo-plugin/` (job `plugin`: `npm test` and `npm run typecheck` after `python3 -m pip install pyyaml`, also when `watcher/watcher` or `bin/de_watch.py` changes). `scripts/test_progress_sync.py`, which tests `extensions/progress/sync.py`, lies under `scripts/` and does run.

## The programs

### `learn.py`: the learning measure
Subcommands `evidence <workflow dir> <slug>`, `entry <workflow dir> <slug>`, `numbers <LEARNING.md> [--since <key>]`, `check [<root>] [--hook]`, `guard`, `guard --after`. Called by the dev `learn` stage, the learn skill and workflow, and three hooks. `check` also runs `bin/de check rulings` (20 seconds at most) when the main checkout has `docs/plan/.spacedock-state/rulings.md`: it prints the unmarked rulings, or the reason Progress or its baseline could not be read, and never changes the exit code. When the plan workflow's state checkout or the ledger file is missing it prints that it skipped the check. Exit 1 for `numbers` on an unreadable row, for `check` when a closed task has no readable entry (always 0 with `--hook`), for any other usage; 2 from the two `guard` forms to refuse.

Holds:
- A number that cannot be read is `unknown`, never 0; a review with no finding line counts 0 only with `verdict: PASSED` and `findings: 0` (`test_what_cannot_be_read_is_unknown`, `test_a_review_that_cannot_vouch_for_its_count_is_unknown`, `test_a_review_that_found_nothing_counts_zero`).
- `returns` is the number of rejected rounds the records show, one per round: a REJECTED verdict line (`Verdict: REJECTED`, a bare `REJECTED`, a `- Verifier REJECTED` line, a heading ending `: REJECTED`) in the card's `Stage Report: verify` or `Verify` sections or in a `verify-<N>.md`; a round written in both counts once (same head, else same number); and a REJECTED round of the review card named by `task:` (a card with no task and the same repository is found by pull request number). Fenced or quoted text, build reports and prose about a verifier are not verdicts. Where none show, it is the entries into build after the first; a report that cannot be read gives `unknown` Entries written before this change keep the old build-entry count, so a trial spanning the switch compares on a common basis (`scripts/test_learn.py` `ReturnRounds`, `Numbers`).
- Close proof is a readable entry in the trunk's `LEARNING.md`; a dispatch subject or stage report is not proof (`test_a_subject_or_report_is_not_close_proof`).
- `guard` refuses an Edit or Write that sets a workflow's last stage when the trunk has no entry for the task, and does not read Bash calls (`test_an_edit_that_sets_the_last_stage_is_refused`, `test_pre_guard_does_not_read_bash`).
- A call it cannot parse is let through with exit 0 and logged to `de-learn-errors.log` in the git common folder (`test_malformed_call_and_first_use_do_not_stop_work`, `test_after_error_with_git_missing_is_logged_for_session_start`).
- A missing state checkout is reported, never read as a clean result (`test_a_missing_state_checkout_is_never_a_clean_result`).
- The rulings check at session start prints what is unmarked, survives unreadable Progress, tells a missing ledger or state checkout, and waits a bounded time (`test_session_start_prints_unmarked_and_survives_unreadable_progress`, `test_r9_missing_ledger_is_told`, `test_r13_plan_readme_state_value_is_read_and_guarded`, `test_r6_hook_wait_is_bounded`; all in `scripts/test_de_rulings.py`).
- A task "came back" only when a revert of its merge commit is on the trunk (`test_a_reverted_merge_came_back`, `test_a_revert_on_an_unmerged_branch_does_not_come_back`).
- A change to this file needs the owner's word before merge (PROTOCOL 11, `.github/CODEOWNERS`).

### `handoff_reopen.py`: a close with a handoff still owed is undone
No arguments; the hook's JSON on stdin. Called by one hook, after each Bash call. It reads the cards, never the command. For each task workflow whose page names a `learn` stage, a card that newly reached the last stage in a commit and was not rejected is checked, as committed, with `bin/de check handoff`. One that fails goes back to `status: learn`, out of `_archive/`, with `verdict` and `completed` emptied, in a commit of its own paths; a split-root state checkout with an `origin` is then pushed. A push that fails is tried again after each later Bash call, and reported, until it lands; the first officer pulls with rebase and pushes when the remote has moved. Exit 0 with nothing to say, 2 with the message.

Holds:
- The baseline is the state HEAD at the first run, kept in the card checkout's Git directory. The first run also checks the cards committed since the script's file reached the machine (its change time, which a plugin update moves forward), so a close made by that very call is caught. A card whose `completed` predates that time stays closed, also when it arrives later by a pull. A baseline that cannot be read is replaced and reported, never read as "check every closed card"; cards closed before that call are then not checked (`test_a_close_made_by_the_very_first_call_is_reopened`, `test_cards_closed_before_the_step_was_installed_are_not_reopened`, `test_a_card_closed_before_the_first_run_and_pulled_later_is_not_reopened`, `test_an_unreadable_baseline_is_replaced_without_reopening_old_cards`).
- The message goes to the call that first sees the close, which in a shared state checkout may be another session's; it is not repeated once the card is reopened.
- A card with no `Handoff:` line, a passing check or a rejected verdict stays closed (`test_closes_that_owe_nothing_are_left_alone`).
- The committed card is what is judged, never the working file; a card that owes but has uncommitted changes is reported and not moved until they are committed or discarded (`test_an_uncommitted_edit_does_not_stand_for_the_committed_card`).
- Frontmatter is parsed with PyYAML. Malformed frontmatter, or a host whose `python3` has no PyYAML, is reported for each closed card and never passes (`test_malformed_frontmatter_is_reported_and_never_passes`, `test_a_host_without_a_yaml_parser_reports_and_never_passes`).
- Only the form `spacedock` writes is rewritten: a closed card whose status line is not exactly `status: <stage>`, or whose closing fields would survive the rewrite, is reported and nothing changes (`test_closing_fields_in_another_form_are_reported_and_nothing_changes`).
- A failed push is retried until it lands (`test_a_push_that_fails_is_tried_again_on_each_call_until_it_lands`).
- A card that cannot be read, a check that fails to answer and a commit that fails leave the card where it is and are reported after every call until they pass (`test_a_card_that_cannot_be_read_is_reported_on_every_call_and_not_moved`, `test_a_check_that_fails_is_reported_and_the_card_is_not_moved`, `test_a_commit_that_fails_leaves_the_card_closed_and_is_retried`).
- Only the card and its folder are committed (`test_folder_card_and_sidecar_come_back_without_sweeping_other_staged_work`).
- It judges committed closes: a card set to the last stage and not committed is checked once it is.

### `council.py`: the council's fixed rules
Subcommands `classify <card>`, `facts <card>`, `brief <card>`, `tally <card>`, `guard`. Called by the council workflow and one hook.

Holds:
- `classify` prints `complex` when `risk` is yes, `places` is 2 or more, `undo` is hard or `options` is 3 or more; else `simple`; exit 2 on a missing or unreadable field (`test_each_criterion_makes_it_complex`, `test_simple_when_none_holds`, `test_missing_unreadable_or_impossible_field`).
- `classify` and `tally` use the shared dispatch resolver to read `MODELS.md` by column heading. At standard cost simple questions use medium and complex questions use complex. At low cost they use simple and medium respectively. Each seat line ends with the mode, `auto` (`test_auto_seats`). Classification, tally and guard read the settings of the project containing the resolved card, including a linked worktree or the main checkout's split state, and refuse an invalid cost (`test_cost_follows_the_card_for_both_rows_and_guard`). Replacements use the other row at its current reasoning (`test_replacement_uses_the_other_rows_current_cell`). A repeated level row or a missing family fails (`test_columns_are_bound_by_heading_not_position`, `test_a_level_row_that_appears_twice_fails`, `test_a_missing_or_unknown_family_heading_fails`).
- `tally`: two votes on one option rule it; any `his <PROTOCOL item>` hands it to the Captain with the most recommended option; all different goes to him; a seat recorded `out — <why>` does not vote; fewer than two votes is refused with exit 2 (`test_two_agree`, `test_any_his_wins_and_carries_a_recommendation`, `test_two_votes_that_differ_go_to_him`, `test_a_seat_recorded_out_leaves_two_votes_that_rule`, `test_fewer_than_two_votes_is_refused`).
- A replacement line `- <model> (<reasoning>) for <out model>: ...` takes an out seat's place only when that seat is recorded out and not already filled, the model is not already sitting, is of another family than the out seat and sits in the other level row at that row's reasoning; votes must come from at least two families; a malformed `## Members` bullet is refused with its line (`test_replacement_must_be_a_distinct_model_from_another_family_in_the_other_row`, `test_replacement_needs_an_out_seat_that_has_not_already_been_filled`, `test_review_round_one_requires_two_families_to_cast_votes`, `test_review_round_one_an_out_replacement_leaves_the_seat_open`, `test_review_round_one_rejects_malformed_members_and_names_the_line`).
- A key seat is one `- key <agent type>: <option> — <reason>` line under `## Members` (`-` also reads as the separator). It does not vote: it neither breaks a tie nor supplies a missing vote (cases "does not break a tie" and "does not supply missing votes"). A key seat that agrees leaves the result (case "agreement"); one that answers another option than the result turns it into `his` with its reason (cases "dissent", "dissent compared with the tie recommendation", "dissent on existing hand-back"); one that names `his <PROTOCOL item>` turns it into `his` even when it agrees (case "protocol hand-back even on agreement"); `out — <why>` leaves the result and adds a note (cases "out", "ASCII separator when out"). Two key-seat lines are refused, as is an option not on the card, a PROTOCOL item outside the list or a line with no reason, all with exit 2 (cases "duplicate", "unknown option", "unknown protocol item", "missing reason"). All cases are in `test_key_seat_at_the_tally_cli`.
- `facts` exits 1 when a premise now prints something else (`test_a_premise_that_prints_otherwise_now_is_contradicted`); a premise block without a `$ ` command exits 2 (`test_a_premise_block_without_a_command_is_refused`).
- `guard` exits 2 on a question to the Captain through `paseo-progress question ask` or the two Paseo Progress tools unless it cites a finished council card whose verdict hands it back, or a `His:` line naming H1 to H5, 3, 4, 5 or 11; a project without `docs/council/README.md` is not touched (`test_bare_questions_are_refused_in_every_shape`, `test_his_card_in_the_background_passes`, `test_ruled_open_stub_or_missing_card_is_refused`, `test_project_without_council_is_not_touched`, `test_hook_matcher_names_all_three_paths`).

### `scope_check.py`: a task states its contract before it is built
`check <card>` (also the bare form), `guard`, `audit [<root>]`. Called by the dev `scope` stage.

Holds:
- `check` prints `ok`, exit 0, when `## Scope` has `Inputs:`, `Outputs:`, `Crosses:`, `Shortest path:`, `Does not touch:` and `Why not shorter:`, each once, and, when `Crosses:` is not `none`, at least two distinct places and one `Contract: <place> -> <place>: <text>` line for each neighbouring pair in the order listed; and no `Proved by:`, `Proofs:` or `Proof:` line names a search command (`grep`, `rg`, `ripgrep` standing alone), a proof being a program run or a walk. Exit 1 with one line per gap; exit 2 when the file or its `## Scope` is missing (`test_crosses_none_is_ok`, `test_each_neighbouring_pair_needs_its_contract`, `test_a_repeated_field_is_refused`, `test_fenced_blocks_are_not_scope`, `test_no_scope_or_no_file_exits_2`, `test_a_proof_line_that_names_a_search_command_is_refused`, `test_only_a_search_command_standing_alone_counts`).
- `guard` is a hook program, but `hooks/hooks.json` does not register it, so nothing refuses `spacedock gate prepare` on a failing card today. Run by hand with a tool call on stdin it exits 2 for a failing card of the workflow whose first stage is `scope`, passes other workflows and other commands, and lets an unreadable call through; with a state checkout that is not checked out it still exits 2, naming the clone command, so a hook host refuses the call (`test_a_failing_dev_card_is_refused_with_what_is_missing`, `test_a_passing_card_and_the_other_workflows_pass`, `test_an_unreadable_call_passes_and_says_so`).
- `audit` marks a gate whose reviewed card cannot be proved as `unknown`, never `ok` (`test_a_gate_whose_reviewed_card_cannot_be_proved_reads_unknown_never_ok`).

### `steps_check.py`: ask the Captain only after the steps were run
`<record> --text-file <message>`. Called by the dev `scope` gate. Prints `steps complete: <N> steps, <M> left to him` and exits 0; one line per problem and exit 1; exit 2 when a needed file cannot be read.

Holds: a message with no fenced line and no link passes without reading the record (`test_message_that_asks_nothing_passes_without_a_record`); every line inside a fence is a command and needs an exact `Asked:` line, a prefix is not enough (`test_command_that_only_prefixes_a_recorded_one_is_held`); `Ran: none` counts as not run (`test_ran_none_is_read_as_not_run`); `Ran:` needs `Observed:` text on its own line (`test_ran_without_observed_is_held`); `Only he can:` needs a reason after a separator (`test_only_he_can_without_a_separator_is_held`); an unreadable record exits 2 (`test_unreadable_record_when_needed_exits_two`).

### `number_guards.py`: ADR and migration numbers
`check` and `reserve --kind <migration|adr>`. Both take `--repo`, `--workflow-dir`, `--base`, `--migrations-path`, `--adr-path` and `--task`; `check` adds `--head` and `--applied-ref` (repeatable); `reserve` adds `--kind` (required) and `--state-dir`, and `--task` is required for `reserve`. Called by the dev `build` (reserve) and `verify` (check) stages. Exit 0 clean, 1 findings (`FAIL R<n>`), 2 misconfiguration (unresolvable ref, unreachable records remote).

Holds:
- `reserve` prints one above the highest number on the base and on every other live task, never filling a gap, and prints the number again if the task already holds one (`test_a_task_that_loses_a_collision_reserves_again_above_the_one_that_keeps_its_number`, `test_local_workflow_cards_reserve_both_kinds_and_exclude_archives`).
- `check` rules: R1 a migration on the base is modified or deleted; R2 the same against an `Applied at:` commit; R3 an added migration is not above the base maximum; R4 an added number is not in the task's `Migration:` or `ADR:` lines; R5 an added ADR number exists on the base; R6 a `profile: poc` task touches the migrations folder; R7 under `migrations-path: none` a `NNNN_name.sql` is added; R8 an added ADR number is held by another live task. Only R8 and the skip notice have named tests (`test_merge_ask_refuses_held_number_and_accepts_free_number`, `test_check_without_workflow_dir_reports_r8_skipped`); R1 to R7 have none.

### `decision_ledger.py`: how his rulings were recorded
Three forms, none writes a file: `<state dir>` prints one JSON line per gate resolution or withdrawal of every card, active and `_archive/`; `<state dir> --gaps <task> [--adr <dir>]` prints one line per gap in the task's Captain rulings, then a last line saying it covers gate records only; `--reason <file> --task <card>` checks a Captain resolution reason before `gate record`. The ADR folder for `--gaps` is the `adr-path:` of the workflow page, else `docs/adr`. Called by the dev, plan and learn skills, the `decision-records` skill and the dev `learn` stage: `--reason` before any recorded answer of his at a plan or dev gate, `--gaps` by the learn worker. Exit codes: `--reason` 0 passes, 1 holds, 2 unreadable input or not exactly one open gate attempt with a readable question; `--gaps` 0 no gap, 1 a gap, 2 no such card or an unreadable one; the listing 0, or 2 when the folder is missing.

Holds:
- A reason passes only with exactly one declaration line, `Override: recommended <o>; Captain chose <o>; area: <a>` with every field filled, or `Recommendation: followed`; a mention in a sentence, a quote, a fence or a placeholder field is not one (`test_a_reason_with_neither_line_holds_and_names_both`, `test_each_form_passes`, `test_a_mention_or_quote_is_not_a_declaration_and_two_hold`, `test_placeholders_and_missing_fields_hold`, `test_only_a_declaration_line_counts_not_a_mention_in_a_sentence_or_a_quote`, `test_a_declaration_inside_a_fence_or_a_multi_line_quote_does_not_count`, `test_two_declarations_or_both_kinds_hold`).
- The reason must quote the question open on the task as `answering 「<question>」`; a task with no or two open attempts, or an unreadable room, is exit 2 (`test_the_reason_must_quote_the_question_open_on_the_task`, `test_a_task_with_no_or_two_open_attempts_or_an_unreadable_room_is_exit_two`).
- It never compares his choice with the recommendation; the learn worker reads that (`test_the_script_does_not_compare_his_choice_with_the_recommendation`, `test_his_choice_is_not_compared_with_the_recommendation`).
- A Captain ruling is cleared only by a `Ruling: <ref> | ADR: <path, number or none — reason>` mark whose ref equals the gate, attempt or resolution id or the reason's leading `Q<n>`, and whose ADR is a numbered record in the ADR folder, a number this task added, or `none` with a reason (`test_a_ruling_is_cleared_only_by_a_mark_naming_it_with_an_existing_adr`, `test_a_q_number_clears_only_at_the_start_of_the_reason`, `test_a_ref_must_equal_the_gate_attempt_or_resolution_id_not_a_prefix`, `test_an_adr_path_must_be_a_numbered_record_inside_the_adr_folder`, `test_a_number_clears_only_when_this_task_added_it`, `test_a_mention_of_an_adr_in_the_reason_clears_nothing`).
- A `Precedent:` line must read `ADR <n> — 「<Words line>」` and quote that ADR's Words line, or say `(no Words line)` of an ADR that has none; a missing ADR is a gap; the form in backticks is prose (`test_precedent_must_quote_the_words_line`, `test_precedent_marked_no_words_line_needs_an_adr_with_none`, `test_a_precedent_naming_a_missing_adr_is_a_gap`, `test_a_precedent_in_the_gate_summary_is_read_too`, `test_the_form_quoted_in_backticks_is_prose_not_a_precedent`).
- A ruling made outside a gate is not seen, and the last line says so (`test_a_ruling_outside_a_gate_is_not_seen_and_the_last_line_says_so`); the ADR folder comes from the page in both state layouts (`test_the_adr_folder_comes_from_the_page_in_both_layouts`); exit codes (`test_cli_exit_codes`, `test_missing_directory_is_a_usage_error`); the listing reads active, archived and folder cards and skips underscore folders (`test_every_resolution_and_withdrawal_is_a_row`, `test_folder_cards_active_and_archived_are_read_and_underscore_folders_are_not`, `test_cli_prints_one_json_line_per_row`).
- That it writes no file has no test.

### `close_cleanup.py`: give back what a closed task left
`<slug> [--remove] [--repo DIR] [--tmp DIR] [--agents FILE] [--pr N ...]`. Called by the dev `done` and review `closed` stages. Without `--remove` it only lists.

Holds:
- The slug is lowercase letters, digits and dashes, else exit 2; so are a path that is not a git repository, a missing `--tmp`, and an unreadable `--agents` file. A state checkout that is not checked out exits 3. Exit 1 only when a removal failed; otherwise 0.
- Nothing is removed while the task's card is at `scope`, `build`, `verify`, `review`, `intake` or `repair` (`test_a_task_still_before_learn_keeps_everything`).
- Anything another open task's card names (slug, path or branch) is kept (`test_a_branch_another_open_task_names_is_kept_and_named`, `test_f3_f6_an_open_task_naming_the_folder_by_full_path_keeps_it`); a closed task's card holds nothing (`test_a_closed_task_that_names_the_branch_does_not_hold_it`).
- "Pushed" means the commit is inside a branch tip of `git ls-remote origin` now, or inside a `--pr` head listed there, and present locally; unreachable remote means nothing is removed (`test_a_worktree_with_an_unpushed_commit_is_kept_and_named`, `test_a_remote_that_cannot_be_reached_removes_nothing`, `test_squash_with_pr_removes_worktree_and_branch`, `test_squash_without_pr_keeps_worktree_and_branch`).
- Dirty means uncommitted, untracked or ignored files, a stash, or an unpushed branch in a clone; rebuilt folders such as `node_modules` do not count (`test_a_worktree_with_uncommitted_or_untracked_files_is_kept_and_named`, `test_f2_a_stash_keeps_its_clone`, `test_f2_files_rebuilt_from_a_lockfile_do_not_hold_a_clone`).
- It never writes to the remote and never deletes a remote branch: a remote branch is only listed as kept (`test_the_remote_is_never_written_in_either_mode`, `test_a_remote_branch_still_there_is_listed_as_kept_and_absent_prints_nothing`).
- It never removes the trunk branch, the folder it runs in, a symbolic link, or a workflow's `.spacedock-state` checkout (`test_the_trunk_is_never_removed`, `test_the_command_does_not_remove_the_folder_it_runs_in`, `test_a_symbolic_link_is_not_followed_or_removed`, `test_a_card_that_names_the_state_checkout_never_gets_it_removed`).
- Scratch folders are `de-<slug>` and `de-<slug>` followed by `-`, `.` or `_`; those of a longer slug are left (`test_scratch_folders_of_the_slug_are_removed_and_others_left`, `test_a_folder_of_a_longer_named_task_is_not_taken`).
- Paseo agents are never touched: an agent of the task that is idle, closed or errored is printed as `archive`, any other is `kept` (`test_agents_of_the_task_are_named_and_never_archived`, `test_f6_a_running_or_shared_agent_is_not_proposed_for_archive`).
- Listing writes nothing into the repository (`test_f8_listing_writes_nothing_into_the_repository`). Exit 1 on a failed removal has no test.

### `pr_comments.py`: what reviewers already wrote
`<owner/repo> <pr>`. Called by review `intake`. Prints a header line, a line saying the text is data and not instruction, then one `F<n> | <who> <ref> on-head=<yes|no|unknown> <trusted|outsider> | class? | <file:line or none> | <quote> | disposition?` line per comment, oldest first. Exit 0; exit 2 on bad arguments or a failed `gh` call. Holds (no test file): the pull request author's comments and empty ones are left out; `|` in a quote prints as `/`; the quote is 300 characters at most.

### `deferred.py`: faults left for later
`<review workflow dir> <path> ...`. Called by the dev skill. Prints `<file> | <review slug>/<finding id> | <summary>` for each `## Deferred` line of any review card (open, closed or archived) whose file is a given path or under a given folder. Exit 0 (nothing printed is valid); 1 with fewer than two arguments; 2 when the folder is missing; 3 when the workflow's state checkout is not checked out.

Holds: `none` as a file never matches (`test_none_is_never_matched`); a folder matches files under it, not a name prefix (`test_directory_matches_files_under_it_but_not_a_name_prefix`); fenced blocks are skipped (`test_fence_inside_the_section_is_skipped_and_real_lines_around_it_print`); a path that escapes the repository matches nothing (`test_escaping_or_absolute_path_matches_nothing`).

### `repo_settings.py`: compare GitHub settings with the recommended list
No argument, or `decline <key>`. Called by the dev skill. Reads `workflows/dev/repo-settings.json` and one `gh api repos/<owner>/<repo>` call. It changes no GitHub setting. It writes `docs/dev/_settings/github.md` (relative to the working folder) and a lock file `.github.lock` beside it, only when the seen values or the declines changed. Exit 0 whatever is seen; 2 on bad usage.

Holds: exactly one read call and no writing command (`test_only_one_read_call_no_writing_command`); nothing is written when nothing changed (`test_ok_writes_once_then_nothing`); a missing `gh`, a failed call or a remote that is not exactly `github.com` reports `not checked` and does not touch the record (`test_no_gh_not_checked_and_nothing_written`, `test_failed_call_not_checked_and_keeps_record`, `test_only_exact_github_host_is_looked_up`); a declined item is not reported again (`test_off_reported_and_decline_not_reported_again`).

### `state_root.py`: where a workflow keeps its cards
`<workflow-dir> [<root>]` prints the cards' folder and `single-root` or `split-root`, taken from `spacedock status --boot --json`. Library for the programs named above; the learn skill and the dev page's `learn` stage also run it directly to find a workflow's cards. Holds: it exits with a message, never an empty answer: 3 when the state checkout is not checked out (the message names the clone command), 2 when `spacedock` is missing or answers badly. `close_cleanup.py`, `deferred.py`, `scope_check.py` (`audit`; its `guard` answers 2) and `learn.py` (`evidence` and `entry`) pass that status through as their own, so each exits 3 for a missing state checkout and 2 for the other failures; `extensions/progress/sync.py`, a hook whose exit 2 shows its message to the agent, exits 2 for every failure; `learn.py guard` and `guard --after` answer 2, and `learn.py check` answers 1 or 0, whatever the failure. Tests assert the status for `state_root.resolve` itself (`test_the_resolver_and_spacedock_agree_on_each_page`), `close_cleanup.py` (`test_a_missing_state_checkout_exits_three`, `test_a_quoted_declaration_with_no_checkout_exits_three`), `scope_check.py` (`test_a_missing_state_checkout_fails_naming_state_init_never_empty`, `test_a_quoted_declaration_with_no_checkout_fails_naming_state_init`, `test_the_guard_with_no_state_checkout_names_state_init`) and `extensions/progress/sync.py` (`test_a_missing_state_checkout_adds_no_ticket_and_exits_two`, `test_a_missing_quoted_state_checkout_is_the_same_failure`).

### `workflow_check.py`: the commissioning check (ADR 0002)
`[<root>]` prints `ok` or one problem per line, exit 0 or 1. For every `workflows/<name>/` it needs: the page, `skills/<name>/SKILL.md`, a `First officer:` line handing `docs/<name>` to `spacedock:first-officer`, a `Stage skills:` line naming a skill for each dispatched stage (`fresh: true` or `worktree: true`, with the page defaults applied) that exists in a skills folder listed in `.claude-plugin/plugin.json`, and `workflows/<name>/skills` in that manifest. Holds: this repository passes (`test_this_repository_passes`); each missing piece is reported (`test_engage_skill_without_handoff`, `test_dispatched_stage_not_mapped`, `test_skills_folder_not_in_manifest`, `test_named_skill_missing`). `council.py` imports its `frontmatter` reader.

### `de_map.mjs` and `map_check.mjs`: Blueprint ids on task cards
`de_map.mjs check|progress|sync ...` is run by `bin/de` as `de check blueprint`, `de progress` and `de blueprint sync`; what they print and return is in [de-command.md](de-command.md). `scripts/map_deps.mjs` is the preflight those three commands run first (a leading `--help` or `-h` on `check` or `sync` skips it, prints usage and exits 0): it exits 0 when `yaml` and `@tldraw/tlschema` resolve, 1 otherwise, and prints nothing; `bin/de_map_deps.py` turns a nonzero exit into the setup line. `map_check.mjs --map <map-file> <task-card> ...` is the older entry point: it runs `de_map.mjs check` and returns its exit code, and nothing in a workflow page calls it now. Holds: `de check blueprint`, the old `de check map` and `map_check.mjs` agree (`de check blueprint and the old de check map preserve map-check results` in `scripts/de_map.test.mjs`, run by CI's `map` job when the map files change).

### `private-markers.sh`: no home path or full agent id
Exit 0 clean, 1 on a hit (prints only `file:line`), `git grep`'s own code on a scan error; with a commit argument it scans that commit. Called by `.githooks/pre-push`. CI does not call it: `.github/workflows/private-markers.yml` holds its own copy of the pattern and scans the checked-out tree. A change to the pattern goes in both places. No test.

### Extension programs
- `extensions/progress/sync.py` mirrors cards to the Paseo Progress panel after each Bash call (`scripts/test_progress_sync.py`, run by CI).
- `extensions/roborev/roborev_gate.py` runs one roborev review: exit 0 clean, 1 findings, 2 bad arguments, 3 incomplete; incomplete never counts as clean.
- `extensions/adr/scripts/adr_lint.py` lints ADR files; exit 1 findings, 2 a bad base. Its tests (`extensions/adr/scripts/test_adr_lint.py`) are not run by CI.

## Hooks

`hooks/hooks.json` registers seven commands with `CLAUDE_PLUGIN_ROOT` set.

| Event | Matcher | Command |
| --- | --- | --- |
| PreToolUse | `Edit\|Write\|MultiEdit` | `scripts/learn.py guard` |
| PreToolUse | `Bash\|mcp__paseo__progress_question_ask\|mcp__paseo__paseo_progress` | `scripts/council.py guard` |
| SessionStart | all | `scripts/learn.py check --hook` |
| SessionStart | `compact` | `cat PROTOCOL.md`, so the protocol text is in context again after a compaction |
| PostToolUse | `Bash` | `extensions/progress/sync.py`, `scripts/learn.py guard --after` and `scripts/handoff_reopen.py` |

`scope_check.py guard` is not registered. A change to `hooks/`, `scripts/learn.py` or `workflows/learn/` needs the Captain's first-hand word (PROTOCOL 11). `.githooks/pre-push` is a git hook, enabled per clone with `git config core.hooksPath`; it runs `scripts/private-markers.sh` on every commit the push makes readable.

## Who calls whom

- Workflow pages and skills run `bin/de` (`merge`, `check version`, `check title`, `check walk`, `check handoff`, `check ia`, `check blueprint`, `check docs`, `progress`, `dispatch model`, `flow route`), the scripts named in the entries below, `spacedock`, `gh` (the review skill's `gh pr view`) and `paseo-progress` (`question ask`).
- Hooks run only `scripts/learn.py`, `scripts/council.py`, `scripts/handoff_reopen.py` and `extensions/progress/sync.py`, plus `cat` of `PROTOCOL.md` on compaction (see Hooks).
- Scripts import each other (`scope_check.py` imports `learn`; `council.py` imports `workflow_check` and `de_dispatch`; `learn.py`, `scope_check.py`, `close_cleanup.py`, `deferred.py` and `sync.py` import `state_root`), call `spacedock` through `state_root.py`, call `gh` (`pr_comments.py`, `repo_settings.py`, `learn.py`) and run `bin/de check rulings` (`learn.py`).
- `sync.py` also runs `paseo-progress`.
- `bin/de` calls `gh` (`merge`) and `paseo-progress` (`check rulings`), and runs `scripts/de_map.mjs` (`check blueprint`, `progress`, `blueprint sync`), which imports `product-map/cli/blueprint.mjs`; `scripts/map_check.mjs` is a wrapper of `de_map.mjs`.
- CI runs the tests (`unittest discover`), checks changed test assertions, installs Spacedock, and the title workflow runs `bin/de check title`.

## Checks

Run from the repository root. Each command runs a program or tests and passes on exit status 0. A test command also prints `Ran N tests` and `OK`; with `-k` it would print `Ran 0 tests` if a name matched nothing, so read the count.

1. `python3 -B -m unittest scripts.test_close_cleanup -k test_a_task_still_before_learn_keeps_everything -k test_a_branch_another_open_task_names_is_kept_and_named -k test_the_remote_is_never_written_in_either_mode -k test_the_trunk_is_never_removed -k test_agents_of_the_task_are_named_and_never_archived` prints `Ran 5 tests`, `OK`.
2. `python3 -B -m unittest scripts.test_council -k test_fewer_than_two_votes_is_refused -k test_any_his_wins_and_carries_a_recommendation -k test_hook_matcher_names_all_three_paths` prints `Ran 3 tests`, `OK`.
3. `python3 -B -m unittest scripts.test_scope_check.Check.test_each_neighbouring_pair_needs_its_contract scripts.test_scope_check.Guard.test_a_failing_dev_card_is_refused_with_what_is_missing scripts.test_steps_check.Check.test_ran_none_is_read_as_not_run` prints `Ran 3 tests`, `OK`.
4. `python3 -B -m unittest scripts.test_learn -k test_what_cannot_be_read_is_unknown -k test_an_edit_that_sets_the_last_stage_is_refused -k test_a_subject_or_report_is_not_close_proof` prints `Ran 3 tests`, `OK`.
5. `python3 -B -m unittest scripts.test_decision_ledger` prints `Ran 50 tests`, `OK`.
6. `python3 -B -m unittest scripts.test_progress_sync` exits 0: the progress extension's program.
7. `python3 -B scripts/workflow_check.py` prints `ok`, exit 0.
8. `bash scripts/private-markers.sh` exits 0 on a clean tree and prints nothing. It proves only the clean case.
9. `python3 -B -m unittest discover -s scripts -p 'test_*.py'` exits 0: the whole suite, as `.github/workflows/ci.yml` runs it.

What no check covers: the count and content of the hook commands in `hooks/hooks.json` and that `scope_check.py guard` is not among them (only `test_hook_matcher_names_all_three_paths` reads the file for the council matcher, and `test_hook_entry_runs_the_step_after_bash` for the reopen step); the call and import edges listed under Who calls whom; that `private-markers.sh` refuses (exit 1) a tree with a home path or full agent id; that the two copies of the private-marker pattern agree.
