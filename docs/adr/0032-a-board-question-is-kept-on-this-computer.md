# 0032. A question asked on the board is kept on this computer

Date: 2026-12-30

## Status

Accepted

## Context

A question asked on the Blueprint board went to an agent, and the answer came in the conversation with that agent alone. The board stored nothing, so it could not show the answer, and the Bridge panel had the question only when the agent noted it.

ADR 0011 says that Blueprint keeps no second record store. That is about the work on a card: its steps, its questions to the Captain and its outputs, which are Progress records. What the Captain asks on the board is none of these: it has no ticket and no run, and it is asked of an agent, not by one.

ADR 0028 and 0029 say that a third store of the Bridge panel, or a store of anything he wrote, would reopen them. The panel's own files stay as they are: this store belongs to Blueprint, and the panel only reads it, through `de fleet discussion`. That what he wrote is stored is the ruling below.

## Decision

**Words:** Captain, 2026-12-30, yes to the answer coming back to the board and to what is stored (private decision record).

**Options considered:**
- one file for each map in the home folder of the person, with the shape that the Bridge panel already reads (chosen)
- a file beside the map, or in the private records of the project
- the agent notes the question in Follow-up, and the board reads Follow-up's file

**Recommended:** the first option

**Protects:**
- `product-map/lib/questions.mjs` — the one place that writes the file: under a lock, whole or not at all, for its owner alone
- `bin/de_fleet_discussion.py` — `read_boards`, which gives the same record to the Bridge panel

**What is stored.** `~/.local/state/blueprint/questions/<hash of the path of the map>.json` holds the path of the map and, for each question: an ID, the words, the IDs of the cards and of the open board, what it is about in the words the page showed, when it was asked and when Paseo took it, the agent, the earlier question it goes on from, the answer as the agent gave it and when it came, whether the Captain opened it, and the doubt whether it went out. What it is about is the names of up to five of the cards and the number of the others, and without a card the name of the board. The names of the fields are those of a talk in `paseo-plugin/shared/discussion.ts`; `cards`, `board` and `opened` are the board's own. The name of the agent and whether it works are asked of Paseo each time. Words that he did not send, or took back, are not stored. The board does not show the answers yet: until it does, no question goes on from another and `opened` stays false.

**Who writes.** The service of the board writes a question before it sends it, because a quick agent answers at once, and takes it out again when Paseo surely never had it. It is written with the doubt whether it went out, and only Paseo's yes or an answer takes the doubt away: so a question that was cut off on its way does not look like one that waits for its answer. The agent writes the answer with `blueprint answer`, named by the ID in the message. A second answer replaces the first only with `--replace`. An answer has at most 100,000 characters. The message tells the agent not to note the question in Follow-up, where it would stand a second time.

**Who reads.** The Bridge panel shows a question in the project its map lies in, whoever was asked, also when a repository of its own lies between, as the records of a project often do. So a map in a project that lies inside another project stands in both. A file is read only under the name that belongs to the map it holds, and never through a symbolic link. One damaged entry stops the writing and leaves the file as it is; the panel names it and shows the others. When all entries are too much for one print, the older answers from boards are left out, and each says so and names the file.

**Why not beside the map.** A map lies in a repository, and often in a public one or in one that others read. A file there would be committed with it sooner or later.

## Consequences

- The questions and answers stay on this computer. No repository and no backup of a repository has a copy: when the file is lost, they are lost.
- The list goes by the path of the map. When the map is moved or renamed, or opened from another checkout, the board begins an empty list; the Bridge panel still shows the old entries.
- An agent in a sandbox that may not write to the home folder has to ask for that one command.
- An agent that does not run the command leaves the question without an answer there, although it may have answered in the conversation.
- To delete them, remove the file of that map. Its numbers in the Bridge panel are never given again (ADR 0029).
- Storing anything more of what he does on the board would reopen this.
