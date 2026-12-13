# Roadmap

The path from here to outcomes 1 to 3 in `OUTCOMES.md`, approved by the Captain on 2026-12-07 (Progress question Q21: 「可以，就照這個新版的提案走」). It was planned outside the development workflow, on his word the same day: 「先把 plan 都規劃完，不然我覺得這樣子好像沒完沒了」. It replaces the plan `docs/plan/trust-the-mechanism.md`.

## The end

When these three hold, the method stops changing and is used to build Blueprint (藍圖), the map tool:

1. One measured pair exists: like changes, half through the light level and half through the full workflow, compared on four numbers fixed before the run (defects found after the merge, proofs met, minutes, questions put to him).
2. A small change has a light level, it has been used to merge, and its minutes are on record.
3. Questions per task are counted.

## The path, in order

| Step | What | Serves | Proved by | Level | Needs his word (covered by Q21) |
|---|---|---|---|---|---|
| 1 | **Light level.** A small change opens no development task: branch, pull request, one review card in the existing review workflow. A reviewer of another model family reads the diff and runs the smallest proof that can fail; the same commit passes review and CI, then merges; the record is the review card. The first officer judges "small" under his standing grant, by what the change can affect and not by its lines; the reviewer may send it to the full workflow. A change that touches a risk surface always takes the full workflow. Risk surfaces have two layers: the generic one, written in the method (stored data and its format, sign-in and permissions, payment, outward commitments and actions, CI and deploy settings, a release); and the project's own, listed by its ADRs in force and its adopted workflow page. Design picked by an independent reviewer of another family (Paseo agent `86337354`, 2026-12-07), over the first officer's "five thin stages". | 2 | It merges itself by its own rule; the review card holds the proof, the reviewed commit and the verdict | light | `PROTOCOL.md` (the merge rule knows this route), release 0.1.4, the standing grant. The task measure does not count it yet |
| 2 | **Four entry skills,** each named after its workflow (`dev`, renamed from `start`; `plan`; `review`; `learn`), each engaging `spacedock:first-officer` first. Also the first measured pair: `plan` and `review` through the light level, `dev` and `learn` through the full workflow; the four numbers are written down before the run. | 1, 2 | The four numbers side by side | half each | `workflows/learn/`; the rename touches lines that invoke `start` |
| 2b | **roborev back as an optional extension** (his words: 「把 roborev 抓回來」). It runs where code is committed: once before a build worker reports; and as the light level's reader where a project has it. Not in plan or learn. The review workflow does not call it; what it wrote on a pull request is read like any outside comment. Its findings are for the builder and never replace verify. | 1, 2 | Its result line in the build report; "not run" is said and never counts as clean | light | none |
| 2c | **ADRs are core to the plan and dev workflows,** reusing the existing `kc-adr` plugin (0.2.2: its skill, template and lint script) and what the earlier method held, not rewritten (his words: 「我也想要把 ADR 加回來」, 「應該把那些東西拿回來用」). Written for a ruling that is hard to undo or binds later work. A change inside what an ADR governs takes the full workflow and reads that ADR first. A light change writes none. | 2, 3 | The first ADR is the ruling on what counts as small; the same thing is not asked twice | light | none |
| 3 | **Watcher.** The sentence in the entry skill that asks for every wait to be registered is removed; the watcher becomes an optional extension. No wait was registered in eleven tasks here and in the lab. | 2 | The entry skill asks for nothing nobody does | light | none |
| 3b | **Clean up at a close** (his words, 2026-12-07: 「把它加回來」, of the earlier rule that a finished task gives its disk space back). When a task or a review closes, what it made on the machine and is no longer needed is removed: its worktree and local branch, proof clones, scratch folders, the merged remote branch, its agents and workspaces. What is kept is named with its reason. | 2 | The close of the next task leaves nothing unnamed behind; the leftovers of this session are cleared the same way | full | none |
| 4 | **Progress mirror** takes only this project's own cards. | 3 | No ticket for a scratch card | light | none |
| 5 | **Records to a private repository, again** (pull request 5, parked): the command takes the workflow folders only from `.de-records` and parses no workflow page itself. Narrower than the scope approved in Q17. | 2 | Its five proofs | full | stored data; the narrowing |
| 6 | **Where learning goes.** A project's copied pages stay its own; a change to a skill or to `PROTOCOL.md` comes back to this repository. A few lines in `README.md`. | 1 | It can be read | light | none |

## Not done here

