# product-map extension

Draws each filed plan on the project's Blueprint map, so he and agents find a plan's outcome, bet and tasks on one map. The map is the guide; the cards of the workflows stay the record, and the map holds only their slugs as keys.

A project turns it on by listing `product-map` under `extensions:` in the frontmatter of its planning page (`docs/plan/README.md`).

- **Needs:** Node 22.13 or later and `npm ci` in this plugin's `product-map/` folder. Below, `starmap` stands for `node <plugin root>/product-map/cli/starmap.mjs`.
- **Where the map lives:** `blueprint/map.json` at the project's root, committed. What is drawn by hand on the canvas goes beside it as `blueprint/map.tldr` (`export`, below). The first plan creates the map: `starmap --map blueprint/map.json init --title "<product name>"`.
- **When:** at filing, after his approval of the task list and before `spacedock merge guard` archives the plan.
- **What is drawn**, each with `--apply`, through the running canvas; with none running, the command refuses and its `next` is the command that starts one:
  1. The outcome the plan serves. Look for it first with `starmap --map blueprint/map.json find --text "<a word of it>"`; reuse a card that states it. Otherwise `starmap --map blueprint/map.json add --parent star --text "<the outcome>" --key <plan-slug>-outcome`.
  2. The plan as a bet under it: `add --parent <outcome card id> --text "<plan title>" --key <plan-slug>`.
  3. Each filed task as a slice under the bet, in the order filed: `add --parent <bet card id> --text "<task title>" --key <task-slug>`.

  A repeated add with the same key makes no second card, so a filing that stopped half way is run again from the top.
- **On the cards:** each task's `## Scope` gets the line `Blueprint: <slice card id>`; the plan card gets `Blueprint: <bet card id>`.
- **After:** `starmap --map blueprint/map.json export --out blueprint/map.tldr`, then commit `blueprint/` with the filing.
- **Not here:** progress on the map; the map knows nothing of what is under a card.
