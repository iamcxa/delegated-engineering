# Run the watcher on a host by the host's clock

For a private base plugin that includes the watcher executable, use the [packaged install and update entry](../README.md). The standalone records-copy procedure below applies to earlier installs.

You will put the watcher program on a host, run it every five minutes from the host's cron, and see it measure one throwaway session and alert it. Nothing on any other machine is touched. Write down every place you get stuck. To tell the watcher what you wait for, and to read a usage-limit alert, see [wait-and-limit-alerts.md](wait-and-limit-alerts.md).

Values you are given (none is in this page): `<RECORDS_REPO>` (owner/name of the records repository), `<WATCHER_PATH>` (the watcher folder in it), `<INSTALL_DIR>` (a new folder on the host), `<SCRATCH_DIR>` (a folder name outside `<INSTALL_DIR>` and outside any repository; step 1 makes it), `<TAG>` (a short name for your crontab line).

Before you start:

- `gh auth status` says signed in. Use the sign-in as it is; never print, read or copy a token.
- `python3 --version` works.
- `command -v paseo` prints a path. Call its folder `<PASEO_DIR>`.
- `pgrep -a cron` shows the cron daemon.
- `crontab -l` shows what is there now. Write it down.

The steps:

1. Make the scratch folder and fetch the program and its list of allowed job commands, to scratch files: `mkdir -p <SCRATCH_DIR>`, then for each of `watcher` and `jobs-allowed.json`: `gh api -H 'Accept: application/vnd.github.raw' repos/<RECORDS_REPO>/contents/<WATCHER_PATH>/<FILE> > <SCRATCH_DIR>/<FILE>`. Do not fetch the seat file or the ceilings file: the seat file names another machine's seat and would send it notices.
2. Check each is the same bytes before you install it: `git hash-object <SCRATCH_DIR>/<FILE>` must equal `gh api repos/<RECORDS_REPO>/contents/<WATCHER_PATH> --jq '.[]|select(.name=="<FILE>").sha'`, for `<FILE>` `watcher` and `jobs-allowed.json`. If either differs, stop.
3. Install them: `mkdir -p <INSTALL_DIR> && cp <SCRATCH_DIR>/watcher <SCRATCH_DIR>/jobs-allowed.json <INSTALL_DIR>/ && chmod 755 <INSTALL_DIR>/watcher && chmod 644 <INSTALL_DIR>/jobs-allowed.json`. Run the step 2 comparison again on both files in `<INSTALL_DIR>`; run it again whenever you want to know the copy is still the records' copy. A later change in the records is taken by repeating steps 1 to 3, never by editing the host copy; the list of allowed job commands is the Captain's to extend, so never edit `<INSTALL_DIR>/jobs-allowed.json` either. Nothing else from the records' folder is installed. To run a scheduled job from this copy, see `watcher/docs/scheduled-jobs.md`.
4. Check it starts: `python3 -B <INSTALL_DIR>/watcher list` prints `watcher last ran: NEVER  STALE`, `channel: off (no seat file)` and `(no watches registered)`. `list` makes no state folder. `<INSTALL_DIR>/state/` is made by the program on the first `register` or `tick`.
5. Start one throwaway session on this host with the cheapest model and a title holding `<TAG>`. First find the model: it is the claude row of the low tier in `workflows/dev/model-tiers.json` (`python3 -B <package>/scripts/model_tiers.py resolve --tier low --provider claude` prints it first); call it `<CHEAPEST_MODEL>`. Then `paseo run --no-wait --title "<TAG> trial target" --provider claude --model <CHEAPEST_MODEL> "Reply ready. If a message starting with [watcher] arrives, reply only: received."`. It prints a one-row table under the headings `AGENT ID  STATUS  PROVIDER  CWD  TITLE`; `<SID>` is the first column of that row (the whole id, not a part of it). If the row is lost, `paseo ls` lists it by its title. If you run this from inside an agent, the session may land in that agent's workspace: start it from a plain shell instead, or add `--workspace <id>` or `--cwd <SCRATCH_DIR>` and check the CWD column.
6. Register one watch on it, alert to itself: `python3 -B <INSTALL_DIR>/watcher register <SID> --alert-on context --ctx-tokens 1000 --alert-to <SID> --hours 3`. It prints a watch id `<WATCH_ID>`. The host is the local one by default; no `--host` is needed. Use 3 or more hours: with fewer than 3 (2.9 or 2, say) the end notice fires at once.
7. Add the clock: `(crontab -l 2>/dev/null; echo '*/5 * * * * PATH=<PASEO_DIR>:/usr/bin:/bin /usr/bin/python3 -B <INSTALL_DIR>/watcher tick >> <INSTALL_DIR>/cron.log 2>&1 # <TAG>') | crontab -`. The PATH part is needed: cron's own PATH does not find `paseo`. This step changes what the host runs by itself, and a session's permission rules may refuse it. It is the step a person, or a session given that permission, does. If you are not allowed, stop here, say so, and do step 8 by hand instead of by the clock.
8. Wait for two ticks (about ten minutes); do not run `tick` yourself. Then `python3 -B <INSTALL_DIR>/watcher list` shows `watcher last ran:` under 8 minutes and `ctx=<number> tokens [context:ALERTED]`; `<INSTALL_DIR>/cron.log` shows two tick lines; `paseo logs <SID>` shows one `[watcher] watch … condition context` message, not two. Without the clock (step 7 not done), run `python3 -B <INSTALL_DIR>/watcher tick` by hand twice instead, a few seconds apart, and read the same things except `cron.log`. The second tick sends no repeat because the alert stays open until `watcher ack` closes it. By hand, "under 8 minutes" proves nothing, as you just ran the tick; that shows the number and the alert, not that the clock calls the program.
9. Clean up: `python3 -B <INSTALL_DIR>/watcher stop <WATCH_ID>`; if you added the clock, `crontab -l | grep -v '# <TAG>$' | crontab -` then `crontab -l` equals what you wrote down; `paseo archive <SID>`. Remove `<INSTALL_DIR>` and `<SCRATCH_DIR>` unless you were told to keep them. A stopped watch stays in `watcher list`; that is how it is meant to look.

Stuck points: list each, with the step number and what you did. Places known to trip a first reader:

- Step 1: a permission system may refuse a download written straight into the install folder; that is why the fetch goes to a scratch file and is checked before it is copied.
- Step 7: cron's PATH lacks the folder of `paseo`; the line sets it.
- Step 5: a session started from inside an agent lands in that agent's workspace (start it from a plain shell, or name the workspace); a message you send from inside an agent shows that agent's name as the sender, but the alert the clock sends shows `[User]`.
- Step 7 and `crontab -l`: a session may not be allowed to run them; that is the clock step, for a person or a permitted session.
- Step 6: with `--hours` under 3, the end notice fires at once.
- Step 1: the program reads `jobs-allowed.json` only from its own folder, so a copy of `watcher` without it can add no job; never copy the seat file; with it, a tick would send gap notices to the seat it names.
