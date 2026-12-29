---
name: design-align
description: Align a design with the Captain before it reaches him, from the cheapest step to the dearest, and end with one line naming the design he said yes to. Use when a plan, a development task or his direct request involves something he sees.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Design align

Invocation: `delegated-engineering:design-align`

Follow this skill before putting a design in front of him, called from the plan skill's `Cut` step, a development task at `scope`, or his direct request. Write six answers on the card before a picture reaches him and end with one line naming the design he said yes to.

The calling card is the plan or development card; for a direct request, `design-align/<slug>.md` inside the worktree, which you create. Parts 1 to 3 need no reply from him except where they ask; each ladder step starts only on his yes to the one before, never on a reply that merely raises no objection. Step back on a wrong turn.

## The six answers

The calling card holds six answers under `Design alignment:`, one for each of parts 1 to 6; `Design:` is not one. Write each on reaching its part, also when you stop there; all written are on the card before any picture.

1. Does the work change something he sees, and is there a design he said yes to?
2. In one sentence, what can its user do after this that they cannot do now? And the real case that shows it: who, what they did, what happened, and what they do today without it.
3. What already exists that does part of this, what is different, and what is left out this time?
4. What is the one decision he makes, the cheapest thing that lets him make it, and the part most likely to be wrong? And the start: a first-time screen's settled list, or an existing screen's capture path with what stays, changes, goes or waits.
5. Who read the picture before him, and what did they find?
6. Which exact path or link did you open, and what is the one plain sentence, naming the decision of answer 4, that opens the message to him?

A part with nothing to read or open says so.

## 1. When to enter

Text a script or command prints for him to read is something he sees; a change he cannot see or read (a refactor, an internal rename) is not. Go on only if the work changes what he sees and no design he said yes to exists; otherwise leave, with one line why. The exception: when he questions the look or motion of something already built, enter at ladder step 3 before any rebuild; a design-director ruling or a token mapping does not stand in for his yes to a clickable mock-up. Default to one component, rendered the same for every role; a difference between roles needs a named privacy reason, which he confirms. A proof of concept, as he calls it, leaves too. A way out owes none of answers 2 to 6. The component IA of step 1 is kept up at every use, also when alignment is skipped or entered at step 3.

## 2. A real case

The case comes from his words or a record of it happening (an issue, a log, a message), and the answer names where. A case you wrote, or built from the request's own nouns, does not count. When none, ask him for one in words, draw nothing, never make one up.

## 3. What exists

Read what exists first. If a tool covers it, say so; he decides whether to use it.

## 4. Decision and ladder

Name the decision, its cheapest means, and the part likeliest wrong; settle or draw that part first within the current ladder step. Cheapest first (words, table, clickable story, mock-up); anything not a screen that must be seen gets a clickable mock-up before any build.

Put the questions from parts 2 and 3 and step 1 together in words. For a development task use the question limit at `scope`. Include the answer 2 sentence, the case and its source, and the first design decision. Draw nothing until step 1 is settled and he has said yes.

