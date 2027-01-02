After a compaction, run `de flow route dev done` again.

# Done

## When scope has a Handoff line

Before closing, for each `Handoff:` line add `Ran: direction|outcome | <who ran it end to end, not its builder> | <walk report path>` outside `## Scope` on the task card. Dispatch a stand-in if no one else has run it. Update the existing Progress ticket note with the `Ran:` who-field and `captain_tried`; the two marks share that ticket. Run `${CLAUDE_PLUGIN_ROOT}/bin/de check handoff <card>` and hold the close unless it prints `ok`. It refuses a missing `Ran:` line, a blank who-field, the builder as runner, or a card without `builder:`.

## Before closing

Before the close, the first officer runs `python3 scripts/close_cleanup.py <slug> --remove --agents <the Paseo agent listing>` (add `--pr <n>` with the last pull request's number) and pastes its output into the task's card, never into a pull request.

It removes what is pushed and clean and names what it keeps and why; the first officer archives the Paseo agents it prints.

## Close

Run one command per call. For anchored tasks, run `de close <slug>`; correct any refusal and retry the same command. Otherwise run `spacedock merge guard <slug> --verdict passed --workflow-dir docs/dev`.

`de close` applies `Practice:`, opens or joins any `Again:`/`Change:` proposal, updates and commits linked map slices, then calls the merge guard.

After the guard succeeds `de close` names the practice in force with an undo for that exact line, or says it was undone. It also names the proposal path when present and slices waiting for the Captain.

## When the task is linked to a slice

Archived tasks with `verdict: rejected` are excluded from slice state; a slice linked only to dropped tasks keeps its state.

Without a recorded try, a linked slice waits for the Captain to try it once its tasks are merged, verified and walked if any owes a user walk; completion on verification evidence for agent-only walks or `Walk: none (<why>)` may be lowered when another linked task is less advanced.

Next: none. This stage is terminal.
