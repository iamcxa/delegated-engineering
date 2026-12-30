# 0028. The DE panel may send the Captain's answers and keep his words

Date: 2026-12-27

## Status

Accepted

## Context

ADR 0010 lets a Fleet tab show only what a `de fleet` command prints, so that screen and agent read one thing. The DE panel shows where the work stands under the same rule. But what waits for the Captain is answered somewhere else, and agents reword what they record, so his exact words are lost and he cannot see whether an answer arrived. A panel that only shows cannot mend either.

## Decision

**Words:** Captain, 2026-12-27, yes to keeping the panel as he tried it, answering and following up included (private decision record). Captain, 2026-12-28, yes to the panel sending as him, to the two stored files, and to who can act as him (private decision record). Captain, 2026-12-28, yes to five seconds in which he can take an answer back, before that ten (private decision record).

**Options considered:**
- the panel's server sends his answers and follow-up questions to agents, and keeps his exact words in files of its own; everything else in the panel stays a view of what `de fleet` prints (chosen)
- the panel only shows, and he answers in the Progress panel and in the conversations
- a new `de` command sends and keeps, and the panel calls it

**Recommended:** the first option. The second is what he had. The third needs a way for a command to act as him in Paseo, which would give every agent that can run `de` the same power.

**Protects:**
- `paseo-plugin/server/answers.ts` — saves each step before it takes effect, holds an answer five seconds, sends it once, keeps it word for word
- `paseo-plugin/server/send-answer.ts` — the only place that sends anything to an agent, and what it sends

**What the server may send.** Two kinds of message, each only after he pressed send and five seconds passed in which he can take it back:
- an answer to a question that a Progress board shows as waiting at that moment, in the form the Progress plugin uses;
- a further question of his, with one line that quotes, shortened, what it goes on from.

Nothing else is sent: no reminder, no summary, nothing on a timer of its own. While one answer to a question is held or going out, a second one is refused, and so it is after one with an option went out and is not yet recorded; words without an option may be a question of his own, so another answer may follow them, but never the same words while nobody knows whether they arrived; the panel he sent it from still shows it, and it is kept with his drafts.

**To whom.** An answer goes to the agent that asked, as the board names it. When that agent is gone he may choose another, and only one that the project's boards name; if the asker can be reached again at the moment of sending, it gets the answer and the other does not. A message to another agent says whose question it was and quotes his words, so that the title of a question cannot pass for an instruction. A further question goes to the agent he asked, or that asked him, as the record names it. The screen names only the question or the entry and his words; the server reads the receiver from the record. An archived agent is never opened again by a message. The panel asks Paseo to join a running turn only for Claude or Codex with no pending permission. Otherwise it queues the message.

**What it keeps.** Two files in `~/.local/state/delegated-engineering/pane/` on the host, readable by the host's user alone: `answers.json` (each answer, when, to whom, how far it got, and every text he wrote in a box or option he chose there, in the order they came: the last one stands in the box, and none is removed when another comes, when he clears the box or when he sends) and `follow-ups.json` (the same for further questions, with what each goes on from and the reply that came). A question is told by its key and the time it was asked, because a board may give the key of a removed question to a new one. The files are never read by a `de` command and never enter a repository. While one is written it stands beside itself with the ending `.new`. A file that is damaged or from a newer version is set aside under another name; one that the host may not read is left alone, and nothing is sent or kept until it can be read. Nothing is removed from them by itself.

**What the panel may say.** It says an answer was received only when the board holds the same words, or the option he chose, noted by the agent it was sent to after it went out; any other record there is shown as what is on record, beside what he sent. A reply is shown only when that agent noted the same words after his went out and no other message or entry fits as well; otherwise the panel says that no reply is seen. Words are the same when they are equal but for spaces and line ends. What was going out when the host stopped or the line broke gets neither, because nobody knows that it arrived. While the board has a question open, words he sent without an option leave it among the questions that wait for him; the number on the pill leaves it out while they are on their way and while the agent is at work, for up to ten minutes. For up to ten minutes after sending, the panel checks the running turn when no permission is pending. A turn that began at or before the send shows only that the agent is at work, even after a permission clears. The panel infers that the agent is reading the message only if the turn began after the send and no more than eight seconds later. Paseo does not say what a turn is about.

This departs from ADR 0010 for the DE panel in these points alone. The Fleet panel keeps to it, and so does everything the DE panel shows of the work.

## Consequences

- **Whoever can use the panel can act as the Captain.** On a shared Paseo any person who can open it can read the kept words of every project on that host, answer a waiting question and send a further one, and the agent cannot tell who pressed. Paseo's own sign-in is the only guard; the panel adds none. A host that several people use should leave the panel out, or treat them all as the Captain.
- An answer in the five seconds survives closing the panel. After a restart of the host nothing goes out by itself: a held answer is his draft again, marked as not sent. One that was going out then, or whose line broke on the way, may or may not have arrived; the panel says so, never calls it received, and sends it neither again nor to another agent.
- When two panels write in the same box, a box opened later shows the text that reached the host last, which may be the older one; an open box keeps what stood in it when it was opened and what he wrote since, also when the saved text arrives later, and both stay in the file.
- The words lie on the host in plain text until someone deletes the files, which grow with every pause in his writing.
- The answer's form belongs to the Progress plugin and the discussion record to the Follow-up plugin. A change in either makes the panel say that nothing was received or that the record cannot be read; it does not make it guess.
- A message the panel sends without him pressing, a receiver taken from the screen, or a third store would reopen this.
