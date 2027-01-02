After a compaction, run `de flow route dev scope` again.

# Scope

## Read precedents and group requests

Architecture decision records (ADRs) are core to this workflow. An ADR is owed when a ruling goes against one in force or sets a direction later work must respect that no ADR covers.

Before scope, use `delegated-engineering:read-adr`. Apply a relevant ruling already settled as `Precedent: ADR <n> — 「<Words line>」` without asking it again. A ruling for this task only stays on its card. Always ask about authority, gate approval, an outward action, an irreversible change and money. A merge follows PROTOCOL 11.

A scope that owes an ADR carries `ADR: <short title>`, copied verbatim from its plan task when present; one that owes none carries no `ADR:` line.

Group new requests by context (remarks on a try stay in `build`).

A request in the same context as an open task that has not entered `build` joins that task, and its scope is asked again; once that task is in `build` or later, the request opens a new task with `Split: <task> | an order that must ship first`.

On the Captain's instruction, the first officer restates the request under PROTOCOL 4.

## Create or update the card

- When you create a card, write `owner: <short name>` and, if you already made a Progress ticket for it, `ticket: T<n>` in the YAML frontmatter of the body you pass to `spacedock new`, or set those fields with `spacedock status --workflow-dir <dir> --set <slug> owner=<name> ticket=T<n>` (omit `ticket` when there is none). Set the ticket's `--source` to the card path so the mirror can update it.

## For a screen

For a screen, do the reading in ladder step 1 of `delegated-engineering:design-align` first, even with an approved design. Settle IA there before pictures.

If a task adds or changes a component a person sees, read its component IA page first, even when design-align is skipped (ladder step 1 says what the page holds). Name the page and its planned changes in `## Scope`. Write a missing page in this task. Use `component IA: nothing to update` only when the whole page, including its `claims:`, is current and will remain so, and the task adds, changes or removes no place, role, state or rule.

Use `delegated-engineering:design-align` for a visible change without an approved design. A proof of concept skips alignment as that skill states. Carry `Design: <path>` and the `Look:` line verbatim from the plan, task alignment or approved board. For a reused board with no `Look:`, derive it from the board, map literal colours to the nearest product tokens and state that mapping in scope. If the board cannot yield it, or the Captain questions the built design’s look or motion, run ladder step 2 before rebuilding and add new lines only after his yes.

It carries one `Walk: user | the built screen matches <board> in type and colour at <widths>, light and dark`; a literal colour on a board is read as the nearest product token, and a build that copies a literal hex over a token is a finding.

A ui task's `estimate` counts the design rounds (IA and drawing) apart from the build and names the measured similar task it rests on.

## Questions about what to build

Answer what you can from records, code or a trial. Ask him at most six questions about what to build, all together, each with a recommendation. Picture choices do not count. A seventh question means split the task and start the second after the first.

## Write the scope

Add `Aligned first:` (which of the `Cut` steps, or none), `Proofs:` (which it owes), and `Models:` (the level for build, verify and review).

Write one `Inputs:` and one `Outputs:` line for the proof’s cases. Give `Crosses:` as exactly `none` or a comma-separated list of at least two places (modules, repositories, a document and its code, or a producer and its consumer). For each neighbouring pair, add `Contract: <place> -> <place>: <signature, file format, command flags or API shape>`. With more than one place, add `Order:` (the order of its slices). State each shortest-path line once and with text: `Shortest path:` (the shortest way to meet the need), `Does not touch:` (which rules, formats, files or behaviours stay alone), and `Why not shorter:` (what a shorter way would cost). The first plan task copies those three lines from the package; other tasks write them here.

Apply rule 1 of the review workflow page's "Rules of a round".

Give each criterion that an agent will read or the Captain will see its own `Walk: agent | <criterion>` or `Walk: user | <criterion>` line. For a task that changes a skill or workflow page and needs no walk, write `Walk: none (<reason>)` at scope for the Captain to see at the gate.

## When the change uses generated contracts

- **Generated contracts:** code a tool generates from a schema, an API description or a database (types, a client) is used as produced. When the change uses such code, the scope's proof carries the line "no code that uses it widens or restates it", proved by a named check (a lint rule, the type checker or a script) that reads every file using it and prints what it finds, not by listing cases one by one: no cast, no `any`, no union of the generated types of different operations, no parameter typed wider than the field it carries, no hand-written copy. `unknown` is allowed only as the input of a parser that returns the generated type. Any other use that must stay wider (a form kept for compatibility) is named in the scope and carries a comment in the code saying why.

## When scope guards against a failure

- **Failure guards:** a scope whose outcome is to keep a failure that was seen from happening again (by a test, a wait, a retry or a check) says from records, not from a forecast, how the failure showed, how it recovered and how often it happened. A failure that showed as a red CI run and passed on a re-run gets one line in the document a reader opens when that run fails, and no guard, unless the records show it is not rare or not bounded, as rule 1 of the review workflow page's "Rules of a round" defines both. A failure that would be silent, or cannot be undone, may be guarded though it never happened.

## Past failures

Before the scope gate on every task, including the first filed from a plan, run `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/past_failures.py" list docs/review <each file the task will touch, quoted>` from the project root. Read the relevant source cards, using `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/past_failures.py" show <ref>` for each relevant line. The list puts council rulings first, then learning entries and review findings on those files, newest first. Put the result in `## Past failures` beside `## Scope`.

It has two forms and no other line.

Both start with `Searched: <path> <path>`.

One goes on with `Past failures: none relevant`.

The other goes on with one to three quotes, each a line `- <ref> | <quote>` followed by an indented line `Guards: <what this task does so it does not repeat it>`; a `<ref>` is one the lookup returns for the `Searched:` paths, and a `<quote>` is 40 characters or more taken from one line of that record (`past_failures.py show <ref>`, or the card the line names).

It is a section of its own, so a `## Scope` copied from a signed plan package stays unchanged.

## Validate and commit the card

From the project root, run `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/scope_check.py" <card>` and fill what it names until it prints `ok`. It checks the fields under **Write the scope**, refuses `grep` or `rg` proofs in `Proved by:`, `Proofs:` or `Proof:`, and refuses a missing or invalid `## Past failures`. Commit the card before `spacedock gate prepare`, which refuses an uncommitted card.

Where a scope is contested or hard to undo, the first officer may have it read once before the gate by a fresh agent on the `complex` level in `MODELS.md` of another family.

## When the plan already signed this scope

For scope already signed in the plan, run `spacedock gate prepare` with the committed card as the artifact. Then run `spacedock gate record --decision approve --actor agent:first-officer --consume`, using the recorded plan `try` answer for `--conn-quote` and its source for `--conn-source`.

## When scope needs its own question

Before asking that question, from the project's root, run `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/deferred.py" docs/review <each file the task will touch, quoted>` and start the scope from what it prints, the faults earlier reviews left for a separate repair in those files.

For its own scope question, restate the task and include both answers required by PROTOCOL 4. Ask again if scope changes after his answer, except for changes settled by remarks on a try or a missing walk line added at verify.

Before a message to him holds a fenced command or a link, the first officer runs each such step as far as it goes (PROTOCOL 9), records it in `<task>/steps/<N>.md` and runs `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/steps_check.py" <record> --text-file <message>`; a nonzero exit holds the message.

Next: `de flow route dev build`.
