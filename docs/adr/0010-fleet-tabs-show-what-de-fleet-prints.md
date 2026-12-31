# 10. Fleet tabs show what de fleet prints

Date: 2026-12-14

## Status

Accepted

The Fleet tab part is superseded by the retirement of the `activity` explorer panel. The read-only `de fleet status` decision and the shared watcher verdict remain in force. The workflow editor still reads the open section for stage marks.

## Context

ADR 0006 read the fleet log through Spacedock's own query inside the Bridge panel and gave it no `de` verb. The stopped verdict then existed in two places that could disagree: the watcher's tick, and the panel's own copy of the rule. No command printed it, so the Main FO rebuilt it from `spacedock status`. The Captain's direction of 2026-12-14 puts the watcher inside `de`.

## Decision

**Words:** 「看守是一個CLI，但它應該要整合到DE這個CLI裡面。然後bridge應該要是看守這個產式跟DE這個CLI的投影」 — the Captain, 2026-12-14

**Options considered:**
- the watcher's commands run as `de fleet ...` and `de fleet status` prints the fleet, from the functions the tick uses; each Fleet tab shows only what a `de fleet` command prints (chosen)
- keep the panel's own copy of the verdict and add no `de` verb, as ADR 0006 ruled
- make `de fleet` a bare pass-through to the watcher with no verdict of its own

**Recommended:** the first option, recommended in the plan that cut this task

**Protects:**
- `bin/de_watch.py` — `status` reads the fleet through the tick's own functions and writes nothing

Screen and agent read one command. `de fleet status` judges a card stopped with the same function the tick calls, writes nothing, and keeps no store of its own; a fact it needs is put on the card. This supersedes the no-`de`-verb part of ADR 0006 and takes over its `Protects:` line.

## Consequences

The panel cannot disagree with the tick, and the Main FO reads the verdict instead of rebuilding it. The Fleet panel still has its own copy of the rule until the task that makes it show this command's output; that task also removes the file ADR 0006 protected. A tab that computes a verdict of its own, or a `de fleet` read that writes to the watcher's state, would reopen this.
