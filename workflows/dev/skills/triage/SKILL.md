---
name: triage
description: Triage all open work into drop or park, needs a plan first, and ready now, group the ready items that touch different files, and publish the report. Use when a workflow mod dispatched you after a new card, or when the Captain asks what is ready.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Triage

Invocation: `delegated-engineering:triage`

The report is `_triage/latest.md` under the `entity_dir` of `spacedock status --boot --json --workflow-dir docs/dev` (the dispatch gives its path): the workflow folder inline, the state checkout under split root. Never choose between them by looking for a folder. Below, `<report>` is that path.

You are a fresh worker. You read, sort and report. You change no card, no file and no ticket except the report (`latest.md`), its link, and the source of one Progress ticket.

## Read

1. Every open card of `docs/dev` and `docs/plan`: `spacedock status --workflow-dir docs/dev --fields slug,status,title --json` (same for `docs/plan`), then each card's body and gate records.
2. The archived plans that name the open cards' tasks (`_archive` under the `entity_dir` that `spacedock status --boot --json --workflow-dir docs/plan` reports), `ROADMAP.md`, `LATER.md`, the open changes of `docs/learn` (its `entity_dir` the same way), the last five entries of `LEARNING.md`, and the previous `<report>` if it exists.

## Sort

Put every open card in one bucket. Each line names the card and cites the record that decides it: a line of the card, a `ROADMAP.md` row, a `LATER.md` item, a `LEARNING.md` entry, a `docs/learn` change. A card no record decides goes under "Needs a plan first" with "no record" as its citation.

- **Drop or park.** Its outcome is already delivered, replaced, stopped, or waits on something a record names. This bucket is your recommendation; he decides.
- **Needs a plan first.** It has no `## Scope` (a `## Scope` that only says "not scoped yet" counts as none, unless a record shows the card is a task of a plan he approved: then it is Ready now with `scope approved: no`), or its scope names more than one task, or a record says its approach is open.
- **Ready now.** Its outcome is clear enough to scope or build as one task. Mark each `scope approved: yes` when its gate record holds an `approve` resolution, else `scope approved: no`.

A card already past `scope` and running (a worktree, a build, a verify) is listed under "Running now", not in a bucket; it is there so the groups can avoid its files.

## Group

Split "Ready now" into groups that can run at the same time: two items are in one group only when the files they touch do not overlap, and they do not overlap a "Running now" card. List the files each item touches, from its scope; where the scope names none, read the repository and write "estimated". Items that share a file go in different groups, to run one after the other.

## Write

`<report>`, in this order:

```
# Triage <date>

Seen: <workflow>/<slug> <workflow>/<slug> ...   (every open card read, one line, space-separated; <workflow> is the folder under docs/, dev or plan)

## Running now
## Ready now
### Group 1 ... (item, scope approved: yes|no, files, record)
## Needs a plan first
## Drop or park
```

The `Seen:` line is what the mod's check reads; leave no open card off it.

Then publish it once: `rr publish <report>`, which prints the share link. Append a last line `Link: <share link>` to the file; the published copy is the report without that line. Commit only the report. Inline: `git add docs/dev/_triage/latest.md && git commit -m "triage: <date>" -- docs/dev/_triage/latest.md`. In a state checkout the report is not on `main`, and `spacedock state commit` takes a card's slug, not a report file, so commit by path: `git -C <entity_dir> add _triage/latest.md && git -C <entity_dir> commit -m "triage: <date>" -- _triage/latest.md`, then `git -C <entity_dir> push origin HEAD`. The state checkout is its own clone, so its `origin` is the records repository, not this code repository's; never push from the code checkout or name another remote. On a rejected push, `git -C <entity_dir> pull --rebase origin spacedock-state/dev` and push again; never force.

Where the host has the Paseo Progress panel (`paseo-progress show` works): if the dashboard shows a ticket titled `Triage`, run `paseo-progress ticket update <id> --source <share link>`; if it shows none and a run is open, run `paseo-progress ticket add "Triage" --estimate 5 --source <share link>`; if no run is open, start none and say so. Write nothing else there.

Report back: the buckets with counts, the groups, and the link.

## After the report

The first officer reads the report. For each "Ready now" item whose `scope approved` is yes, start it through `delegated-engineering:dev`, a group at a time, within each workflow's concurrency. For each "Ready now" item whose scope is not approved, put its scope to the Captain, one at a time. The other two buckets are told to him as a list; nothing in them is dropped, parked or planned without his word.
