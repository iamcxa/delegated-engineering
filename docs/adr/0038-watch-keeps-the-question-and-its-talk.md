# 0038. Watch keeps the question and its talk

Date: 2026-12-30

## Status

Accepted. Extends ADR 0028 and ADR 0035.

## Context

Free text can ask for clarification or settle a question. Inferring intent from the words or the latest agent message can close the wrong question. The same question can be open in two windows, on the page and at the foot of a conversation.

## Decision

Keep the ordered rows of the host's private pane file `answers.json`, version 1. A talk is the rows for the same `key` and `asked` time, in insertion order. There is no cap or pruning. Any future pruning must remove a whole talk or leave it intact. Only sent rows form its history. Drafts, delivery states and the five seconds to undo stay as before.

- Optional `kind` records the button pressed, `ask` or `answer`. An ask leaves the choice and the Progress question open. It supplies neither an answer nor a receipt. Unmarked rows keep their earlier interpretation, including the possibility that free text was a question. Questions without an asking agent keep their existing controls and delivery. They cannot be asked back or changed here.
- A replacement carries `from` with the former `choice`, `said`, `words` and `at`. The row's corresponding fields give the replacement and time. The host checks the previous answer and refuses a competing press during the hold or send, retaining its words as a draft.
- For asks and changes the target also carries the ADR 0035 `agent`, `project` and `drop`. Only the asking agent is addressed. The change asks it to record the new answer and explain what needs redoing. The same absolute `de fleet reply` command and collector link replies by press. The host joins `replies/<press>.json` on read, including late responses to earlier rounds. A reply is an explanation. Progress alone records what took effect, even if it differs or has no answer. Fleet continues to read that record.

## Consequences

Watch draws the optional chat footer from the pill's existing reads. Neither opening a question nor showing its talk sends a message. Hosts without the footer hook keep the question page.

Watch checks the sender's permissions at the press and does not check again after the five seconds. If the sending window has no open subscription at delivery, Watch treats it as closed and the message arrives without the sender's name.

Writers preserve unknown fields on rewrites. Before rolling back, let sends settle and copy the pane folder to a private backup. On its first write an older pane will strip `kind`, `from` and the ADR 0035 target fields from every row. It cannot distinguish an ask or show corrections. Restore it before resuming on this version if an older writer discarded fields. There is no migration of old answers.
