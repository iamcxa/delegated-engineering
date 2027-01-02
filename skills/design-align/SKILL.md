---
name: design-align
description: Align a design with the Captain before it reaches him, from the cheapest step to the dearest, and end with one line naming the design he said yes to. Use when a plan, a development task or his direct request involves something he sees.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Design align

Invocation: `delegated-engineering:design-align`

At plan `Cut` or development `scope`, use the calling card. For a direct request create `design-align/<slug>.md` in the worktree. Parts 1–3 need replies only where stated. Advance only on an explicit yes. Step back on a wrong turn.

## The six answers

Under `Design alignment:` record each answer as you reach its part, even if stopping there. Complete all six before showing him a picture. `Design:` is separate.

1. Does the work change something he sees, and is there a design he said yes to?
2. In one sentence, what can its user do after this that they cannot do now? And the real case that shows it: who, what they did, what happened, and what they do today without it.
3. What already exists that does part of this, what is different, and what is left out this time?
4. What is the one decision he makes, the cheapest thing that lets him make it, and the part most likely to be wrong? And the start: a first-time screen's settled list, or an existing screen's capture path with what stays, changes, goes or waits.
5. Who read the picture before him, and what did they find?
6. Which exact path or link did you open, and what is the one plain sentence, naming the decision of answer 4, that opens the message to him?

A part with nothing to read or open says so.

## 1. When to enter

Text a script or command prints for him to read is something he sees; a change he cannot see or read (a refactor, an internal rename) is not. Go on only if the work changes what he sees and no design he said yes to exists; otherwise leave, with one line why. The exception: when he questions the look or motion of something already built, enter at ladder step 2 before any rebuild; a design-director ruling or a token mapping does not stand in for his yes to a clickable mock-up. Default to one component, rendered the same for every role; a difference between roles needs a named privacy reason, which he confirms. A proof of concept, as he calls it, leaves too. A way out owes none of answers 2 to 6. The component IA of step 1 is kept up at every use, also when alignment is skipped or entered at step 2.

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
- Ladder step 2: the drawing.

Before drawing, follow the [design-canvas extension](../../extensions/design-canvas/EXTENSION.md). Where present, use the Paseo Design canvas for versions, comments and the final design. Otherwise give him one self-contained HTML file per drawing.

Commit only the version he approved, with at most one picture per required state.

## 5. Brief, skill, drawing, look

**Choose before drawing, critique or wording.** Read the project's `docs/reference/design-skills.md` first if present, then [skills.md](skills.md). Skip rows whose Host excludes this host. If this session does not list a named skill, tell him and wait. For a named skill missing from both tables, read its first page and scripts and add the row to the project, creating the table with the same columns if needed. Drawing skills list `new page` or `change of a screen` under Kinds.

1. Take the skill he names. If it has no row for this host, tell him and wait.
2. If he names none, the first officer reads the current stage's `skills:` on the project's workflow page. A worker reads them in the assignment. For drawings take the first drawing skill whose `if:` holds or is absent.
3. If neither names one, take the first matching row in table order whose skill this session lists. Match inputs, kind (new page, change of a screen, critique, motion, words) and place (own page or embedded panel, require both if unknown). Without a match draw from the brief alone or do other work without a skill.
4. If Runs lists downloads, commits, sends or hooks without his recorded permission, naming the skill alone grants none. If he named it, ask and wait. Record his yes and its limits under Runs in the project row, copying a package row into the project if needed. If he did not name it, skip it immediately without asking, take the next fit and mention the skip in the line below.
5. One skill per page unless he names more. His words outrank the brief, which outranks the skill. Say in his language: `Using <skill or brief alone> for <kind>: <why>. Name another to swap it.`

**Brief.** At most 250 words, on the card, after he said yes to what the screen holds:
- first picture of a screen (ADR 0025): one person finishing one real task in three to five clickable steps, including existing functions and earlier requests;
- outcome or bet, audience, timing and duration;
- `Situation:` when he looks and what happened last time;
- essentials in order of need, possible actions, what each press does, whether it can be undone and whether he can answer in his own words;
- for each wait, who asks, what stops and the label. Distinguish waiting for him from being stuck;
- states, viewers, open menus, themes and widths by round, real host frame, product parts, rulings in force and exact permissions from the project row;
- facts in one data file;
- `Not settled:` our proposals, marked as ours.

**Draw.** Give the drawer the skill if any, brief, data and frame. Start any reading sessions yourself. Send only the applicable opening and shared instructions.

> This round: the first picture, in three versions. He agreed to what the screen holds. He has yet to approve any drawing. Draw only one person finishing one real task in three to five clickable steps. The three hold the same task, facts and words and differ in arrangement: what comes first, what stands beside what, where the state shows. Another colour, size or spacing is not a version. Say in one line each what it puts first and what that costs. Leave all other states and widths for later.

After Look, show him the three together, at one size, as A, B and C, and recommend one with a reason. He may pick one or mix parts. His pick settles direction only. Wait for it before sending:

> This round: the rest, he picked <version, with any parts he mixed in>. Draw only that one, in every state, theme and width named in the brief.

When he questions the look or motion of a built screen, send this round, then the rest as above:

> This round: a built screen whose look or motion he questions, in three versions. What it holds and does stays. Draw the state he questions. The three differ in arrangement or, for motion, in what moves; another colour, size or spacing alone is a version only when that is what he questions. Say in one line each what it puts first and what that costs.

When his remark already names the exact change, draw that one alone, in every state, theme and width named in the brief, for one yes.

Shared instructions:

> Return a pressable `index.html` for each version due this round and one `choices.md` (ten lines maximum). The brief wins. Record unresolved choices in `choices.md`. Show an action as an icon with its word beside it. An icon stands alone only for close, find and zoom, or in a list or row where its word stands once in view, with its name on hover and focus. Start nobody and interview nobody. Offer no versions beyond this round's. Write no product or design document except files the chosen skill's commands require. Download, commit, send or add hooks only as expressly approved in the brief.

**Look each round.** Capture each state, theme and width due this round. Give the pictures and relevant brief requirements to one reader who did not draw, one for each version, none seeing two. Ask four questions (what needs you, what do you press, what moves, what is wrong). Any reader he named looks too. Hold if a required reader is unavailable.

Drive a browser of your own with `de browser <arguments>`, from a script too. Run a script that launches its own browser inside `de browser run -- <command>`, which stops what the script leaves behind when it ends. `de design look` needs neither. Put this paragraph in the brief of anyone you start who may open a page.

Ask the reader to flag a repeated fact, one state drawn two ways, an irreversible one-press action, a state or theme due this round but missing from the pictures, phone touch targets too small and a broken ruling in force.

Get at most five faults. Return wrong facts and blockers before he sees it. Add missing rules to the brief. Send other faults to the drawer. At most two review rounds, then he looks. A fault still open becomes a criterion on the card, for build to meet and verify to check.

**His yes.** He may swap skills and reuse the brief. Record `Drawn with <skill>; rounds <n>; he sent back: <words>`.

## 6. He can open it

The file is inside the worktree or on the canvas, and you opened that exact path or link before telling him where. A screenshot shown in a host's inline UI is first copied to a path that host loads (on Paseo, a folder under `/tmp` or the thread storage), and you opened it there. A design settled in words or a table is a file there too.

What comes out: his yes in his words, and two lines on the card: `Design: <path>`, written only after his yes and never as a placeholder, and `Look: <type family and weights>; <colour token names>; <breakpoints>` naming what the design uses (tokens by name, never a literal hex). For a development task the card is its scope; verify reads the `Design:` line.
