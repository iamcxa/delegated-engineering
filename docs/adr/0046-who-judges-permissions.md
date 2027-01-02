# 0046. The nearest open first officer judges a helper’s permission request

Date: 2027-01-02

## Status

Accepted. Replaces the permission routing and escalation in [ADR 0036](0036-bridge-notifies-the-parent-of-a-stopped-agent.md). Error stops keep their direct-parent path.

## Context

An agent can open another first officer. A helper can also start a helper. The immediate parent alone cannot tell Watch who should decide. A slow response from an officer does not transfer that decision to the person.

## Decision

An agent is a first officer if it started a Progress run, owns a registered piece or has no parent label. Watch shows that officer’s own request to the person immediately.

For a helper, Watch follows parent IDs to the nearest first officer present in the agent list and not archived. An unloaded process still qualifies. If the chain ends, breaks or loops without an open officer, the person sees the request immediately with the notice failure. Watch checks the judge again before sending.

When an officer is archived, Paseo detaches helpers in other workspaces and helpers with an open tab. Their parent chain no longer leads to the officer above. Paseo archives the remaining helpers in the same workspace. They keep their parent label, but Watch sends no notices for archived helpers.

After three minutes Watch queues a notice to the officer. Watch keeps a receipt per receiver for the requests open together under ADR 0036. A failed check before a fallback send cannot use up the officer’s notice, except in the case named under Consequences. A queued or uncertain send to the same receiver is never repeated. If a read identifies a different judge after three minutes, Watch tells that officer immediately. This also applies if the previous judge is found archived at the final check or later and the current parent chain still identifies another open officer. With no open officer left, the person gets the request itself.

The helper still appears stopped on its page and in the agent list. Its request stays out of the waiting list, pill and stuck count. Watch shows one reminder once both thirteen minutes have passed since the oldest open request and ten minutes have passed since the queue accepted this officer’s notice. A failed or uncertain notice to this officer shows the reminder immediately. It names no command and offers only the officer’s conversation. Each officer with reminders counts once in all three places under the existing filter. The reminder shows the longest wait and leaves when the last such request closes.

## Consequences

Watch reuses the server’s board, register and agent reads. If the agent list, register or board records cannot be read, it follows ADR 0036 until they recover. Unrelated card, map and history failures leave the judge in place. The in-memory request clock and each receiver’s receipt survive changes of route. Watch adds no polling, stored data or authority to grant permission. Queue acceptance does not prove the officer read the notice.

Until a pane has read the boards since the plugin started, ADR 0036 applies.

If the records become unreadable while Watch checks an officer that is not loaded, that officer may never be told of the request. The reminder then says the officer could not be notified, and the person still sees it.

In a project no read has identified yet, Watch follows the parents, so a first officer known only from a run there is treated as a helper and its parent is notified until a read identifies the officer.

A helper working inside an officer’s own session can appear to Watch as the officer. Without a separate agent identity Watch treats the request as the officer’s own and never infers the helper from its words.
