# Scoring a run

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
arm's `agents` array as `{ "seat": "fo", "agentId": "..." }`.
Optional `roots` maps `paseo`, `claude`, and `codex` to the agent-record
directory, Claude home, and Codex home respectively. Defaults are their
standard local locations. Claude prices are the dated trial rates in
`prices.yaml` (JSON is valid YAML); Codex dollars are not estimated.

Each Claude message is deduplicated by message ID and charged at its own
model's rate; advisor iterations are shown separately. Codex counts use the
last cumulative usage in each rollout and include guardian children. Missing
Codex rollouts and unsupported providers are explicitly marked incomplete.
Wall time spans the first to last observed session event; blocked time counts
paired tool calls longer than one minute only when all sessions active during
that interval are blocked. Unobserved sessions, unpaired calls and gaps limit
this estimate. Review returns are ledger text, not independently adjudicated
findings. Unknown checks remain null rather than being treated as passes.
