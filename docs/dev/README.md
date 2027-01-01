---
commissioned-by: spacedock@0.28.0
entity-type: task
id-style: slug
entity-label: task
entity-label-plural: tasks
trunk: main
adr-path: docs/adr
migrations-path: none
extensions: [progress, anchor]
state: .spacedock-state
generated-from: delegated-engineering@0.18.0
input-carries: ["title"]
input-from: ["plan/filed", "learn/closed", "learn/proposed", "review/repair", "person"]
output-results: ["PASSED"]
output-hands-back: "the change merged on the trunk, with its entry in LEARNING.md"
description: "One outcome he can accept: he approves the scope, tries the result, and it is merged."
load:
  - file: "${{ plugin }}/PROTOCOL.md"
  - skill: "delegated-engineering:dev"
on:
  workflow_call:
    from:
      - flow: plan
        step: filed
      - flow: learn
        step: closed
      - flow: learn
        step: proposed
      - flow: review
        step: repair
  workflow_dispatch: {}
inputs:
  title:
    description: "The task, in one line."
outputs:
  results: ["PASSED"]
  description: "the change merged on the trunk, with its entry in LEARNING.md"
stages:
  defaults:
    concurrency: 2
    worktree: false
  states:
    - name: scope
      description: "The first officer states the task and its proof, and he confirms it."
      skills:
        - "delegated-engineering:read-adr"
        - "delegated-engineering:decision-records"
        - skill: "delegated-engineering:design-align"
          if: "a ui task"
      initial: true
      gate: true
    - name: build
      description: "A worker builds the whole outcome in its own worktree; he tries it when there is something to try."
      skills:
        - "delegated-engineering:build"
        - skill: "delegated-engineering:number-guards"
          if: "the task adds a migration or an ADR"
        - skill: "delegated-engineering:read-adr"
          if: "the scope owes an ADR"
        - skill: "delegated-engineering:decision-records"
          if: "a binding ruling applies"
        - skill: "delegated-engineering:design-align"
          if: "he remarks on look or motion"
      worktree: true
      steps:
        - uses: roborev
          if: "extensions.roborev"
          at: before-report
    - name: verify
      description: "Fresh workers who did not build it check the exact commit against the scope."
      skills:
        - "delegated-engineering:verify"
        - skill: "delegated-engineering:design-director"
          if: "the scope has a Design line"
      worktree: true
      fresh: true
      feedback-to: build
      rounds: 2
      on-limit: rethink
    - name: review
      description: "Each pull request is reviewed; findings to fix return to build. Then it is merged."
      skills: ["delegated-engineering:review"]
      calls: "review"
      wait: true
      on-result: ["PASSED=next", "REJECTED=build"]
      results: ["PASSED", "REJECTED"]
      with:
        title: "the task's title"
        pr: "the task's pull request"
    - name: learn
      description: "What the task taught is written down from its records."
      skills:
        - skill: "delegated-engineering:anchor"
          if: "the project uses the anchor extension"
        - skill: "delegated-engineering:learn"
          if: "the project does not use the anchor extension"
      fresh: true
    - name: done
      description: "The card is closed and archived; what the task left behind is cleaned up."
      terminal: true
---

# Development workflow

Architecture decision records (ADRs) are core to this workflow. Not every task owes an ADR. One is owed when a ruling goes against an ADR in force, or sets a direction later work must respect that no ADR covers. A decision an ADR in force already settles is applied as `Precedent: ADR <n> — 「<Words line>」` and not asked again; a ruling that governs only this task stays on its card; authority, a gate approval, a merge, an outward action, an irreversible change and money are always asked. At every gate the first officer follows `delegated-engineering:decision-records`.

A repository adopts this file as `docs/dev/README.md`. One task is one outcome he can accept. He approves the scope and tries the result at `build` when there is something to try (PROTOCOL 8). A card whose `pr` was already set when the method's ADR 0021 (2026-12-23) merged follows the instructions it was dispatched with. A closed task without a readable learning entry is reported after the call. What binds: PROTOCOL.md at the plugin root.

## Schema

