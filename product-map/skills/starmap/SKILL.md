---
name: starmap
description: Read a Product Map file (cards, levels, children and their order), add or edit a card, and carry the canvas to and from git, with the starmap command.
---
Run `node product-map/cli/starmap.mjs --help`; it lists every command.
Always pass `--map FILE`; every answer is JSON, and its `next` field is the command to run next.
Reading never writes. `add` and `edit` print their change first; only `--apply` writes, and only through the running service. `export --out FILE.tldr` puts what was drawn by hand into a file for git; `import --in FILE.tldr` brings it back. Never edit the map file by hand.
