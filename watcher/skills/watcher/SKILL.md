---
name: watcher
description: Register and verify a Paseo watch, manage a recorded wait, acknowledge an alert, or resume the same holder after native compaction.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Watcher

Invocation: `delegated-engineering:watcher`

On Claude Code use `/delegated-engineering:watcher`. On Codex select the
installed `watcher` skill from `delegated-engineering`. Package root:
`${CLAUDE_PLUGIN_ROOT}` when it expands to an absolute path, otherwise the folder above this `SKILL.md` that holds
`.claude-plugin/`. The package ships
[the installer and runtime](../../README.md); the host
operator supplies the actual watcher path and private instance for this task.
Use that absolute launcher, or `command -v watcher` when the operator declares
that PATH entry. Confirm that it names the intended instance and run `--help`
and `list`. Stop if the launcher or instance is missing or ambiguous. The
marketplace plugin install alone leaves the host watcher unscheduled.

## Register and verify

Read the packet and the actual Paseo launch receipt. Use the full target ID,
destination host, and the effective direct parent's ID and host. For explicit
routing, use `register TARGET --host HOST --alert-to PARENT --alert-to-host
PARENT_HOST`. For a matching private directory entry, use `intake role ROLE`
to read the holder, generation and parent, then `register TARGET --host HOST
--seat-role ROLE --alert-to seat`. A role-bound `seat` resolves the recorded
parent when present and otherwise uses the configured chief. For a missing or
unreachable direct parent, hold and use the recorded recovery route before
registering. Read the active role protocol for decision authority.

Record the returned watch ID, packet, target, recipient and expiry. A watch ID
establishes registration. Verify the first actual observation in `list` after
the authorized timer runs: recent tick, expected target and a numeric context
reading when requested and supported. For `to=seat` in `list`, verify the
resolved route from `intake role ROLE` and its `parent_role` if present. Report stale heartbeat,
unreadable measurements or failed delivery to the direct parent. An observed
send and a recipient acknowledgement are separate receipts.

## Wait and acknowledge

Follow this first officer example using the host-approved launcher, full target
`$fo`, immediate deputy `$deputy`, and the verified numeric window `$window`.
Run `look` after actually checking the report. End the wait on arrival, expiry
or handback according to the task authority.

```sh
"$watcher" register "$fo" --host local --alert-to "$deputy" --alert-to-host local --ctx-max "$window"
"$watcher" list
"$watcher" wait "$fo" --for "the validation report" --id validation-review --every 3 --box 12
"$watcher" look "$fo" --id validation-review
"$watcher" unwait "$fo" --id validation-review --reason "report received"
```

Use a stable report or question ID and one active watch for the target and task. For a worker of a task whose budget states minutes, pass the minutes left that the builder's budget line prints at that dispatch as `--task-minutes`, beside the wait's own `--box` ([wait and limit alerts](../../docs/wait-and-limit-alerts.md)).
A `WAIT` row shows the next look and box. Verify it advances after `look`, and
clears after `unwait`. For an alert already seen, run `ack WATCH_ID CONDITION`
using the exact watch and condition in the alert and verify the acknowledgement.
Approval still belongs to the named decision holder. A wait records when to
look. It supplies neither an answer nor permission.

## Continue or renew

Keep the same holder and watch during native compaction. With the local Claude
or Codex adapter and a configured episode, write the five-field note on the
private Spacedock state branch and pin its version. After native compaction,
the watcher prompts that holder to read back the note and role records. Read
the matching delivery and substantive readback before recording verification.
A threshold prompt, a queued write, or a marker alone leaves the episode open.
If the event reader or readback is missing, report the gap and hold that proof.

The launcher has no in-place expiry extension or automatic wait or ack transfer.
Before an authorized renewal or actual handover, retain the prior watch ID,
wait ID and deadline, outstanding notices and acknowledgements in the packet.
Coordinate one active registration, with the current binding and a verified
first observation. Re-register an outstanding wait only for its remaining time.
Keep the old acknowledgements in the packet and flag any alert that is repeated
under the new watch. If the prior deadline or unresolved alerts cannot be
reconciled, hold renewal for the responsible parent. A true succession uses the
verified replacement and authorized promotion; context level alone leaves the
current holder in place.

Installation, timer/tick operation, seat changes and `intake promote` or
`intake decide` belong to the authorized host or duty operator. The watcher
observes host status, configured readers and recorded answer checks. It cannot
infer an unseen reply, approval, chat intent, actual readback or authority from
silence. Use the direct parent and the existing hard-stop route for decisions.
