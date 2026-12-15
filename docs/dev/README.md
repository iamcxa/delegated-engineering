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
generated-from: delegated-engineering@0.9.0
input-carries: ["title"]
input-from: ["plan/filed", "learn/closed", "learn/proposed", "review/repair", "person"]
output-results: ["PASSED"]
output-hands-back: "the change merged on the trunk, with its learning record"
description: "One intent he would land by itself. He admits its scope, then decides on the checked and reviewed candidate."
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
  description: "the change merged on the trunk, with its learning record"
stages:
  defaults:
    concurrency: 2
    worktree: false
  states:
    - name: scope
      title: "範圍"
      description: "Admit one intent: its name, purpose, branch, end point and pinned cases; he confirms it."
      skills:
        - "delegated-engineering:shape"
        - "delegated-engineering:decision-records"
        - skill: "delegated-engineering:design-align"
          if: "a ui task with no design he said yes to"
      initial: true
      gate: true
    - name: build
      title: "建造"
      description: "A worker builds the intent on its own branch, to the end point, and opens a Draft pull request."
      skills:
        - "wave"
        - "delegated-engineering:build"
        - skill: "delegated-engineering:number-guards"
          if: "the task adds a migration or an ADR"
      worktree: true
      steps:
        - uses: roborev
          if: "extensions.roborev"
          at: before-report
    - name: verify
      title: "驗證"
      description: "A fresh worker of another model family checks the exact candidate tree and records each result with its evidence."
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
      title: "審查"
      description: "A review of the pull request whose tree is the checked tree; findings to fix return to build."
      skills: ["delegated-engineering:review"]
      calls: "review"
      wait: true
      on-result: ["PASSED=next", "REJECTED=build"]
      results: ["PASSED", "REJECTED"]
      with:
        title: "the task's title"
        pr: "the task's pull request"
    - name: decide
      title: "你決定"
      description: "He tries the checked and reviewed candidate and says: land it, use it somewhere, keep it or drop it."
      gate: true
      feedback-to: build
      rounds: 3
      on-limit: ask
    - name: land
      title: "合併"
      description: "Compare the landing tree with the checked tree, then merge through the pull request."
      feedback-to: verify
      rounds: 2
      on-limit: ask
    - name: learn
      title: "學習"
      description: "The first officer writes the task's learning anchor, <slug>/learning.md."
      skills:
        - skill: "delegated-engineering:anchor"
          if: "extensions.anchor"
        - skill: "delegated-engineering:learn"
          if: "the project lists no anchor under dev"
    - name: done
      title: "完成"
      description: "Closed with merge guard; scratch and agents are cleaned up."
      terminal: true
---

# Development workflow

Architecture decision records (ADRs) are core to this workflow. Not every task owes an ADR. One is owed when a ruling goes against an ADR in force, or sets a direction later work must respect that no ADR covers. A decision an ADR in force already settles is applied as `Precedent: ADR <n> — 「<Words line>」` and not asked again; a ruling that governs only this task stays on its card; authority, a gate approval, a merge, an outward action, an irreversible change and money are always asked. At every gate the first officer follows `delegated-engineering:decision-records`.

A repository adopts this file as `docs/dev/README.md`. One task is one intent: the smallest thing he would land by itself. He is asked twice: what to admit (`scope`), and what happens to the checked and reviewed candidate (`decide`). A closed task without a readable learning record is reported after the call. What binds: PROTOCOL.md at the plugin root.

## Schema

Frontmatter: `title`, `status`, `started`, `completed`, `pr`, `estimate` (minutes, set at `scope`), `builder` (the worker that built it, written at build dispatch) and `captain_tried` (`yes|no`, `no` until the Captain says he tried it). Nothing on the card counts anything: the task's numbers are derived at `learn` from commits, gate records, the pull request and the review card (`scripts/learn.py evidence`).

## Stages

### `scope`

