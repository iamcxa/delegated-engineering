# 0040. The pane follows the conversation

Date: 2026-12-30

## Status

Accepted

## Context

Putting a second group under a conversation's waiting list made the number beside the heading and the work behind it refer to different sets of agents. A separate block for stopped work repeated its rows.

## Decision

The first page uses the conversation filter for progress, the timeline and the waiting drawer. The drawer includes the same workers as the conversation's questions. Clearing the filter reveals all agents, including their stops. This replaces the separate group for other agents in [ADR 0036](0036-bridge-notifies-the-parent-of-a-stopped-agent.md). The server still decides when a stop reaches the person. A recorded block stays with its piece, where the person can ask for an explanation.

A piece page narrows its own contents and leaves the conversation filter alone. Closing it returns to the same view. A question keeps its standing across the drawer, timeline and page.

Opening a practice marks only that practice seen. The list and its detail share one sheet, so the list disappears even when the reader is still browsing. This replaces the list exit rule in [ADR 0033](0033-project-practices-in-bridge.md).

## Consequences

The drawer can be empty while another conversation needs attention. The filter in the header shows whose work is visible. A stop reaching the person can be counted alongside questions without acquiring an answer button. The conversation pill keeps its separate counts.

Placement uses the existing records. A dependency between steps does not establish a deliberate pause. The order in which records moved does not establish a priority or a limit on work. No placement, decision or new message is written by this view.
