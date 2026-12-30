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

Open the address it printed. 白板 shows the goals, the bets of one goal and the pieces of one bet beside each other. A press on a goal or a bet chooses it, and the columns after it change; choosing writes nothing. A double-click on a piece opens its own cards in a fourth column. The column whose name is underlined is the one you work in: on a writable map, choose 「＋卡片」 in the canvas toolbar, type the card's text and choose 「確認新增」 or press Enter, and the card appears there. The form names that column while it is open, and keeps what you typed when you press another one. Use 「取消」 or Escape to close an unsent form. In a window of 700 pixels or less one column shows at a time. If the result is uncertain, retry from the same form or reopen the board to see what was saved.

Select a card for 「開啟白板」, 「詳情」, and 「⋯」. On desktop, right-click a card to open the shared card menu (same field-targeted actions on canvas cards and hierarchy list rows: 開啟白板, 編輯文字, 編輯排程, 指派里程碑／所屬 Initiative 與管理里程碑, 調整清單順序, 新增子卡). Every edit runs through the single detail panel. Assign an Issue's milestone from the detail panel, by dragging onto a milestone group (including 未指定里程碑) in the list, or by dragging onto a milestone frame on the Project board; manual list ordering never moves canvas positions. Use the top Blueprint bar to go back, toggle the hierarchy list, open the zoom menu (fit the board, card view, zoom steps), or open canvas options (`⋯`, including unlinked cards, room switching, export, annotation edit commands, and canvas preferences); use the bottom toolbar for 「＋ 卡片」, 「選取」, 「移動」, and 「註記」 (plus 「樣式」 when non-card annotations are selected); and open or collapse the canvas legend for card colours, frames, and badges. The 白板｜全圖 switch in the bar shows the whole tree with its dependency arrows; there 「聚焦」 (F) narrows it to one card's subtree and the cards blocking it, and the toolbar holds 「選取」, 「聚焦」, and the legend. See [the Blueprint screen rules](design/product-map-screen-rules.md), [information architecture](design/product-map-information-architecture.md), [visual language](design/product-map-visual-language.md), [shared component set](design/component-set.md), and [canvas interface](design/canvas-interface.md). A shared card refreshes every placement. If the file write succeeded but the whiteboard cannot update, retry from the detail panel. Each card has a text status label. The Add card form is the canvas entry point for making a card, and the hierarchy list adds Initiatives and child cards inline. The existing room export and download buttons produce room snapshots. Preserve the JSON and the room directory to retain the map and its layout.

## Ask an agent about what you see

Select a card or a drawing and ask in any chat, for example 「這個為什麼卡住」. `blueprint selected` asks the open page at that moment and tells the agent the view and board you have open, the way to it, what is selected and when you last touched the page. A drawing is told with the cards it lies over, and an arrow with what it joins. With several pages open it answers for the one you touched last. When you touched two within two minutes it names both, and the agent asks you which one you mean. When the page does not answer, the agent gets what the page last reported, with its age, and asks you. `--picture FILE.png` also gives a picture; only 白板 has one, and it shows only the board you work in. The canvas service keeps what a page reports in memory only, writes it nowhere, and leaves a closed page out of every answer. A page opened before an update has to be reloaded first.

On 白板 you can also ask right there: the last button of the tool bar says what "this" is, for example 「問這個項目」, and opens a box on the right. Your question goes through Paseo to the main first officer, the agent with the label `seat=main-fo`, together with what `selected` tells. It is the one of the project the map lies in, whichever checkout either of them works in, also when it works in the background; when that project has none, the only one on this computer. An older Paseo cannot show agents in the background: then only an officer it shows in that project gets the question, and otherwise nothing is sent. The box names that agent before you send. Enter sends, and for five seconds you can take it back; until it has gone you can write the next question, but not send it. Words stay with the thing you began them on. Words that come back while you write about something else stand apart, with a button that puts them in the box. When a question may have gone out already, the box says so beside its words until you send them again, empty them, or move them to something else. The message says that it was asked on the board and is never a yes to anything. The message reads as typed by you, so only a canvas that you started yourself with `blueprint start` in a terminal sends one. Any other says so and gives the command. Closing the box keeps what you have begun to write; closing or reloading the page loses it, so the browser asks you first, also while a question is on its way. A question that waits its five seconds goes out when you leave; its answer is there when you open the page again.

