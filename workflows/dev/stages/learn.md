After a compaction, run `de flow route dev learn` again.

# Learn

## Record the last merge

Only after the last pull request merges and any checks under `review` pass, set the card's `pr` to `pr-merge:<number>` with that pull request's number.

At that point, set `captain_tried` to `yes` only for a recorded yes.

## When the project uses anchor

When `.delegated-engineering.yaml` lists `anchor` under `dev` (see `extensions/anchor/EXTENSION.md` at the plugin root), write and commit `<slug>/learning.md` beside the card with `delegated-engineering:anchor`. Dispatch no learn worker and open no learning pull request. The three learning entry checks read this anchor in place of the trunk entry.

`scripts/learn.py entry` prints the numbers line. The first officer writes `## Friction`, `## What solved what`, `## Learned`, `## Mistakes` and `## Next time` after it.

## When the project does not use anchor

In any other project, the first officer dispatches `learn` to a fresh worker with `delegated-engineering:learn`, recording its dispatch stamp before any state commit.

Check that the worker appended one entry under `# Entries` of `LEARNING.md`, with numbers printed by `scripts/learn.py entry` and `Hurt:` and `Skipped:` each resting on a quoted record.

The worker reads each Captain resolution against its gate question and reports an `Override:` missing where his choice differs from the stated recommendation.

It also reads the card's sections that carry his words outside gates and reports a binding ruling there with neither an ADR nor a `Ruling:` mark.

## Learning entry checks

After a Bash call, the hook reports a closed task without a readable learning entry and asks for it to be reopened.

Before an Edit or Write sets the last-stage status, the pre-call hook refuses it if the fetched trunk has no readable entry.

Session start checks the same proof.

The dispatch subject dates the learn stage but is not proof of learning.

These checks do not prove who wrote the entry.

- **Bad:** a number typed by hand; `Hurt:` written from the first officer's account instead of the records; an entry before the last pull request merges.

## When the host has no hooks

On a host without hooks, run `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/learn.py" check` by hand.

## Before the close

Once the anchor is committed or the learning entry is merged, follow these steps.

After a compaction before the close, run `de flow route dev learn` again.

### When scope has a Handoff line

Before closing, for each `Handoff:` line add `Ran: direction|outcome | <who ran it end to end, not its builder> | <walk report path>` outside `## Scope` on the task card. Dispatch a stand-in if no one else has run it. Update the existing Progress ticket note with the `Ran:` who-field and `captain_tried`; the two marks share that ticket. Run `"${CLAUDE_PLUGIN_ROOT}/bin/de" check handoff <card>` and hold the close unless it prints `ok`. It refuses a missing `Ran:` line, a blank who-field, the builder as runner, or a card without `builder:`.

### Clean up

Before the close, the first officer runs `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/close_cleanup.py" <slug> --remove --agents <the Paseo agent listing>` (add `--pr <n>` with the last pull request's number) and pastes its output into the task's card, never into a pull request.

It removes what is pushed and clean and names what it keeps and why; the first officer archives the Paseo agents it prints.

### Close

Run one command per call. For anchored tasks, run `de close <slug>`; correct any refusal and retry the same command. Otherwise run `spacedock merge guard <slug> --verdict passed --workflow-dir docs/dev`.

`de close` applies `Practice:`, opens or joins any `Again:`/`Change:` proposal, updates and commits linked map slices, then calls the merge guard.

After the guard succeeds `de close` names the practice in force with an undo for that exact line, or says it was undone. It also names the proposal path when present and slices waiting for the Captain.

### When the task is linked to a slice

Archived tasks with `verdict: rejected` are excluded from slice state; a slice linked only to dropped tasks keeps its state.

Without a recorded try, a linked slice waits for the Captain to try it once its tasks are merged, verified and walked if any owes a user walk; completion on verification evidence for agent-only walks or `Walk: none (<why>)` may be lowered when another linked task is less advanced.

Next: none. The `done` stage is terminal.
