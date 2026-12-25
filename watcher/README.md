# Watcher

Install the program from the private base plugin with Python 3 on macOS or Linux.
Choose a program directory and use the package-root path:

```sh
python3 -B "<package>/watcher/install.py" --program-dir /absolute/program-dir
/absolute/program-dir/watcher list
```

There are two kinds of installation and no third.

- Told no `--instance-dir`, the install keeps its settings in `~/.config/delegated-engineering/watcher`
  and its state in `~/.local/state/delegated-engineering/watcher`, the same two folders for whoever
  installs, so a reader such as a panel needs no setting to find them. Nothing about them is the
  caller's to choose. The first install makes them, private, mode 0700. An update makes no folder: it
  goes on only if the installation's record is exactly these two folders as they resolve for this home,
  and both are there, private and usable by their owner. A folder that has become a link to somewhere
  else, a record made under another home, and a folder that has gone are refused.
  This kind keeps no copy of the watcher program. Its launcher runs `<package>/watcher/launch.py`, which finds the
  Claude plugin that is installed now (`~/.claude/plugins/installed_plugins.json`, the one user install, at an
  absolute path) and runs the watcher inside it. So updating the plugin updates the watcher at its next pass, and
  every plugin update is a change to the running watcher: read `watcher list` afterwards. A list that cannot be
  read or holds an entry it does not understand, two user installs, a path that is not absolute and a listed copy
  with no watcher stop the watcher with the reason, and so does no user install at all. The installer refuses in
  the same cases. A copy of the plugin in Codex is not run: a machine with the plugin in Codex alone uses the
  other kind of installation.
- Told `--instance-dir`, the install keeps its state in `<instance-dir>/state`, as it always has, and an
  update must name the same directory. A reader that looks only in the fixed folders does not see such
  an install, nor a copy of the program run without the installer, which keeps to its own folder.

Whichever copy starts a pass, one pass runs at a time: the state folder holds the lock (`tick.lock`), and a
start that finds it held skips. `heartbeat.json` there says when the last pass started and finished, its result
and the program that ran it, and `watcher list` prints that line, so anyone can tell that the watcher is running
and from where.

Run the installer from the new plugin bytes when updating an installation told `--instance-dir`, or when
`<package>/watcher/launch.py` itself has changed. It switches the active program files together and moves no state. After any install, moving the state folder away makes the watcher start
an empty one at its next tick; the installer cannot see that. A first install leaves the watcher
without a schedule or registered watch. Schedule the installed `watcher tick`
entry under the site's existing timer if the operator has that authority.
The entry is the same for macOS launchd and Linux cron.

## Service notices

The watcher writes notice text and its intended recipient and host to
`service-notices.jsonl` in its state directory. The journal uses the watcher identity
and records submissions separately. Keep this file private. A record with
`status: logged` and `queued_at` is recoverable. The timer only adds journal
notices; `notified_at` stays empty until the registered service sender
(below) reads its own message back on the recipient's timeline.

The responsible operator reads outstanding notices with `watcher journal`.
Use `--recipient AGENT_ID` to narrow the queue or `--all` to include reviewed
events. After reviewing an exact notice, use `watcher journal --ack EVENT_ID`
to record the review. Use the notice's ordinary task route for any action and
the existing `watcher ack` for an open watch condition. A journal acknowledgement
records the operator's review by event ID. Actual receipt, authority,
and work completion still need their own task receipts.

To suspend this transport, pause the same watcher timer and retain the journal
and private state. Restore only a watcher revision with the service transport.
Keep earlier alert and acknowledgement records alongside the new journal.

## Stopped work

Each timer pass reads `projects.json` in the settings folder (no file: nothing
happens): a list of `{"root", "notify", "notify_host", "stopped_minutes"}`, with
`root` an absolute project path, `notify` the first officer's Paseo agent ID,
`notify_host` `local` (another host is not woken) and `stopped_minutes` the quiet
time, default 30. An entry may also carry `"workflows"`, absolute workflow
folders, when `spacedock status --boot --json` in the root cannot pick one.

