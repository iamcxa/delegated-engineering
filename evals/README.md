# Scoring a run

`de eval run CASE --arm normal --arm low` creates a run directory in the
current directory, copies the case, runs its `environment/setup.sh` once per
arm with the plugin root and project path, and starts a Paseo first officer in
each project. An arm can select a Paseo-listed model and reasoning with
`normal,fo=<model>-<reasoning>` (or `low,fo=...`). The command prints the run
directory before launching agents; if a launch fails the directory remains for
inspection. Each arm has a brief, project and ledger. Its participant list is
not assumed complete: confirm it before setting `participants_complete`.

`de eval score RUN` reads `RUN/run.json`, the named JSONL ledgers and local
Paseo and provider records, writes `RUN/score.json`, and prints the score.
`de eval show RUN [--learn]` displays the saved score; `--learn` prints a
learning-entry draft. The result can contain private ledger notes; do not
publish it without reviewing them.

`run.json` is JSON with `case` (case directory relative to RUN), and `arms`:
a mapping from arm name to an object with `ledger` (relative JSONL path).
An arm may specify `project` (path relative to RUN) to run `de eval check`,
or a previously recorded `check` value. If an agent did not appear in the
ledger's dispatch or first-officer completion events, include it under the
arm's `agents` array as `{ "seat": "fo", "agentId": "..." }`. After checking
that all participants are listed, set `participants_complete: true` on that
arm. A missing first-officer seat or absent confirmation is reported as
incomplete before the totals; unknown participants cannot be discovered from
a ledger alone.
Optional `roots.paseo` can name a Paseo SQLite database file or a directory of
Paseo agent records. By default, scoring reads `~/.paseo/paseo.db` in read-only
mode when it exists and uses `~/.paseo/agents` when the database is absent.
Optional `roots.claude` and `roots.codex` override the standard local homes
for Claude and Codex. Claude prices are the dated trial rates in
`prices.yaml` (JSON is valid YAML); Codex dollars are not estimated.

Each Claude message is deduplicated by message ID and charged at its own
model's rate; advisor iterations are shown separately. Codex counts use the
last cumulative usage in each live or archived rollout and include guardian
children. Duplicate rollout IDs across both folders count once. Missing
Codex rollouts and unsupported providers are explicitly marked incomplete.
Wall time spans the first to last observed session event. A paired tool call
is treated as a wait only when the same agent has a permission or human-wait
ledger event inside it, or the tool explicitly requests user input. Approved
or denied permission events alone are not evidence that the call waited. The
whole paired call is an estimate: a point event does not establish its exact
waiting interval. Missing ledger events can undercount waits. Sessions without
an observed human or permission wait are excluded from the blocked-time
calculation; they may be working while another session waits. Of the remaining
sessions, time counts as blocked only while all sessions whose spans overlap
are blocked. Unobserved sessions and unpaired calls also limit the estimate.
Review returns are ledger text, not independently adjudicated
findings. Unknown checks remain null rather than being treated as passes.
