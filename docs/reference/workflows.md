---
claims:
  - PROTOCOL.md
  - MODELS.md
  - workflows/*/workflow/README.md
  - workflows/*/skills/*/SKILL.md
  - workflows/dev/_mods/*.md
  - workflows/learn/LEARNING.template.md
  - watcher/skills/watcher/SKILL.md
  - skills/design-director/SKILL.md
  - agents/design-director.md
---

# Workflows

The method ships five workflows. Each is a Spacedock workflow: a page of stages, cards that move through them, and a first officer that runs the page. The page under `workflows/<name>/workflow/README.md` is the source; its frontmatter `stages:` list is the stage order. `PROTOCOL.md` is the agreement that binds all five. This page links to its items and does not restate them.

## The five

| Workflow | Entity | Stages in order | Skill that enters it |
| --- | --- | --- | --- |
| plan | plan | `intent`, `cut`, `try` (gate), `filed` | `delegated-engineering:plan` |
| dev | task | `scope` (gate), `build`, `verify`, `review`, `learn`, `done` | `delegated-engineering:dev` |
| review | review | `intake`, `review`, `repair`, `closed` | `delegated-engineering:review` |
| learn | change | `proposed` (gate), `trial`, `closed` | `delegated-engineering:learn` |
| council | council | `frame`, `check`, `deliberate`, `rule`, `done` | `delegated-engineering:council` |

## What each is for

- **plan** turns the Captain's words into a confirmed intent and a few small tasks. `try` runs each untried `Contract:` line in a fresh worker before the Captain sees the signing package. His approval at `try` also covers the first task's `## Scope`. Approved tasks are filed as dev cards; a task linked to a Blueprint map carries `map: [<id>, ...]`, checked with `bin/de check map`, and `bin/de progress` reads the map joined to the cards.
- **dev** carries one task from a scope he approves to a merged pull request and a learning entry. The task card holds `## Scope` (outcome, proof, `Inputs:`, `Outputs:`, `Crosses:`, `Contract:` lines, shortest-path lines, `Models:`, and `ADR: <short title>` when a decision record is owed). `build` and `verify` run in worktrees; `verify` is a fresh worker of another model family than the build.
- **Decision records** are part of `plan` and `dev` themselves, not an extension. Before `intent` and before `scope` the first officer reads the ADRs in force with `delegated-engineering:read-adr`; a decision one settles is applied as `Precedent: ADR <n> — 「<Words line>」` and not asked again. At every gate of both workflows the first officer follows `delegated-engineering:decision-records`: the reason of each recorded answer of the Captain carries one `Override:` or `Recommendation: followed` line and quotes the gate question, checked by `scripts/decision_ledger.py --reason` before `gate record`. An owed ADR is listed on the plan card, carried by one task as `ADR:`, reserved at build dispatch, written by the build worker, and linted at `verify` and before `review` opens.
- **review** reads one pull request at a pinned head until no finding is left to fix. It is entered four ways: the Captain asks for a pull request to be reviewed (his own or a colleague's), a dev task opens one after `verify`, a small change that opened no task comes straight here, or the Captain asks for the comments already on a pull request to be dealt with. Every finding is one line in `## Findings` with a class and a disposition. A review of a colleague's pull request sends no reply until the Captain approves it. The section "Rules of a round" in the review page governs how many rounds run and what blocks; the dev `verify` stage points to it.
- **learn** turns `LEARNING.md` entries into one smallest change of the method, runs it as a trial (one at a time per project) for a number of closed tasks, and keeps or reverts it on a measured number. At `proposed` a change that touches what PROTOCOL keeps his (`PROTOCOL.md`, `scripts/learn.py`, `hooks/`, `workflows/learn/`, a hard stop) goes to him as one Question with no council; any other change goes to the council as a card with `asked_by: learn/<slug>` and two fixed options, A adopt for trial and B decline. The option ruled chooses the command: A records the approval and files the change as a dev task (or a plan); B holds the gate, sets `verdict: REJECTED` and archives the card, so a declined change never enters `trial`. The card reads `trial` from the approval, but the trial begins only when the dev task is done: then `task` and `baseline` are written and `after` counts from there. The same page defines the nightly pass: a fresh worker reads one day's cards, questions and memory files, commits a digest `daily/<date>.md`, and opens at most one change at `proposed`.
- **council** answers a question that is not the Captain's by PROTOCOL: three fresh members, one per model family, vote; a seat that cannot run is recorded `out — <why>` and may be replaced by a model of another family from the other council row; `scripts/council.py tally` prints the ruling and needs votes from at least two families. An optional key seat, named in the Captain's own memory and used only with a separate private state checkout, is recorded as a `- key <agent type>:` line; it does not vote, but its dissent or a `his <PROTOCOL item>` answer turns the ruling into `his`. The card's `verdict` is `ruled` (the first officer acts on the choice), `his` (the question goes to the Captain with the option most members recommended) or `unavailable` (the members could not be convened). A premise that `check` finds contradicted sends the card back to `frame`. A ruling is not the Captain's word ([PROTOCOL.md](../../PROTOCOL.md) item 12). Where the asking card's workflow page reserves the decision for him, a ruling is not applied and the question goes to him.

## How a task moves between workflows

```mermaid
flowchart LR
  P[plan: filed] -->|task cards| S[dev: scope]
  S --> B[build] --> V[verify] --> RV[dev: review]
  RV -->|opens| R[review workflow]
  R -->|verdict PASSED, merge| L[dev: learn]
  R -->|findings to fix| B
  V -->|rejected| B
  L -->|entry in LEARNING.md| LN[learn workflow]
  LN -->|accepted change, planned and built as a task| P
```

- `plan` files each approved task into the dev workflow with `spacedock new`; the plan is then archived.
- A dev task at `review` opens a review card for its pull request and waits for `verdict: PASSED`; after the merge it enters `learn`, where a fresh worker appends one entry to the project's `LEARNING.md` and reports each gap that `scripts/decision_ledger.py --gaps` prints (a Captain ruling with no `Ruling:` mark, a gate reason with no usable declaration line, a `Precedent:` that does not quote its ADR) and each Captain ruling outside a gate that has neither an ADR nor a `Ruling:` mark.
- A change that touches no risk surface skips the dev workflow and goes straight to review; the dev skill (`delegated-engineering:dev`) and [ADR 0001](../adr/0001-small-change-by-what-it-affects.md) define what is small.
- Any question a first officer would put to the Captain goes first to the council unless PROTOCOL keeps it his (H1 to H5, items 3, 4, 5, 11). A gate question is his (item 4) except a change at the learn `proposed` gate, as above.

## Who decides what

- The Captain decides at the gates `plan` at `try` and `dev` at `scope`, and on anything PROTOCOL keeps first-hand: hard stops, a narrowing of scope, a release, a change to stored data that cannot be undone, a change to `PROTOCOL.md` or to the learning measure. At the `learn` gate `proposed` he decides a change that touches what PROTOCOL keeps his; the council rules any other change in his place.
- A pull request that the mechanism has passed merges without his word (PROTOCOL H1 and item 11), with one exception: a pull request that carries a change of the method (a change card of the learn workflow) is left ready, with the first officer's recommendation on the review card, for his own merge. The first officer merges every other passed pull request with `bin/de merge`.
- The council rules every other question without him; he may overturn it.
- A worker dispatched to one stage does only that stage and reports back. Who writes the card differs: at plan `try` the worker never edits, commits or pushes the card and the first officer writes its `Tried:` and `Failed:` lines; at council `rule` the first officer writes the tally; the learn nightly pass is the exception, since its worker commits the digest and may open a change card (which waits at `proposed` for the council, or for him).
- A verifier or reviewer is never the builder and sits in another model family (PROTOCOL 9). The one stated exception is a colleague's pull request, where any family may review. The plan `try` worker is also of another family than the one that cut. `MODELS.md` holds the one table of models by level, and the fallback when a family's quota is out: another family's cell on the same level, or, for Claude, the Sonnet cell and the first officer's seat through Paseo provider `antigravity` with the same model ids.

## Loops inside a workflow

- plan: a guess that fails at `try` returns the plan to `cut` (`feedback-to: cut`).
- dev: a rejected `verify` returns the task to `build` (`feedback-to: build`); a review that finds something to fix sends it back to `build`.
- review: findings to fix move the card from `review` to `repair`, and a new head returns it to `intake`.
- council: a premise that `check` finds contradicted returns the card to `frame`.
- learn: a trial that fails its number is reverted at `closed`; a declined change never enters `trial`.

## Skills

ADR 0002 sets the shape of a workflow: one engage skill named after the workflow, and one stage skill for each dispatched stage (a stage with `fresh: true` or `worktree: true`). `scripts/workflow_check.py` checks it.

| Engage skill | Stage skills it names |
| --- | --- |
| `plan` | `try` (also `shape`, used at `intent` and `cut`) |
| `dev` | `build`, `verify`, `learn` (also `triage`, `number-guards`, `decision-records`) |
| `review` | `review-diff` |
| `learn` | none |
| `council` | `council-member` |

Beside the five: `delegated-engineering:watcher` (`watcher/skills/watcher/SKILL.md`) registers and verifies a Paseo watch, and `design-director` (`skills/design-director/SKILL.md`, agent in `agents/design-director.md`) reviews the pictures of a task whose surfaces include a screen. Neither holds a gate. `workflows/dev/_mods/triage.md` is a Spacedock mod that asks for a triage when an open card is not in the last report.

## Checks

Run from the repository root.

1. `ls workflows` prints `council`, `dev`, `learn`, `plan`, `review`, one per line.
2. `python3 -B scripts/workflow_check.py` prints `ok`.
3. `for w in plan dev review learn council; do awk '/^    - name: /{printf "%s ", $3} END{print ""}' workflows/$w/workflow/README.md; done` prints five lines: `intent cut try filed`, `scope build verify review learn done`, `intake review repair closed`, `proposed trial closed`, `frame check deliberate rule done`.
4. `awk '/^    - name: /{n=$3} /gate: true/{print FILENAME": "n}' workflows/*/workflow/README.md` prints three lines, ending `scope` (dev), `proposed` (learn) and `try` (plan), in that order.
5. `grep -c 'It is entered four ways' workflows/review/workflow/README.md` prints `1`, and `grep -c "any family may sit" workflows/review/workflow/README.md` prints `1`.
6. `grep -Fc 'is first put to the council (`workflows/council`)' PROTOCOL.md` prints `1`.
7. `grep -l '^Stage skills:' workflows/*/skills/*/SKILL.md` prints five paths: the engage skills `council`, `dev`, `learn`, `plan` and `review`, each at `workflows/<name>/skills/<name>/SKILL.md`.
8. `grep -c 'learn/<slug>' workflows/council/workflow/README.md workflows/learn/workflow/README.md` prints `2` for the council page and `1` for the learn page.
9. `grep -c 'a change of the method' workflows/review/workflow/README.md` prints `2`.
10. `grep -c 'decision_ledger.py' workflows/dev/skills/dev/SKILL.md workflows/plan/skills/plan/SKILL.md workflows/learn/skills/learn/SKILL.md workflows/dev/skills/decision-records/SKILL.md` prints `1` for each of the four files.
11. `grep -c 'feedback-to: build' workflows/dev/workflow/README.md` prints `1`, and `grep -c 'feedback-to: cut' workflows/plan/workflow/README.md` prints `1`.
12. `grep -c "opens a review of the task's pull request" workflows/dev/workflow/README.md` prints `1`, and ``grep -c 'A new head returns to `intake`' workflows/review/workflow/README.md`` prints `1`.
13. `grep -c 'spacedock new <task-slug> --workflow-dir' workflows/plan/workflow/README.md` prints `1`.
14. ``grep -c 'the same `Hurt:` or `Skipped:` appears' workflows/learn/skills/learn/SKILL.md`` prints `1`, and ``grep -c '`ruled`: do what the choice says' workflows/council/skills/council/SKILL.md`` prints `1`.
15. `grep -c 'files the change as a development task' workflows/learn/workflow/README.md` prints `1`.
