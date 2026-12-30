# 0035. Bridge asks about a piece of work

Date: 2026-12-30

## Status

Accepted

## Context

The Captain approved asking on a piece or step and keeping the exchange with that work. Two identical questions can be open with the same agent. Its answers can arrive in reverse order, across turns and restarts. The matching by words used for further questions in ADR 0028 cannot distinguish them. A talk number from ADR 0029 can cover several questions.

## Decision

Give each press a random identifier. Show the words that will accompany the question, including the absolute command beside this pane. After the five seconds for taking it back, check the board, run, holder and workspace again. Send only to that agent. The agent runs `de fleet reply <press>` with the answer on standard input. When that fails it answers in chat. Bridge offers the conversation when there is no linked answer. It never assigns a chat message by its position or words. Answering an agent's own question stays as in ADR 0028.

**Options considered**

- Choose the latest turn or match by words. Both fail for overlapping questions.
- Require a tagged answer in chat. This leaves the tag in the conversation and fails when the agent writes ordinary prose.
- Have the command write the permanent file directly. An agent confined to its workspace and temporary files could read the question but its write was refused.
- Use one private temporary directory per press and let the pane collect the answer (chosen). Both tested providers could answer this way.

**Protects**

- `bin/de_fleet_reply.py` checks the press, agent and project and atomically publishes a complete answer. Retrying the same answer succeeds. A different answer cannot replace it.
- `paseo-plugin/server/replies.ts` checks the press, agent and project again before keeping a reply. Only the pane writes its permanent store.

## Consequences

The host keeps `work-talks.json` beside `answers.json`, with the piece and run, optional step, who tied it, the talk and its delivery details, drafts, exact accompanying text and absolute drop location. A private directory under the host's temporary folder is created with mode 0700 before sending. The command reads its location from the press. The provider may use another temporary folder. The pane collects on startup and when reading, saves the answer and time in `replies/<press>.json` with mode 0600 and removes the settled drop. A purge before collection can lose an answer. The question stays available with the way to chat.

As in ADR 0028, one host owns the files. Local processes of the same user can read them and supply their own environment. These checks prevent mistaken attribution between cooperating agents. They do not authenticate a hostile local process. A successor with the same home can read the files. Earlier panes ignore them. To roll back, let pending sends settle and return to the earlier pane, leaving the files and talk numbers in place. Deleting those files removes the pane's copies and can strand outstanding replies.
