# 0045. Watch acts on the Captain's press

Date: 2027-01-02

## Status

Accepted

## Context

A stopped agent's row in Watch sends the Captain to the conversation for the request or error. He can make the same decision in Watch if his session can read the full request and the answer still applies when it goes out.

## Decision

**Words:** Captain, 2027-01-02, yes to one-time allow or refuse from Watch with the whole request shown first, five seconds to take it back, and one fixed retry sentence (private decision record).

**Options considered:**
- Show the request or error in Watch and act on the Captain's press after five seconds (chosen).
- Keep the action in the agent's conversation.

**Recommended:** Show the request or error and let the Captain act in Watch.

**Protects:**
- `watch-plugin/client/work/stop-press.ts` — checks the agent and the exact request again before sending through the Captain's app session

This amends [ADR 0028](0028-the-de-panel-may-send-answers-and-keep-words.md) and [ADR 0036](0036-bridge-notifies-the-parent-of-a-stopped-agent.md) for two actions in the Watch pane. A press may answer a pending tool request with one-time allow or refuse, or ask an agent still stopped by the same error to try again using the fixed sentence 「請再試一次。」. Custom actions and other requests open in the conversation. The Captain sees the complete command or file change before the option to allow appears.

The pane holds each press for five seconds. Taking it back or closing the pane cancels it. At the end the app client reads the agent again. If access is lost, the request is gone, or the request ID or content differs, the pane sends nothing. It uses the app client's permission response or message API from that press. An agent going on is shown from the host's observed state.

## Consequences

The plugin server still decides when a stop appears in Watch. Permission answers, retries and their text stay in the app session and add no Watch records.