The watcher's Python (the `python3` its installed wrapper runs) needs PyYAML:
the stage flags are read from the workflow page with it. Without it no
stopped-work notice is written, and `alerts.log` shows `STOPPED-WORK-ERROR`
with `no stage flags from the workflow page`.

For each card at a working stage (the card is not archived, has no
`gate-readiness`, and its stage is not one the workflow page's `README.md`
frontmatter flags `initial`, `gate` or `terminal`; and the card is listed by
`spacedock status --next` as dispatchable, or has a `worktree:`),
whose newest activity is older than
`stopped_minutes`, the pass writes one `kind: stopped-work` notice per target to
the journal: each non-archived Paseo agent whose working directory is the card's
`worktree:`, and the first officer named by the `paseo.parent-agent-id` label of an agent in that worktree
labelled `task` with the card's slug (the `notify` agent when none names a live one). Background agents are listed too.
The sender drops a notice whose recipient is no longer one of these. Activity is the newer of the card file's (its path from
`spacedock status --resolve`, so a folder card's `index.md` too) newest commit and the task worktree's `HEAD` commit. A running agent gets no
notice. A notice is keyed by the workflow folder's full path, so two workflows
with the same folder name in one root each get their own. The sender enforces the same backoff when it transmits: one send per
card, target and activity per window, however many notices queued meanwhile. The next notice for the same target and activity waits 30, then 60,
then 120, then 240 minutes; a new commit starts the count again. Cards come
from `spacedock status`; nothing registers a card.

A card may carry three more frontmatter fields. `owner: <seat name>` sends its notice to each live agent labelled
`seat=<seat name>` whose working directory is inside the project root or a linked git worktree of its repository (another registered project that contains the directory wins), ahead of the worker-parent rule and the `notify`
fallback; an owner that is not `[a-z0-9][a-z0-9-]{0,63}` is ignored and logged once. `waiting: <reason> until <ISO time>`
(a full date-time such as `2026-12-10T08:00:00Z`, on one line; the key is read with a YAML parser, so quoted keys and comments are fine, while a block scalar, a value with any line break (Python's `splitlines` set, however escaped), a value continued on another line, a list, a mapping or an empty block is malformed and ignored; every pass reads each card's file itself, decoding only its frontmatter (found as Spacedock finds it: after an optional byte-order mark and empty lines a line of exactly `---` opens it, and the first later line starting with `---` or `...` followed by a space, a tab or the line end closes it; at most 64 KiB counted in bytes before decoding, for every reader of frontmatter, and any error reading or parsing one card makes only that card `unreadable`) and refusing a file that resolves outside the workflow's state folder (such a card, or a damaged one, gets an `unreadable` entry carrying a `cause` category of `read`, `containment`, `size`, `parse` or `missing`, and the rest of the pass goes on; the Spacedock listing drops list and mapping values and fields no other card carries) and writes its decision for each card with a `waiting` key to `waiting-decisions.json` in the state folder, with whether each project was listed this pass, and the panel only shows that file; it says the state is unknown, never stopped, for a card with a `waiting` key when the file is older than two intervals or its project was not listed). A delivered notice is confirmed only when the card revision read before and after the stamp agrees within 5 tries and both reads return a revision; otherwise it is retried on the next pass (a failed Git history read is never a revision, and `card_rev` is never null; a successful read of a card with no commits is recorded as an empty `card_rev`, and the card's first commit then counts as acted). A notice whose card file is archived or removed before confirmation, or whose 24-hour readback window passes, gets a terminal `closed` row (`why` of `card-gone` or `readback-expired`) and is never sent again; the card file path is recorded with the notice so archive and removal are seen for folder cards (`<slug>/index.md`) as for flat ones holds
the card back from stopped-work notices until that time (and drops one already queued). A `worktree:` that is
absolute, contains `..`, leaves the project root or is not in `git worktree list --porcelain` is refused and logged as
`STOPPED-WORK-ERROR`. When a commit of a delivered notice's card file, later than the delivery, leaves it at another stage than at the delivery, with a new `waiting`, or otherwise changed (or when a later commit archived or removed the card), the pass appends an `acted` row (`id`, `slug`, `how` of `status`, `waiting` or `commit`, `time`) to the journal,
once per notice. The watcher makes no GitHub call.

A failing `spacedock` or `paseo ls` is logged in `alerts.log` and the rest of
the pass runs. `alerts.log` is opened without following a link.

## Into the Captain's Progress board

The same pass files what needs the Captain with the `paseo-progress` command (`WATCHER_PROGRESS` names another), run
inside the main checkout of the project (the checkout holding the repository's own `.git`, found with
`git rev-parse --git-common-dir`), with `PASEO_AGENT_ID` and `PASEO_AGENT_CWD` removed from its environment and `PASEO_WORKSPACE_ID` set to the
project's `progress_workspace` (a `wks_` id, a key of the project's entry in `projects.json`; the command shows a run only
to a caller carrying the id it was written under), so the item lands in the Captain's run and no agent's. Set the key by
hand in `projects.json` in the settings folder (`~/.config/delegated-engineering/watcher/projects.json` for the fixed
install), for example `{"root": "/path/to/project", "notify": "<agent id>", "progress_workspace": "wks_0123456789abcdef"}`;
an install run from inside a Paseo workspace fills it from `PASEO_WORKSPACE_ID` for each project that has none. A project
with no key gets nothing written, and `alerts.log` says so once a day:

