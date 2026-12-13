# 0006. The fleet log is read from the cards

Date: 2026-12-13

## Status

Accepted

## Context

The fleet needs one place that says which seat reached which goal, and when. Spacedock already stores `owner`, `completed`, `pr` and `verdict` on every card, and `spacedock status --archived --where completed!=` returns them for one workflow. The first scope proposed a new `de fleet log` command reading the card histories; the decider changed it before approving the revised scope.

## Decision

**Words:** 「基於 Spacestack CLI 已經有的東西去擴充，而不是重新設定」 and 「bridge 這個 plugin 它應該提供這些腫脹的資料」 — the Captain, 2026-12-13

**Options considered:**
- a ledger view in the Bridge panel that reads Spacedock's own status query for each workflow under `docs/` (chosen)
- a new read-only `de fleet log` command that reads the card histories

**Recommended:** first a `de fleet log` command, which the Captain declined, then the Bridge view he approved

**Protects:**
- `paseo-plugin/server/ledger.ts` — the reader that asks Spacedock for the closed cards

The fleet log is read from the cards through Spacedock's own query. It has no store of its own and no `de` verb; a fact the log needs is put on the card.

## Consequences

The log cannot disagree with the cards, and it shows nothing a card does not record: a closed card with no `owner:` has no seat, and the view counts those. It is read in the Bridge panel, so there is no terminal command for it. A reader outside the panel, or a fact that cards cannot hold, would reopen this.