The box lists what you asked about that card, the newest first and one of them open, and the answer appears there, whole. What you write goes on from the open question, and goes out together with the last question there and its whole answer; 「另問一題」 starts another. The card carries a mark: 「還沒回答」, 「新回答」 until you open the answer, and then how many questions you asked about that card, each follow-up about it counted too. Press it to open them. An answer never opens the box or moves the board. A question about several cards stands at each of them, and one asked with nothing selected at the card whose board was open; what you ask about the whole map has no card, so its answer shows only in the box. The agent writes the answer with `blueprint answer`, and in your conversation with it too. While there is none, the box says whether the agent is at work, and after half an hour that this may be on something else. When it has stopped without one, the box says so and links to the conversation, where the answer may be alone. `de fleet discussion` lists the same questions, so the Bridge panel shows them too.

What you ask there is stored on this computer: your words, the cards and the board, when, to which agent, which question it goes on from, the answer and when it came, and whether you opened it, and once for the map the Git folders of the repositories it lies in. A question is stored just before it goes out, and taken out again when it surely did not reach Paseo. When that is not known, or the canvas was stopped in between, it stays with that doubt, and the box and the Bridge panel say so. Words you have not sent, or have taken back, are not stored. Each map has one file for it in `~/.local/state/blueprint/questions/`, which only you can read and no repository keeps; its `map` line names the map. Delete the file to delete its questions and answers. When the map file is moved or renamed, a new list begins and the old one stays in its own file. When a question cannot be stored, it is not sent, and the box says so. See [the decision](../docs/adr/0032-a-board-question-is-kept-on-this-computer.md).

## Keep a map in git

Commit two files: the map file (the cards) and a tldraw file of what was drawn by hand on the canvas. The canvas lays the cards out again from the map file every time it opens, so the tldraw file leaves them out.

```sh
blueprint --map /path/to/product-map.json export --out /path/to/product-map.tldr
blueprint --map /path/to/product-map.json import --in /path/to/product-map.tldr --apply
```

Both need the running service. To re-render a map from git, start the service on the committed map file, then import. Import adds what the canvas lacks and refuses to change or remove a drawing the canvas holds, unless `--replace` is given. `npm link` in this folder puts the same command on your PATH as `blueprint`.

## Curate a map

`cards` contains one record for each card. `placements` connects a board ID to a card ID. `star` names the root board. Set a card's state to `null`, `no-acceptance-method`, `incomplete`, `agent-observed`, `evidence-observed`, `person-observed`, `not-started`, `in-progress`, `waiting`, or `done`. The importer preserves source labels and leaves the state unset.

With the canvas service stopped, add or remove exactly the intended `{ "board": "…", "card": "…" }` pair in the file, then check the file and reopen the canvas. The file checker rejects duplicate edges, missing endpoints, cycles and maps above 500 pages including the root. The 500 is our setting, `pageLimit` in `lib/product-map.mjs`, which the canvas passes to tldraw's `maxPages` option (tldraw's own default is 40); change it there to raise the limit. Unmanaged room pages also count toward the canvas limit. What is drawn on the canvas belongs to the column it was started in and is shown whenever that column is; it moves to another one only through 「移到頁面」 in the menu. What lies wholly outside its column is not drawn over the others: a line above the column counts it and shows the column alone with everything drawn there. Unreachable cards appear in a separate section at the root.

```sh
node lib/product-map-file.mjs check /path/to/data/product-map.json
```

One running canvas service owns the file. Use a separate file and room directory for another map. If another editor saves first, resolve any conflict on the current board before retrying.

## Goals, bets, ideas and trades

A map may also hold how a goal is reached, the eight fields of a bet, whom a card waits for, the ideas beside the cards, the trades of a bet and the lines that hold for the whole product. `blueprint edit --help`, `blueprint idea --help` and `blueprint trade --help` say how each is written; a map without them reads, writes and draws as before.

