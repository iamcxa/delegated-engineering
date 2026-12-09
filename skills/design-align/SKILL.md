---
name: design-align
description: Align a design with the Captain before it reaches him, from the cheapest step to the dearest, and end with one line naming the design he said yes to. Use when a plan, a development task or his direct request involves something he sees.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Design align

Invocation: `delegated-engineering:design-align`

The officer about to put a design in front of him follows this skill, whether the call comes from the plan skill's `Cut` step, from a development task at `scope`, or from his direct request. It decides whether design is needed, aligns from the cheapest step to the dearest, answers six questions in writing before a picture reaches him, and ends with one line naming the design he said yes to.

The calling card is the plan card or the development card; for a direct request it is `design-align/<slug>.md` inside the worktree, which you create. Each step starts only on his yes to the one before, never on a reply that merely raises no objection. Step back when a step shows a wrong turn.

## The six answers

The calling card holds six answers under `Design alignment:`, one for each of parts 1 to 6; a `Design:` line is not one of them. Write each when you reach its part, also when you stop there to wait for him or to leave; all that exist are on the card before a picture is shown to him.

1. Does the work change something he sees, and is there a design he said yes to?
2. Does an existing tool already do this, and has he been asked in words what he wants?
3. What is the start: the list, or the capture and what it keeps or removes?
4. What is the one decision he makes, and the cheapest thing that lets him make it?
5. Who read the picture before him, and what did they find?
6. Which exact path or link did you open?

A part that has nothing to read or open says so in its answer.

## 1. When to enter

Ask two things: does the work change something he sees, and is there a design he said yes to for it? Text a script or command prints for him to read is something he sees; a change he cannot see or read (a refactor, an internal rename) is not. Changed and no such design: go on. Otherwise leave and say why in one line. Something he calls a proof of concept leaves, and skips every step below.

## 2. Before any picture

Ask two things: does a tool that exists already do this, and has he been asked in words what he wants from it? Read what exists first. If a tool covers it, say so and let him decide whether to use it. If he has not been asked, ask him in words, with no picture, before going on.

## 3. The start

- A screen designed for the first time starts with its information architecture (IA): settle the things on the screen in conversation, with no picture, no file and no worker. Tell him each thing the screen holds and where it is made, edited, moved and shown, and ask whether that is all of it. It is settled only when he says that is all of it and adds nothing; a reply that adds a thing, refuses, or does not say so is not that answer.
- A change to an existing screen is drawn on a capture of the screen as it runs, with everything it does today kept or named as removed. When no screen can be captured, say so, and start from the list of what is on the screen as for a first design.

## 4. The size

Name the one decision he makes from this, and use the cheapest thing that lets him make it, in this order: words, a table, a wireframe, a mock-up. Anything else that has to be seen to be judged and is not a screen gets a clickable mock-up before any build.

- Ladder step 1: the things on the screen (part 3).
- Ladder step 2: a low-fidelity wireframe.
- Ladder step 3: a clickable mock-up.
- Ladder step 4: the build. It is not started here: his yes to the last step the decision needed settles the design, and the build goes through the task list and the development workflow like any other work.

Steps 2 and 3 are drawn on the Paseo Design canvas where it is present, and his comments are taken from it. It may hold several versions; before step 2, read the [design-canvas extension](../../extensions/design-canvas/EXTENSION.md) and do what it says. Where it is absent, each is one self-contained HTML file he opens. The final design goes on the canvas where it is present.

## 5. Read before him

After each wireframe or mock-up is drawn and before showing it to him, dispatch `delegated-engineering:design-director` for pass 1a with the UI proposal, paths to the proposed pictures and context, and the product ADR folder (default `docs/adr`, or `none`). If dispatch is unavailable, hold. Save its unedited report beside the calling card as `design/ideation-<N>.yaml`; record `Design review:` and one `Design finding <n>:` disposition per finding on the card. Fix a MAJOR finding and review the redraw again, at most twice. Address limitations by drawing the missing state or size, or by recording it in the design and a criterion; name the running screen when only it can settle the question. A disposition is `fixed:`, a criterion, `declined:` (MINOR only), or `Needs decision:`.

For any proposed MINOR decline, dispatch pass 1b with the last report, proposed reasons verbatim, cited pictures, declarations for any host component, and ADR folder. A host component reason must name its declaring file. Save the unedited report as `design/declines-<N>.yaml` beside the calling card and record `Decline check:` on it. An `upheld` ruling keeps the decline; an `overruled` ruling becomes fixed, a criterion, or a decision; `decision` becomes `Needs decision:`. For an unsettled host-look decision, name the ADR title, reusing an existing draft title for the same question. The director advises; it does not operate the preview or hold a gate.

Then show the picture to any further reader the Captain has named to the officer, who looks at the picture itself and not the code. This skill names no such reader.

## 6. He can open it

The file is inside the worktree or on the canvas, and you opened that exact path or link yourself before telling him where it is. A design settled in words or a table is written to a file there too, so that it has a path.

## 7. What comes out

His yes in his words, and one line on the calling card: `Design: <path>`. Write it only after his yes, never as a placeholder; until then the card has no `Design:` line. For a development task the card is its scope, and `Design:` there is the line the verify stage reads.
