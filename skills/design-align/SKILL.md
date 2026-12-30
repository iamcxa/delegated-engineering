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
- Ladder step 2: the drawing, as below. The build is not started here: his yes settles the design; the build follows the task list and development workflow.

Step 2 is drawn on the Paseo Design canvas where present, and his comments come from it; before step 2, read the [design-canvas extension](../../extensions/design-canvas/EXTENSION.md) and do what it says; the canvas may hold several versions. Where absent, the drawing is one self-contained HTML file he opens. The final design goes on the canvas where present.

Rounds he has not approved stay out of git. Commit only the version he said yes to, with at most one picture per state that has to be seen.

## 5. Brief, skill, drawing, look

**Choose the skill** (before anything is drawn, criticised or worded).
Read the project's `docs/reference/design-skills.md` first if present, then [skills.md](skills.md). For a named skill without a row, read its first page and scripts and add the row to the project, creating the file with the same columns on the first addition.

1. Take the design skill he names, else the first drawing skill in the current stage's `skills:` that applies (check any `if:`). His naming is his yes to its use, not to what point 3 lists.
2. Else name the kind of work (new page, change of a screen, critique, motion, words) and the place (own page, or a panel inside another program). Take the first row that has both, takes what you have, and that this session itself lists. Place not said: only rows with both.
3. The row says it downloads, commits, sends or adds a hook: ask him before its first use. One he named waits for his answer; else take the next row that fits.
4. No row fits: a new page or a change is drawn from the brief alone; anything else is done without a skill.
5. One skill for one page, unless he names more. The brief wins over the skill, his words over both.
6. Use `brief alone` for the skill name when none fits. Say one line, in his language: `Using <skill> for <kind>: <why>. Name another to swap it.`

**Brief.** At most 250 words, on the card, after he said yes to what the screen holds:
- the first picture of a screen: one person finishing one real task in three to five clickable steps, with what the screen already does and what was asked before in it. His yes to this settles the direction alone (ADR 0025).
- the outcome or bet it serves; who looks, when, for how long;
- `Situation:` when he looks, and what happened the last time;
- what must be seen, in the order of need; what must be possible;
- for each action: what one press does, whether it can be taken back, and whether an answer in his own words is possible;
- for each thing that waits: who asks, what stands still until it is answered, and the word for it. "Waiting for you" and "stuck" are never the same word;
- the states and widths to draw, the host's real frame, the product's own parts, his rulings in force;
- the facts, in one data file.
- `Not settled:` our own proposals, marked as not his.

**Draw.** The caller starts any reading sessions the skill calls for. The drawer starts none. Give the drawer the chosen skill (if any), the brief, the data file and the frame, and say:
> This brief is the person's yes. Nobody answers questions and nobody else can be started. Do not interview, offer directions, write a product or design document, download, or turn on hooks. Where you wanted one of these, write it in `choices.md`. Where you and the brief disagree, the brief wins. Give back `index.html`, pressable, in every state and width named, and `choices.md`, at most ten lines.

**Look.** Take pictures of every state and width. One reader who did not draw gets the pictures and four questions from the brief (what needs you, what do you press, what moves, what is wrong), then names at most five faults. A wrong fact or a "blocks" goes back before he sees it. Sort each fault: a rule missing in the brief goes into the brief; the rest goes to the drawer. Two rounds at most, then he looks.

**His yes.** For a screen, show the first picture and wait for his yes to the direction before the rest. He may name another skill and have it drawn again from the same brief. Write one line: `Drawn with <skill>; rounds <n>; he sent back: <words>`. Only after his yes to the design, write `Design: <path>`.

## 6. He can open it

The file is inside the worktree or on the canvas, and you opened that exact path or link before telling him where. A screenshot shown in a host's inline UI is first copied to a path that host loads (on Paseo, a folder under `/tmp` or the thread storage), and you opened it there. A design settled in words or a table is a file there too.

What comes out: his yes in his words, and two lines on the card: `Design: <path>`, written only after his yes and never as a placeholder, and `Look: <type family and weights>; <colour token names>; <breakpoints>` naming what the design uses (tokens by name, never a literal hex). For a development task the card is its scope; verify reads the `Design:` line.
