---
name: review-diff
description: Read one pull request's change at a pinned head and report findings, as a fresh dispatched worker that did not write it. Use only when a first officer dispatched you to the review stage of a review.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Review the change

Invocation: `delegated-engineering:review-diff`

1. Confirm the head you were given is the pull request's head now; if it moved, say so and stop.
2. Read the whole change (`gh pr diff <n>`) and the files around it that it depends on. Do not read the author's summary first.
3. Look for what would hurt after the merge: wrong behaviour, a claim with no proof run, work outside the stated purpose, something a reader cannot follow, a risk to data or to anything that leaves the machine.
   When the repository is public, also read the added lines, the pull request's body and the message of every commit it lists for private matter about anyone, meaning anything of the following that the repository does not already make public: a personal life, a person's name, an employer or a customer, a machine's setup, what a private record holds. Report each as a finding; locate a body line as `pr-body:N` and a commit line as `commit <short sha>:N`; quote only the first few words around it, never the private value itself, and say what to drop. Only in a learning entry in `LEARNING.md`, and in the body and commit messages of the pull request that carries it, the following is not private matter: the Captain's words about the work, decision, finding and task ids, times, record-derived numbers, and the names and pull request numbers of the method's own private record and archive repositories, and the account of the work that the entry draws from the method's own records (what was scoped, built, verified, reviewed and decided, and a card's state); a person's name, a personal life, an employer or a customer, a machine's private setup and a secret, and everything else private there, is still reported; any other pull request is checked by the private-matter check above exactly as before.
4. When you were told the change opened no development task: run the smallest behavioural check that can fail on the head and report what was run and what it did; and say whether the change is small as the dev skill (`delegated-engineering:dev`) defines it, quoting what makes it not small.
5. Report each finding on one line: the file and line, the quoted line, what goes wrong and with what input. No finding without a quoted line. Under each finding add `Cases: <test file or test patch> | <command and its failing output>`: tests that fail on the head and cover what a fix must hold (for a design choice, what the design must hold, not one patch), or `Cases: none | <why>` when no test can show it (prose, design, a private matter), never a test that greps page words; push nothing; on the next round run those cases and attack only the code the fix added, and the first officer rules on a `Case declined:`, not the checker. Say plainly when you found nothing.
6. Judge findings under rule 1 of the review workflow page's "Rules of a round". The open-ended search of step 3 is for round 1 only; a later round checks the criteria and the findings still open.
