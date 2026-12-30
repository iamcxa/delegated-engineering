---
name: design-draw
description: Draw a clickable story and mock-up from the settled brief when design-align chooses DE's own drawing skill.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Design draw

Invocation: `delegated-engineering:design-draw`

Follow the brief and the [drawing instructions](../design-align/SKILL.md#5-brief-skill-drawing-look). Return each drawing to the caller for Look and his yes.

The frame or shared component sets the spacing. Use one theme value per kind of gap (edge to content, between groups, between items, label to value). Measure each on the running screen before drawing. Apply the [review brief](../design-director/review-brief.md) for section gaps and proximity. Below the gap ratio, separate sections with a divider or filled container.

## The story

For the first picture only, work in `<card>/design/` beside the calling card (`<card>` is `design-align/<slug>` for a direct request). One worker runs the commands below in order. Use `${CLAUDE_PLUGIN_ROOT}/bin/de` for `de`.

1. Follow `de design story`. Run `de design story story.md` until `ok` before writing a picture.
2. Follow `de design draw` for `index.html`. Show his reason being met on one clickable artboard in the product's real look at his window width.
3. Run `de design look index.html <his window width>`. Follow the printed instructions. Hand the caller icon cut-outs, plain pictures and `Must know` questions without answers, then stop. The caller starts both readers.

## The rest or a built screen's look or motion

Draw the requested mock-up directly. Keep the icon rule that `de design draw` prints. Do not run `de design look` in this round. The caller captures the pictures. The drawer hands over icon cut-outs only.

Before drawing the mock-up, record `First look: <first>; <second>; quiet: <what>` on the calling card. Keep this order at every width. Quiet groups never take first or second place. Draw at his actual and narrow widths, inside a capture of any host's real frame. For several reasonable looks, give two or three artboards in one design and recommend one with a reason. Share one tokens and fonts stylesheet. Vary tokens only when they are the decision.

When content varies by viewer, include toggles for every identity and each menu's open and closed states. Show phone and desktop, light and dark, wherever supported.
