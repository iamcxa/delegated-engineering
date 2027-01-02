# 0046. The nearest open first officer judges a helper’s permission request

Date: 2027-01-02

## Status

Accepted. Replaces the permission routing and escalation in [ADR 0036](0036-bridge-notifies-the-parent-of-a-stopped-agent.md). Error stops keep their direct-parent path.

## Context

An agent can open another first officer. A helper can also start a helper. The immediate parent alone cannot tell Watch who should decide. A slow response from an officer does not transfer that decision to the person.

## Decision

An agent is a first officer if it started a Progress run, owns a registered piece or has no parent label. Watch shows that officer’s own request to the person immediately.

For a helper, Watch follows parent IDs to the nearest first officer present in the agent list and not archived. An unloaded process still qualifies. If the chain ends, breaks or loops without an open officer, the person sees the request immediately with the notice failure. Watch checks the judge again before sending.

After three minutes Watch queues one notice to the officer under the receipt rules of ADR 0036. The helper still appears stopped on its page and in the agent list. Its request stays out of the waiting list, pill and stuck count. At thirteen minutes from the oldest open request, or sooner if the notice fails or delivery is uncertain, Watch shows a reminder about the officer. It names no command and offers only the officer’s conversation. Each officer with reminders counts once in all three places under the existing filter. The reminder shows the longest wait and leaves when the last such request closes.

## Consequences

Watch reuses the server’s board, register and agent reads. Until those records are readable it follows ADR 0036. The same in-memory clock and receipt survive a change of route. Watch adds no polling, stored data or authority to grant permission. Queue acceptance does not prove the officer read the notice.

A helper working inside an officer’s own session can appear to Watch as the officer. Without a separate agent identity Watch treats the request as the officer’s own and never infers the helper from its words.