Frontmatter: `title`, `status`, `started`, `completed`, `pr`, `estimate` (minutes, set at `scope`), `builder` (the worker that built it, written at build dispatch) and `captain_tried` (`yes|no`, see `build`). Nothing on the card counts anything: the task's numbers are derived at `learn` from commits, gate records, the pull request and the review card (`scripts/learn.py evidence`).

## Stages

### `scope`

Before scope, read ADRs in force with `delegated-engineering:read-adr` and apply relevant rulings as `Precedent: ADR <n> — 「<Words line>」`. A scope that owes an ADR carries `ADR: <short title>`, copied verbatim from its plan task when present; one that owes none carries no `ADR:` line. A scope `ADR:` line means the ADR is owed: at build dispatch the first officer reserves its number with `delegated-engineering:number-guards`, and verify runs the lint with `--require` for it (see `delegated-engineering:decision-records`).

On the Captain's instruction, the first officer restates the request under PROTOCOL 4. The Captain confirms the task at the scope gate unless he already approved the first task’s whole, unchanged `## Scope` in the plan’s signing package.

For a screen, do the reading in ladder step 1 of `delegated-engineering:design-align` first, even with an approved design. Settle IA there before pictures. Answer what you can from records, code or a trial. Ask him at most six questions about what to build, all together, each with a recommendation. Picture choices do not count. A seventh question means split the task and start the second after the first.

Group new requests by context (remarks on a try stay in `build`). A request in the same context as an open task that has not entered `build` joins that task, and its scope is asked again; once that task is in `build` or later, the request opens a new task with `Split: <task> | an order that must ship first`.

