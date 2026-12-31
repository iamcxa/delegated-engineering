# 0043. Watch supplies the record tools while Progress is disabled

Date: 2026-12-31

## Status

Accepted. Extends [ADR 0011](0011-card-records-are-progress-records.md) and [ADR 0037](0037-watch-is-a-separate-paseo-plugin.md).

## Context

Disabling the Progress panel also removes the tools and instructions that agents use to record work. Its installed command still works. Some agents run in a sandbox that cannot write the record directory.

## Decision

At agent open, Watch supplies the eleven Progress tools and the existing instructions only when Paseo explicitly reports the installed Progress plugin disabled and Watch can locate its command. Watch follows Progress’s rules for including the instructions. A failed check leaves the opening request unchanged.

The Watch server invokes the installed command with the calling agent’s identity, working directory and workspace. Progress keeps responsibility for signing events, locking and writing the existing files. The record location and format stay the same. Watch keeps no second copy.

## Consequences

Progress must stay installed. Watch carries the tool definitions and instructions from Progress 1.24.1 under its [MIT licence](../../watch-plugin/PROGRESS-LICENSE). Check them against the command when upgrading. A timeout returns an error with any partial output. The write may have reached the record, so the caller must check `progress_show` before retrying.

In Paseo 0.23.2 each plugin receives an empty tool list in its open hook. Watch relies on `enabled: false` to keep the providers apart. During a switch Paseo can publish that setting before Progress stops. If duplicate tool names prevent an agent from opening, open it again after the switch.

In a Paseo 0.23.2 trial, switching Progress off during a turn left both an interactive Claude agent and a background Claude agent unable to record on their next call in that turn. Each got `Plugin tool is not available` and could write again on its next prompt. Idle agents wrote normally on their next prompt, as did newly opened agents. The trial did not cover a busy Codex agent or a retry in the same turn.

While Progress is disabled, its command uses the **Work around** question mode regardless of the previous setting.

Run `paseo plugin enable progress` to turn Progress back on. In the Paseo 0.23.2 trial, newly opened Claude and Codex agents each listed the eleven tools once, and `progress_show` could read the work recorded while Progress was off. No data migration is needed.
