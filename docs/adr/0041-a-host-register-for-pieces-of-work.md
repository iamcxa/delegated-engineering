# 0041. A host register for pieces of work

Date: 2026-12-30

## Status

Accepted. The Captain approved the additional stored data on this date (private decision record). This extends the storage decisions in ADRs 0028, 0029 and 0031. The communication limits in those decisions and ADR 0036 stand.

## Context

One agent can be responsible for work in several projects. Tickets can be steps of the same piece. Progress numbers can repeat in the next run and its latest signer can be a worker. A queue, a limit across projects and a transfer of responsibility need a shared identity that outlives a run.

## Decision

Use one append-only register per home. A per-project file would need coordination across projects for every start. Replacing a snapshot would lose the history of precedence, transfers and refusals. Progress remains the source of steps, questions, notes and outputs. The register can work without a Progress link.

- `bin/de_piece_record.py` replays `~/.local/state/delegated-engineering/pieces.jsonl`. The file belongs to the host user, mode 0600. Each LF-terminated JSON object carries `v` (1), `kind`, `by`, `at` (local time with offset) and `id`. For a whole seat, `id` is `all` and `ids` lists the pieces in the act. The sequence gives the history and increasing P numbers across the host.
- `add` records owner, title, initial place and optional board, run start and ticket link. Later lines give only the arguments needed for the move. A swap names the displaced piece. A wait names a question, piece or date. A pause gives its end date and approval. Question references include board and time asked to distinguish reused numbers. A hand-over request names the current owner, a transfer the recipient. The sequence of moves determines order. A refused start against a registered ID appends a `refused` line with no effect on the piece.
- `bin/de_piece.py` takes an exclusive advisory lock on the register for replay, checking places, deciding the act, appending and syncing it. Reads take a shared lock. All writers must use this command on a local filesystem supporting these locks. The lock covers DE writers only. A change made directly in Progress can still put an owner over the limit.
- `bin/de_piece_progress.py` reads current Progress boards across the home. A single known signer can identify old work. Steps of a purpose count together. Separate sources on a shared board can identify separate purposes. This is an estimate where old tickets lack grouping or ownership information. An unassigned row is visible and consumes no place. Explicitly linking active work retains its place and suppresses the matching legacy row. A new run can reuse a ticket without inheriting the link. No read imports anything.
- Workers contribute to their owner's work. Only a hand-over gives a child independent responsibility. The limit is two running pieces per owner. An answered question can justify one specific third start. Leaving the running group ends that exception. A wait or pause that clears puts work first in the queue on read. Nobody starts work or receives a message as a result of that read.

### Authority

An agent acts under its own `PASEO_AGENT_ID`. For a person's press only, Watch sets `DE_WATCH_ACT=person` for the individual command and supplies the list owner's ID in `PASEO_AGENT_ID`. Only `first` and `request` accept that convention. The act has `by` equal to `person` and a separate `owner`. Keep the marker out of inherited agent environments.

**This convention is not a security boundary.** A local process can supply its own environment. Progress records an answer through an agent. DE checks the question and its recorded state. It cannot authenticate who answered or decide whether the words grant this permission. The agent must check that meaning. The question reference remains visible for review. The register stores no answer text.

### Recovery and older readers

Missing data starts empty. A read creates nothing. Readers skip unknown kinds within version 1. Any incompatible change to the counting rules needs a version bump. On a newer version, a cut-off tail or a broken line, the reader reports the problem and gives only the usable prefix. An unreadable file also gives an explicit failure. Writers stop in all these cases. Stop writers and preserve a private copy before restoring a verified complete record or using a compatible version. A sandbox refusal needs host approval for that one command. There is no alternate write location.

## Consequences

The file retains titles, agent IDs and the history of acts in plain text without pruning. Watch receives at most the latest 200 recognized events, plus the current pieces from the entire record. The host-wide view can include other projects. Reads scale with the register and Progress histories. Changes to the host clock affect day boundaries.

Earlier panes ignore the added key. Earlier commands cannot enforce these limits. Keep the register in place on downgrade. Removing it loses IDs, ownership, order, history and links. Progress is unaffected.
