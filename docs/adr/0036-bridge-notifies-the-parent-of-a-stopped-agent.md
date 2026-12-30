# 0036. Bridge notifies the parent of a stopped agent

Date: 2026-12-30

## Status

Accepted

## Context

A worker can wait for permission or stop on an error while its parent is still directing the work. Asking the person immediately gives them two conversations to follow. A timer in the pane would stop when the pane closed and could send once per open screen.

## Decision

Bridge may send one automatic message to the parent of an agent that has stopped. This is a narrow exception to [ADR 0028](0028-the-de-panel-may-send-answers-and-keep-words.md). The message comes from Bridge. It carries no decision, answer or permission from the person.

The plugin server reads the parent ID from the agent's `paseo.parent-agent-id` label. An agent without this label still goes straight to the person. A parent must exist and be open. If it is missing, closed or archived, the person sees the stop immediately with a line explaining that Bridge could not notify the parent.

The server uses agent updates even before the first complete list arrives. If the list is unavailable and the parent is unknown, the person sees the stop within thirteen minutes. Bridge leaves the notice due and sends it once if the parent proves reachable while the stop still stands.

With a reachable parent, Bridge checks both agents after three minutes and queues one English notice per worker. The notice identifies Bridge as the automatic sender and grants no approval. The plugin can name an agent as sender but has no system sender option. Bridge has no agent identity and never borrows one. The notice gives the worker's title and full ID, the start time and the oldest open request or error. It treats the worker's quoted words as data, marks shortened excerpts and asks the parent to check the stop, read the full text and act only within its own permissions. The parent can leave the decision to the person.

The notice covers the requests open together at the attempt. While any of those remain open, Bridge sends no further permission notice for that worker. A reopened request gets a fresh clock even if its ID repeats.

A successful turn clears the worker's error time and receipt. A turn that runs for at least three minutes also clears them, so a subsequent failure starts a new stop. Shorter failed or canceled turns keep the first error time and receipt. Each turn is timed separately so a loop of quick retries cannot postpone the person's notice.

A send has one minute to settle. A failure or timeout passes the stop to the person immediately without a retry. If delivery is uncertain, the row says the notice may not have arrived. At thirteen minutes from the oldest open request or the first failure, a remaining stop appears in the person's waiting list with both titles and the request.

The pane's stuck count and the pill's stuck count follow the same filter. The open conversation includes its agent and the workers it started, following known parent IDs through successive generations. Their questions follow the same filter. A stop outside it appears in the other agents' group, whose heading counts all its rows. With the filter off or in the fallback view, both counts include every stop and stuck piece. A resolved stop leaves the list. A separate question or recorded block keeps its own standing.

The server holds the clocks and receipts in memory. No new file is written. Only the server chooses the recipient and text. Clients subscribe to the result. A client cannot supply a message or ask for one to go out.

All other limits of ADR 0028 remain in force, subject to its other recorded amendments. In particular, answers and follow-ups still require a press, five seconds to undo, a receiver established from the record, and the same storage and receipt rules. This exception permits no other automatic message, board write, approval, or reopening of an archived agent.

## Consequences

- The first agent stop hook or client subscription supplies the host session. The server keeps watching after every pane closes. It listens to changes and reconciles the list once a minute. Fifty agents fit in one page of 200, so two screens still cost one list request per minute. Each notice due adds two individual checks and at most one queued send. No model is asked to record anything.
- A queued notice never steers or interrupts a running turn. It starts a new turn for an idle parent, including one the person stopped. A queued notice can outlive its request.
- A host restart or plugin reload loses the in-memory receipts. The same stop may cause a second message. For a stop already present at the first read, the agent update time is the best available start time. Queue acceptance does not prove that the parent has read the message.
- The server behavior is in `paseo-plugin/server/stopped.ts` and `paseo-plugin/server/parent-stops.ts`. The timing, cancellation, delivery and list cost are exercised in `paseo-plugin/test/parent-stops.test.ts`.
