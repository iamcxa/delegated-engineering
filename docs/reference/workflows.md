---
claims:
  - PROTOCOL.md
  - MODELS.md
  - workflows/*/workflow/README.md
  - workflows/*/skills/*/SKILL.md
  - workflows/dev/_mods/*.md
  - workflows/learn/LEARNING.template.md
  - watcher/skills/watcher/SKILL.md
  - skills/design-align/SKILL.md
  - skills/design-align/skills.md
  - skills/design-draw/SKILL.md
  - skills/design-director/SKILL.md
  - skills/design-director/review-brief.md
  - agents/design-director.md
---

# Workflows

[Reference index](README.md) · [Architecture](../architecture.md)

The method ships five workflows. Each is a Spacedock workflow: a page of stages, cards that move through them, and a first officer that runs the page. The page under `workflows/<name>/workflow/README.md` is the source; its frontmatter `stages:` list is the stage order. `PROTOCOL.md` is the agreement that binds all five.

## The five

| Workflow | Entity | Stages in order | Skill that enters it |
| --- | --- | --- | --- |
| plan | plan | `intent`, `cut`, `try` (gate), `filed` | `delegated-engineering:plan` |
| dev | task | `scope` (gate), `build`, `verify`, `review`, `learn`, `done` | `delegated-engineering:dev` |
| review | review | `intake`, `review`, `repair`, `closed` | `delegated-engineering:review` |
| learn | change | `proposed` (gate), `trial`, `closed` | `delegated-engineering:learn` |
| council | council | `frame`, `check`, `deliberate`, `rule`, `done` | `delegated-engineering:council` |

## What each is for

- **plan** turns the Captain's words into a confirmed intent and a few small tasks. `try` runs each untried `Contract:` line in a fresh worker before the Captain sees the signing package. The signing package's PR FAQ explains the consequences of signing, and his approval at `try` also covers the first task's `## Scope`. A milestone is one context (one result he understands, discusses and accepts in one look): one development task, one pull request and one acceptance, even when it changes different code; each extra task for the same context needs its own `Split: <task> | <why it cannot be one>` line on the plan card, and the reason is one of: an order that must ship first, a risk he approves apart, or a size verify cannot hold. A milestone a person already made on Blueprint is taken as one identified context, under the same one-task default and Split rule. Approved tasks are filed as dev cards; a task linked to a Blueprint map carries `map: [<id>, ...]`, checked with `bin/de check blueprint`, and `bin/de progress` reads the map joined to the cards.
- **dev** carries one task from a scope he approves through merge and learning. The [development page](../../workflows/dev/workflow/README.md#scope) groups new requests and limits questions about what to build. In `build` the Captain tries the whole outcome at a named commit. His remarks stay in that task until he says yes. The worker then opens one Draft from that commit unless several pieces can ship alone. For a cut, the whole holds everything that will land, an owed decision record included, and before any Draft opens a verifier and a reviewer [check it](../../workflows/dev/workflow/README.md#verify) at the same time, both at the `complex` level. A repair does the least that stops the harm, adds no new automatic behaviour and is checked by the same two on the repairs only; wanted behaviour that needs more becomes its own task. Record `Checked whole: <commit>` on the task card and list all pieces there. The task's builder makes each piece on its own branch from its listed start and opens a Draft against main. Drafts can overlap, and pieces that do not wait for one another are made and checked at the same time. Review and merge a piece that starts from another piece only after that other piece has merged. When an earlier piece changes or merges, have the builder update each piece based on it and repeat its checks. Each piece gets just the [three checks](../../workflows/dev/workflow/README.md#review), each of which blocks when it fails, before its own review. List changes made at the cut on the card. If the Captain would see one, have him try the checked piece and say yes before it merges. After his yes, a fix that changes something he would see needs a new try and his yes at the new checked commit before cutting the whole or merging the pull request. Work he cannot see or use opens its Draft after the first build without waiting. When the task adds or changes a component a person sees, its component IA page is read first and the scope names the page and what the task updates in it, including when design alignment is skipped; a missing page is written by the task. Beside its name the scope says `component IA: nothing to update` only when the page, its `claims:` included, is complete and current and will still be after the planned change, and the task adds, changes or removes no place, role, state or rule. The task card holds `## Scope` (outcome, proof (a program run and what it does, or a walk; see rule 1 of the review page's "Rules of a round"), `Inputs:`, `Outputs:`, `Crosses:`, `Contract:` lines, shortest-path lines, `Models:`, `Design:` and `Look:` lines for a ui task, and `ADR: <short title>` when a decision record is owed) and, beside it, `## Past failures`: the paths searched with `scripts/past_failures.py`, then `Past failures: none relevant` or one to three quotes from earlier records on those files, each with a `Guards:` line; the scope check refuses a card without a valid one, and each build and verify dispatch carries it word for word. `build` and `verify` run in worktrees; `verify` is a fresh worker of another model family than the build. `build` writes its tests, and `verify` judges the tests and proofs a change adds or changes, under that rule. It also reads each page `de check docs` names against the code at the head; a sentence the change made false, or a fact it introduced that the page's own sections should state and do not, is a blocking finding the builder fixes in the same pull request. For a task with a `Design:` line it measures the built screen against each board state and records `| <state> | <width> | <element> | board <px> | built <px> | recorded <where> |`; a difference over 1 px, a different value with no px unit, or a `missing` is a finding unless the verifier writes a recorded reason in the last cell, and a row with one is approved and not a finding. Design review pass 2a reads that table. A task whose scope has a `Handoff:` line closes only once `de check handoff` prints `ok`.
- **Decision records** are part of `plan` and `dev` themselves, not an extension. Before `intent` and before `scope` the first officer reads the ADRs in force with `delegated-engineering:read-adr`; a decision one settles is applied as `Precedent: ADR <n> — 「<Words line>」` and not asked again. At every gate of both workflows the first officer follows `delegated-engineering:decision-records`: the reason of each recorded answer of the Captain carries one `Override:` or `Recommendation: followed` line and quotes the gate question. An owed ADR is listed on the plan card, carried by one task as `ADR:`, reserved at build dispatch, written by the build worker, and linted at `verify` and before `review` opens.
- **review** reads one pull request at a pinned head until no finding is left to fix. It is entered four ways: the Captain asks for a pull request to be reviewed (his own or a colleague's), a dev task opens one after `verify`, a small change that opened no task comes straight here, or the Captain asks for the comments already on a pull request to be dealt with. A piece on the cut list has a task in `task:`, skips the small-change check and is read only for what differs from the checked whole, unless it itself touches stored data, permissions or what cannot be undone. Every finding is one line in `## Findings` with a class and a disposition. A review of a colleague's pull request sends no reply until the Captain approves it. The section "Rules of a round" in the review page governs how many rounds run and what blocks; the dev `verify` stage points to it. Rule 1 there also covers a proof that matches words (PROTOCOL 9).
- **learn** turns a repeated pain into one small proposal and records its exit with the reason. `de learn next` applies recorded answers, retires a question left unanswered for seven days, leaves it with the Captain undated when he could no longer answer, settles proposals already covered by current rules or work, and routes the next decision through the council or the Captain. A first occurrence belongs on the seen-once list. Adoption moves a proposal into `trial`; the trial clock starts when the change is built with `task` and `baseline` recorded. Judge each change on its own pain during the next `after` closed tasks. A manual debrief writes `debrief/<day>.md` or `debrief/<first>_<last>.md` and leads with `Worked:` before any `Hurt:`. A first officer can also run an eval when the records do not answer a cost question (`de eval run`, then `score` and `show --learn`).
- **council** answers a question that is not the Captain's by PROTOCOL: three fresh members, one per model family, vote; a seat that cannot run is recorded `out — <why>` and may be replaced by a model of another family from the other council row; `scripts/council.py tally` prints the ruling and needs votes from at least two families. An optional key seat, named in the Captain's own memory and used only with a separate private state checkout, is recorded as a `- key <agent type>:` line; it does not vote, but its dissent or a `his <PROTOCOL item>` answer turns the ruling into `his`. The card's `verdict` is `ruled` (the first officer acts on the choice), `his` (the question goes to the Captain with the option most members recommended) or `unavailable` (the members could not be convened). A premise that `check` finds contradicted sends the card back to `frame`. A ruling is not the Captain's word ([PROTOCOL.md](../../PROTOCOL.md) item 12). Where the asking card's workflow page reserves the decision for him, a ruling is not applied and the question goes to him.

## How a task moves between workflows

```mermaid
flowchart LR
  P[plan: filed] -->|task cards| S[dev: scope]
  S --> B[build] -->|Draft open or whole before a cut| V[verify] --> RV[dev: review]
  B -->|remarks on a try| B
  RV -->|opens| R[review workflow]
  RV -->|other pieces| RV
  R -->|PASSED, last merge and any comparison and walk| L[dev: learn]
  L -->|close| D[dev: done]
  R -->|findings to fix| B
  V -->|rejected| B
  L -->|entry in LEARNING.md| LN[learn workflow]
  LN -->|proposed: approved change of one line| S
  LN -->|proposed: approved longer change| PI[plan: intent]
  LN -->|closed REJECTED: rollback task| S
```

- `plan` files each approved task into the dev workflow with `spacedock new`; the plan is then archived.
- A dev task at `review` waits for `verdict: PASSED` on each review card. After the last merge of a cut, compare the commit on the `Checked whole:` line with main. List and class each difference on its own before resolving conflicts, as the [development page](../../workflows/dev/workflow/README.md#review) directs. If main moved, merge main into a copy of the checked whole and compare the copy with main. Have someone who did not build the change walk main at the last merge commit. Save the report as `<task slug>/walk/<N>.md` beside the card. A difference outside the four classes or a failed walk is a finding. Fix it on a new branch from main. Add it to the cut list with the three checks and its own review. Compare and walk again after it merges. After the task's last merge and any checks and walk that follow it pass, the first officer sends the Captain one message covering what changed for users, every visible difference, what went unchecked, how to undo it and both answers required by PROTOCOL 4. The task then enters `learn` with the last pull request's number. A fresh worker appends one entry to the project's `LEARNING.md` and reports an `Override:` missing where his choice differs from the stated recommendation and each Captain ruling outside a gate that has neither an ADR nor a `Ruling:` mark. In a project that lists `anchor` under `dev` in `.delegated-engineering.yaml`, no worker is dispatched there: the first officer writes the task's anchor, `<slug>/learning.md` beside the card, with `delegated-engineering:anchor`; then runs `de close <slug>` to apply practice, join any repeated-pain proposal and commit linked slice states before the guard; listed under `plan`, it writes a plan's anchor before the plan is filed with the guard.
- At learn `proposed` a change the council may rule on opens a council card and the stage waits for it; a change that touches what PROTOCOL keeps his goes to him with no council. For the council's wait the declared results `ruled`, `his` and `unavailable` all go on, because what follows is decided at the gate: an approval files the change as a dev task, or as a plan when it is more than one line, and a decline archives the card. At learn `closed` a card opens a dev task only on `REJECTED`, the rollback of a reverted change. A page field names one target and no condition, so `de flow` declares the dev-or-plan choice at `proposed` as an opener (`input-from` of dev and plan holds `learn/proposed`), and the other conditional hand-offs are told here. Review `repair` declares `calls: dev` without waiting: the field does not wait for a terminal result, it is done once the task is opened, yet the review card still waits at `repair` until that task reaches its `review` stage. It applies only when a change that opened no task is ruled not small.
- A small change without a task skips the dev workflow and goes straight to review, where `delegated-engineering:review-diff` step 4 sets the check run on the head; the dev skill (`delegated-engineering:dev`) and [ADR 0001](../adr/0001-small-change-by-what-it-affects.md) define what is small.
- Any question a first officer would put to the Captain goes first to the council unless PROTOCOL keeps it his (H1 to H5, items 3, 4, 5, 8, 11). A gate question is his (item 4) except a change at the learn `proposed` gate, as above.

## Who decides what

- [PROTOCOL 4](../../PROTOCOL.md#understanding-first) puts both answers in the first officer's restatement, the plan's PR FAQ or the task's scope question before signing, and the merged task's closing message.
- The Captain decides at the gates `plan` at `try` and `dev` at `scope`, and on anything PROTOCOL keeps first-hand: the try in `build`, hard stops, a narrowing of scope, a release (except a version release by a scheduled release job that the root `AGENTS.md` names, PROTOCOL 11), a change to stored data that cannot be undone, a change to `PROTOCOL.md` or to the learning measure. At the `learn` gate `proposed` he decides a change that touches what PROTOCOL keeps his; the council rules any other change in his place.
- After any required try and yes, a pull request that the mechanism has passed merges without his further word (PROTOCOL H1 and item 11), with one exception: a pull request that carries a change of the method (a change card of the learn workflow) is left ready, with the first officer's recommendation on the review card, for his own merge. The first officer merges every other passed pull request with `bin/de merge`.
- The council rules every other question without him; he may overturn it.
- A worker dispatched to one stage does only that stage and reports back. At plan `try` the first officer writes the card's `Tried:` and `Failed:` lines. At council `rule` the first officer writes the tally. The worker running `de learn next` commits proposal and council records, and a debrief worker commits the digest.
- Each build, verify and review brief starts with `[worker]` and names the worker's inputs, the files it may change and a command to run. A build reports each command with its output; a review finding without its command and output is not counted.
- Every dispatch gets its model and reasoning from `MODELS.md` (PROTOCOL 17). [`de dispatch model`](de-command.md), the council and the learning run share the resolver in `bin/de_dispatch.py`. For `build`, `test`, `verify` and `review` pass `--task <slug>` and pass the returned `labels` map (task and current stage) to the agent. `fo`, `council` and `nightly` reject `--task` and have no labels. Set `cost: low` in the project's `.delegated-engineering.yaml` to use the cheaper rows described in [MODELS.md](../../MODELS.md). Pass the scope's original level even for a later small fix; the two seats that check the whole before a cut always pass `complex`. Every seat, council seats included, runs in permission mode `auto` at either cost level.
- Before each stage dispatch the plan, dev and review skills have the first officer pass what [`de flow route`](de-command.md) prints for that stage as `spacedock dispatch build --scope-notes-file`: the results the worker may report and where each goes, followed by the page's stage skills and their conditions. For a dev `build` or `verify` dispatch the same file also holds the card's `## Past failures` section, appended by `scripts/past_failures.py section <card>`. Dev `review` lists `results: ["PASSED", "REJECTED"]`, so a rejected review goes back to `build`.
- A first officer that ends a turn on unfinished work ends it in one of four named ways: it keeps working, it names what advances the work (a running worker or job by id, a scheduled wake-up, or a question it waits on by id, where the next step depends on that answer), it says the goal is finished and summarises it, or it stops on purpose with why and how to resume. Its own next step with nothing named is none of them (PROTOCOL 19).
- A verifier or reviewer is never the builder and sits in another model family (PROTOCOL 9). The one stated exception is a colleague's pull request, where any family may review. The plan `try` worker is also of another family than the one that cut. `MODELS.md` holds the one table of normal, special and first-officer seats by family and level; `de dispatch model` takes `--level`, requires `--after` for checking, allows checking to select a different `--family` alongside `--after` (the same family is refused), uses `--special` for special seats and `--role fo` for the first officer. Normal seats refuse unlisted reasoning; special and first-officer seats may choose another reasoning listed for the same model in a normal or special row. Argon has no `thinkingOptionId`. It also records the fallback when a family's quota is out: another family's cell on the same level.

## Loops inside a workflow

- plan: a guess that fails at `try` returns the plan to `cut` (`feedback-to: cut`). `try` holds `rounds: 2` and `on-limit: ask`: when both returns are used up, the Captain is asked.
- dev: a rejected `verify` returns the task to `build` (`feedback-to: build`); a finding to fix from a pull request review or the final checks of a cut also returns the task to `build`. `verify` holds `rounds: 2` and `on-limit: rethink`: when both returns are used up, the first officer answers PROTOCOL 10's three questions on the card before anything else, then runs one last round only on findings that each name their own fix, re-aligns at `scope`, raises a question (the council first, PROTOCOL 12), or drops the task.
- review: findings to fix move the card from `review` to `repair`, and a new head returns it to `intake`, except a no-task change ruled not small, where the card waits at `repair` until the opened task reaches its `review` stage.
- council: a premise that `check` finds contradicted returns the card to `frame`.
- learn: a trial that fails its number is reverted at `closed`; a declined change never enters `trial`.

## Skills

ADR 0002 sets the shape of a workflow: one engage skill named after the workflow, and one stage skill for each dispatched stage (a stage with `fresh: true` or `worktree: true`). `scripts/workflow_check.py` checks it.

| Engage skill | Stage skills it names |
| --- | --- |
| `plan` | `try` (also `shape`, used at `intent` and `cut`) |
| `dev` | `build`, `verify`, `learn` (also `number-guards`, `decision-records`) |
| `review` | `review-diff` |
| `learn` | none |
| `council` | `council-member` |

Beside the five: `delegated-engineering:watcher` (`watcher/skills/watcher/SKILL.md`) registers and verifies a Paseo watch, and `design-director` (`skills/design-director/SKILL.md`, agent in `agents/design-director.md`) reviews the pictures of a task whose surfaces include a screen. `delegated-engineering:release-principles` (`workflows/dev/skills/release-principles/SKILL.md`) guides a project’s first automatic release, deployment, publication or rollback. None holds a gate. `workflows/dev/_mods/triage.md` is a Spacedock mod that asks for a triage (`delegated-engineering:triage`, `workflows/dev/skills/triage/SKILL.md`) when an open card is not in the last report; only that mod names the skill.

`design-align` settles the start, then the drawing. DE keeps the brief, one independent reader's look and the Captain's approval. The first picture shows one person finishing one real task in three to five clickable steps. Approval of that direction leaves the design open.

He can name a drawing skill or the stage can list one alongside its other skills. At plan `cut` and dev `scope` the first officer reads that stage on the project's page directly. A dispatched worker gets its stage's list through `de flow route`. The project adds rows to `docs/reference/design-skills.md` ahead of the [package table](../../skills/design-align/skills.md). With the shipped row alone, a panel inside another program uses the brief alone and a new standalone page on Claude uses `design-draw`.

`design-draw` runs [story](de-command.md#de-design-story-file), [draw](de-command.md#de-design-draw) and [look](de-command.md#de-design-look-page-width). It records `First look:` on the card before a mock-up. On the built screen, design-director pass 2a records order, gap measurements and proximity in `first_glance:` without findings from these rules and checks the screen against the approved boards.

## Checks

Run from the repository root. Each command runs a program or tests and passes on exit status 0. A test command also prints `Ran N tests` and `OK`; with `-k` it would print `Ran 0 tests` if a name matched nothing, so read the count.

1. `python3 -B scripts/workflow_check.py` prints `ok`, exit 0. It checks the engage skill, the `First officer:` line, the `Stage skills:` line and the plugin manifest for every workflow under `workflows/`.
2. `python3 -B -m unittest scripts.test_workflow_check` prints `Ran 16 tests`, `OK`: each missing piece is reported and this repository passes.
3. `python3 -B -m unittest scripts.test_council -k test_two_agree -k test_any_his_wins_and_carries_a_recommendation -k test_a_seat_recorded_out_leaves_two_votes_that_rule -k test_review_round_one_requires_two_families_to_cast_votes` prints `Ran 4 tests`, `OK`: the council tally rules, hands over to the Captain, skips a seat recorded out and needs two families.

What no check covers: the stage order and gate flags of each page, which skill names which, the wording of the review, council, learn and plan pages. The pages are the only source for those.
