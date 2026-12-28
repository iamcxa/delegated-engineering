---
name: blueprint
description: Read a Blueprint map file (goals, bets, pieces, ideas and trades), add or edit them, and carry the canvas to and from git, with the blueprint command.
---
Run `blueprint --help`; it lists every command. If `blueprint` is not found, install it: `curl -fsSL https://raw.githubusercontent.com/iamcxa/delegated-engineering/main/product-map/install.sh | bash`.
Always pass `--map FILE`; every answer is JSON, and its `next` field is the command to run next.
Reading never writes. `add`, `edit`, `idea` and `trade` print their change first; only `--apply` writes: through the running service, or, when nothing listens at the service address, straight into the map file under its lock (a canvas started later shows it after it loads the file). `export` and `import` always need the running service. `export --out FILE.tldr` puts what was drawn by hand into a file for git; `import --in FILE.tldr` brings it back, and refuses to change or remove a drawing on the canvas unless `--replace` is given; ask before adding it. Never edit the map file by hand.
Taking a bet, changing what a taken bet or an agreed goal says, and saying yes to a trade are decisions of the owner, the person whose map it is. An agent that tries is refused and gets `forOwner`: show the owner the change and hand over that command for a terminal of their own; never run it, or get round the refusal, yourself.
