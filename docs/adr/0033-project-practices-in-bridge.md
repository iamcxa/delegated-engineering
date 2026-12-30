# 0033. Project practices in Bridge

Date: 2026-12-30

## Status

Accepted

## Context

The person leading the agents could undo a new practice but could not see which correction it came from or correct the wording. A fresh judgment could bring back a removed line. ADR 0017 gives new sessions the project's current English practices.

## Decision

**Words:** The Captain approved the full Practices picture and storing the Chinese wording, the original sentence with recipient and time, fixed numbers, seen marks and rewrites (private decision record).

**Options considered:**
- Keep a private record and render plain English for installed readers (chosen).
- Put the extra fields in the English files. Old agents would read private quotations as instructions.
- Keep only the old files. They lose the identity and history of a removed line.

**Recommended:** Use one writer for hooks, close, the command line and Bridge.

**Protects:**
- `scripts/practice.py` — preserves each number and prevents an automatic addition from undoing a removal.

The Git common directory holds `de-practice/practices.json` privately across worktrees. Format 1 assigns increasing P numbers, retains removed rows and keeps a revision for each row. A version records time, Chinese and English. The latest wording is shown. The latest completed English of active rows is what new sessions read. Running agents keep what they read until they start again.

The detached judge returns both languages and one sentence. Keep the quote only if it occurs verbatim in the prompt. Take the time from submission and the recipient from Paseo when known. A committed practice at close has a task slug and no personal quote. Unknown fields stay unknown. The first visit to Practices requests one translation of missing Chinese through the same tool-free Sonnet command. It receives the English line only. Until then the page shows English. A rewrite keeps the person's wording and sends only that text for English translation. On failure the previous English remains in force and the command can retry.

Bridge shows project-wide practices separately from work and talks. Leaving the list marks the displayed numbers seen independently of hook notices. Removing, restoring and rewriting use the pane's five seconds to take back a press. Bridge calls `de practice` after that delay. Agents can use the same commands directly. Stale edits fail against the row revision. A model call runs outside the lock and its result applies only to the revision it read. Filling in Chinese alone leaves the revision unchanged so it cannot invalidate a pending edit.

### Recovery and older versions

Listing a project with no practice files returns an empty list without creating any. Session start waits up to one second for the lock. If it times out or the record cannot be loaded or published, it warns and uses the published English minus removed lines.

Each normal access to the record takes the project's practice lock, imports unknown English from `lines.md` and `undone.md`, then repairs differing files by atomic replacement. Imported lines start seen, without invented provenance or dates. A missing active line is written back unless the removed file names it. A removed or superseded line in the active file is dropped. When both list the same line, removal wins even on first import. That may hide a deliberate re-add by an older version. The person can put it back from the removed list.

Commit the JSON before rendering the English files, with one exception. Restore first clears that line from `undone.md`. An interruption before the JSON changes still leaves it removed. An addition stages its notice before committing so recovery can drop an orphan. The latest undoable addition determines `previous.md`. Recovery also drops removed notices and updates rewritten ones. No separate publication log is needed.

To downgrade, stop writers, finish recovery with `de practice list` and switch versions. Older versions ignore the JSON and use the existing English, undo and notice files. They can still re-add removed lines until the next access by a new version. Keep the private record across upgrades. Deleting it loses numbers, source, seen marks, dates, rewrite history and protection against superseded wording. The English files retain the current and removed lines.

## Consequences

The record contains personal words outside tracked files. Anyone with access to the project record or its Bridge page can read them. A command can change a practice or mark it seen. Exact English matches are blocked across all versions of a row. Paraphrases can return.

Alternating older and newer versions can make “undo the latest” remove an older practice, which the person can restore from the removed list.

A host restart loses a pending press. An unsent rewrite is held only on screen: leaving the page loses what is being typed, and closing or reloading the panel loses taken-back words.