- **Outputs:** `## Scope`: the outcome, how it is proved (a program run and what it does, or a walk), what is not included, and `estimate`; then three lines that set its effort: `Aligned first:` (which of the `Cut` steps, or none), `Proofs:` (which it owes), `Models:` (the level for build, verify and review). It also states `ADR: <short title>` when an ADR is owed, and its contract, one line each: `Inputs:` (what the proof's cases start from), `Outputs:` (what each must produce), `Crosses:` (exactly `none`, or the places the change touches as a comma-separated list of at least two: two modules, two repositories, a document and the code it describes, a producer and its consumer; each field once), one `Contract: <place> -> <place>: <signature, file format, command flags or API shape>` for each neighbouring pair in `Crosses:`, and, across more than one place, `Order:` (the order of its slices); and three lines that name its shortest path, each stated once with text after the colon: `Shortest path:` (the shortest way to meet the need), `Does not touch:` (the existing rules, formats, files or behaviours it leaves alone), `Why not shorter:` (what a still shorter way would cost), which the first task filed from a plan copies from the package and other tasks write at `scope`. `python3 ${CLAUDE_PLUGIN_ROOT}/scripts/scope_check.py <card>` must print `ok` before `gate prepare`; it refuses a `Proved by:`, `Proofs:` or `Proof:` line that names a search command (`grep`, `rg`). Apply rule 1 of the review workflow page's "Rules of a round". A ui task whose scope has a `Design:` line (from a plan, its own alignment, or an approved board reused without aligning again) carries it and its `Look:` line, verbatim beside it; a reused board with no `Look:` line gets one written from the board, as the dev skill says, and a questioned built design gets new lines only after step 2 of design-align gives a new yes. It carries one `Walk: user | the built screen matches <board> in type and colour at <widths>, light and dark`; a literal colour on a board is read as the nearest product token, and a build that copies a literal hex over a token is a finding. A ui task's `estimate` counts the design rounds (IA and drawing) apart from the build and names the measured similar task it rests on. A criterion that an agent will read, or that he will see, gets its own line: `Walk: agent | <the criterion>` or `Walk: user | <the criterion>`; a task that changes a skill or workflow page and needs no walk says `Walk: none (<reason>)`.
- **Gate content:** the `## Scope` section. When the first task filed from a plan has the same whole `## Scope` as the signed package, commit the card and run `spacedock gate prepare` with that card as the artifact, without asking him again. Then run `spacedock gate record` with `--decision approve --actor agent:first-officer --consume`, using the plan’s recorded `try` answer for `--conn-quote` and its source for `--conn-source`. Any other task keeps its own scope question, and a scope changed after his answer is asked again, except for changes settled by his remarks on a try or a missing walk line added at verify. Include both answers required by PROTOCOL 4 in any scope question put to him. His approval starts the build. Before a message to him holds a fenced command or a link, the first officer runs each such step as far as it goes (PROTOCOL 9), records it in `<task>/steps/<N>.md` and runs `python3 ${CLAUDE_PLUGIN_ROOT}/scripts/steps_check.py <record> --text-file <message>`; a nonzero exit holds the message.
- **Generated contracts:** code a tool generates from a schema, an API description or a database (types, a client) is used as produced. When the change uses such code, the scope's proof carries the line "no code that uses it widens or restates it", proved by a named check (a lint rule, the type checker or a script) that reads every file using it and prints what it finds, not by listing cases one by one: no cast, no `any`, no union of the generated types of different operations, no parameter typed wider than the field it carries, no hand-written copy. `unknown` is allowed only as the input of a parser that returns the generated type. Any other use that must stay wider (a form kept for compatibility) is named in the scope and carries a comment in the code saying why.
- **Component IA:** a task that adds or changes a component a person sees names its component IA page in `## Scope` and what it updates there, or `component IA: nothing to update` under the rule in the dev skill.
- **Failure guards:** a scope whose outcome is to keep a failure that was seen from happening again (by a test, a wait, a retry or a check) says from records, not from a forecast, how the failure showed, how it recovered and how often it happened. A failure that showed as a red CI run and passed on a re-run gets one line in the document a reader opens when that run fails, and no guard, unless the records show it is not rare or not bounded, as rule 1 of the review workflow page's "Rules of a round" defines both. A failure that would be silent, or cannot be undone, may be guarded though it never happened.
- **Past failures:** a task used to meet afresh a failure that earlier work on the same files had recorded, so the card holds, beside `## Scope`, a `## Past failures` section written from what `python3 ${CLAUDE_PLUGIN_ROOT}/scripts/past_failures.py list docs/review <each file the task will touch>` prints: council ruling lines first, then the learning entries and review findings on those files, newest first. It has two forms and no other line. Both start with `Searched: <path> <path>`. One goes on with `Past failures: none relevant`. The other goes on with one to three quotes, each a line `- <ref> | <quote>` followed by an indented line `Guards: <what this task does so it does not repeat it>`; a `<ref>` is one the lookup returns for the `Searched:` paths, and a `<quote>` is 40 characters or more taken from one line of that record (`past_failures.py show <ref>`, or the card the line names). `scope_check.py` refuses a card without a valid section. It is a section of its own, so a `## Scope` copied from a signed plan package stays unchanged.
- **Bad:** a proof nobody can run; a change across two places with no `Contract:` line for the boundary.

### `build`

At the first build dispatch, the first officer writes `builder: <the dispatched worker's name>` and `captain_tried: no` in the card's frontmatter; if a later round is built by a different worker, it updates `builder:` to that worker. When the task adds a migration or an architecture decision record (ADR), the first officer follows `delegated-engineering:number-guards` at build dispatch and records the printed `Migration: NNNN` or `ADR: NNNN` under the card's `## Number guards`. For a binding ruling, follow `delegated-engineering:decision-records`. Set `migrations-path:` to the project's migration directory when it has one.

A worker writes an owed ADR with its reserved number following `delegated-engineering:read-adr` `writing.md`, and reports `ADR: <number>` and its path or `ADR: none owed`. The worker builds in its own worktree.

<!-- see the method's ADR 0021 (2026-12-23): docs/adr/0021-tried-before-cut.md -->

- **First build:** If there is nothing he can see or use, have the worker open one Draft pull request after the first build without asking him (the method's ADR 0019, 2026-12-22). Otherwise stay in `build` until he says yes. For every round before his yes, brief the worker to build the whole outcome on one task branch, commit, push, report the exact commit and open no pull request.
- **Before each try:** The first officer has that commit installed in a real host and walks it on real data. Put every approved picture beside the running screen at the same size. Fill in and try each required field of every form he will use. Each field must be in view with the action bar on screen. A blocked action must say what is missing. Fix every failure and every difference nobody decided, then repeat the checks on the new commit.
- **Try:** Ask the Captain to try the checked commit by name (PROTOCOL 8). Without an answer follow PROTOCOL 7 and stay in `build`.
- **Remarks:** Give each remark one class: IA, look, behaviour or bug. When his remark changes the scope, the first officer corrects `## Scope` to match his answer without asking a separate scope question. For IA, change the IA page first, then the build. For a shared piece, settle the rule on its component page and draw it with one, several and many items and on a second screen before changing the spot. For look or motion follow `delegated-engineering:design-align` ladder step 2. If he calls the same screen unclear twice, stop before a third arrangement and ask where he gets stuck on a real task (PROTOCOL 10). Collect all remarks into one new version, repeat the checks and ask him to try that commit.
- **His yes:** Treat a yes with a remark as a remark first. On his yes to a tried commit with nothing left to change, the first officer records `Captain tried: <commit> | 「<his words>」` on the card. If no Draft is open and **Pieces** calls for one pull request, have the worker open it as a Draft from that commit. The map reads `captain_tried: yes` as finished.
- **Returns:** On a return from verify or pull request review, commit and push fixes on the existing pull request branch or, before a cut, the whole branch. After his yes, a fix that changes something he would see needs a new try and his yes at the new checked commit before cutting the whole or merging the pull request. Update the `Captain tried:` line with that commit and his words.
  For work that will be cut, a repair after the look at the whole does the least that stops the harm: put back what the old version did, refuse, or ask the person. It adds no new automatic behaviour. The builder lists in its report every way in, screens and commands, that reaches the same text or setting, and stops the harm at each. When the wanted behaviour needs more, the first officer opens a separate task for it and tells the Captain. Leaving out what the scope asks for stays his decision (PROTOCOL 5).
  For a finding after the last merge of a cut, fix it on a new branch from main. Add a `Piece:` line for the fix to the cut list. Give it the three checks and its own review. After it merges, compare and walk again.
- **Pieces:** One pull request is the default. Cut a tried commit when several pieces can ship alone. Parts that need each other count as one. For a cut, enter `verify` without a Draft or `pr`.
- **Outputs:** the change; the proof from `## Scope` run and its output recorded; for one pull request, the first officer sets `pr` to the Draft's number when it opens, before leaving `build`; on a return, the `Cases:` of the verify and review reports run, and `Case declined: <why>` for one it judges wrong, which the first officer rules on, not the checker.
- **Evidence:** process records (task and review cards, stage reports, interview notes, real review content, host names, other people's names) stay in this private repository. A pull request body carries what changed and the tests run. An image is attached only when the change is seen on a screen, is made with demo data, and at most 5 per task, 200 KB each, kept in the task's folder (in the state checkout when the workflow has one; the pull request head carries no card).
- **Pull request text:** The title is `<type>(<scope>): <what changes>`: a type release-please reads (`feat`, `fix`, `perf`, `revert`, `docs`, `style`, `refactor`, `test`, `build`, `ci`, `chore`), taken from what the change does and not from the branch name; the scope a module name or, where the project tracks issues, the one issue it closes; lower case, imperative, no full stop, 70 characters at most. A subject release-please cannot parse drops the change from every changelog with no sign, so before the pull request is opened `printf '%s\n' '<title>' | ${CLAUDE_PLUGIN_ROOT}/bin/de check title` must print `ok`, and each commit subject that will reach the trunk has the same shape. A title holding a single quote is written to a file and passed as `de check title < <file>`. The body follows the project's `.github/PULL_REQUEST_TEMPLATE.md` where there is one; otherwise it holds what changed, the tests run with what they printed, and the known limits. Each number or claim in it names the command and date that produced it. A change of more than 100 lines also holds `## Notes for the reviewer`: four to eight lines on what a reviewer cannot infer from the diff (a choice between designs, a deliberate fallback, a link between files), none on what reads plainly. A commit message that says always, never, only or exactly names the mechanism that makes it so, and carries the sign-off where the project requires one.
- **Scratch:** every worker makes any clone or install in a folder from `${CLAUDE_PLUGIN_ROOT}/bin/de temp new <slug>`; DE removes that folder, whole, once its maker is done with it: once your Paseo agent is archived and a day has passed since both the archive and the last change inside; while the agent is not archived, after 14 days with no change inside; never while Paseo cannot be asked about the agent; and, made outside Paseo, after a day with no change inside. So push or move out what must be kept. Its other scratch files (logs, diffs) stay under `/tmp/de-<slug>/`; nothing else of its own goes in `/tmp`.
- **Good:** what exists was read first and reused; nothing added that the scope does not ask for.
- **Past failures:** the dispatch carries the card's `## Past failures` section word for word (`past_failures.py section <card>`).
- **Bad:** work outside the scope; a proof described and not run.

<!-- see docs/adr/0022-one-task-for-the-checked-whole.md -->
<!-- see docs/adr/0026-a-piece-is-read-only-for-what-differs.md -->

### `verify`

**Before a cut**, run this stage on the whole tried commit in place of a pull request head. The whole holds everything that will land, an owed ADR included. It gets one open look by two workers who did not build it: the verifier uses it and a reviewer reads the whole branch. Make any `Walk: agent` walk first, as **Walk** below says, then send the two at the same time. Both sit at the `complex` level whatever the scope's `Models:` line says; for each run `${CLAUDE_PLUGIN_ROOT}/bin/de dispatch model --task <slug> --role verify --level complex --after <family of the build>`. Give both a list of every place that opens or uses a changed screen or command and what each could do before. A suspected loss of a person's work is run and shown, never left as a note, whatever rule 1 of the review workflow page's "Rules of a round" says about notes.

For fixes follow **Returns** in `build`. The same two then check the repairs only: that each finding is gone at every way in, and what the repair commits touch. Once both pass on the same commit and its walk check below passes, record `Checked whole: <commit>` on the task card and enter `review`.

For a task with a reservation, database changes, or an added ADR file, run `python3 <package>/scripts/number_guards.py check --workflow-dir <main checkout>/docs/<w> --repo <candidate worktree> --task <card>` against the pull request head. Report the exit code and any findings.

Run `python3 <package>/extensions/adr/scripts/adr_lint.py <adr folder> --since <base>`; add `--require <number>` for an owed ADR. Missing owed records or a missing build report ADR line return to build. Exit 1 returns to build; exit 2 is not a pass. No ADR folder is not applicable only when none is owed.

A fresh worker on a model of another family checks the exact head against `## Scope` (PROTOCOL 9).

- **Outputs:** `Verdict: PASSED` or `Verdict: REJECTED` on its own line, with the head it checked and each finding quoted from the code or the output; a finding carries `Cases: <test file or test patch> | <command and its failing output>`, tests that fail on the current head and cover what a fix must hold (for a design choice, what the design must hold, not one patch), or `Cases: none | <why>` when no test can show it, never a test that greps page words; the checker pushes nothing, and its next round runs those cases and attacks only the code the fix added. It tests each `Inputs:` case against `Outputs:` and each `Contract:` line of the scope, one by one; on a build that came back, it runs the whole list again, not only the lines the fix touched, except for repairs before a cut. The report also carries the unchanged lines from `${CLAUDE_PLUGIN_ROOT}/bin/de check docs <base>..<head>` for the pull request base to its head. Read each page that `${CLAUDE_PLUGIN_ROOT}/bin/de check docs <base>..<head>` names against the code at the head: every sentence of that page that the change makes false, and every fact the change introduced that the page's own sections should state and do not, is a blocking finding, quoted with the code or output that shows it; the builder fixes it in the same pull request. `Docs: none`, and a named page with nothing false or missing, need nothing. Such a finding blocks whatever rule 1 of the review workflow page's "Rules of a round" says about notes; review's own rules are unchanged.
- **Walk:** Run headless browser checks with `de browser <agent-browser arguments>` or wrap a browser script with `de browser run -- <command>`. For each `Walk: agent | <criterion>` line of the scope, the first officer dispatches, before the verifier, a new worker on the `medium` level (MODELS.md), not higher, given only what a real agent would get: the thing to be walked as installed, at a named commit or at its published address, and the request as its user would put it. It saves that worker's whole report as `<task slug>/walk/<N>.md` beside the task card and gives the verifier the path. The verify report then carries `Walk run: agent | <the version, commit or address walked> | <evidence path> | <the criterion>`, or `Walk run: none | <reason> | <the criterion>` when no walk was made. For each `Walk: user | <criterion>` line the verifier walks it itself as he would meet it, signed in where that is needed, on the preview and never on production (for this method the preview is the plugin as installed, named by its version), saves what it met beside the task card as `<task slug>/walk/<N>.md`, and its report carries `Walk run: user | <the version, commit or address walked> | <evidence path> | <the criterion>`. Before the task leaves `verify` the first officer runs, from the task's worktree, `${CLAUDE_PLUGIN_ROOT}/bin/de check walk <card> <branch-point>..<head>` (`<branch-point>` is `git merge-base <trunk> HEAD`); anything but `ok` holds it. It also holds a task whose pull request changes a skill or workflow page (a `SKILL.md`, `AGENTS.md`, `CLAUDE.md` or `PROTOCOL.md`, a `workflows/<name>/workflow/README.md`, a `docs/<name>/README.md`) while its scope owes no walk. A task held because its scope owes no walk gets the missing walk line: the first officer adds `Walk: agent | <criterion>` or `Walk: user | <criterion>` to `## Scope`. The Captain is not asked again for this missing walk line. With `Walk: agent | <criterion>` the walk is dispatched and its report goes to the verifier; with `Walk: user | <criterion>` the verifier makes the walk itself; in both the new verify report carries the `Walk run:` line and the check is run again. A task whose scope has a `Handoff:` line has the plan's criteria walked here through the `Walk: user` lines the plan filed. A `Walk: none (<reason>)` line is outside the exception: the first officer asks him before adding it. Exit 2 means the card or the range could not be read, the range is not `<base>..<head>`, or it changes no file: correct the card path, the range or the working directory (the check runs from the task's worktree), then run the check again.
- **Measured screen:** for a ui task, one whose scope has a `Design:` line, the verifier measures the built screen against each artboard state of those boards, in a browser, from what each page renders (box sizes and computed style), not from source or by eye. It measures only control and row heights, type size and weight, and the alignment lines a board names; nothing else gets a row, and colour and type family are judged by looking, for the scope's `Walk:` line. Widths are the ones the scope's `Look:` line or the product names, its users' real devices. A `Look:` line's breakpoints are such a naming: measure one width inside each range they mark, so every layout is measured, taking a width the product or the card names in that range and otherwise one beside the breakpoint (for one breakpoint, the width just below it and the breakpoint itself, or one pixel above it where the layout at the breakpoint is still the narrow one). When neither names a width or a breakpoint, use the widths its context gives (the card, the product's records); only when no breakpoint, product width or context names any, 390 and 1440 px. It saves this table as `<task slug>/design/measure-<N>.md` beside the task card, one row per state, width and measure, with `<element>` naming the element and what is measured:

  ```
  | <state> | <width> | <element> | board <px> | built <px> | recorded <where> |
  | --- | --- | --- | --- | --- | --- |
  ```

  A value with no px unit, such as a font weight, is written as it is; an element or state on one side only is written `missing` on the other. A difference over 1 px, a different value with no px unit, or a `missing` is a finding that blocks the verify pass, however pass 2a or a decline would rate it, unless the verifier finds a recorded reason for it: one in the scope, in a ruling on the card or in a decision record in force, not a worker's own explanation. The verifier writes that reason in the row's last cell and keeps the row in the table. A row with a reason there is approved, is not a finding, and pass 2a does not rate it; every other such row blocks. Where a board says "same as <X>", the board itself lists X's live states (placement; phone, short and zoomed viewports; focus on Escape and on resize). A board that says "same as <X>" without that list is a finding that blocks the verify pass; an annotation on the board and a walk of X by the verifier do not replace the list. Where the board lists them, the verifier walks the built screen against X in each state and gives each a row; a focus row names the focused element in both px cells. A screen with signed-out or empty states has them drawn on its boards; one not drawn is a finding.
- **Good:** it ran the proof itself and tried to break the outcome.
- **Past failures:** the dispatch carries the card's `## Past failures` section word for word (`past_failures.py section <card>`).
- **Bad:** a verdict from reading the builder's report.

A rejection returns to `build` without asking him and adds one to `returns`. The rules of a round (the section "Rules of a round" of the review workflow page) govern it: what blocks, how many rounds, and what happens after round 2.

### `review`

**For a cut**, start from the commit on the `Checked whole:` line. The first officer lists the pieces in order on the task card before opening any Draft. Before the first piece is sent, the first officer writes there which pieces themselves touch stored data, permissions or what cannot be undone; only those are read in full. No piece opens another task, whatever its size. Add each pull request number at opening and its merge commit at merge.

- `Piece: <n> | <what it holds> | <starts from> | <pull request> | <merge>`
- `Left out: <what stays out on purpose, or none>`

List on the task card each difference from the checked whole added at the cut or made to fix a finding. If the Captain would see a change made at the cut, have him try the checked piece and say yes before it merges.

The first officer sends the task's builder to make each piece on its own branch from the start on its `Piece:` line. The builder takes only that piece's part of the checked whole and its listed differences. The builder opens the piece as a Draft against main. If it starts from another piece, wait until that piece is open or merged before opening the Draft. Make and check pieces at the same time where one does not wait for another. Open the review of a piece that starts from another piece, and merge it, only after that other piece has merged. Leave `pr` empty until the last piece's Draft opens, then set it to that number. Before each review, a fresh verifier from another model family checks just three things on the piece's exact head:

1. It matches its part of the checked whole plus the differences listed on the card. Walk each listed difference and reuse the whole's walks for equal parts.
2. It works without later pieces. Its pages promise nothing that needs them.
3. Its own tests and CI ran.

A failed check blocks the piece, whatever rule 1 of the review workflow page's "Rules of a round" says about notes.

When the piece it starts from changes or merges, have the builder bring the later piece up to date. Repeat all three checks on its new exact head. Stay in `review` between pieces that pass. Record each pass on its review card. Only a return through `verify` needs another verify report and `de check walk` on the piece. Repeat the three checks there and carry forward the whole's `Walk run:` lines with their original commits.

**For every pull request**, the first officer opens its review with `delegated-engineering:review` after verification and waits for its verdict. A finding to fix puts the task back in `build`, including when the pull request is a piece.

- **Outputs:** each review's slug and `verdict: PASSED`. The first officer sees each pull request through CI and merge under PROTOCOL 11.
- **After the last merge of a cut**, compare the commit on the `Checked whole:` line with main. List and class each difference on the card before resolving any conflicts, even when one file holds several differences. The four classes are main's own, left out on purpose, added at the cut or changed by a finding. If main moved in between, merge main into a copy of the checked whole and compare the copy with main. Have someone who did not build the change walk main once at the last merge commit. Save the report as `<task slug>/walk/<N>.md` beside the card. A difference that fits none of the four classes or a failed walk is a finding and returns the task to `build`.
- **Bad:** a review by the worker that built it, or on the builder's model family.

After the task's last merge, once the checks and any walk that follow it have passed and before starting `learn`, the first officer sends the Captain one message covering what changed for users, every visible difference, what went unchecked, how to undo it and both answers required by PROTOCOL 4.

### `learn`

Only after the last pull request merges and any checks under `review` pass, set the card's `pr` to `pr-merge:<number>` with that pull request's number. At that point, set `captain_tried` to `yes` only for a recorded yes.

Where the project lists `anchor` under this workflow in `.delegated-engineering.yaml` (`extensions/anchor/EXTENSION.md` at the plugin root), no learn worker is dispatched and no learning pull request is opened. The first officer writes the task's anchor, `<slug>/learning.md` beside the card, with `delegated-engineering:anchor`, commits it and runs `de close <slug>` after the handoff check. The command applies `Practice:`, opens or joins any `Again:`/`Change:` proposal, updates and commits linked map slices, then calls the merge guard. After the guard succeeds the command names the practice in force with an undo for that exact line, or says it was undone, the proposal path when present, and slices waiting for the Captain; correct a refusal and rerun `de close`. The three checks below then read the committed anchor in place of the trunk entry.

In any other project, the first officer dispatches `learn` to a fresh worker with `delegated-engineering:learn`, recording its dispatch stamp before any state commit. Once its entry is merged on the trunk, close the task. Run one command per call. The Bash post-call hook reports a closed task without a readable trunk entry and asks for it to be reopened. Before an Edit or Write sets the last-stage status, the pre-call hook refuses it if the fetched trunk has no readable entry. Session start checks the same proof. The dispatch subject dates the learn stage but is not proof of learning. These checks do not prove who wrote the entry. On a host without hooks, run `scripts/learn.py check` by hand.

- **Outputs:** one entry appended under `# Entries` of the project's `LEARNING.md`, its numbers printed by `scripts/learn.py entry`, its `Hurt:` and `Skipped:` lines each resting on a quoted record; where `anchor` is on, the anchor in its place: the numbers line `scripts/learn.py entry` prints, then `## Friction`, `## What solved what`, `## Learned`, `## Mistakes` and `## Next time`, written by the first officer. The worker reads each Captain resolution against its gate question and reports an `Override:` missing where his choice differs from the stated recommendation. It also reads the card's sections that carry his words outside gates and reports a binding ruling there with neither an ADR nor a `Ruling:` mark.
- **Bad:** a number typed by hand; `Hurt:` written from the first officer's account instead of the records; an entry before the last pull request merges.

### `done`

Terminal, reached with `de close <slug>` for anchored tasks; otherwise use `spacedock merge guard <slug> --verdict passed --workflow-dir docs/dev`. The guard sets `completed` and archives the card. Archived tasks with `verdict: rejected` are excluded from slice state; a slice linked only to dropped tasks keeps its state. Without a recorded try, a linked slice waits for the Captain to try it once its tasks are merged, verified and walked if any owes a user walk; completion on verification evidence for agent-only walks or `Walk: none (<why>)` may be lowered when another linked task is less advanced. Before the close, the first officer runs `python3 scripts/close_cleanup.py <slug> --remove --agents <the Paseo agent listing>` (add `--pr <n>` with the last pull request's number) and pastes its output into the task's card, never into a pull request. It removes what is pushed and clean and names what it keeps and why; the first officer archives the Paseo agents it prints.

A task whose scope has a `Handoff:` line is handed on after `learn` and before the close: the first officer records `Ran: direction|outcome | <who ran it end to end, not its builder> | <walk report path>` on the card outside `## Scope`, one line for each `Handoff:` line, and dispatches a stand-in to run it when no one else has. No separate ticket is opened; the task's own Progress ticket shows both marks. At close the first officer also updates the task's Progress ticket note with the `Ran:` who-field and `captain_tried`. Before `done` the first officer runs `${CLAUDE_PLUGIN_ROOT}/bin/de check handoff <card>`; anything but `ok` holds it, and a `Ran:` line naming the builder or a card with no `builder:` is refused.

## Small changes

A small change opens no task here. It goes straight to the review workflow: a branch, a pull request, one review, and that review's card is its record.

What is small is defined in the dev skill (`delegated-engineering:dev`), so every project has the same rule whatever its copy of this page says. The reviewer may say a change is not small; it then becomes a task, and what was done is where that task starts.

This project's own risk surfaces, beside the ones the dev skill names and the ADRs in force: none listed.

## Models

Take the model and reasoning from the level in the scope's `Models:` line using `MODELS.md` at the plugin root. If no level is named, use `medium`. A later small fix round follows the fix-round rule in `MODELS.md`.

- Dispatch the build on Codex first.
- Verify and review run in another family than the build (PROTOCOL 9).

Where a scope is contested or hard to undo, the first officer may have it read once before the gate by a fresh agent on the `complex` level in `MODELS.md` of another family.

## Task template

```yaml
---
title: Task name here
status: scope
started:
completed:
pr:
estimate:
---

## Scope

Aligned first:
Proofs:
Inputs:
Outputs:
Crosses:
Contract:
Order:
Shortest path:
Does not touch:
Why not shorter:
Models:
```