- a stopped card whose owner cannot be found (the card names an `owner` and no live agent is labelled `seat=<owner>`
  in the project or a linked worktree of it), or whose delivered notice has no valid `acted` record after `unacted_minutes` (project setting,
  default 60), becomes a blocked ticket naming the card, stage, quiet time and owner;
- a council card with `verdict: his`, no `applied_to` becomes a question; only a ruling `decided` within two days is newly filed, and a filed
  question stays until the card is applied or he answers it;
- a schedule in `$PASEO_HOME/schedules` (default `~/.paseo/schedules`) whose latest run failed, whatever its status
  (a failure within two days is newly filed; a filed ticket is never withdrawn for its age), or an active one whose
  `nextRunAt` is 15 minutes past, becomes a blocked ticket in the first registered project's main checkout.

`progress-items.json` in the state folder maps each item to its reference and title, so a later pass adds nothing twice (an open item in the run with exactly
the same title is adopted before anything is filed). Every title is one line, and a ticket he marked skipped is left alone.
Each pass reads the run with `show` first: when the run changed (a reference and title that the run no longer holds),
the item is filed again and the old reference is never used; the watcher never starts a run: where none is shown to the project's workspace (another workspace's, a finished one, or
none) the pass writes nothing and logs `PROGRESS-ERROR` once a day. The
command is started with a `PATH` extended by the usual `node` folders (`~/n/bin`, `~/.volta/bin`, `~/.local/bin`,
`~/.bun/bin`, `/opt/homebrew/bin`, `/usr/local/bin`) when the service's own `PATH` has none. When the
cause clears the ticket is marked done and the question removed, unless the Captain has already answered it. An item
of a project or source that could not be read completely this pass is left as it is. A failed write is logged as
`PROGRESS-ERROR` in `alerts.log`, the rest of the pass goes on, and the item is tried again on the next pass.

## Daily task metrics

