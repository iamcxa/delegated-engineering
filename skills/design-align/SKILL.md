---
name: design-align
description: Align a design with the Captain before it reaches him, from the cheapest step to the dearest, and end with one line naming the design he said yes to. Use when a plan, a development task or his direct request involves something he sees.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Design align

Invocation: `delegated-engineering:design-align`

The officer about to put a design in front of him follows this skill, called from the plan skill's `Cut` step, from a development task at `scope`, or by his direct request. It decides whether design is needed, aligns from the cheapest step to the dearest, answers six questions in writing before a picture reaches him, and ends with his yes.

The calling card is the plan card or the development card; for a direct request it is `design-align/<slug>.md` inside the worktree, which you create. Each step starts only on his yes to the one before, never on a reply that merely raises no objection. Step back when a step shows a wrong turn.

## The six answers

The calling card holds six answers under `Design alignment:`, one for each of parts 1 to 6; `Design:` is not one. Write each when you reach its part, also when you stop there; all that exist are on the card before a picture is shown to him.

1. Does the work change something he sees, and is there a design he said yes to?
2. In one sentence, what can its user do after this that they cannot do now? And the real case that shows it: who, what they did, what happened, and what they do today without it.
3. What already exists that does part of this, what is different about this, and what is left out this time?
4. What is the one decision he makes, the cheapest thing that lets him make it, and the part most likely to be wrong?
5. Who read the picture before him, and what did they find?
6. Which exact path or link did you open, and what is the one plain sentence that opens the message to him?

A part with nothing to read or open says so.

## 1. When to enter

Text a script or command prints for him to read is something he sees; a change he cannot see or read (a refactor, an internal rename) is not. If the work changes what he sees and no design he said yes to exists for it, go on. Otherwise leave, with one line why. Something he calls a proof of concept leaves, and skips every step below. A way out owes none of answers 2 to 6.

## 2. What the user can do, and a real case

Take the case from the request, the card or his words. When none, ask him for one in words, draw nothing, and never make one up.

## 3. What exists

Read what exists first. Name what already does part of this, what is different, and what is left out. If a tool covers all of it, say so and let him decide whether to use it.

## 4. The decision, the start and the size

Name the one decision he makes from this, the cheapest thing that lets him make it, and the part most likely to be wrong; settle or draw that part first. Cheapest first: words, a table, a wireframe, a mock-up. Anything not a screen that has to be seen to be judged gets a clickable mock-up before any build.

- Ladder step 1: the start.
  - A screen designed for the first time starts with its information architecture (IA): settle the things on it in conversation, with no picture, file or worker. Tell him each thing it holds and where it is made, edited, moved and shown, and ask whether that is all. It is settled only when he says that is all and adds nothing; a reply that adds a thing, refuses, or does not say so is not that answer.
  - A change to an existing screen is drawn on a capture of the screen as it runs, with everything it does today kept or named as removed. When no screen can be captured, say so and start from the list.
- Ladder step 2: a low-fidelity wireframe.
- Ladder step 3: a clickable mock-up.
- Ladder step 4: the build. Not started here: his yes to the last step the decision needed settles the design; the build goes through the task list and the development workflow.

Steps 2 and 3 are drawn on the Paseo Design canvas where present, and his comments come from it. Before step 2, read the [design-canvas extension](../../extensions/design-canvas/EXTENSION.md) and do what it says; the canvas may hold several versions. Where absent, each is one self-contained HTML file. The final design goes on the canvas where present.

## 5. Read before him

After each wireframe or mock-up is drawn, before showing it to him, dispatch `delegated-engineering:design-director` for pass 1a with the UI proposal, paths to the pictures and context, and the product ADR folder (default `docs/adr`, or `none`). If dispatch is unavailable, hold. Save its unedited report beside the calling card as `design/ideation-<N>.yaml`; record `Design review:` and one `Design finding <n>:` disposition per finding on the card. Fix a MAJOR finding and review the redraw, at most twice. Address limitations by drawing the missing state or size, or recording them in the design and a criterion; name the running screen when only it settles the question. A disposition is `fixed:`, a criterion, `declined:` (MINOR only), or `Needs decision:`.

For any proposed MINOR decline, dispatch pass 1b with the last report, the reasons verbatim, cited pictures, host component declarations, and ADR folder. A host component reason names its declaring file. Save the unedited report as `design/declines-<N>.yaml` beside the calling card and record `Decline check:` on it. `upheld` keeps the decline; `overruled` becomes fixed, a criterion, or a decision; `decision` becomes `Needs decision:`. For an unsettled host-look decision, name the ADR title, reusing an existing draft title for the same question. The director advises; it does not operate the preview or hold a gate.

Then show it to any further reader the Captain has named, who looks at the picture, not the code. This skill names none.

## 6. He can open it

The file is inside the worktree or on the canvas, and you opened that exact path or link yourself before telling him where it is. A design settled in words or a table is written to a file there too. Open the message to him with one plain sentence on what he is asked to decide.

## 7. What comes out

His yes in his words, and one line on the calling card: `Design: <path>`. Write it only after his yes, never as a placeholder; until then the card has none. For a development task the card is its scope, and `Design:` there is the line the verify stage reads.
