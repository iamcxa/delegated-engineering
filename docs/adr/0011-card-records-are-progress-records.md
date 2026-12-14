# 0011. A card's records are Progress records

Date: 2026-12-14

## Status

Accepted

## Context

Each Blueprint card is to carry the record of the work on it: steps, questions and answers, activity, deliverables and stuck items, with questions answered in Follow-up as Progress questions are. Follow-up (a Paseo plugin) reads Progress's run files, and shows them only while the Progress plugin is installed. The Captain first chose Progress's record format over a format of Blueprint's own (2026-12-14), then kept Progress installed and Follow-up as a view for now.

Trials on 2026-12-14 against Progress 1.22.3 with a scratch home: writing through Progress's own command beside Progress's own writes (3 rounds of 500 against 500) lost no line and gave no id twice; rebuilding the run file from a second store erased 897 of 900 Progress writes; a line of an unknown event type stopped Follow-up's reader.

## Decision

**Words:** 「我們先不要把這件事情綁得那麼死。我們暫時先留着 Progress。我們這個模式先都付到合理了，我們再往下走」 and 「我們現在用 follow up，不是永久的…不代表我們要永久支援 follow up 這一件事情。如果確定沒有問題，我就籤 A」 — the Captain, 2026-12-14; the second signs the plan whose ruling is the rule below

**Options considered:**
- the card's records are Progress records, written through `paseo-progress` (chosen)
- Blueprint appends to the run file itself under Progress's lock
- Blueprint keeps its own store and rebuilds the run file from it

**Recommended:** the card's records are Progress records, written through `paseo-progress`

**Protects:**
- `product-map/cli/blueprint.mjs` — `sourceOf`, the only link between a Progress ticket and its card

A Blueprint card's work record is the Progress run of the worktree, written only through `paseo-progress`, each ticket's `--source` naming its card as `blueprint:<CARD-ID>`. Blueprint keeps no second record store. Follow-up is a projection of that run, kept for now and not a permanent commitment: it writes nothing to the run, so dropping it changes no card record.

## Consequences

A card's records live in one worktree's current run: a new run leaves them out of `card show` and an open question of the old run can no longer be answered, ticket ids start again in each run, and a card worked in two worktrees has two records. Blueprint reads Progress's run file, so a change of its format or location breaks `card show` and `card ask --wait`. Removing Progress breaks every card write. This would be reopened by removing Progress, or by the Captain dropping this model once it has been used.
