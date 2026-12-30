# 0036. Bridge notifies the parent of a stopped agent

Date: 2026-12-30

## Status

Accepted

## Context

A worker can wait for permission or stop on an error while its parent is still directing the work. Asking the person immediately gives them two conversations to follow. A timer in the pane would stop when the pane closed and could send once per open screen.

## Decision

Bridge may send one automatic message to the parent of an agent that has stopped. This is a narrow exception to [ADR 0028](0028-the-de-panel-may-send-answers-and-keep-words.md). The message comes from Bridge. It carries no decision, answer or permission from the person.

The plugin server reads the parent ID from the agent's `paseo.parent-agent-id` label. An agent without this label still goes straight to the person. A parent must exist and be open. If it is missing, closed or archived, the person sees the stop immediately with a line explaining that Bridge could not notify the parent.

With a reachable parent, the stop stays out of the person's waiting list, stuck count and pill for three minutes. If it still stands, Bridge checks both agents and queues one English message with the worker's title, the time it stopped and a short excerpt of its request or error. The message asks the parent to answer the request or tell the worker what to do. It never steers or interrupts a turn. A failed or uncertain send passes the stop to the person immediately without a retry. Ten minutes after a successful send, the same stop becomes visible to the person with both titles and the request. A resolved stop leaves the list. A separate question or recorded block keeps its own standing.

The host remembers each attempt by agent and permission request ID, or by agent and error start time. No new file is written. Only the server chooses the recipient and text. Clients subscribe to the result. A client cannot supply a message or ask for one to go out.

All other limits of ADR 0028 remain in force, subject to its other recorded amendments. In particular, answers and follow-ups still require a press, five seconds to undo, a receiver established from the record, and the same storage and receipt rules. This exception permits no other automatic message, board write, approval, or reopening of an archived agent.

## Consequences

- The first agent stop hook or client subscription supplies the host session. The server keeps watching after every pane closes. It listens to changes and reconciles the list once a minute. Fifty agents fit in one page of 200, so two screens still cost one list request per minute. Each notice due adds two individual checks and at most one queued send. No model is asked to record anything. A queued message can start a turn.
- A host restart loses the in-memory receipts. The same stop may cause a second message. For a stop already present at the first read, the agent update time is the best available start time. Queue acceptance does not prove that the parent has read the message.
- The server behavior is in `paseo-plugin/server/stopped.ts` and `paseo-plugin/server/parent-stops.ts`. The timing, cancellation, delivery and list cost are exercised in `paseo-plugin/test/parent-stops.test.ts`.
