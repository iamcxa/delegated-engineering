# Writing an ADR

For an agent that has reached home 5 in `SKILL.md`.

1. Only a person's ruling is an ADR, in the person's own words (the `**Words:**` line). No words, no ADR: ask the coordinator.
2. The number is the one the task reserved (`ADR: NNNN` in its `## Number guards` section), or, in a repo whose tasks reserve none, the one `## Where the tools are` gives. Invent none otherwise; ask the coordinator.
3. Write one file `<adr-path>/NNNN-short-title.md` (workflow `adr-path:`, default `docs/adr`) in the format of the ADR template.
4. If the ruling protects code that a later change could undo and the code does not explain, replace `**Protects:** none` with one line per file, `` - `path/from/repo/root` — where in the file the choice sits ``, and add a comment line `see <adr-path>/NNNN-short-title.md` (this ADR's own file) at each such site, in the file's comment syntax. Keep `none` when no code is protected. The pointer says a ruling governs here; the reason stays in the ADR.
5. If your ADR supersedes one that lists files, list those it still protects and change each pointer to the new ADR; the linter fails while a listed file points at a superseded one.
6. Check it with the ADR linter, requiring that number; it also checks that each listed file exists and carries the pointer. Report a non-zero exit; do not work around it.
7. In a repo that runs delegated-engineering the coordinator reserves numbers with the number reserver. You do not run it.

## Where the tools are

This plugin ships the ADR template and the ADR linter. `<plugin>` is the plugin that holds this skill: the folder two levels above this file's folder, the one that holds `skills/`; take it from the path you read this file at, not from a search.

- ADR template: `<plugin>/references/adr-template.md`
- ADR linter: `python3 <plugin>/scripts/adr_lint.py <adr-path> --require NNNN`
- Number reserver, only in a repo that runs delegated-engineering: `python3 <package>/scripts/number_guards.py reserve --kind adr --workflow-dir <workflow-dir> --repo <repo> --task <task>`

Numbering: where no number was reserved for you, one writer at a time adds an ADR, and its number is one above the highest on the base branch; under delegated-engineering, the coordinator reserves it with `number_guards.py reserve`; ask for one.

Here `<package>` is the delegated-engineering root containing `extensions/adr` and `scripts/number_guards.py`.
