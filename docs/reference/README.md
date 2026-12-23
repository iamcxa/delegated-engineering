# Reference pages

The detail behind the [architecture pictures](../architecture.md). Each page below lists the paths it governs under `claims:` and ends with `## Checks`: commands that run the programs and tests the page names, each passing on its exit status, and a note of what no check covers.

| Page | Governs |
| --- | --- |
| [Assigned roles](entry.md) | standalone DE Core and the isolated Paseo entry trial |
| [Workflows](workflows.md) | the five workflows, their stages in order, the loops inside each, how a task moves between them, who decides what, and the skills that enter them |
| [The `de` command](de-command.md) | `bin/de`, its subcommands and exit codes, and what a change to each must keep |
| [Scripts and hooks](scripts-and-hooks.md) | the programs under `scripts/` the workflows call, who calls whom, what each must keep, and `hooks/` |
| [Adoption](adoption.md) | the plugin layout, what a project copies, code repository versus records, extensions, versions and release |

## How this baseline is kept

These are the owner's rules. The [documentation workflow](../docs/README.md) takes a stale page that reaches main anyway, one card per page and merged change; `de check docs` names the pages a change's claimed paths touch, and its verify reads them.

- A change's builder fixes, in the same pull request, each page its verify names (a sentence the change made false, or a fact it introduced that the page's own sections should state and do not). A page that is still stale when its change reaches main is updated by a worker that did not build the change.
- A change that departs from what a page rules is decided first through a decision record in [`docs/adr/`](../adr/), then the page is updated.
- Each page lists the paths it governs under `claims:` and ends with `## Checks`.

## Not covered yet

No page claims `product-map/`, the Fleet panel under `paseo-plugin/`, `blueprint-plugin/`, `watcher/` beyond its skill, `extensions/*/skills/`, or `docs/adr/`.
