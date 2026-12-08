# Set a model-free scheduled job on the watcher

For an agent that wants something done on a clock without waking a model, such as a nightly memory sync. You will add a daily job and an interval job, list them, read a failure alert, close it, remove the jobs, and read one run back. Nothing outside the watcher's own folder is touched. Write down every place you get stuck.

The watcher already runs from the host's clock every five minutes. Each of its ticks also runs the jobs that are due: no model, no session, no shell. A job names a command; the command's program and time limit come from a fixed list the watcher reads from its own folder, `jobs-allowed.json`. Only the Captain adds a command to that list, as he adds a crontab line. You cannot, and you do not need to: you choose a name that is already on it.

Values you are given (none is in this page): `<WATCHER>` (the command that runs the watcher program, such as `python3 -B <path>/watcher`, with its state folder set if the host uses one), `<JOB_ID>` and `<INTERVAL_JOB_ID>` (distinct names you choose, each 1 to 48 lowercase letters, digits and dashes), `<NAME>` (a command name on the fixed list), `<ALERT_TO>` (the agent id to tell about a failed run), `<ZONE>` (an IANA zone such as `Europe/Berlin`), `<RECORDS_REPO>` and `<MACHINE>` (only to read a memory-sync run back).

## Before you start

- `<WATCHER> job commands` prints the names on the fixed list, one per line with what it does. If the name you need is not there, stop and bring it to the Captain: adding it is his act.
- `<WATCHER> job --help` says the same as this page in short.
- Where the watcher's folder has a `seat.json`, a failure is told to the seat. Where it has none (a host that copies only the program), `job add` refuses unless you give `--alert-to <ALERT_TO>`; give `--alert-to-host <HOST>` too when that agent is on another host.

## Add

A daily job, at a time of day in a zone:

    <WATCHER> job add <JOB_ID> --command <NAME> --daily 05:30 --zone <ZONE> [--alert-to <ALERT_TO>]

An interval job, every so many minutes (5 or more):

    <WATCHER> job add <INTERVAL_JOB_ID> --command <NAME> --every 60 [--alert-to <ALERT_TO>]

It prints the first run time in UTC. A job never runs at once: the first run is the next due time, at the first tick after it. A run missed because the watcher was not ticking is not made up. `job add` refuses, and writes nothing, for a name off the list, a program not on this machine, an id already used, a time or zone it cannot read, or an interval under 5; the message says which.

## List

    <WATCHER> job list

One line per job: `JOB <id> command=<name> <schedule> next=<UTC> last=<UTC or never> exit=<number, refused or -> `, with `FAILED-ALERT-OPEN` at the end while a failure alert is open. `last` is the newest run's finish time; `exit` is its result. A daily job whose `last` is older than a day has not run: read `<watcher folder>/state/alerts.log` and the `cron.log` of the host's clock.

## Read a failure alert, and close it

A job that exits with anything but 0, that runs past its time limit (recorded as exit 124), or whose name is no longer on the list (recorded as `refused`; it never runs) draws one message that starts with `[watcher] job`. One alert is sent for a failure and no more until a run succeeds or you close it: a job that fails every day alerts once. Read the job's last lines in its job file `state/jobs/<JOB_ID>.json` under `last.tail`, then either fix the cause and let the next run succeed (that closes the alert), or close it yourself:

    <WATCHER> job ack <JOB_ID>

If the alert could not be sent (no recipient found), `alerts.log` says `JOB-ALERT … sent=False`; the failure is still in `job list`.

## Remove

    <WATCHER> job remove <JOB_ID>

The job stops at once; its past runs stay in `alerts.log`.

## Read a memory-sync run back from the remote

Only for the memory sync's job. Its tool skips, with exit 0 and no commit, a scheduled run when a successful sync is recorded on the same day and under 20 hours ago; so a push by hand just before the job moves the first readable run. After the job's time, check that `job list` shows `exit=0` and a new `last=` for it. Read `last.started`, `last.finished`, and `last.tail` in the same job's `<state folder>/jobs/<JOB_ID>.json` (the state folder is `<watcher folder>/state` unless the host set `WATCHER_STATE`). The next run replaces these fields, so check before then. Then read the newest commit for this machine without reading any credential:

    gh api 'repos/<RECORDS_REPO>/commits?path=machines/<MACHINE>&per_page=1' --jq '.[0]|{sha:.sha[0:12],date:.commit.committer.date}'

Compare the commit date with `last.started`, not `last=`: a commit made during the run normally predates its finish. A date at or after the start is consistent with the run; check `last.tail` for a skip, and do not attribute a concurrent manual push to the job. A skipped run or an older commit does not prove a new push; wait for an eligible run and check again. If the job's exit is 2 and its last lines say `auth`, the host's `gh` sign-in is not readable by the clock's non-interactive run: making it readable is the Captain's act; say so and stop.

## What you may not do

- Edit `jobs-allowed.json`, or any file in `state/jobs/`: a hand-edited job file cannot run another command (the tick looks the program up in the list at every run, and a name off the list is refused and alerted), but the list is the Captain's.
- Add a crontab line or change the host's clock: the watcher's own tick is the clock.
- Use a job to wake a model: it cannot; only a failure alert is a message.

## Stuck points

List each, with the section and what you did. Places known to trip a first reader:

- `job add` refuses with "no seat.json": the host has none by design; give `--alert-to`.
- `job add` refuses a name: it is not on the list; that is the Captain's act, not a bug.
- A daily job shows `next=` in UTC while you gave a time in `<ZONE>`: both are right.
- A job does not run until the watcher ticks after its due time: up to five minutes late is normal.
