# 0039. The drawing skill is replaceable

Date: 2026-12-30

## Status

Accepted

## Context

A panel inside another program has a frame and parts of its own. A new public page can start from a blank page. Both had to follow the same drawing instructions, and a skill named on a workflow stage did not reach the worker in its assignment.

## Decision

**Words:** Captain, 2026-12-30, yes to the first officer's question on the question list (private decision record).

**Options considered:**
- Keep the brief, the look before he sees the drawing and his approval in DE, and let the drawing skill change (chosen)
- Keep one drawing method for every screen

**Recommended:** Keep the brief, look and approval in DE and make the drawing skill replaceable.

**Protects:** none

[Design alignment](../../skills/design-align/SKILL.md) settles what the screen holds and writes the brief. The Captain can name a skill or a workflow stage can choose one. Otherwise the project's rows come before the package's rows. With only the shipped row, a new standalone page uses DE's own drawing skill where available. A panel or a change of an existing screen uses the brief alone. One independent reader looks at the pictures against the brief before the Captain sees them. He can ask for another skill to draw from the same brief. Only his approval settles the design.

This narrows [ADR 0025](0025-the-first-picture-is-one-person-finishing-one-task.md) only in how the picture is made. With any skill or the brief alone, the first picture shows one person finishing one real task in three to five clickable steps, including what the screen already does and what was asked before. His yes to it settles the direction alone. The three commands `de design story`, `de design draw` and `de design look` belong to [design-draw](../../skills/design-draw/SKILL.md).

## Consequences

Projects can add choices without editing an installed plugin. The stage's skills and conditions travel with the result routes in the worker's assignment. The independent reader replaces design-director passes 1a and 1b. The built-screen and release-walk passes stay in place.
