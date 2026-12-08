---
name: blueprint
description: Read a Blueprint map file (cards, levels, children and their order), add or edit a card, and carry the canvas to and from git, with the blueprint command.
---
Run `blueprint --help`; it lists every command. If `blueprint` is not found, install it: `curl -fsSL https://raw.githubusercontent.com/iamcxa/delegated-engineering/main/product-map/install.sh | bash`.
Always pass `--map FILE`; every answer is JSON, and its `next` field is the command to run next.
Reading never writes. `add` and `edit` print their change first; only `--apply` writes: through the running service, or, when nothing listens at the service address, straight into the map file under its lock (a canvas started later shows it after it loads the file). `export` and `import` always need the running service. `export --out FILE.tldr` puts what was drawn by hand into a file for git; `import --in FILE.tldr` brings it back, and refuses to change or remove a drawing on the canvas unless `--replace` is given; ask before adding it. Never edit the map file by hand.
