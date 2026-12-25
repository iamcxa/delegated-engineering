# 0024. Closing a card starts the learning run, and every proposal leaves by a named exit

Date: 2026-12-24

## Status

Accepted

## Context

Learning proposals were piling up undecided. Session-start notices pointed out waiting cards but did not give them decisions, and the nightly pass had stopped producing digests.

## Decision

**Words:** 「以後只要可以顯示可搜選，ＤＥ就應該要 dispatch 一個小模型來盤點有哪些可以強化學習基於 protocol 改善 workflow + skill？」, 「對請你跟 main FO 說然後開始規劃」 and 「一天最多一件，附建議；七天沒選就收起來不做」 — the Captain, 2026-12-24. The Captain chose A on dispatch at every close and A on the signed plan in the private decision record. The Captain later chose A on the learning program asking its own question in its own workspace and waiting there.

**Options considered:**
- Start one small-model learning run at a task or plan close and settle waiting proposals by named exits.
- Keep the scheduled pass and leave the choices for the first officer to bring forward.

**Recommended:** Start at close, with at most one question to the Captain a day and retirement after seven unanswered days.

**Protects:**
- `bin/de_learn.py` — the waiting period is measured from the recorded ask, and only a question he could still answer is retired.

In projects that list the anchor extension, a task or plan close starts a fresh small-model run. Each run can record one learning result from the closed card, using records as evidence. Count a pain from the second task it shows on. Keep the first occurrence in a seen-once list. Join evidence of the same pain to its open proposal. A change to a skill or workflow still goes through the existing checks and review.

Every proposal gets a named exit and reason. Apply existing answers first. Take at most one proposal to the council and ask the Captain at most once per run and per local day. After more than seven days without his choice, retire the proposal and retain the evidence. A repeated pain can return. A trial is judged per change over its next `after` closed tasks. Keep it if the pain stayed away and no measure worsened, and revert it otherwise.

## Consequences

The installer drops the timer and the session hook drops proposal reminders. Named-day debriefs remain available. A proposal can reach a recorded decision without somebody starting a session or reading the agent's last message. The close trigger and the dig follow in the next delivery. An adopted change still needs an owner to build it. Progress hands a press only to the asker, so each question gets one small agent of its own, started from its own schedule in the main checkout, which waits idle for him and is archived by a later run once the question is settled. When after the seven days that agent is archived or unknown, or a later Progress run in its workspace has dropped the question, he could not answer: the proposal waits with him, undated, and is not asked again by itself. After 20 digs, count how many changes those digs led to adopting. If none were adopted, stop digging and keep settling proposals.
