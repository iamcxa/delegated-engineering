After a compaction, run `de flow route dev review` again.

# Review

## For a cut, list the pieces and differences

**For a cut**, start from the commit on the `Checked whole:` line.

The first officer lists the pieces in order on the task card before opening any Draft.

Before the first piece is sent, the first officer writes there which pieces themselves touch stored data, permissions or what cannot be undone; only those are read in full.

No piece opens another task, whatever its size.

Add each pull request number at opening and its merge commit at merge.

- `Piece: <n> | <what it holds> | <starts from> | <pull request> | <merge>`

- `Left out: <what stays out on purpose, or none>`

List on the task card each difference from the checked whole added at the cut or made to fix a finding.

## For a cut, dispatch and check each piece

Dispatch the task’s builder with `delegated-engineering:build` to make each piece. Make and check pieces in parallel where one does not depend on another. Open the review of a dependent piece, and merge it, only after its parent has merged. Leave `pr` empty until the last piece’s Draft opens, then set it to that number. Before each review, dispatch a fresh verifier, not its builder, for the three checks of a piece on its exact head: it matches its part of the checked whole plus the listed differences, it works without later pieces, and its own tests and CI ran.

When the piece it starts from changes or merges, have the builder bring the later piece up to date.

Repeat all three checks on its new exact head.

Stay in `review` between pieces that pass.

Record each pass on its review card.

Only a return through `verify` needs another verify report and `de check walk` on the piece.

Repeat the three checks there and carry forward the whole's `Walk run:` lines with their original commits.

## For a cut, when the Captain would see a difference

If the Captain would see a change made at the cut, have him try the checked piece and say yes before it merges.

## After the last merge of a cut

- **After the last merge of a cut**, compare the commit on the `Checked whole:` line with main.

List and class each difference on the card before resolving any conflicts, even when one file holds several differences.

The four classes are main's own, left out on purpose, added at the cut or changed by a finding.

If main moved in between, merge main into a copy of the checked whole and compare the copy with main.

Have someone who did not build the change walk main once at the last merge commit.

Save the report as `<task slug>/walk/<N>.md` beside the card.

A difference that fits none of the four classes or a failed walk is a finding and returns the task to `build`.

## Close the review stage

After the task's last merge, once the checks and any walk that follow it have passed and before starting `learn`, the first officer sends the Captain one message covering what changed for users, every visible difference, what went unchecked, how to undo it and both answers required by PROTOCOL 4.

Next: `de flow route dev learn`. On a return to `build`, run `de flow route dev build` first.
