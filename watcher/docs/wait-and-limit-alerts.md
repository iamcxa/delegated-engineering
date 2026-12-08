# Tell the watcher what you wait for, and read a usage-limit alert

For a first officer that sends a worker off and waits. You will register your wait with the watcher in one line, look at the times you promised, end the wait when the report comes, and read the two alerts the watcher may send you: that you missed a look, or that a session stopped on a Claude or Codex usage limit. Write down every place you get stuck.

Without this, the watcher sees a first officer that ended its turn to wait as idle and calls it so at the next tick. With it, the watcher believes your wait until you miss the time you gave it. A wait is a promise to look; it is not a way to stay silent.

Values you are given (none is in this page): `<WATCHER>` (the command that runs the watcher program, such as `python3 -B <path>/watcher`, with its state folder set if the host uses one), `<YOUR_ID>` (your own agent id, or its first eight characters), `<WAIT_ID>` (the id of the heartbeat or report you wait on, one to 48 characters of letters, digits, `.`, `_` and `-`).

## Before you wait

A watch on you must already exist: the seat registers it. Run `<WATCHER> list` and look for a watch line that says `active` and whose target begins with `<YOUR_ID>`. If there is none, `wait` refuses and changes nothing; tell the seat, and wait as you did before.

## Register your wait

Choose how long the work may take (the box, in minutes) and look three times inside it: `--every` is about a third of the box. For a worker given a 45-minute box:

    <WATCHER> wait <YOUR_ID> --for "report of worker <WORKER_ID>" --id <WAIT_ID> --every 15 --box 45

When the wait is for a worker of a task whose budget states minutes, also give the task's deadline. It is a second figure and not the box: the builder prints, at that dispatch, how many of the task's minutes are left. Pass that number as `--task-minutes`, beside whatever `--box` and `--every` this wait needs:

    <WATCHER> wait <YOUR_ID> --for "report of worker <WORKER_ID>" --id <WAIT_ID> --every 8 --box 25 --task-minutes 31.5

The box and the looks work as before and say nothing of the task's time: a look you miss is told as a missed look. The task's deadline stands beside the wait. When it comes the watcher sends one `time-up` alert, whatever you are doing then, to whoever your watch alerts: the seat, or you yourself when the Captain drives you directly, in which case you tell him at once. A look does not move it, a shorter box does not bring it forward, and another wait you register meanwhile does not remove it. The worker is left running; the builder holds the next dispatch until he sets a new bound. When that worker comes back, `unwait` with its id ends the deadline and no alert is sent. An `unwait` with no id ends the wait that is open and, with it, only that same worker's deadline; a deadline left standing without a wait shows in `list` as a `DEADLINE` line and is ended with its worker's id. Registering the same dispatch again keeps the deadline it was first given.

It prints the watch it was put on, the time of your next look and the end of the box. `--for` is plain words for a person who reads an alert; one wait is kept per watch, and a new `wait` replaces the old one. `--every` must be more than 0 and no more than `--box`.

## Look

At each time you promised, check your worker and say so:

    <WATCHER> look <YOUR_ID> --id <WAIT_ID>

It moves your next look one `--every` away, never past the end of the box. A turn you ran also counts as a look: the watcher sees your session's own update time move. So if you forget the command after reading a report, you are not woken for nothing; the command is still the clear way to say you checked.

## End the wait

When the report has come, or you stop waiting for any reason:

    <WATCHER> unwait <YOUR_ID> --id <WAIT_ID>

After it the watch behaves as it did before the wait, idle alert included. A watch that is stopped or reaches its end time ends its wait with it.

## Read what the watcher shows

`<WATCHER> list` prints one more line under the watch lines for each open wait:

    WAIT <target8> on <watch> id=<WAIT_ID> for='<what>' next-look=<UTC time> box=<UTC time> looks=<n>

`LOOK-DUE` at the end means the next-look time has passed. It stays until you look or end the wait; an alert follows only if you are also stopped.

## Read an alert

Alerts arrive as a message that starts with `[watcher]`, then the watch, the condition and what holds. Three conditions matter here:

- `waiting`: you are stopped (idle, closed or error), the next-look time passed, and you did not look. It names what you wait for, the wait id, the time you missed and how many looks you made. One alert is sent for each missed look time; a wait left open past its box draws one alert, then nothing more until you look or end the wait. If the seat sent it, act as the text says: look, or end the wait.
- `usage-limit`: a session stopped because Claude or Codex refused it for a usage limit. It reads `target stopped on a usage limit: provider <claude or codex>, window <5-hour, 7-day or other>, resets <time>`, and adds `(it was waiting for <what>, wait id <id>)` if a wait was open. The session will not move before the reset time. Do not restart it before then; tell the seat or choose other work.
- `idle`: the session is stopped and its last lines held no usage-limit line the watcher knows. This is the watcher's older alert; a limit worded in a form it does not yet know reads as `idle`, so read the session's last lines before you decide it simply finished.

How to read the window and the time in a `usage-limit` alert:

- Claude states the window in its own words: `5-hour`, or `weekly` and the model limits, which the alert shows as `7-day`. A `session` limit shows as `unknown` with the CLI's word. The reset time is Claude's text as it was printed, with its zone.
- Codex's text names no window. The alert says `7-day (inferred: resets in <n> h)` when the reset is more than five hours away and `5-hour (inferred)` when it is nearer, and `not stated in the text` when there is no reset time. Codex prints its time in the host's zone without naming it; the alert says `(host zone assumed UTC)`. On a host in another zone, read the time with that in mind.

## Acknowledge

An alert stays open and is not sent again until it is closed. To close it, use the command the alert itself ends with: `<WATCHER> ack <watch> <condition>`.

## When you are stuck

- `wait` says there is no active watch on your id: ask the seat to register one. Do not register it yourself unless you were told to.
- `look` or `unwait` says there is no open wait: it ended (the watch stopped or expired) or the id differs; run `<WATCHER> list` and read the `WAIT` line.
- You were alerted while you were looking: check that the time on this host is the watcher's time, and that your looks are at least as frequent as `--every`.
- A limit stop reads as `idle`: the text of the stop is in a form the watcher does not know. Give the seat the last line of the session so the watcher's patterns can be extended.
