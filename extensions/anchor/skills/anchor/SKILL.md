---
name: anchor
description: Write a card's anchor, the file `<slug>/learning.md` beside the card, as the first officer that ran it. Use when a development task is about to be closed or a plan is about to be filed in a project that lists `anchor` under that workflow in `.delegated-engineering.yaml`.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Anchor

Invocation: `delegated-engineering:anchor`

You ran this card as its first officer, so you write its anchor yourself. Dispatch no learn worker and open no learning pull request. A later reader starts from this file and goes back to the records, so name the record behind a line wherever one exists: a stage report, a finding id, a commit, a question.

1. Find the cards' folder: `python3 ${CLAUDE_PLUGIN_ROOT}/scripts/state_root.py docs/<w>` prints it (`docs/dev` for a task, `docs/plan` for a plan). The anchor is `<that folder>/<slug>/learning.md`.
2. For a development task, mark `pr` and `captain_tried` as the [development page](../../../../workflows/dev/workflow/README.md#learn) directs after the last merge and any checks under `review` pass. For the task's numbers line, run `python3 ${CLAUDE_PLUGIN_ROOT}/scripts/learn.py entry docs/dev <slug>` from the project's root. The first line it prints, starting `## docs/dev/<slug>`, is the numbers line. Make it the first line of the file and change none of its numbers; one it could not read stays `unknown`. The `Sources:` line under it says where each number was read; leave it and the lines after it out. A plan's anchor has no numbers line.
3. Write five sections under these headings, in this order. Under each write what happened, or `nothing`:
   - `## Friction`: what cost time, a return, a rejected round or a question to him.
   - `## What solved what`: what removed each friction.
   - `## Learned`: what this card showed that the next one can use.
   - `## Mistakes`: the mistakes made, each with who made it, yours included.
   - `## Next time`: what to do differently, or how a mistake is made good. For a development task, write exactly one plain line `Practice: <one short English sentence ending in a period>` for a repeatable working method, or `Practice: none | <why>` when there is none. If the same pain was seen again, add `Again: <the earlier anchor’s Practice sentence, verbatim>` and then `Change: <repository-relative path> | <the exact edit>`. Leave both out for a first sighting. List earlier committed sentences with `git -C <cards folder> grep -n '^Practice: ' HEAD -- '**/learning.md'`; `Again:` matches those anchors.
   - A practice sentence starts with an ASCII letter, has at most 300 ASCII characters, contains no backticks, double quotes or angle brackets, and ends in a period with no intermediate sentence ending or abbreviation followed by a space.
4. Commit the file in the checkout that holds the cards, naming only its path, and push it where that checkout has a remote. The close check reads the committed file, not the one on disk.
5. For a development task, run `de close <slug>` from the project. It adds the practice, opens or joins a learning proposal, updates and commits the linked map if present, then calls the merge guard; success prints the practice in force and its line-specific undo command, or says it was undone, the proposal path when present, and slices waiting for the Captain. If another map is serving the default address, supply `--service <the project map's canvas URL>`. Correct any refusal, commit the anchor if edited, and rerun the same command; for a proposal still at `proposed` with a conflicting edit copy its existing `Change:` line; for a proposal past `proposed` or archived record the repeat under `## Friction` and omit `Again:` and `Change:`. For a plan run `spacedock merge guard <slug> --verdict passed --workflow-dir docs/plan` as before. The folder moves to `_archive/<slug>/` with the card.

When the hook refuses the close or asks for the card to be reopened, it names what the anchor lacks: correct the file, commit it and close again. Do not close the card another way.

The anchor is a private record. It stays beside the card and never goes into a pull request, a commit message of the code repository or `LEARNING.md`. A repeated pain opens or joins a proposal through `de close`; the learning workflow decides and makes the official change.
