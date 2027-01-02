After a compaction, run `de flow route dev build` again.

# Build

## Dispatch the round

At the first build dispatch, the first officer writes `builder: <the dispatched worker's name>` and `captain_tried: no` in the card's frontmatter; if a later round is built by a different worker, it updates `builder:` to that worker.

## When a migration, an ADR or a binding ruling applies

For a binding ruling, follow `delegated-engineering:decision-records` at build dispatch. When a task adds a migration or owes an ADR, reserve each required number with `delegated-engineering:number-guards` before handing it to the worker. Record its printed `Migration: NNNN` or `ADR: NNNN` under the card’s `## Number guards`. Set `migrations-path:` to the project’s migration directory when it has one.

## When the Captain can try the outcome

While a try is owed, brief the worker to build the whole outcome on one task branch, commit, push, report the exact commit and open no pull request.

- **Before each try:** The first officer has that commit installed in a real host and walks it on real data.

## When the try includes a screen or form

Put every approved picture beside the running screen at the same size. Fill in and try each required field of every form he will use. Each field must be in view with the action bar on screen. A blocked action must say what is missing.

## Finish the checks

Fix every failure and every difference nobody decided, then repeat the checks on the new commit before asking him to try it.

## When the Captain remarks on the try

Treat a yes with a remark as a remark first, and keep it in the same task. Give each remark one class: IA, look, behaviour or bug. When his remark changes the scope, correct `## Scope` without a separate gate. For IA, change the IA page first, then the build. For a shared piece, settle the rule on its component page and draw it with one, several and many items and on a second screen before changing the spot. For look or motion, follow `delegated-engineering:design-align` ladder step 2. If he calls the same screen unclear twice, stop before a third arrangement and ask where he gets stuck on a real task (PROTOCOL 10). Collect all remarks into one new version, repeat the checks and ask him to try that commit.

## His yes

When the Captain gives an unqualified yes to a tried commit, record `Captain tried: <commit> | 「<his words>」`. If the skeleton calls for one pull request and no Draft is open, have the builder open it from that commit. The map reads `captain_tried: yes` as finished.

## Returns

After his yes, a fix that changes something he would see needs a new try and his yes at the new checked commit before cutting the whole or merging the pull request.

Update the `Captain tried:` line with that commit and his words.

After a returned build, repeat the full `Inputs:`/`Outputs:`/`Contract:` list unless verifying a piece or repairs before a cut.

## When a return repairs the whole before a cut

When the wanted behaviour needs more, the first officer opens a separate task for it and tells the Captain. Leaving out what the scope asks for stays his decision (PROTOCOL 5).

## When a finding follows the last merge of a cut

Add a `Piece:` line for the fix to the cut list.

Give it the three checks and its own review.

After it merges, compare and walk again.

## Hand over the build

For one pull request, set `pr` to its Draft number when it opens, before leaving `build`. Rule on any `Case declined:` from the worker.

Next: `de flow route dev verify`.
