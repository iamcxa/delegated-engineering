# 0044. Link a conversation to a bet on the project map

Date: 2026-12-31

## Status

Accepted. Extends [ADR 0041](0041-a-host-register-for-pieces-of-work.md) and [ADR 0043](0043-watch-supplies-progress-tools.md).

## Context

A first officer and its workers need to know how much time remains on a bet. A worktree or a ticket alone cannot tell us which bet the conversation serves. The plan can change while work is under way.

## Decision

A conversation explicitly chooses or leaves one bet per project. Append the project name, conversation id and card id with the version, time and act to the host's private `bets.jsonl`. Use the piece register's locking and durable append. Read the name and dates from the main checkout's map each time. The map and Progress records stay unchanged.

Watch can append the timing to the result of starting or finishing a ticket or asking a question. A worker without a link inherits the nearest linked ancestor's bet for this read. The lookup is optional and bounded. It cannot change the recorded act.

## Consequences

Worktrees share a project name. Two main checkouts with the same folder name share that key for the same conversation. Renaming the checkout requires linking again. A damaged line is reported and blocks changes to these links until repaired. Other readable links remain visible.
