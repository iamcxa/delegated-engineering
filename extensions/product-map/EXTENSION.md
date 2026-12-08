# product-map extension

Draws each filed plan on the project's Blueprint map, so he and agents find a plan's outcome, bet and tasks on one map. The map is the guide; the cards of the workflows stay the record, and the map holds only their slugs as keys.

A project turns it on by listing `product-map` under `extensions:` in the frontmatter of its planning page (`docs/plan/README.md`).

- **Needs:** Node 22.13 or later and `npm ci` in this plugin's `product-map/` folder. Below, `starmap` stands for `node <plugin root>/product-map/cli/starmap.mjs`; run it from the project's root.
- **Where the map lives:** `blueprint/map.json` at the project's root, committed, with what was drawn by hand on the canvas beside it as `blueprint/map.tldr`.
- **When:** at filing, after the task cards are filed and before `spacedock merge guard` archives the plan.

At filing:

1. If `blueprint/map.json` does not exist: `starmap --map blueprint/map.json init --title "<repository name>"`.
2. Start the canvas: `starmap --map blueprint/map.json start` prints, under `start`, the command that starts it; unless `running` is true, run that command in a separate shell and leave it running. Each map keeps its canvas in its own folder, so another project's canvas never shows here.
3. If `blueprint/map.tldr` exists: `starmap --map blueprint/map.json import --in blueprint/map.tldr --apply`, so what was drawn before is on the canvas before anything is exported. It never changes or removes a drawing the canvas holds; when it refuses because the canvas holds drawings the file lacks or draws differently, stop the filing and ask him which to keep: the canvas (go on to step 4; step 7 writes it to the file) or the file (run the same import with `--replace`). Never add `--replace` on your own.
4. The outcome the plan serves: `starmap --map blueprint/map.json find --text "<a word of the plan's outcome>"`, and reuse a match whose `level` is `outcome` and whose text states it. Otherwise `starmap --map blueprint/map.json add --parent star --text "<the outcome, from the plan's ## Intent>" --key <plan-slug>-outcome --apply`. Its `card.id` is the outcome id.
5. The plan as a bet: `starmap --map blueprint/map.json add --parent <outcome id> --text "<plan title>" --key <plan-slug> --apply`. Its `card.id` is the bet id.
6. Each filed task as a slice, in the order filed: `starmap --map blueprint/map.json add --parent <bet id> --text "<task title>" --key <task-slug> --apply`.
7. `starmap --map blueprint/map.json export --out blueprint/map.tldr`, then stop the canvas if step 2 started it.
8. Write `Blueprint: <slice id>` into each task card's `## Scope` and `Blueprint: <bet id>` into the plan card; commit those cards and `blueprint/` before `spacedock merge guard`.

A filing that stopped half way is run again from step 2: an add with the same key and text under the same parent makes no second card; the same key with other text is refused.

- **Not here:** progress on the map; the map knows nothing of what is under a card.
