# 0031. The DE panel tells an agent to ask, and takes things away and puts them back

Date: 2026-12-30

## Status

Accepted

## Context

Work can need the Captain while no agent asked him: that stood only in the name of a stage, so nothing counted it and nobody asked. He also could not get rid of a question, a talk or a piece of work that he did not want before him, but by asking an agent. ADR 0028 lets the panel send answers and further questions and says that a message of another kind, or a third store, would reopen it.

## Decision

**Words:** Captain, 2026-12-29, yes to the picture with both and to storing what they need (private decision record).

**Options considered:**
- the panel sends two more kinds of message when he presses for them, and keeps in two files of its own what he pressed (chosen)
- the panel shows that work needs him, and he writes to the agent himself
- the board gets fields for both, written by a `de` command

**Recommended:** the first option. The second is what he had. The third lets every agent that can run `de` say that he took something away.

**Protects:**
- `paseo-plugin/server/needs.ts` — tells an agent once to ask, and only while the board says that the step needs him
- `paseo-plugin/server/away.ts` — does nothing before the five seconds are over, and stops only the one agent that holds the piece of work and has no other

**When work needs him.** A step needs him when its stage begins with `等你`, or with `要你` and a colon; what follows is what is needed. Nothing is read out of a note or out of the middle of a stage. It is over when the stage changes, when the step ends, when a question on the step is asked after that or was still open when the stage was written, and when the stage names a question. `de fleet progress --json` prints it as `needs`. An agent still asks its questions itself; this is for when it did not.

**What the server may send, beside ADR 0028.** Each only after he pressed and five seconds passed in which he can take it back:
- to the agent that had the step when he pressed, and only while it still has it: one sentence that names the step or the piece of work and asks for one question. The screen shows it word for word before he presses. For one need it goes out once; when nobody got it he can press again. When another agent has the step by then nothing goes out, and the page says so; he decides whether that one is to ask.
- to the agent that asked, that he does not answer a question, or that he wants to answer it after all, then with what he had begun to write;
- to the agent that has a piece of work, that he took it away, or put it back.

It goes to an agent only in the workspace of the board. The server reads the receiver and the number from the board, afresh right before sending; the screen names only the thing. Who has the thing, and what else an agent has open, is read again after the agent was looked up, and where the agent is with it: when the list of open agents has it in another workspace, or was read whole without it, nothing goes out and nobody is stopped. What moves after that last look is not seen. An agent is stopped in the middle of its turn only when it alone holds the piece of work he took away, works on it now, and has no other one open on the project's boards. Where no single agent holds it nobody is stopped, also not the one that was at it last, and its row says so. When the panel means to let a turn continue, only Claude and Codex can receive the message during that turn, and an agent using any other provider or waiting for permission reads it when its turn ends. Paseo gives a plugin no other way to stop an agent, so whether it stays stopped is up to the agent.

**What taking away does.** The panel leaves the thing out of its lists and numbers and keeps it in one list, with the way to put it back. Nothing is deleted from a board or from the record of talks by the panel; the agent is told to remove its question itself. Questions of a piece of work go and come with it. A question that he puts back and that the board still has open counts again at once. One that has its answer by then only comes back into the record, and nobody is told. One that the agent removed is asked anew under a new number; until its agent asks something, it stays in that list as asked for again. Nobody is told about a talk.

**What it keeps.** Two files beside those of ADR 0028 and 0029, in `~/.local/state/delegated-engineering/pane/` on the host, readable by the host's user alone:
- `told-to-ask.json`: which step, since when it needed him, the sentence, the agent it was for, when he pressed and how far it got;
- `taken-away.json`: each question, piece of work or talk he took away or put back, with its number, its title, its agent, when, how far the message got, and whether no agent was stopped because no single one held the work or no agent was told because the question had its answer.

Each store, as those of ADR 0028, is read once by the running plugin and from then on written as a whole. So one home is for one running Paseo: two hosts that share it can send a thing twice, and one writes over what the other kept. Going back to an earlier version of the panel keeps every act, but its next write drops the note that says why nobody was stopped or told.

Which piece of work a question belongs to is read from the board and not kept. What he had begun to write is in `answers.json` already.

**How to delete them.** Remove the file. Without `told-to-ask.json` the button is there again for what still needs him, and he may tell an agent twice. Without `taken-away.json` everything he took away is back in the lists, as far as a record still holds it; the agents are not told.

## Consequences

- Whoever can use the panel can stop an agent's work, as the Captain can.
- A stage that begins with `等你` and does not need him shows as if it did, until it changes.
- After a restart of the host nothing that was held goes out by itself.
- A reminder, a message without his press, or a store of anything else would reopen this.
