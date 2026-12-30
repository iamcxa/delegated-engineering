# 0035. Bridge asks about a piece of work

Date: 2026-12-30

## Status

Accepted

## Context

The Captain approved asking on a piece or step and keeping the exchange with that work. Two identical questions can be open with the same agent. Its answers can arrive in reverse order, across turns and restarts. The matching by words used for further questions in ADR 0028 cannot distinguish them. A talk number from ADR 0029 can cover several questions.

## Decision

Give each press a random identifier. For a typed question, show the words that will accompany it, including the absolute command beside this pane. A preset pressed on a row or page sends the same context as a typed question without showing a preview first, and the talk lets the person read exactly what went along afterwards. Keep the preview in host memory by press, bound to its project, recipient, location and talk. Send exactly those words even if the step has new activity. A lost or mismatched preview cannot be sent. After the five seconds for taking it back, check the board, run, holder and workspace again. Send only to that agent. The agent runs `de fleet reply <press>` with the answer on standard input. When that fails it answers in chat. Bridge offers the conversation when there is no linked answer. It never assigns a chat message by its position or words. Answering an agent's own question stays as in ADR 0028.

Watch keeps one preset per stop for the same holder, piece and step in a board run. The existing `choice` field records `silent` or `stuck` for a preset and stays null for a typed question. A stale window adopts the first press while it is held, sending, sent or answered. A failed preset stays at its button for that stop. Taking it back or a failed delivery allows another press. Neither changes the draft. The five-second undo stays where the preset was pressed even if the work resumes. A typed question still in its hold explains why a preset must wait.

The reply command reads at most 64 KiB plus one byte to detect overflow. Both the UTF-8 answer and the complete JSON file must fit in 64 KiB. The command tells the agent to shorten an oversized answer and retry the same command. The collector checks file size before reading. The preview budgets 64 KiB for earlier exchanges. It drops the oldest rounds first and says when it does. It always keeps the newest question in full, even if that question alone exceeds the budget. If its answer does not fit, the preview keeps the beginning of the answer through the last complete character that fits and marks the cut. The saved answer stays whole.

Discussion keeps the talks of earlier runs under the piece title from the first preview. Opening one shows its own questions and linked replies. The timeline of a piece or step shows talks only for its current board run because ticket numbers can be reused. The box keeps failed questions from this run until a later send goes out from that box. A hold or an uncertain send leaves them in place. After a run changes, Discussion lists unresolved failures under their original titles. Each failed press can be copied even after the agent leaves, or put away separately from a delivered talk using the existing talk action. Sending those exact words again on the same board, piece and step clears the earlier failure from Discussion. This rule only hides a failed send. It never links an answer or continues a talk across runs.

**Options considered**

- Choose the latest turn or match by words. Both fail for overlapping questions.
- Require a tagged answer in chat. This leaves the tag in the conversation and fails when the agent writes ordinary prose.
- Have the command write the permanent file directly. An agent confined to its workspace and temporary files could read the question but its write was refused.
- Use one private temporary directory per press and let the pane collect the answer (chosen). Both tested providers could answer this way.

**Protects**

- `bin/de_fleet_reply.py` checks the press, agent and project and atomically publishes a complete answer. Retrying the same answer succeeds. A different answer cannot replace it.
- `paseo-plugin/server/replies.ts` checks the press, agent and project again before keeping a reply. Only the pane writes its permanent store.

## Consequences

The host keeps `work-talks.json` beside `answers.json`, with the piece and run, optional step, who tied it, the talk and its delivery details, drafts, exact accompanying text and absolute drop location. When a linked answer comes into view, its row in `work-talks.json` gains `seen: true`. Without that field an answer still counts as new. A private directory under the host's temporary folder is created with mode 0700 before sending. The command reads its location from the press. The provider may use another temporary folder. The pane collects on startup and when reading, saves the answer and time in `replies/<press>.json` with mode 0600 and removes the settled drop. A purge before collection can lose an answer. The question stays available with the way to chat.

As in ADR 0028, one host owns the files. Local processes of the same user can read them and supply their own environment. These checks prevent mistaken attribution between cooperating agents. They do not authenticate a hostile local process. A successor with the same home can read the files. Earlier panes ignore them. To roll back, let pending sends settle and return to the earlier pane, leaving the files and talk numbers in place. Deleting those files removes the pane's copies and can strand outstanding replies.
