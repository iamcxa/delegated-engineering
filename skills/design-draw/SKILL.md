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

One worker takes three commands in order, each saying the next, and starts nothing in between. Before the first picture file is written, write `<card>/design/story.md` as `${CLAUDE_PLUGIN_ROOT}/bin/de design story` says, and run `${CLAUDE_PLUGIN_ROOT}/bin/de design story <file>` until it prints `ok`. Then draw `<card>/design/index.html` as `${CLAUDE_PLUGIN_ROOT}/bin/de design draw` says. Then run `${CLAUDE_PLUGIN_ROOT}/bin/de design look <card>/design/index.html <his window width>` and do what it says. `<card>` is the calling card's own folder beside the card; for a direct request it is `design-align/<slug>`. The first picture is that story as a clickable page in the product's real look: one person finishing one real task in three to five steps, which shows the reason he gave for the screen being met. It is one artboard, drawn at his actual window width. His yes to it is a yes to the direction, not to the whole mock-up.

## The rest of the mock-up

Options, states, widths, light and dark. The icon rule that `${CLAUDE_PLUGIN_ROOT}/bin/de design draw` prints holds here too, and two readers in clean sessions, started as for `de design look`, are asked about icons as it says.

Save `First look: <first>; <second>; quiet: <what>` on the calling card, naming groups, before the first mock-up file is written. Make the whole picture read in that order at each width and keep quiet groups from taking either place. Draw the mock-up at his actual window width and at the narrow width. For a screen inside a host, draw inside a capture of the host's real frame. When answer 4's decision has more than one reasonable look, draw two or three options in the mock-up, each its own artboard in that one design, and name one as recommended with one line why. Every mock-up of a screen whose content differs by viewer has a toggle for each identity it serves (for example guest, signed-in reader, owner) and for each open and closed state of its menus, and shows the phone and desktop widths, light and dark, where the product has them. Options share one tokens and fonts stylesheet and differ in tokens only when the tokens are the decision.