Before scope, read ADRs in force with `delegated-engineering:read-adr` and apply relevant rulings as `Precedent: ADR <n> — 「<Words line>」`. A scope that owes an ADR carries `ADR: <short title>`, copied verbatim from its plan task when present; one that owes none carries no `ADR:` line. A scope `ADR:` line means the ADR is owed: at build dispatch the first officer reserves its number with `delegated-engineering:number-guards`, and verify runs the lint with `--require` for it (see `delegated-engineering:decision-records`).

A task admits one intent. It has a stable name, a purpose, and its own branch: from the base, or from the tip of the intent it needs. It has an end point (what he can do when it is finished) and pinned cases (what `verify` checks and he tries), both written before the build.

The first officer states the task and he confirms it (PROTOCOL 4), unless he already approved the first task’s whole, unchanged `## Scope` in the plan’s signing package.

At `scope`, group requests by context: a request in the same context as an open task that has not entered `build` joins that task, and its scope is asked again; once that task is in `build` or later, the request opens a new task with `Split: <task> | an order that must ship first`.

- **Outputs:** `## Scope`: the outcome, how it is proved (a program run and what it does, or a walk), what is not included, and `estimate`; then three lines that set its effort: `Aligned first:` (which of the `Cut` steps, or none), `Proofs:` (which it owes), `Models:` (the level for build, verify and review). It also names the intent: `Intent:` (its name and purpose), `Branch:` (the branch and what it starts from), `End point:` and `Pinned cases:`. It also states `ADR: <short title>` when an ADR is owed, and its contract, one line each: `Inputs:` (what the proof's cases start from), `Outputs:` (what each must produce), `Crosses:` (exactly `none`, or the places the change touches as a comma-separated list of at least two: two modules, two repositories, a document and the code it describes, a producer and its consumer; each field once), one `Contract: <place> -> <place>: <signature, file format, command flags or API shape>` for each neighbouring pair in `Crosses:`, and, across more than one place, `Order:` (the order of its slices); and three lines that name its shortest path, each stated once with text after the colon: `Shortest path:` (the shortest way to meet the need), `Does not touch:` (the existing rules, formats, files or behaviours it leaves alone), `Why not shorter:` (what a still shorter way would cost), which the first task filed from a plan copies from the package and other tasks write at `scope`. `python3 ${CLAUDE_PLUGIN_ROOT}/scripts/scope_check.py <card>` must print `ok` before `gate prepare`; it refuses a `Proved by:`, `Proofs:` or `Proof:` line that names a search command (`grep`, `rg`). Apply rule 1 of the review workflow page's "Rules of a round". A ui task whose scope has a `Design:` line (from a plan, its own alignment, or an approved board reused without aligning again) carries it and its `Look:` line, verbatim beside it; a reused board with no `Look:` line gets one written from the board, as the dev skill says, and a questioned built design gets new lines only after step 3 of design-align gives a new yes. It carries one `Walk: user | the built screen matches <board> in type and colour at <widths>, light and dark`; a literal colour on a board is read as the nearest product token, and a build that copies a literal hex over a token is a finding. A ui task's `estimate` counts the design rounds (IA, wireframe, mock-up) apart from the build and names the measured similar task it rests on. A criterion that an agent will read, or that he will see, gets its own line: `Walk: agent | <the criterion>` or `Walk: user | <the criterion>`; a task that changes a skill or workflow page and needs no walk says `Walk: none (<reason>)`.
- **Gate content:** the `## Scope` section. When the first task filed from a plan has the same whole `## Scope` as the signed package, commit the card and run `spacedock gate prepare` with that card as the artifact, without asking him again. Then run `spacedock gate record` with `--decision approve --actor agent:first-officer --consume`, using the plan’s recorded `try` answer for `--conn-quote` and its source for `--conn-source`. Any other task keeps its own scope question, and a scope changed after his answer is asked again. His approval starts the build; his next decision on this task is at `decide`, unless a hard stop, a narrowing of the scope (PROTOCOL 5) or a case PROTOCOL 11 keeps for his word comes up. Before a message to him holds a fenced command or a link, the first officer runs each such step as far as it goes (PROTOCOL 9), records it in `<task>/steps/<N>.md` and runs `python3 ${CLAUDE_PLUGIN_ROOT}/scripts/steps_check.py <record> --text-file <message>`; a nonzero exit holds the message.
- **Generated contracts:** code a tool generates from a schema, an API description or a database (types, a client) is used as produced. When the change uses such code, the scope's proof carries the line "no code that uses it widens or restates it", proved by a named check (a lint rule, the type checker or a script) that reads every file using it and prints what it finds, not by listing cases one by one: no cast, no `any`, no union of the generated types of different operations, no parameter typed wider than the field it carries, no hand-written copy. `unknown` is allowed only as the input of a parser that returns the generated type. Any other use that must stay wider (a form kept for compatibility) is named in the scope and carries a comment in the code saying why.
- **Failure guards:** a scope whose outcome is to keep a failure that was seen from happening again (by a test, a wait, a retry or a check) says from records, not from a forecast, how the failure showed, how it recovered and how often it happened. A failure that showed as a red CI run and passed on a re-run gets one line in the document a reader opens when that run fails, and no guard, unless the records show it is not rare or not bounded, as rule 1 of the review workflow page's "Rules of a round" defines both. A failure that would be silent, or cannot be undone, may be guarded though it never happened.
- **Past failures:** a task used to meet afresh a failure that earlier work on the same files had recorded, so the card holds, beside `## Scope`, a `## Past failures` section written from what `python3 ${CLAUDE_PLUGIN_ROOT}/scripts/past_failures.py list docs/review <each file the task will touch>` prints: council ruling lines first, then the learning entries and review findings on those files, newest first. It has two forms and no other line. Both start with `Searched: <path> <path>`. One goes on with `Past failures: none relevant`. The other goes on with one to three quotes, each a line `- <ref> | <quote>` followed by an indented line `Guards: <what this task does so it does not repeat it>`; a `<ref>` is one the lookup returns for the `Searched:` paths, and a `<quote>` is 40 characters or more taken from one line of that record (`past_failures.py show <ref>`, or the card the line names). `scope_check.py` refuses a card without a valid section. It is a section of its own, so a `## Scope` copied from a signed plan package stays unchanged.
- **Bad:** a proof nobody can run; a change across two places with no `Contract:` line for the boundary.

### `build`

When the build is dispatched, the first officer writes `builder: <the dispatched worker's name>` and `captain_tried: no` in the card's frontmatter; if a later round is built by a different worker, it updates `builder:` to that worker. When the task adds a migration or an architecture decision record (ADR), the first officer follows `delegated-engineering:number-guards` at build dispatch and records the printed `Migration: NNNN` or `ADR: NNNN` under the card's `## Number guards`. For a binding ruling, follow `delegated-engineering:decision-records`. Set `migrations-path:` to the project's migration directory when it has one.

A worker writes an owed ADR with its reserved number following `delegated-engineering:read-adr` `writing.md`, and reports `ADR: <number>` and its path or `ADR: none owed`. The worker builds the intent in its own worktree, on the intent's branch, to the end point, with the `wave` skill where the host has it, and opens a Draft pull request.

The preview of the arc (the set of open intents under one purpose) is rebuilt from the tips of the intents used together: in a scratch checkout, start from the base and merge each tip once. It is never edited and holds no work of its own. A merge conflict means an intent is not clean: it goes back to `build` to be replayed onto the base, and the preview is built again. He may run the preview at any time; that needs no gate.

- **Outputs:** the change; the proof from `## Scope` run and its output recorded; `pr` set; on a return, the `Cases:` of the verify and review reports run, and `Case declined: <why>` for one it judges wrong, which the first officer rules on, not the checker.
- **Evidence:** process records (task and review cards, stage reports, interview notes, real review content, host names, other people's names) stay in this private repository. A pull request body carries what changed and the tests run. An image is attached only when the change is seen on a screen, is made with demo data, and at most 5 per task, 200 KB each, kept in the task's folder (in the state checkout when the workflow has one; the pull request head carries no card).
- **Pull request text:** The title is `<type>(<scope>): <what changes>`: a type release-please reads (`feat`, `fix`, `perf`, `revert`, `docs`, `style`, `refactor`, `test`, `build`, `ci`, `chore`), taken from what the change does and not from the branch name; the scope a module name or, where the project tracks issues, the one issue it closes; lower case, imperative, no full stop, 70 characters at most. A subject release-please cannot parse drops the change from every changelog with no sign, so before the pull request is opened `printf '%s\n' '<title>' | ${CLAUDE_PLUGIN_ROOT}/bin/de check title` must print `ok`, and each commit subject that will reach the trunk has the same shape. A title holding a single quote is written to a file and passed as `de check title < <file>`. The body follows the project's `.github/PULL_REQUEST_TEMPLATE.md` where there is one; otherwise it holds what changed, the tests run with what they printed, and the known limits. Each number or claim in it names the command and date that produced it. A change of more than 100 lines also holds `## Notes for the reviewer`: four to eight lines on what a reviewer cannot infer from the diff (a choice between designs, a deliberate fallback, a link between files), none on what reads plainly. A commit message that says always, never, only or exactly names the mechanism that makes it so, and carries the sign-off where the project requires one.
- **Scratch:** every worker keeps its scratch files (clones, logs, diffs) under `/tmp/de-<slug>/` and nowhere else in `/tmp`.
- **Good:** what exists was read first and reused; nothing added that the scope does not ask for.
- **Past failures:** the dispatch carries the card's `## Past failures` section word for word (`past_failures.py section <card>`).
- **Bad:** work outside the scope; a proof described and not run.

### `verify`

For a task with a reservation, database changes, or an added ADR file, run `python3 <package>/scripts/number_guards.py check --workflow-dir <main checkout>/docs/<w> --repo <candidate worktree> --task <card>` against the pull request head. Report the exit code and any findings.

Run `python3 <package>/extensions/adr/scripts/adr_lint.py <adr folder> --since <base>`; add `--require <number>` for an owed ADR. Missing owed records or a missing build report ADR line return to build. Exit 1 returns to build; exit 2 is not a pass. No ADR folder is not applicable only when none is owed.

A fresh worker on a model of another family checks the exact candidate, the tree of the pull request head, against `## Scope` and its pinned cases (PROTOCOL 9). A check holds for that tree and that profile only.

The report opens with `Candidate: <head commit> tree <tree hash>` (`git rev-parse <head>^{tree}`), `Profile:` (the named set of checks run) and `Pinned inputs:` (or `environment not pinned`), then each result as pass, fail or inconclusive with its evidence.

- **Outputs:** `Verdict: PASSED` or `Verdict: REJECTED` with the head it checked and each finding quoted from the code or the output; a finding carries `Cases: <test file or test patch> | <command and its failing output>`, tests that fail on the current head and cover what a fix must hold (for a design choice, what the design must hold, not one patch), or `Cases: none | <why>` when no test can show it, never a test that greps page words; the checker pushes nothing, and its next round runs those cases and attacks only the code the fix added. It tests each `Inputs:` case against `Outputs:` and each `Contract:` line of the scope, one by one; on a build that came back, it runs the whole list again, not only the lines the fix touched. The report also carries the unchanged lines from `${CLAUDE_PLUGIN_ROOT}/bin/de check docs <base>..<head>` for the pull request base to its head. Read each page that `${CLAUDE_PLUGIN_ROOT}/bin/de check docs <base>..<head>` names against the code at the head: every sentence of that page that the change makes false, and every fact the change introduced that the page's own sections should state and do not, is a blocking finding, quoted with the code or output that shows it; the builder fixes it in the same pull request. `Docs: none`, and a named page with nothing false or missing, need nothing. Such a finding blocks whatever rule 1 of the review workflow page's "Rules of a round" says about notes; review's own rules are unchanged.
- **Walk:** for each `Walk: agent | <criterion>` line of the scope, the first officer dispatches, before the verifier, a new worker on the `medium` level (MODELS.md), not higher, given only what a real agent would get: the thing to be walked as installed, at a named commit or at its published address, and the request as its user would put it. It saves that worker's whole report as `<task slug>/walk/<N>.md` beside the task card and gives the verifier the path. The verify report then carries `Walk run: agent | <the version, commit or address walked> | <evidence path> | <the criterion>`, or `Walk run: none | <reason> | <the criterion>` when no walk was made. For each `Walk: user | <criterion>` line the verifier walks it itself as he would meet it, signed in where that is needed, on the preview and never on production (for this method the preview is the plugin as installed, named by its version), saves what it met beside the task card as `<task slug>/walk/<N>.md`, and its report carries `Walk run: user | <the version, commit or address walked> | <evidence path> | <the criterion>`. Before the task leaves `verify` the first officer runs, from the task's worktree, `${CLAUDE_PLUGIN_ROOT}/bin/de check walk <card> <branch-point>..<head>` (`<branch-point>` is `git merge-base <trunk> HEAD`); anything but `ok` holds it. It also holds a task whose pull request changes a skill or workflow page (a `SKILL.md`, `AGENTS.md`, `CLAUDE.md` or `PROTOCOL.md`, a `workflows/<name>/workflow/README.md`, a `docs/<name>/README.md`) while its scope owes no walk. A task held because its scope owes no walk gets the missing walk line: the first officer adds `Walk: agent | <criterion>` or `Walk: user | <criterion>` to `## Scope`. The Captain is not asked again; this is the only exception to the scope stage's rule that a scope changed after his answer is asked again. With `Walk: agent | <criterion>` the walk is dispatched and its report goes to the verifier; with `Walk: user | <criterion>` the verifier makes the walk itself; in both the new verify report carries the `Walk run:` line and the check is run again. A task whose scope has a `Handoff:` line has the plan's criteria walked here through the `Walk: user` lines the plan filed. A `Walk: none (<reason>)` line is outside the exception: the first officer asks him before adding it. Exit 2 means the card or the range could not be read, the range is not `<base>..<head>`, or it changes no file: correct the card path, the range or the working directory (the check runs from the task's worktree), then run the check again.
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

The first officer opens a review of the task's pull request in the review workflow (`delegated-engineering:review`) and waits for its verdict; findings to fix return to `build`, and the fixed tree is checked again by `verify` before it is reviewed. The pull request head's tree is the `Candidate:` tree; a head that moved goes back to `verify`. A pass goes to `decide`, so he decides once, on a tree that has passed both.

- **Outputs:** the review's slug and its `verdict: PASSED`, with the pull request still open: the review does not merge a task's pull request, `land` does.
- **Bad:** a review by the worker that built it, or on the builder's model family.

### `decide`

The one decision on the candidate. He tries the exact tree that passed `verify` and `review`, and reads both results.

- **Gate content:** the `Candidate:` line and results of the verify report, the review's verdict, any `Project merge rule:` line the review card quotes (this answer covers it), the pinned cases, and how to try the candidate, each step run first (PROTOCOL 9). The question carries `His: 11`.
- **Outputs:** his answer, recorded once, in the gate record. Land: approve, and the card goes to `land`. A change wanted: reject with what he saw, and it returns to `build`. Use it somewhere, or keep it: write the answer on the card and leave the gate open, so nothing lands; installing it elsewhere needs its own approval. Drop: close the card with `--verdict rejected`. An arc file, where the project keeps one, points to the gate record and holds no second copy.
- **Bad:** asking him to judge a candidate that has no passing check and review; taking a passing check for his decision.

### `land`

Before the trunk moves, the first officer compares the tree that would land with the tree he decided on, the `Candidate:` tree: after `git fetch origin`, `git merge-tree --write-tree origin/<trunk> <head>` prints the landing tree. Auto-merge stays off on a task's pull request, so this comparison comes first.

The two are the same: merge the pull request under PROTOCOL 11, with `${CLAUDE_PLUGIN_ROOT}/bin/de merge <owner>/<repo> <n> <head>`, which refuses another head, then confirm `git rev-parse origin/<trunk>^{tree}` after a fetch. They differ: reject back to `verify`. The branch takes the new trunk with no hand edit (a conflict is repaired in `build`), and the new tree gets a new check, a new review and a new decision.

- **Outputs:** the landing tree, the decided tree and the merged commit.
- **Bad:** comparing after the merge; merging a tree he did not decide on.

### `learn`

Where the project lists `anchor` under this workflow in `.delegated-engineering.yaml` (`extensions/anchor/EXTENSION.md` at the plugin root), no learn worker is dispatched and no learning pull request is opened. After the merge the first officer sets the task card’s `pr` field, writes the task's anchor, `<slug>/learning.md` beside the card, with `delegated-engineering:anchor`, commits it and closes the task. The three checks below then read the committed anchor in place of the trunk entry.

In any other project: after the merge, set the task card’s `pr` field. Dispatch `learn` to a fresh worker with `delegated-engineering:learn`, recording its dispatch stamp before any state commit. Once its entry is merged on the trunk, close the task. Run one command per call. The Bash post-call hook reports a closed task without a readable trunk entry and asks for it to be reopened. Before an Edit or Write sets the last-stage status, the pre-call hook refuses it if the fetched trunk has no readable entry. Session start checks the same proof. The dispatch subject dates the learn stage but is not proof of learning. These checks do not prove who wrote the entry. On a host without hooks, run `scripts/learn.py check` by hand.

- **Outputs:** one entry appended under `# Entries` of the project's `LEARNING.md`, its numbers printed by `scripts/learn.py entry`, its `Hurt:` and `Skipped:` lines each resting on a quoted record; where `anchor` is on, the anchor in its place: the numbers line `scripts/learn.py entry` prints, then `## Friction`, `## What solved what`, `## Learned`, `## Mistakes` and `## Next time`, written by the first officer. The worker also runs `python3 <package>/scripts/decision_ledger.py <state dir> --gaps <slug>` (`<state dir>` from `scripts/state_root.py docs/<w>`; the ADR folder is the page's `adr-path:`) and reports each gap it prints: a ruling with no `Ruling:` mark naming it, a Captain gate reason with no usable declaration line, a `Precedent:` that does not quote its ADR's Words line; it also reads each Captain resolution against its gate question and reports an `Override:` missing where his choice differs from the stated recommendation. It also reads the card's sections that carry his words outside gates and reports a binding ruling there with neither an ADR nor a `Ruling:` mark.
- **Bad:** a number typed by hand; `Hurt:` written from the first officer's account instead of the records; an entry for a task whose pull request is not merged.

### `done`

Terminal, reached with `spacedock merge guard <slug> --verdict passed --workflow-dir docs/dev`, which sets `completed` and archives the card. Before the close, the first officer runs `python3 scripts/close_cleanup.py <slug> --remove --agents <the Paseo agent listing>` (add `--pr <n>` for the task's pull request) and pastes its output into the task's card, never into a pull request. It removes what is pushed and clean and names what it keeps and why; the first officer archives the Paseo agents it prints.

A task whose scope has a `Handoff:` line is handed on after `learn` and before `merge guard`: the first officer records `Ran: direction|outcome | <who ran it end to end, not its builder> | <walk report path>` on the card outside `## Scope`, one line for each `Handoff:` line, and dispatches a stand-in to run it when no one else has. The card's frontmatter names its builder as `builder:`, written when the build is dispatched, and carries `captain_tried: yes|no`, `no` by default and `yes` only on the Captain's word that he tried it. No separate ticket is opened; the task's own Progress ticket shows both marks. At close the first officer also updates the task's Progress ticket note with the `Ran:` who-field and `captain_tried`. Before `done` the first officer runs `${CLAUDE_PLUGIN_ROOT}/bin/de check handoff <card>`; anything but `ok` holds it, and a `Ran:` line naming the builder or a card with no `builder:` is refused. Nothing waits for the Captain.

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
Intent:
Branch:
End point:
Pinned cases:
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