- Later: Release Please, merge automation, the check after a merge, the automatic fix loop; the hard merge gate and making the repository public; the gaps of the five lines; the comparison with Spacedock Review; steps 3 and 4 of the learning loop.
- Not this plan: the four draft pull requests of the first repository, and what the earlier review first officer left; each waits for his own word.
- After the end, first (his words, 2026-12-07: 「我們要先針對 plan 這個 flow 做規劃跟實做，趕快把 plan 講好。不然現在這樣子，還是一樣在東改西改」): the plan workflow itself is planned with him and then built. Then Blueprint (藍圖), the map tool, planned with him through that plan workflow.
- What that planning is for (his words, 2026-12-07, in the first officer's conversation; "Sharp Up" in the dictation is read as Shape Up, "bat" as bet):
  - 「我說 plan 流程規劃指的是 plan workflow。這個 plan workflow 可能要按照 Sharp Up 的方法論來做，重點是它可以把圖畫到產品地圖上。」
  - Blueprint, the map tool: 「我要的是把產品地圖設計成一個 UI 加上一個 CLI。其實這兩個東西已經有了，我只是要你重新打包成 CLI」; the CLI is agent-native, with progressive disclosure, so that its help and output carry the next step and the skill that operates it stays small (「所有的線索應該要藏在 CLI 裏面，你要查一下這個有沒有規範」); 「最後再把這個東西封裝成一個 paseo plugin」, used inside Paseo like Follow-up or Progress. The facts come from the agent that built the tool (Paseo agent `1ab6cd16`).
  - The map is an evergreen carrier for planning of several kinds; 「agent 可以透過這個 CLI 取得規劃的 outcome、bat 跟 slice」.
  - The tech tree: given a wanted outcome, how the bets and slices between now and it are derived, forward and backward, and grown like a seed.
  - 「這整串東西你們要來規劃一下怎麼做，然後你要 prioritize」; it is dogfooding: 「plan workflow 怎麼樣做到，就是拉起科技樹，亮起來這一條最短路徑。」
  - The order he accepted (Progress question Q28, 2026-12-07, 「可以」): an agent CLI that reads and writes the existing map file; the plan workflow writing to the map; dependency edges and the tech tree; the Paseo plugin. What he added with it, his words kept whole in the Q28 answer on the Progress panel:
    - A draft about user activities is discussed with it.
    - Where it lives: 「可能是先放在一起啦，先能用，然後再看看要不要拆出去」; it may be used by this method and need not know it.
    - People change it in the UI and agents through the CLI, on the same file.
    - Views it lacks: every level laid out in one view; the tech tree (an outcome as the result, or a chosen bet or slice pulled up with what it depends on; several circled cards pulled into one view that is packed as a milestone; whether "milestone" moves out of the bet is not decided: 「你可以先找一個人研究，做一些規劃，稍後再比對方案」); a timeline (this week, month, quarter).
    - Appetite goes; the map is for planning and Progress tracks. A card holds the detail of its outcome, bet or slice.
    - The map is the guide to a goal; Follow-up and Progress record the map's IDs and the map does not know what is under them; 「討論留在圖上，細節留在」 Paseo, so that not everything comes back to him.
- To be settled in that planning of the plan workflow (his words, 2026-12-07: 「放入流程，準備討論」):
  - How the four entry skills wrap the Spacedock first-officer skill, so that whoever invokes one walks the first officer's flow (his answer A to Q25; the three design findings are on `docs/dev/entry-skills.md` and `docs/review/pr-8.md`).
  - How heavy review is. The day's numbers: pull request 6, one rule, 7 review rounds and 6 verify rounds; pull request 8, in the end a rename, 5 review rounds and 3 verify rounds. Three proposals: a change of text passes one gate, not two; a second round that still finds something new stops the repair and starts a design; a review takes only what leads to a wrong merge or a dead end.
  - Whether PROTOCOL 10 gains a step: when the second try was aimed right, step back and look for a better way before a third (he asked, 2026-12-07: 「退一步看有沒有更好的做法」; the rule has no such step, and nothing is changed until he rules).
  - Whether a read by someone independent follows repeated rejections, and whether the chief engineer's seat of the earlier method returns (he asked both, 2026-12-07; neither exists now).
- Later, from his annotations on the one-page loop map (2026-12-07, Spacedock Review): the watcher becomes required step by step (「看守應該逐步要變成必備」); the Progress and Follow-up panels become optional and complement it (「某種程度上反而變成是可選的，跟看守互補，看守是 DE 內建的 cli + paseo plugin」); the plan workflow's output joins the Blueprint tool (「這個的產出會是跟藍圖 tool 整合」). First, on the same map, the learning loop running by itself (plan `docs/plan/self-improving-loop.md`).
- A name: this file is the route of the method's own repairs. It is not Blueprint (藍圖), the map tool; he uses 「地圖」 for that tool only.

## Questions still to come

One: when the numbers of step 2 are in, whether the light level stays.
