# Blueprint (藍圖)

Run this canvas on a development machine. The drawing package and its license-key checks are the pinned versions from kc-journey-map 1.11.0. The fork's copy of the licenses is under [third-party/tldraw](third-party/tldraw).

## Open a map

Install the `blueprint` command (it needs git and Node 22.13 or later; running it again updates it):

```sh
curl -fsSL https://raw.githubusercontent.com/iamcxa/delegated-engineering/main/product-map/install.sh | bash
```

In a checkout, `npm ci` here and `node cli/blueprint.mjs` work the same. Import the planning board into a new file in a dedicated local data directory.

```sh
node lib/product-map-file.mjs import /path/to/board.json /path/to/data/product-map.json
```

Start the canvas for that file; the command returns once the service and the page both answer, and the canvas keeps running in the background:

```sh
blueprint --map /path/to/data/product-map.json start
blueprint --map /path/to/data/product-map.json stop
```

`start` prints the page address; run again, it reports the running canvas and starts nothing. `stop` ends the canvas that `start` started. The ports default to 5858 for the service and 3737 for the page; put `JOURNEY_API_PORT=<port>` or `JOURNEY_CANVAS_PORT=<port>` before `start` to choose others.

Open the address it printed. On a writable board, choose 「＋卡片」 in the canvas toolbar, type the card's text and choose 「確認新增」 or press Enter. Use 「取消」 or Escape to close an unsent form. The card appears on the current board and opens into its own empty board. If the result is uncertain, retry from the same form or reopen the board to see what was saved.

Select a card for 「開啟白板」, 「詳情」, and 「⋯」. On desktop, double-click a card to enter its board or right-click to open the shared card menu (same field-targeted actions on canvas cards and hierarchy list rows: 開啟白板, 編輯文字, 編輯排程, 指派里程碑／所屬 Initiative 與管理里程碑, 調整清單順序, 新增子卡). Every edit runs through the single detail panel. Assign an Issue's milestone from the detail panel, by dragging onto a milestone group (including 未指定里程碑) in the list, or by dragging onto a milestone frame on the Project board; manual list ordering never moves canvas positions. Use the top Blueprint bar to go back, toggle the hierarchy list, open the zoom menu (fit the board, card view, zoom steps), or open canvas options (`⋯`, including unlinked cards, room switching, export, annotation edit commands, and canvas preferences); use the bottom toolbar for 「＋ 卡片」, 「選取」, 「移動」, and 「註記」 (plus 「樣式」 when non-card annotations are selected); and open or collapse the canvas legend for card colours, frames, and badges. The 白板｜全圖 switch in the bar shows the whole tree with its dependency arrows; there 「聚焦」 (F) narrows it to one card's subtree and the cards blocking it, and the toolbar holds 「選取」, 「聚焦」, and the legend. See [the Blueprint screen rules](design/product-map-screen-rules.md), [information architecture](design/product-map-information-architecture.md), [visual language](design/product-map-visual-language.md), [shared component set](design/component-set.md), and [canvas interface](design/canvas-interface.md). A shared card refreshes every placement. If the file write succeeded but the whiteboard cannot update, retry from the detail panel. Each card has a text status label. The Add card form is the canvas entry point for making a card, and the hierarchy list adds Initiatives and child cards inline. The existing room export and download buttons produce room snapshots. Preserve the JSON and the room directory to retain the map and its layout.

## Keep a map in git

Commit two files: the map file (the cards) and a tldraw file of what was drawn by hand on the canvas. The canvas lays the cards out again from the map file every time it opens, so the tldraw file leaves them out.

```sh
blueprint --map /path/to/product-map.json export --out /path/to/product-map.tldr
blueprint --map /path/to/product-map.json import --in /path/to/product-map.tldr --apply
```

Both need the running service. To re-render a map from git, start the service on the committed map file, then import. Import adds what the canvas lacks and refuses to change or remove a drawing the canvas holds, unless `--replace` is given. `npm link` in this folder puts the same command on your PATH as `blueprint`.

## Curate a map

`cards` contains one record for each card. `placements` connects a board ID to a card ID. `star` names the root board. Set a card's state to `null`, `no-acceptance-method`, `incomplete`, `agent-observed`, `evidence-observed`, `person-observed`, `not-started`, `in-progress`, `waiting`, or `done`. The importer preserves source labels and leaves the state unset.

With the canvas service stopped, add or remove exactly the intended `{ "board": "…", "card": "…" }` pair in the file, then check the file and reopen the canvas. The file checker rejects duplicate edges, missing endpoints, cycles and maps above 500 pages including the root. The 500 is our setting, `pageLimit` in `lib/product-map.mjs`, which the canvas passes to tldraw's `maxPages` option (tldraw's own default is 40); change it there to raise the limit. Unmanaged room pages also count toward the canvas limit. Notes moved or drawn on the canvas keep their room geometry. Unreachable cards appear in a separate section at the root.

```sh
node lib/product-map-file.mjs check /path/to/data/product-map.json
```

One running canvas service owns the file. Use a separate file and room directory for another map. If another editor saves first, resolve any conflict on the current board before retrying.

## Run the candidate checks

```sh
npm run typecheck
node checks/browser.mjs /path/to/board.json /path/to/new-check-directory
bash checks/license.sh /path/to/installed/kc-journey-map/1.11.0
```

The browser check uses Playwright Chromium. Install it using Playwright, or set `PRODUCT_MAP_CHROMIUM` to the path of a compatible installed executable. The check creates its own rooms on free loopback ports and shuts down its processes. The check directory contains local screenshots and fixture copies.
