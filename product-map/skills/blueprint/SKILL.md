---
name: blueprint
description: Cut a product, a goal or a bet into pieces, and keep goals, bets, pieces, ideas and trades on a map, with the blueprint command. Use when somebody wants a product planned or cut, or names a Blueprint map.
---
Run `blueprint --help`; it lists every command. If `blueprint` is not found, install it: `curl -fsSL https://raw.githubusercontent.com/iamcxa/delegated-engineering/main/product-map/install.sh | bash`. The same line updates a command that is older than this page, for example one that does not know `walk`.
For a product without a map, make one with `init --title NAME`: at `blueprint/map.json` beside the project's plan records (`docs/plan/.spacedock-state/`, or `docs/plan/` when they are kept inline), else at `docs/blueprint/map.json`.
When someone says "this" or 「這個」 about something on the map, run `selected`: it says what they have selected on the open page.
Always pass `--map FILE`, except to a first `walk`, which needs none; every answer is JSON, and its `next` field is the command to run next.
Reading never writes. `add`, `edit`, `idea` and `trade` print their change first; only `--apply` writes: through the running service, or, when nothing listens at the service address, straight into the map file under its lock (a canvas started later shows it after it loads the file). `export` and `import` always need the running service. `export --out FILE.tldr` puts what was drawn by hand into a file for git; `import --in FILE.tldr` brings it back, and refuses to change or remove a drawing on the canvas unless `--replace` is given; ask before adding it. Never edit the map file by hand.
Taking a bet, changing what a taken bet or an agreed goal says, and saying yes to a trade are decisions of the owner, the person whose map it is. An agent that tries is refused and gets `forOwner`: show the owner the change and hand over that command for a terminal of their own; never run it, or get round the refusal, yourself.
Run `blueprint walk` before you cut a goal or a bet, and again when its pieces are on the map; do what it says before the owner sees them.
