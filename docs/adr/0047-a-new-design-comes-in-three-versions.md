# 0047. A new design comes in three versions

Date: 2027-01-02

## Status

Accepted

## Context

A single drawing gave the Captain nothing to judge it against. The rule allowed two or three looks when the drawer found several reasonable, and told the drawer of the first picture to offer no directions, so he met one at a time and sent it back.

## Decision

**Words:** Captain, 2027-01-02, asked for three versions each time a new design is made (private decision record).

**Options considered:**
- Three versions of the first picture that differ in arrangement, then only the picked one in every state (chosen)
- One version, with others when the drawer sees a reason (the rule until now)
- Three versions in every state, theme and width

**Recommended:** Three versions of the first picture, then only the picked one in every state.

**Protects:** none

The three hold the same task, facts and words, and differ in what comes first and where; for a built screen, in what he questions, which can be colour or motion. Each has a reader of its own who sees no other version. He picks one or mixes parts, and only that one is drawn in full. A remark on a built screen that already names the exact change is drawn alone.

This narrows [ADR 0025](0025-the-first-picture-is-one-person-finishing-one-task.md), whose first picture now comes three times, and [ADR 0039](0039-the-drawing-skill-is-replaceable.md), whose one independent reader becomes one for each version. Its brief and approval stay.

## Consequences

The first picture takes more drawing and three readers in place of two; a built screen he questions takes two rounds in place of one. Only the first use was watched: one card of a side panel, drawn outside these commands, where he picked one of three. What would reopen this: he picks the recommended one without looking at the others, or the wait for three outweighs the rounds saved.
