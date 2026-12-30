# 0041. A host register for pieces of work

Date: 2026-12-30

## Status

Accepted. The Captain approved the additional stored data on this date (private decision record). This extends the storage decisions in ADRs 0028, 0029 and 0031. The communication limits in those decisions and ADR 0036 stand.

## Context

One agent can be responsible for work in several projects. Tickets can be steps of the same piece. Progress numbers can repeat in the next run and its latest signer can be a worker. A queue, a limit across projects and a transfer of responsibility need a shared identity that outlives a run.

## Decision

Use one append-only register per home. A per-project file would need coordination across projects for every start. Replacing a snapshot would lose the history of precedence, transfers and refusals. Progress remains the source of steps, questions, notes and outputs. The register can work without a Progress link.

- `bin/de_piece_record.py` replays `~/.local/state/delegated-engineering/pieces.jsonl`. The file belongs to the host user, mode 0600. Each LF-terminated JSON object carries `v` (1), `kind`, `by`, `at` (local time with offset) and `id`. For a whole seat, `id` is `all` and `ids` lists the pieces in the act. The sequence gives the history and increasing P numbers across the host.
- `add` records owner, title, initial place and optional board, run start and ticket link. Later lines give only the arguments needed for the move. A swap names the displaced piece. A wait names a question, piece or date. A pause gives its end date and the question cited. Question references include board and time asked to distinguish reused numbers. A hand-over request names the current owner, a transfer the recipient. The sequence of moves determines order. A refused start against a registered ID appends a `refused` line with no effect on the piece.
- `bin/de_piece.py` takes an exclusive advisory lock on the register for replay, checking places, deciding the act, appending and syncing it. Reads take a shared lock. All writers must use this command on a local filesystem supporting these locks. The lock covers DE writers only. A change made directly in Progress can still put an owner over the limit.
- `bin/de_piece_progress.py` reads current Progress boards across the home. Resolve each signer through the parent chain first, including archived workers with known parents. If the resolved owners agree, their work counts together. An unknown signer contributes no evidence. If no owner is known or the known owners disagree, leave the work unassigned. Steps of a purpose count together. Separate sources on a shared board can identify separate purposes. This is an estimate where old tickets lack grouping or ownership information. An unassigned row is visible and consumes no place. An explicit link on addition or a later `link` act retains active work in its place and suppresses the matching legacy row. The latter act gives the piece ID, link and resulting place. A disagreement between a running board and a registered piece outside the running group appears in warnings. A new run can reuse a ticket without inheriting the link. No read imports anything.
- Old boards can contain unfinished runs long after work stopped. Counting all of them would prevent an owner from starting even their first new piece. An unregistered running row occupies a place only if its run has an accepted event within the last 24 hours. Use the latest event time in the run, independent of file modification time or activity on other runs. Older rows remain visible as quiet and can count again on new activity. Registration makes responsibility explicit, so every running registered piece counts regardless of age, including linked work. Linking a quiet run can therefore require a free place.
- Workers contribute to their owner's work. Only a hand-over gives a child independent responsibility. The limit is two running pieces per owner. One answered question can be cited for one specific third start. Leaving the running group ends that exception. A wait or pause that clears puts work first in the queue on read. Answering, removing or replacing the exact question releases the wait, as does finishing or replacing its run. The reader derives the reason from Progress. Merely losing access to a board cannot settle a wait. A proposed dependency that leads back to the waiting piece is refused. Nobody starts work or receives a message as a result of that read.

### Authority

An agent acts under its own `PASEO_AGENT_ID`. For a person's press only, Watch sets `DE_WATCH_ACT=person` for the individual command and supplies the list owner's ID in `PASEO_AGENT_ID`. Only `first` and `request` accept that convention. The act has `by` equal to `person` and a separate `owner`. Keep the marker out of inherited agent environments.

A transfer checks the recipient’s proposed ownership, including work its workers signed before it became an owner. For a closed or archived owner, Watch can record a request on any unfinished piece. Only an open ancestor or descendant verified by the parent links can then use `take` for that piece. The command records a single `hand` act with the taker as actor and recipient. If Paseo no longer lists the owner, a known descendant can still establish the relationship. Otherwise the person must restore the missing owner record before the chain can be verified. An open owner retains exclusive control over ordinary transfers.

**This convention is not a security boundary.** A local process can supply its own environment. Progress records an answer through an agent. For an agent’s `first`, `pause` or `start --allow`, DE checks that the owner, its ancestor or its descendant asked the question. Its title, question or option text must name the P id as a separate identifier when the answer was recorded. Later edits cannot supply or revoke that evidence. The reader keeps the wording at answer time in memory only. A question identified by board, number and time asked can serve only one of these acts, once, across the entire history. A No is not detected. The agent must read the answer and act only on consent. The number stays visible for review. The register stores no answer text.

### Recovery and older readers

A skipped Progress line produces a warning. Losing a whole file or folder can hide an owner's entire workload. Report its path and refuse starts and any act that would increase an owner's running count until read access returns. Other changes, including links that preserve or reduce the count, remain available. A command requiring a particular link or answer still needs that evidence. An unavailable agent list prevents ownership checks and therefore changes. A failed sync can leave a readable line. Check before retrying.

A missing register starts empty. A read creates nothing. Readers skip unknown kinds within version 1. Any incompatible change to the counting rules needs a version bump. On a newer version, a cut-off tail or a broken line, the reader reports the problem and gives only the usable prefix. An unreadable file also gives an explicit failure. Writers stop in all these cases. Stop writers and preserve a private copy before restoring a verified complete record or using a compatible version. A sandbox refusal needs host approval for that one command. There is no alternate write location.

## Consequences

The file retains titles, agent IDs and the history of acts in plain text without pruning. Watch receives at most the latest 200 recognized events, plus the current pieces from the entire record. The host-wide view can include other projects. Reads scale with the register and Progress histories. Changes to the host clock affect the 24-hour window and day boundaries. Listing agents with `paseo ls -a` can be slow on large hosts. A pause cannot end early. A half-written register line requires manual repair from a verified copy.

Earlier panes ignore the added key. Earlier commands cannot enforce these limits. Keep the register in place on downgrade. Removing it loses IDs, ownership, order, history and links. Progress is unaffected.
