---
name: number-guards
description: Reserve and check migration and decision-record numbers so no two tasks take the same one. Use when a task's Surfaces include db or the task lands a decision record; not for any other task.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Number guards

Invocation: `delegated-engineering:number-guards`

Package root: ${CLAUDE_PLUGIN_ROOT}
`<package>` in this skill is this root; when your dispatch's scope notes carry a `Package root:` line that names another root, that root is `<package>`.

## Goal

No two tasks ever hold the same migration number or decision-record number, and a POC never changes persistent state.

## Standard

1. A number is reserved before the dispatch that will use it, and the reservation is a record, not a memory.
2. The guard's exit code is shown at the gate as it was; a failing guard is never reworded as a pass.
3. A task with no db surface and no decision record runs none of this.

## How

### Number guards

Applies when the task's `Surfaces:` includes `db`, or the task lands an ADR, including one first required by a ruling in a worker report or mid-stage feedback, whose number FO reserves before the next dispatch; the POC bullet below applies to every `poc` task.
`python3 <package>/scripts/number_guards.py --help` lists the flags and rules;
`trunk:`, `migrations-path:` and `adr-path:` (default `docs/adr`) come from the adopted workflow README's frontmatter.

- **Applied.** `check` freezes a migration in a commit recorded `Applied at:` (R2).
  `Applied: none as of <sha>` records that
  nothing was pushed up to that commit; a verifier that finds none of `Applied at:`,
  `Not applied:` or `Applied: none` reports the missing record to FO instead of
  re-checking deploys. A task with no `Migration:` line owes none of these.
- **Check.** `python3 <package>/scripts/number_guards.py check --workflow-dir <the main checkout's docs/<w>> --repo <candidate worktree> --task <card>`
  runs at build exit, at verify and, after `git -C <repo> fetch`, on the PR
  head before merge. Exit 2 is a configuration error, which returns to FO
  as a hold.
- **POC.** A task whose recorded `profile` is `poc` adds, edits and deletes no migration
  file and reserves no number. A `FAIL R6` crosses the POC boundary
  (a schema change persists across sessions): the worker records
  `boundary-crossed: persistent-state` naming the path, and the task is not repaired in
  place.

### FO steps: number guards

- **Reserve.** Before a build dispatch, FO runs `git -C <repo> fetch`, then
  `python3 <package>/scripts/number_guards.py reserve --kind migration|adr --workflow-dir <the main checkout's docs/<w>> --repo <repo> --task <card>`
  once per kind the task needs, when the build dispatch is built and not
  earlier; a task holds one number per kind, and a task needing a second ADR or
  migration returns to FO. FO records each printed `Migration: NNNN` /
  `ADR: NNNN` line under `## Number guards` in the task and repeats the lines as
  dispatch scope notes. FO commits and pushes the card before dispatch and before reserving for the next task.
- **Applied.** Before any push of a candidate to a persistent shared non-production
  environment (a database branch, or a separate hosting project such as a staging
  project whose database is that project's own production database), FO records `Applied at: <environment> <sha>`
  for the commit being pushed. When the push is rejected or the
  deploy is confirmed not to have run for that commit (the push's non-zero output,
  or the environment's own deploy record showing no deploy of it), FO replaces that
  one line with `Not applied: <environment> <sha> - <evidence>` and the migration is
  no longer frozen. Without that confirmation the line stays and the migration counts
  as applied. When FO dispatches verify and nothing was pushed for the task, FO
  records `Applied: none as of <candidate sha>`, so a task with neither line has a
  skipped record. A task with no `Migration:` line records no `Applied:` line.
- **POC marker.** FO presents the `boundary-crossed: persistent-state` marker at the
  review stage; dev `verify` has no gate. Without `migrations-path:` a db task exits 2 and a POC is not guarded;
  `none` declares no migration files.
- **Collision.** When two tasks hold one migration number (`check` reports R3, R5 or R8 on
  the later candidate), the task whose migration is applied
  keeps it and the other, unapplied task renumbers, so no reset is needed. A migration
  counts as applied when its task has an `Applied at:` line or it is on the base branch;
  when both tasks are applied and neither is on the base branch, the one that merges
  first keeps the number. The renumbering task deletes its `Migration:` line, FO runs
  `reserve` again, and the task returns to build with the new number in its
  scope notes. When the renumbering task has an `Applied at:` line, its environment's
  database holds a migration no branch will carry, and FO holds for the Captain: a
  database branch is reset, and a shared non-production database that cannot be reset
  (a separate project's own database) is deleted and recreated by the Captain. FO then
  replaces the line with `Not applied: <environment> <sha> - database reset` so that
  `check` accepts the renumber. A branch database is reset through the provider's own API.
  This step is documented, not wrapped in a tool.

## Output

The guard commands' exit codes in the stage report and at the gate, and the reserved numbers in the task record.

## Good and bad

Good: "number_guards exit 0; ADR 0042 reserved before build".
Bad: a migration added by a POC task; a number taken because it looked free.
