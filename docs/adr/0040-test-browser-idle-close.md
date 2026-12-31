# 0040. A test browser closes after ten idle minutes, and its user is told

Date: 2026-12-30

## Status

Accepted

## Context

Headless browsers from completed tests stayed open and consumed resources. A tool-wide idle setting would also affect browsers people open or watch.

## Decision

**Words:** 「如果做十分鐘的小程式不花太多時間，那我覺得可以自己做，因為雲端環境效能比較差，我不想要太浪費運算資源，但是要讓agent執行時就知道時間到閒置會自動關」 — Captain, 2026-12-30

**Options considered:**
- Give test callers a ten-minute idle limit and tell them when they run the browser.
- Use the browser tool's one-hour default.

**Recommended:** Give test callers a ten-minute idle limit and tell them when they run the browser.

**Protects:**
- `bin/de_browser.py` — the default idle limit for managed headless sessions

Apply the limit to headless sessions opened with `de browser`, including when that command runs inside `de browser run`. Tell the caller on stderr and keep a windowed session exempt from the idle limit. The limit belongs to the managed session, so it leaves the host and user settings alone.

## Consequences

A caller can begin a new session after the old one closes. A wrapped test can keep running and gets cleanup on exit. A managed browser inside it still closes after the idle limit between browser commands. Cleanup depends on identifying processes by ownership. Recheck briefly when a process is unreadable while starting; leave it alone if ownership still cannot be read.

DE's cleanup ends only processes it started. The [`de browser` command reference](../reference/de-command.md#de-browser---idle-minutes-agent-browser-arguments) lists the ordinary connection methods it refuses. Deliberate workarounds can still reach another running browser through commands issued by `mcp` or `chat`, `--restore <word> connect`, a `--config` file named after `--`, or a page request to the other browser's debug port that can close one of its tabs.
