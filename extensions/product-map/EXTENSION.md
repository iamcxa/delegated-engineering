# product-map extension

Draws each filed plan on the project's Blueprint map, so he and agents find a plan's outcome, bet and tasks on one map. The map is the guide; the cards of the workflows stay the record, and the map holds only their slugs as keys.

A project turns it on by listing `product-map` under `plan` in `.delegated-engineering.yaml`.

- **Needs:** Node 22.13 or later and `npm ci` in this plugin's `product-map/` folder. Below, `blueprint` stands for `node <plugin root>/product-map/cli/blueprint.mjs`; run it from the project's root.
- **Where the map lives:** beside the plan cards, so it is exactly as private as they are: `<cards>/blueprint/map.json`, with what was drawn by hand on the canvas beside it as `<cards>/blueprint/map.tldr`, where `<cards>` is the folder the plan cards are in (`docs/plan/.spacedock-state` when the project keeps its work records apart from the code, `docs/plan` otherwise). Never put the map in a repository more public than the cards: it carries the plan's outcome and task titles.
- **When:** at filing, after the task cards are filed and before `spacedock merge guard` archives the plan.

At filing:

1. If `<cards>/blueprint/map.json` does not exist: `blueprint --map <cards>/blueprint/map.json init --title "<repository name>"`.
2. Start the canvas: `blueprint --map <cards>/blueprint/map.json start` runs it in the background, or reports the one already running, and prints its page address; `started` says which. Each map keeps its canvas in its own folder, so another project's canvas never shows here.
3. If `<cards>/blueprint/map.tldr` exists: `blueprint --map <cards>/blueprint/map.json import --in <cards>/blueprint/map.tldr --apply`, so what was drawn before is on the canvas before anything is exported. It never changes or removes a drawing the canvas holds; when it refuses because the canvas holds drawings the file lacks or draws differently, stop the filing and ask him which to keep: the canvas (go on to step 4; step 7 writes it to the file) or the file (run the same import with `--replace`, which puts the file and its uploads in place of the whole canvas). Never add `--replace` on your own.
4. The outcome the plan serves: `blueprint --map <cards>/blueprint/map.json find --text "<a word of the plan's outcome>"`, and reuse a match whose `level` is `outcome` and whose text states it. Otherwise `blueprint --map <cards>/blueprint/map.json add --parent star --text "<the outcome, from the plan's ## Intent>" --key <plan-slug>-outcome --apply`. Its `card.id` is the outcome id.
5. The plan as a bet: `blueprint --map <cards>/blueprint/map.json add --parent <outcome id> --text "<plan title>" --key <plan-slug> --apply`. Its `card.id` is the bet id.
6. Each filed task as a slice, in the order filed: `blueprint --map <cards>/blueprint/map.json add --parent <bet id> --text "<task title>" --key <task-slug> --apply`.
7. `blueprint --map <cards>/blueprint/map.json export --out <cards>/blueprint/map.tldr`, then run `blueprint --map <cards>/blueprint/map.json stop` if step 2 printed `started: true`, or if an earlier run of this filing started it.
8. Write `map: [<slice id>, ...]` as a YAML flow list in each task card's frontmatter by hand, using the `card.id` from step 6, and write `Blueprint: <bet id>` into the plan card; commit those cards and `<cards>/blueprint/`, each in the checkout that holds it, before `spacedock merge guard`.

A filing that stopped half way is run again from step 2: an add with the same key and text under the same parent makes no second card; the same key with other text is refused.

- **At a development close:** `de close <slug>` updates the linked slices from task records and commits `blueprint/map.json`. A slice waits for the Captain if its linked tasks are merged, verified and walked and any owes a user walk; evidence-only completion from agent walks or `Walk: none (<why>)` may be lowered when another linked task is less advanced. A recorded owner try is preserved.
