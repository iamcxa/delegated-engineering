---
name: design-draw
description: Draw a clickable story and mock-up from the settled brief when design-align chooses DE's own drawing skill.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Design draw

Invocation: `delegated-engineering:design-draw`

Follow the brief and the [drawing instructions](../design-align/SKILL.md#5-brief-skill-drawing-look). Return each drawing to the caller for Look and his yes.

The frame or shared component sets the spacing. Use one theme value per kind of gap (edge to content, between groups, between items, label to value). Measure each on the running screen before drawing. For the mock-up apply the [review brief's first-glance rules](../design-director/review-brief.md) for hierarchy, section gaps and proximity. If the frame's spacing falls short of the ratio, separate sections with a divider or filled container.

## The story

For the first picture only, work in `<card>/design/` beside the calling card (`<card>` is `design-align/<slug>` for a direct request). One worker runs the commands below in order. Use `${CLAUDE_PLUGIN_ROOT}/bin/de` for `de`.

1. Follow `de design story`. Run `de design story story.md` until `ok` before writing a picture.
2. Follow `de design draw` for `index.html`. Show his reason being met on one clickable artboard in the product's real look at his window width.
3. Run `de design look index.html <his window width>`. Follow the printed instructions. Hand the caller icon cut-outs, plain pictures and `Must know` questions without answers, then stop. The caller starts both readers.

## The rest of the mock-up

Only when the caller requests the rest, draw options, states, widths, light and dark. Apply the same icon rule and reader handoff as above.

Before drawing the mock-up, record `First look: <first>; <second>; quiet: <what>` on the calling card. Keep groups in that visual order at every width. Draw at his actual and narrow widths, inside a capture of any host's real frame. For several reasonable looks, give two or three artboards in one design and recommend one with a reason. Share one tokens and fonts stylesheet. Vary tokens only when they are the decision.

When content varies by viewer, include toggles for every identity and each menu's open and closed states. Show phone and desktop, light and dark, wherever supported.
