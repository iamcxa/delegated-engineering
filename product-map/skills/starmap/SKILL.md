---
name: starmap
description: Read a Product Map file (cards, levels, children and their order), and add or edit a card through the running service, with the starmap command.
---
Run `node product-map/cli/starmap.mjs --help`; it lists every command.
Always pass `--map FILE`; every answer is JSON, and its `next` field is the command to run next.
Reading never writes. `add` and `edit` print their change first; only `--apply` writes, and only through the running service. Never edit the map file by hand.
