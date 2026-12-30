# 0034. The DE panel asks him again later

Date: 2026-12-30

## Status

Accepted

## Context

An open question waits for the Captain regardless of its age. Sometimes he wants to answer later and choose when it comes back. Taking it away under ADR 0031 tells its agent to decide and requires him to put it back himself. This decision reopens ADR 0031 for a local reminder.

## Decision

**Words:** The Captain approved the design and the local record on 2026-12-30.

**Options considered:**
- Keep one deadline per question beside his answers on the host (chosen).
- Keep it in the open panel, losing it on restart.
- Change the board, making the choice visible to agents and other readers.

**Recommended:** Keep a local deadline. No message goes out and no board changes. The step that needs the answer still waits for it.

**Protects:**
- `paseo-plugin/server/resting.ts` — writes the identity and deadline alone and leaves questions visible on read failure
- `paseo-plugin/client/work/reach.ts` — decides once whether a question waits for him, including while an answer can be taken back

**What is kept.** The host keeps `resting.json` beside `answers.json` in `~/.local/state/delegated-engineering/pane/`. Version 1 holds an array called `rows`. Each row holds `key` and `asked`, the same question identity as an answer, and `until`, a Unix time in milliseconds. A board can reuse a key. The time it asked distinguishes the two questions. The file holds no question text, answer, agent, history or separate return flag. The reminder file and the talk numbers file each have their own lock, both using `alone`. Under that lock writers read again, flush a private file with mode 0600 and rename it into place. A damaged file is set aside on the next write.

**When it returns.** The panel offers one hour from now and the next two local occurrences of 09:00 and 20:00 more than an hour away. The host writes the deadline as soon as he presses a time. After five seconds to undo, the question stands apart from the count and pill, with a way to answer or recall it. The panel and pill compare the deadline with the clock on each read, including after sleep or restart. At the deadline the same record supplies the time of return. Recall removes it immediately. An answer ends the reminder when sending begins or the answer fails. Taking the answer back within five seconds restores the rest. A board that reports closure, replacement or a newer run also ends it.

**How to delete it.** Removing the file makes every still-open question wait again, as does an unreadable file. The answers and boards are unaffected.

## Consequences

- The choice applies on this host. Anyone who can use Bridge there can change it.
- Restarting loses the short undo window for a new reminder. The deadline survives.
- Setting the clock back stretches the rest and can extend a running undo countdown.
- No background agent or scheduled message is needed. When no screen is open, the next look shows what is due.
