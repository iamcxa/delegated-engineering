# roborev extension

Runs a roborev review of committed changes. roborev reads commits, so it catches problems commit by commit; it does not read the whole change. The reader of another model family stays and still reads the whole change.

Listing `roborev` under `extensions:` in the frontmatter of the development workflow page (`docs/dev/README.md`) is not enough by itself: the first officer must read this page and add the gate to the dispatch below, or nothing runs.

- **Sends code out:** the configured review agent may send the committed diff to a model provider. Listing `roborev` is a choice to send code there.
- **Needs:** `roborev` on the PATH with its daemon running (`roborev status`) and a review agent configured.
- **Joins (1), the `build` stage:** the first officer adds to the build dispatch: "Before reporting, commit your changes and run `python3 <package>/extensions/roborev/roborev_gate.py --repo <worktree> --base <base sha>`. On exit 1 fix the findings inside your scope, commit and run it again, at most twice, and report the rest as findings. Put the printed `evidence=` line, or the `incomplete:` line on exit 3, in the report."
- **Joins (2), a small change:** on the change's branch, before its review is dispatched, the first officer runs the same command with `--repo <branch worktree> --base <base sha>`. The review is dispatched after it either way, and its reader of another family is still dispatched.
- **Not joined:** plan, learn.
- **Read:** exit 0 is clean, 1 findings, 2 bad arguments, 3 incomplete (roborev missing, its daemon not running, uncommitted changes, a timeout, or a job not bound to the base and head). Incomplete is reported as `roborev not run: <reason>` and never counts as clean.
- **Limits:** `roborev review --local` is not used: it exits 0 with findings, stores no result, and reviews an older commit against the current files. Its findings are for the builder and never replace verify. What roborev wrote on a pull request is read by the review workflow like any outside comment.