On the first pass of each local day the tick starts `watcher metrics run` in the background (it streams transcripts, so
it never holds the tick; a run that has not finished is started again after an hour). For each registered project with
a dev workflow state checkout (`docs/dev/.spacedock-state`, else the only `docs/*/.spacedock-state`) it computes, for every task whose first `entering build` state commit is on or
after `WATCHER_METRICS_SINCE` (default 2026-12-07 00:00 +08:00), the questions to the Captain after build started, total
minutes, his wait, active minutes (total minus wait) and tokens, and writes `metrics-latest.json`, a dated copy and
`report.html` under `state/metrics/<project>-<hash of its root>/`. The page and `metrics-latest.json` are also copied into the project's
`progress-files/task-metrics/`, the only place the Progress panel opens a deliverable from; the folder is created, and the
project should ignore it in git (this repository does, through `.git/info/exclude`; the watcher does not set that up
elsewhere). Nothing else is written into the repository. The page is registered once with `paseo-progress deliverable add ... --kind report` in the run the project's `progress_workspace` is shown; the next
day's run removes the earlier deliverable (its id, title and path are kept in `deliverable.json`) only when the run
still lists that id with that title and path (ids restart with each run), and adds the new one. Like the items
above it never starts a run: with no `progress_workspace`, or no run shown to it (a finished run shows `This run is closed.`), the numbers are still written to the
state folder and the page is not registered, with one `PROGRESS-ERROR` line a day. After the page is published the run adds one Activity line
(`paseo-progress activity add`) with the medians of yesterday's build-start day (`任務指標 12/09（25 件）：開工後問我 0 次｜總耗時
87.9 分｜等我 12.6 分｜工作 65.0 分`, or `任務指標 12/09：當天沒有開工的任務`); a second run on the same local day adds none.

- **His wait** is the union of Progress `question.ask` to `question.answer` intervals and the chat waits: from a main
  first officer turn that ends with a `follow_needs_you` of kind decision, action or review, or with a status block whose
  `等待` line names him (not when it says he is not needed: `無需你`, `不需要你`, `no need for you`), to his next typed message in that session. A turn that also asks through Progress is covered by
  that question. A wait is the task's when the turn names one task's slug or ticket; otherwise it is the day's shared wait,
  cut at local midnight. A Progress question belongs to the task of its own ticket or a slug in its text, else to the task
  the turn that made it names (its ask call is found by the question's title; with no such call, the one call beside
  it), else its ask-to-answer time goes into the day's shared wait. Waits of parallel sessions
  are united, never added.
- **A main first officer session** is a Claude Code transcript under the project root that hands the Captain something
  (a `progress_question_ask`, a `paseo-progress question ask` or a `follow_needs_you`) and holds at least three typed
  Captain messages. A message is the Captain's unless the row is a tool result, meta, a compact summary, carries an
  `origin` (task notices, peer messages), is a sidechain, or starts with a known machine prefix (`MACHINE_PREFIXES` in
  `metrics.py`). A worker that gets one prompt and asks once is not one.
- **Tokens**: dispatched Claude agents from the transcript's `message.usage` (once per message id), subagent transcripts in
  `<session>/subagents/` included. The main first officer's own subagents (its Agent tool: verify and review workers)
  count to the task their dispatch prompt names, else to the shared line; a main first officer session is never also
  counted as a dispatched agent, Codex from the last
  `token_count`, Antigravity from per-step tokens; an agent belongs to a task when its title, else its first prompt,
  names the slug. The main first officer's turns count for a task only when they name that one task; the rest is a
  shared line per day. Figures leave out cache reads. A number that cannot be computed is shown as 缺, never 0.
- **The dispatch ledger**: beside `metrics-latest.json` the run writes `dispatches.jsonl` (one line per dispatched worker that
  began on or after `WATCHER_METRICS_SINCE`, oldest first; each run keeps the lines of earlier runs whose logs the host has since deleted, and a dispatch seen again replaces its line by `id`, keeping the tokens, work order, effort, slug and stage its logs no longer give; a kept line is not re-judged once its source is gone; a kept line that is damaged or incomplete is dropped) and `work-orders/<id>.txt`, the prompt
  the worker was given. A line is `{id, at, slug, stage, provider, model, effort, order_path, tokens, tokens_by_model}`;
  `id` is the provider and a hash of the native id. Both stay in the state folder, never in the repository. Workers are Claude
  subagents (`<session>/subagents/*.meta.json` and `.jsonl`, kept when the transcript's own `cwd` is inside the project)
  and Paseo agents of any provider whose `cwd` names the project, a main first officer session excepted. Codex counts through
  its Paseo agent and rollout; a rollout no Paseo record points to is not listed. For a Paseo agent, the `task` label gives the slug when it names a card, and the `stage` label gives the stage when it is one of the stage words (`build`, `verify`, `review`, `walk`, `try`, `learn`, `screenshot`, `plan`, `shape`, `triage`, `council`). Each field falls back on its own when its label is missing or does not qualify. Claude subagents carry no labels and always take the guess. The guess: the slug is the first hit of a card name in the description (the Paseo title), a `PR <n>` in it that a card's `pr:` equals, a card path in the prompt, a card name in the prompt, a `PR <n>` in the prompt; otherwise `null`. For the stage guess, use the description's first word in lowercase if it is a listed stage word and the next character is neither an ASCII letter, digit, underscore, nor hyphen. Otherwise, use the mapped stage of the first recognized `delegated-engineering:<skill>` in the prompt, or `null` if none matches.
  The model is the one that spent most in the transcript (Codex: the last turn's), else the Paseo record's `config.model`, else
  the subagent's meta `model`, else its `pickedEffortModel`. Effort comes from the subagent's meta `effort` when it has
  one, else the Paseo record's `thinkingOptionId`, else the Codex turn's `effort` (the last turn's); otherwise `null`. `tokens` has the four kinds and `spent` (without cache
  reads); with no readable usage it is `null`, not 0. Each task in `metrics-latest.json` gains `tokens_by_model` (`spent` per
  model, summed from the kept ledger so it survives the host's cleanup; `unknown` when a record names no model; `null` when
  it has none). It overlaps `tokens_agents` and `tokens_fo`, which count the same workers differently: never add them together.
- **Outcome inputs**: each task in `metrics-latest.json` also gains `review_round`, `cost_usd` and `use_rate`; each day and `all` gain `coverage`. Each is `null` when it cannot be computed, never 0.
  - `review_round` is the highest `round:` among the review cards (`docs/review/.spacedock-state`, open and `_archive`, or `WATCHER_METRICS_REVIEW_DIR`) whose `pr:` equals the task card's `pr:` and whose `task:` is the task's slug; when no card names the task, those with an empty `task:`; a card naming another task is skipped (two numberings of review cards share pull request numbers). A card without a numeric `round:` counts for nothing.
  - `cost_usd` adds, over the task's ledger dispatches, input, output, cache-creation and cache-read tokens times the per-million prices of `model-prices.json` (or `WATCHER_METRICS_PRICES`), in USD to four decimals. The ledger holds the four kinds per dispatch, not per model, so a dispatch that names one model is priced and one that names several makes the task `null`. A model without an entry in the table makes the task `null` too, not a partial sum. Cache creation is priced as a 5-minute write; the ledger does not say which lifetime was used. Each entry carries `as_of` and its `source`; only published prices go in, and `unpriced` says why a model is left out (Claude Haiku and the Gemini models today, each with its reason in the file). The figure is what the tokens would cost at list price: a request over a vendor's long-prompt threshold is billed more than its rate here, so a task's cost is a floor.
  - `use_rate` is the share of the task's dispatched tokens (`tokens_by_model`) on dispatches whose `stage` is not one the task's earlier dispatches (by `at`) already had, to three decimals. A task's repeat build, verify or review dispatch counts as repeat. It is `null` when no dispatch has tokens or one that has tokens has no stage.
  - `coverage` is `{tasks_with_tokens, review_round, cost_usd, use_rate, dispatches_with_slug}`: the share of the day's tasks (by build-start day) with a `tokens_by_model`, and with each of `review_round`, `cost_usd` and `use_rate` non-null, and of the day's dispatches (by `at`) with a `slug`; `null` when there are none, so a field that is mostly null shows as a low share. `all` covers every task and dispatch since `WATCHER_METRICS_SINCE`.

Sources move with `WATCHER_PASEO_RECORDS`, `WATCHER_CLAUDE_PROJECTS`, `WATCHER_CODEX_SESSIONS`,
`WATCHER_CODEX_ARCHIVED`, `WATCHER_ANTIGRAVITY_BRAIN`, `WATCHER_METRICS_PROGRESS_LOGS`, `WATCHER_METRICS_REVIEW_DIR`, `WATCHER_METRICS_PRICES` and `WATCHER_GH`. Without `WATCHER_GH` the run uses the
first `gh` on its `PATH`, else `/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin` or `/usr/bin`; when merge times
cannot be read it logs one `PROGRESS-ERROR` line a day and the task's end falls back to its merge commit.

## Registered local sender

The host operator registers a dedicated, deterministic Agent Client Protocol
(ACP) provider on Paseo 0.19.1. Configure a provider with `extends: "acp"`,
`options: {"supportsMcpServers": false}`, and this command array:

```json
["/path/to/installed/watcher", "service-sender", "--paseo", "/path/to/paseo", "--paseo-home", "/path/to/local/daemon"]
```

Start one dedicated service agent with that provider. Its process uses the
agent identity issued by Paseo. Then write that full agent ID, atomically and
mode 0600, to `service-sender.json` in the settings folder:

```json
{"agent_id":"<registered-service-agent-id>"}
```

Only the agent named there sends, and only while Paseo shows it registered and
not archived. It delivers every `stopped-work` notice to a local recipient that
is not running and has not acknowledged it, with
`paseo send --no-wait --behavior queue` under its own identity, never the
operator's. Right before it sends,
the sender checks the card again: if it is archived, at another stage or at a
non-working one, or has a newer commit than the notice names, the notice is
dropped, acknowledged in the journal, and one `STOPPED-WORK-DROPPED` line goes to
`alerts.log`. An optional `"event_ids"` list of 32-hex journal event IDs adds
other notices by hand.

An accepted queue response appears in `submission.result`. A matching native
agent message from the service agent on the recipient's timeline supplies
`notified_at` and `notification_message_id`. If submission was interrupted or
only acceptance is visible, the sender reads the timeline on later passes for a
day and never sends the notice again or through another sender. Remove
`service-sender.json` to stop sending. After a daemon restart or provider
shutdown, verify the registered service agent resumed before relying on delivery.

## Private state

Keep seat settings, paths to continuity records, allowed job commands
and watcher state outside the distribution. The installer supplies
`WATCHER_CONFIG_DIR`, and `WATCHER_INSTALL_STATE` where the state is not inside it.
`seat.json`, `continuity.json` and `jobs-allowed.json`
are read from the first; a `seat-context-levels.json` left by an earlier install is
no longer read. Legacy
`WATCHER_STATE`, `WATCHER_SEAT` and `WATCHER_CEILINGS` overrides still apply; `WATCHER_STATE`
comes before the installer's state directory.
`WATCHER_PASEO_RECORDS`, `WATCHER_CLAUDE_PROJECTS` and `WATCHER_CODEX_SESSIONS`
select alternate local reader directories.

Set `WATCHER_SPACEDOCK_INTAKE_DIR` to the private Spacedock folder holding
`intake.json`. The role-aware entry adds a `roles` object to the existing
schema version 1 intake. The sole duty writer prepares that information in the
established state checkout. Host-specific directories and identities stay there.

- `chief` and optional `on-duty` identify stable assignments. Each role records `holder`, `generation`,
  `grant`, `checkpoint`, `conversation_url` and an optional `successor`.
  A holder has `agent_id`, `server_id`, `workspace` and `parent` (parent
  identity or null for an actual top-level role). An optional `parent_role`
  resolves the current responsible parent.
- `watcher intake role ROLE` reads this assignment. Each holder uses
  `watcher register TARGET --seat-role ROLE --alert-to seat` with the
  valid context options for its provider. The watcher reads the current
  assignment before a tick and suppresses stale bound watches. Every watch alerts once
  on context, at 90 percent, whatever the provider and the role. `--levels` and
  `--ctx-pct` are retired: both are accepted and ignored, and a saved watch is moved
  to that one line where it is next read. A watch registered with `--ctx-tokens`
  alerts at that count of tokens instead.
- Use one authoritative duty watcher and one writable checkout. The checkout's
  lock and generation checks serialize promotion. A confirmed successor joins
  the existing sibling placement or the verified successor to the responsible
  parent. The duty actor records `watcher intake promote --help` inputs from
  the actual launch and checkpoint acknowledgement. Commit the updated record
  through the private state workflow once verified.

## Decisions and continuity

A question uses its stable source ID, actual presentation time, the written
grant and `authority` (routine, captain or urgent). The duty record carries
an `answer_check` with the same `id`, observed `at` and `state`. An
`answered` check includes the first-hand `source` and `answered_at`.
The observer supplies the verified answer or absence. At the first tick after
three minutes with an observable absent answer, the watcher queues one notice
to the current duty route. The service journal keeps queued notices available
for review. The current duty writer rechecks the authoritative source
before running `watcher intake decide` with the result. With no appointed
on-duty Deputy Chief, the Chief receives the notice and can record the
Captain's answer. Only the appointed on-duty Deputy Chief may use this entry to
sign under a matching grant. Silence adds no authority.
The duty command relies on the private checkout and current Paseo actor. It
cannot independently certify a user chat or replace the operator's permission
boundary.

Register the continuity workflow's episode directory and base in the private
`continuity.json`. The holder publishes the short note from the threshold
prompt to private Spacedock state. The episode pins the native session, note
reference, digest and time plus the applicable role documents. On local Codex
and Claude the watcher reads native compaction records and queues the pinned
note and role documents for the enrolled holder in the service journal. The verifier accepts the
episode after checking the holder's substantive readback. Keep observed missing
events, mismatching records and pending receipts open. The source tests exercise
these entry points with simulated Paseo and transcript events. Remote watcher
continuity and other provider adapters need separate evidence.

`python3 -B <package>/watcher/test_package.py` runs the isolated installation, update, seat,
decision and continuation checks from this directory.

## Adopting the removal of the domain deputy

The package has no domain deputy (docs/adr/0139). A role named `domain-deputy:NAME` is retired. Its row stays
readable through `watcher intake role`. `watcher register --seat-role` and `watcher intake promote` refuse it. A
watch bound to it stops at the next tick with `role-retired`; a stopped one with an undelivered end notice sends
nothing more and keeps that notice under `end_retry_settled`.

A role still answers to a retired one when its `parent_role` names one, or when it has no `parent_role` and its
literal `parent` holds a retired row and no live one. Until adopted, its alerts go to the `chief` holder and it
cannot be promoted. A parent that also holds a live role (the on-duty Deputy Chief, a custom role) is a live
parent and nothing changes for it, with one exception: a first officer's parent is the Chief of Staff
(`seat-and-first-officer v10` E23). A role named `first-officer:NAME` whose recorded parent is not the `chief` holder
is treated the same way as a role under a retired parent, whoever else that parent also is. A first officer
recorded under another name is adopted with `watcher intake adopt ROLE --first-officer`.
`<package>/watcher/test_package.py` holds each of these on rows
written before the upgrade.

The duty writer adopts each such role once, in the state checkout, before its first officer resumes:

1. `watcher intake route ROLE` prints who the role's alerts go to now, `to_chief` (whether that is the `chief`
   holder) and, for each active watch bound to the
   role, its id, its end time and the recipient that watch itself sends to, an explicit `--alert-to` included.
2. Carry each open question id and each handback the deputy still owed to the Chief of Staff once, and record where.
3. `watcher intake adopt ROLE` sets the row's parent to the Chief and `parent_role` to `chief`, and keeps the old
   values under `adopted_from`. The holder and generation do not change, so the watch already registered stays
   the one watch; do not register another. Running it again changes nothing. Reparent the session on the host
   too: the roster and the host must agree, and the watcher changes no host.
4. `watcher intake route ROLE` again: for a first officer `to_chief` must read `true` (if it does not, the role
   is one under another name: run step 3 with `--first-officer`); `alerts_to` is the Chief's holder, and `active_watches` lists the original
   ids, each with the recipient it sends to. Stop and replace, as a renewal is done, only a watch whose own
   recipient is still the former deputy; `register` always makes a new watch.
5. Resume the first officer only after step 4.

Not covered: a watch registered with an explicit `--alert-to` naming the former deputy and no `--seat-role`; the
watcher cannot tell that recipient from any other, so `watcher list` is read for it by hand.
