# 0001. A change is small by what it can affect, not by its lines

Date: 2026-12-07

## Status

Accepted

## Context

His words in `OUTCOMES.md`: 「小改動不應該卡久」. `ROADMAP.md` (then `MAP.md`) step 1 proposed a light level for small changes and the rule for judging "small"; he approved that map in Progress question Q21 (2026-12-07), recorded in `docs/dev/_archive/light-level.md` (`quote:`) and `ROADMAP.md`. The rule has been used three times on this repository (pull requests 6, 8 and 9) and each time the reviewer ruled the change not small (`LEARNING.md`, `# Entries`).

## Decision

**Words:** 「可以，就照這個新版的提案走。」 — the Captain, 2026-12-07, his answer to Progress question Q21 on the map whose step 1 holds this rule

**Options considered:**
- a change is small by what it can affect, never by its lines; a change that touches a risk surface always takes the full workflow
- the first officer's design of "five thin stages" (not chosen: `ROADMAP.md` step 1 records the independent reviewer's design picked over it)

**Recommended:** not recorded

**Protects:** none

A change is judged small by what it can affect and not by its lines. A change that touches a risk surface always takes the full workflow. Risk surfaces have two layers: the generic one (stored data and its format, sign-in and permissions, payment, outward commitments and actions, CI and deploy settings, a release); and the project's own, listed by its ADRs in force and its adopted workflow page. A reviewer of another model family may send a change to the full workflow. This is `ROADMAP.md` step 1 as it stood when he approved it (`git show 590d512:MAP.md`).

## Consequences

A small change is meant to merge faster, with one review card as its record; a change inside what an ADR governs always reads that ADR first and takes the full workflow. Three uses, three ruled not small: whether the rule stays is still his to rule.

Later implementation, not his words: pull request 6 (`f8234f2`, for its finding F1) added to the dev skill that a change is small only when what it does is something he already confirmed, and added what PROTOCOL 11 keeps for his word to the risk surfaces. Neither is in the map he approved at `590d512`.

To replace this ADR, the embedded `read-adr` skill follows a replacement only when the old record's Status reads `Superseded by NNNN`, and its skill says never to edit an existing ADR; neither says how that Status is changed, so a replacement is not in force until that is settled.
