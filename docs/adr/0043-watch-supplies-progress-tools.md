# 0043. Watch supplies the record tools while Progress is disabled

Date: 2026-12-31

## Status

Accepted. Extends [ADR 0011](0011-card-records-are-progress-records.md) and [ADR 0037](0037-watch-is-a-separate-paseo-plugin.md).

## Context

Disabling the Progress panel also removes the tools and instructions that agents use to record work. Its installed command still works. Some agents run in a sandbox that cannot write the record directory.

## Decision

At agent open, Watch supplies the eleven Progress tools and the existing instructions only when Paseo explicitly reports the installed Progress plugin disabled and Watch can locate its command. Watch preserves tools already present and follows Progress’s rules for including the instructions. A failed check leaves the opening request unchanged.

The Watch server invokes the installed command with the calling agent’s identity, working directory and workspace. Progress keeps responsibility for signing events, locking and writing the existing files. The record location and format stay the same. Watch keeps no second copy.

## Consequences

Progress must stay installed. Watch carries the tool definitions and instructions from Progress 1.24.1 under its [MIT licence](../../watch-plugin/PROGRESS-LICENSE). Check them against the command when upgrading. An interrupted write may have reached the record, so Watch returns an error and leaves any retry to the caller.

Run `paseo plugin enable progress` to restore Progress as the tool provider on the next agent open. No data migration is needed.