- Ladder step 1: the start (answer 4).
  - First run `${CLAUDE_PLUGIN_ROOT}/bin/de check ia <product root>` and start from the entries of `<product root>/docs/ia/README.md` for what the work changes. That index is the product's own markdown table and holds only headings, blank lines and tables (any other line, fences and comments included, makes the check exit 2). Each table's header names a column `Screens`, and each `Screens` cell holds only entries written as a backticked `design/<folder>`, separated by commas, for example `` | Order summary | `design/orders`, `design/shipping` | 960px | `` (a bare name or a sub-path exits 2). A pattern on two screens has one entry, naming each `design/<name>` that shows it, and every breakpoint the boards use is written as `<N>px`. Once step 1 is settled, add or update the entry; after drawing a board, run the check again and fix each finding in the index or the board until it prints `ok`. Where there is no index, the findings list what to put in the first one.
  - A component the work adds or changes (a button row, a card, a menu) has its own IA, in the page the project keeps for it, by default `docs/reference/components/<name>.md`. The page lists every place, role and state the component appears in, and the one set of rules that covers them all: what it holds and, for each item, the one condition that decides whether it shows (a role, state or setting, or a named combination of them; `always` when there is none); the order; how one and how several of a thing look; and what it says when it cannot act. Its front matter `claims:` lists the component's source files, so `de check docs` names the page when they change. The first work that shows the component writes the page; each later one reads it first and updates whatever its change makes incomplete or wrong. Once a `design/<folder>` shows the component, the index has one entry for it: `Screens` names each such folder, and a separate `Component IA` column links the page. Settle any new component rule in its IA before drawing or building that state.
  - For a screen, read the product’s information architecture (IA) page and approved designs first and walk the running screen where it exists. For a new screen, settle the things on it in conversation, no picture, file or worker. Tell him each thing it holds and where it is made, edited, moved and shown; ask whether that is all. Settled only when he says that is all and adds nothing; a reply that adds, refuses, or does not say so is not.
  - For an existing screen, list what it does today from its code and a capture of it running. Mark each item kept, changed, removed or deferred. Ask him about each removal or deferral with the other questions before building. If a capture is impossible, say so and settle the list as for a new screen.
  - Before pictures, write the settled IA on the screen's page. Say what people come to do and how often, what they see at once, what they can ask for and what lives elsewhere. Name the one source that decides each thing shown. On the IA page, link the screens into one clickable path. Say what stays, what moves, how people know where they are and how they get back. Give one rule for when a view is large or small.
  - The frame or shared component sets the spacing. Use one theme value per kind of gap (edge to content, between groups, between items, label to value). Measure each on the running screen before drawing. At step 3 apply the [review brief's first-glance rules](../design-director/review-brief.md) for hierarchy, section gaps and proximity. If the frame's spacing falls short of the ratio, separate sections with a divider or filled container.
- Ladder step 2: the story. One worker takes three commands in order, each saying the next, and starts nothing in between; the only sessions it starts are the readers the last one names. Before the first picture file is written, write `<card>/design/story.md` as `${CLAUDE_PLUGIN_ROOT}/bin/de design story` says, and run `${CLAUDE_PLUGIN_ROOT}/bin/de design story <file>` until it prints `ok`. Then draw `<card>/design/index.html` as `${CLAUDE_PLUGIN_ROOT}/bin/de design draw` says. Then run `${CLAUDE_PLUGIN_ROOT}/bin/de design look <card>/design/index.html <his window width>` and do what it says. `<card>` is the calling card's own folder beside the card; for a direct request it is `design-align/<slug>`. The first picture is that story as a clickable page in the product's real look: one person finishing one real task in three to five steps, which shows the reason he gave for the screen being met. It is one artboard, drawn at his actual window width. His yes to it is a yes to the direction, not to the whole mock-up.
- Ladder step 3: the rest of the mock-up: options, states, widths, light and dark. The icon rule that `${CLAUDE_PLUGIN_ROOT}/bin/de design draw` prints holds here too, and two readers in clean sessions, started as for `de design look`, say what each icon without a word does when pressed.
- At step 3, save `First look: <first>; <second>; quiet: <what>` on the calling card, naming groups, before the first mock-up file is written. Make the whole picture read in that order at each width and keep quiet groups from taking either place. Draw the mock-up at his actual window width and at the narrow width. For a screen inside a host, draw inside a capture of the host's real frame. When answer 4's decision has more than one reasonable look, draw two or three options in the mock-up step (step 3), each its own artboard in that one design, and name one as recommended with one line why. Every mock-up of a screen whose content differs by viewer has a toggle for each identity it serves (for example guest, signed-in reader, owner) and for each open and closed state of its menus, and shows the phone and desktop widths, light and dark, where the product has them. Options share one tokens and fonts stylesheet and differ in tokens only when the tokens are the decision.
- Ladder step 4: the build. Not started here: his yes to the last step needed settles the design; the build follows the task list and development workflow.

Steps 2 and 3 are drawn on the Paseo Design canvas where present, and his comments come from it; before step 2, read the [design-canvas extension](../../extensions/design-canvas/EXTENSION.md) and do what it says; the canvas may hold several versions. Where absent, the story page is one self-contained HTML file he opens, and the mock-up is one such file with each option as its own section. The final design goes on the canvas where present.

Rounds he has not approved stay out of git. Commit only the version he said yes to, with at most one picture per state that has to be seen.

## 5. Read before him

Include the card's `First look:` line and, where `<card>/design/story.md` exists, the lines of that file, verbatim inside `UI proposal:` for pass 1a. Name the ladder step there: story page or mock-up.

After the story page or a mock-up is drawn, before he sees it, dispatch `delegated-engineering:design-director` for pass 1a with the UI proposal, picture paths and context, and the product ADR folder (default `docs/adr`, or `none`). If dispatch is unavailable, hold. Save its unedited report beside the card as `design/ideation-<N>.yaml`; record `Design review:` and one `Design finding <n>:` disposition per finding on the card: `fixed:`, a criterion, `declined:` (MINOR only), or `Needs decision:`. Fix a MAJOR finding and review the redraw, at most twice. For a limitation, draw the missing state or size or record it in the design and a criterion; name the running screen if only it settles it. A MAJOR still open after the second redraw becomes a criterion on the card, copied into the scope of each task that builds the design, met by build and checked by verify; ask him nothing about it separately and dispatch no third review.

For any proposed MINOR decline, dispatch pass 1b with the last report, the reasons verbatim, cited pictures, host component declarations, and ADR folder; a host component reason names its declaring file. Save that report unedited as `design/declines-<N>.yaml` beside the card; record `Decline check:` there. `upheld` keeps the decline; `overruled` becomes fixed, a criterion, or a decision; `decision` becomes `Needs decision:`. For an unsettled host-look decision, name the ADR title, reusing a draft title for the same question. The director advises, neither operating the preview nor holding a gate.

Then show it to any further reader the Captain has named, who looks at the picture, not the code; this skill names none beyond the readers of `de design look`.

## 6. He can open it

The file is inside the worktree or on the canvas, and you opened that exact path or link before telling him where. A screenshot shown in a host's inline UI is first copied to a path that host loads (on Paseo, a folder under `/tmp` or the thread storage), and you opened it there. A design settled in words or a table is a file there too.

What comes out: his yes in his words, and two lines on the card: `Design: <path>`, written only after his yes and never as a placeholder, and `Look: <type family and weights>; <colour token names>; <breakpoints>` naming what the design uses (tokens by name, never a literal hex). For a development task the card is its scope; verify reads the `Design:` line.
