# 0006. The fleet log is read from the cards

Date: 2026-12-13

## Status

Accepted

## Context

The fleet needs one place that says which seat reached which goal, and when. Spacedock already stores `owner`, `completed`, `pr` and `verdict` on every card, and `spacedock status --archived --where completed!=` returns them for one workflow. The first scope proposed a new `de fleet log` command reading the card histories; the decider changed it before approving the revised scope.

## Decision

**Words:** 「改範圍：用 spacedock CLI 既有功能擴充，總帳做成 Bridge plugin 的核心功能」, then 「A」 to the revised scope — the Captain, 2026-12-13, Progress questions Q484 and Q485

**Options considered:**
- a ledger view in the Bridge panel that reads Spacedock's own status query for each workflow under `docs/` (chosen)
- a new read-only `de fleet log` command that reads the card histories

**Recommended:** the `de fleet log` command at first (Q484; he chose otherwise), then the Bridge view (Q485)

**Protects:**
- `paseo-plugin/server/ledger.ts` — the reader that asks Spacedock for the closed cards

The fleet log is read from the cards through Spacedock's own query. It has no store of its own and no `de` verb; a fact the log needs is put on the card.

## Consequences

The log cannot disagree with the cards, and it shows nothing a card does not record: a closed card with no `owner:` has no seat, and the view counts those. It is read in the Bridge panel, so there is no terminal command for it. A reader outside the panel, or a fact that cards cannot hold, would reopen this.
