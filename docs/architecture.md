# Architecture

Delegated engineering is a method for building software with agents under one human, the Captain. Five Spacedock workflows (plan, dev, review, learn, council) carry work from intent to a merged, recorded change; `PROTOCOL.md` is the one-page agreement that binds them. It ships as a plugin with a small command (`bin/de`), scripts and hooks.

This page is the baseline: what the trunk is, one chapter per area. Start here, then read the chapter that governs the paths you change.

## Chapters

| Chapter | Governs |
| --- | --- |
| [Workflows](architecture/workflows.md) | the five workflows, their stages in order, how a task moves between them, who decides what, and the skills that enter them |
| [The `de` command](architecture/de-command.md) | `bin/de`, its subcommands and exit codes, and what a change to each must keep |
| [Scripts and hooks](architecture/scripts-and-hooks.md) | the programs under `scripts/` the workflows call, what each must keep, and `hooks/` |
| [Adoption](architecture/adoption.md) | the plugin layout, what a project copies, code repository versus records, extensions, versions and release |

## How this baseline is kept

These are the owner's rules for the baseline. Nothing enforces them yet, and nothing yet matches a change to a chapter by machine.

- A chapter is updated after the change it describes is merged, by a worker that did not build the change.
- A change that departs from what a chapter rules is decided first, through a decision record in [`docs/adr/`](adr/), and then the chapter is updated.
- Each chapter lists the paths it governs under `claims:` in its front matter.
- Each chapter ends with `## Checks`: commands that print what the chapter says.

## Not covered yet

No chapter claims these top-level areas: `product-map/`, `paseo-plugin/`, `watcher/` beyond its skill, `extensions/*/skills/`, `docs/adr/`.