時間軸 in the toolbar shows them: the goals that run, each taken bet as a bar from its first to its last day, every other bet as a plain line off the day columns, and the other goals folded below. Each bet says how many of its pieces are done, and a goal says where it stands when an agent wrote that, always with its day and source. A goal runs when it says so, or while a taken bet under it is not done; one set aside never does. A bar is red only when the bet should be moving and waits for someone else or for a card that is not done. 等你 stands where a card waits for `owner`, the person whose map it is. Above the goals stands what waits for that person: a proposed trade, a bet past its end day, a card that waits for `owner`, a running goal whose `--reached` nobody agreed to, and the cards to confirm. A bet that is not taken says what it still lacks and who gets it: whom the bet itself waits for, and each piece of it that waits. Below the goals stand the lines that hold for the whole product. Ideas are not decided, so they have a page of their own, 想法夾 in the menu at the left, sorted by what each is for (`--about`) and what runs now; what became of an idea stays there. A press on a bet opens its fields, what changed in it since it was taken and its trades. The timeline writes nothing.

白板 shows a goal, a bet and a waiting card in the same state as the timeline, because the same code reads the record for both. An unfinished taken bet is filled, one not taken is an outline, and the finished bets and those worked on without being taken stand quieter below them, under 更早的. The timeline and the opened bet say 完成 of a finished bet, taken or not, and 更早的 of one worked on without being taken. The goals that do not run are one press away under the others. On an unfinished taken bet, 說好了什麼 opens its fields and 看排在哪幾天 leads to its row on the timeline; the timeline leads back.

The names are taken: `product` and `ideas` at the top of the file, `goal`, `bet` and `waits` on a card. A map that already uses one of them for something else is refused as a whole, also for reading; rename that field in the file first.

A card added by mistake can be taken away: `blueprint remove --card ID`, then with the `--seen` mark the preview printed, which says which card was looked at. It goes only when nothing hangs on it, checked where the map is written: no card under it, no taken bet, no days, no work begun or recorded in Progress, no second place, no dependency, idea or trade that names it. The refusal says what holds it. The card then leaves `cards` and `placements`, the cards below it move up one rank, and the map has no new field. While the service runs, a new card with its id is refused, by an add or a trade, as long as drawings on its board are kept. What was drawn on the card's own board stays on that board. The canvas keeps the board while a drawing is on it, however the card went, so a map of another branch loses nothing; a line under the goals leads to it, it counts for the page limit, and it is the card's board again when the card is back. The canvas service keeps the last card a page took away in memory, so that the same card can come back to its place with its fields and ties, until a page adds or takes away another card, closes, or the service stops.

Taking a bet, changing a taken bet's agreed fields, its end day or the goal it stands under, agreeing to a goal and saying yes to a trade (or taking it back) need a person: `yes` typed in a terminal that is not an agent's shell, or a press on the canvas page. Each change of what was agreed keeps the day, where the yes came from and the earlier value, also when everything is cleared. The pieces of a taken bet stay the agents' to split, add and rename: the bet keeps their names of the day it was taken, and `blueprint show` and `blueprint levels` say what came, went or was renamed since without a trade. When a trade is taken back, a piece that was replaced returns where its replacement stands, and a piece that only went out returns behind the piece that stood before it then: first when there was none, last when that one is gone. This is a guard against an agent acting by mistake, not a lock. It does not stop a program that types into a terminal, drives the page, calls the local service in the owner's name or edits the file. Whatever is written here is as public as the repository that holds the map file.

## Run the candidate checks

```sh
npm run typecheck
node checks/browser.mjs /path/to/board.json /path/to/new-check-directory
bash checks/license.sh /path/to/installed/kc-journey-map/1.11.0
```

The browser check uses Playwright Chromium. Install it using Playwright, or set `PRODUCT_MAP_CHROMIUM` to the path of a compatible installed executable. The check creates its own rooms on free loopback ports and shuts down its processes. The check directory contains local screenshots and fixture copies.
