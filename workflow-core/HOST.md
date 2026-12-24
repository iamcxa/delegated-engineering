# Workflow editor for Paseo and Review

Review is a web app where people read and comment on a briefing in a shared workspace called a Room.

Web hosts import `mountWorkflowEditor(element, host)` from the [editor package](README.md). Paseo uses the bundled editor from its own plugin tree. The element gives the screen its available width and height. Mount once per project or briefing. Call the returned `destroy()` when leaving. The screen owns its draft, selection, problems and conflict choices. See [the TypeScript interface](editor/host.ts).

Supply original UTF-8 page strings keyed by `docs/<workflow>/README.md`. Null denotes an absent page. The version is an opaque host token. Review supplies English, its permission, the previous version and step-addressed feedback. Paseo supplies system language and optional card totals by workflow and step. End states come from the pages.

On Save the screen sends its original snapshot, ordered actions and all changed pages. Review stores those changed pages together against the base version. Paseo applies the actions against the original page digests. On success return the complete new snapshot. Return stale with the latest complete snapshot if the base changed, or refused with a reason. A thrown error leaves the draft pending and requires a fresh read before retry. Feedback carries its own workflow, optional step and version.

Import `batch` from the package’s `/writer` entry for the browser writer. Pass {pages, actions}. It returns {pages} containing only changed page texts, or throws the same indexed refusal as the CLI writer. It performs no I/O. The same module exports `problems(pages, workflow)`, which returns a list of issues with `path`, `code` and optional details such as `stage` or `target`, including `unreadable-page` for a missing or unreadable page.

Call the mounted handle’s synchronous `pending()` before leaving a Room. It reports draft edits, unsent feedback and a save or feedback submission in progress.

Pass a stable `draftKey` for the briefing or project. The editor keeps pending actions and unsent feedback on this device under that key, offers to resume on return, and checks the saved base against the host snapshot before allowing a write.

Review sets `feedbackInRoom: true` when the Room has its own desktop column. The step panel then owns the short composer, and the phone retains the Feedback view. Supply `versionNumber` for a numeric version label when snapshot.version is opaque. Workflow titles come from the page title, then its main heading, then its directory name.

When a Room feedback card is pressed, call `handle.openStep(workflow, stage)`. Omit stage for the whole workflow. It returns false if the addressed place is absent, and preserves pending edits.

## Skills on a step

The optional `loadSkills(): Promise<SkillCatalog>` runs after the first draw. Return `{skills, complete}`. Each skill is `{name, description, source}` with plain text and a source of `project`, `plugin` or `user`. Supply one row per name, preferring project, then plugin, then user. Use `complete: true` only when every source for the current machine and project was readable. Without the callback, or on failure, the picker still offers names from all the loaded pages and accepts a typed name. Only complete catalogs enable the missing and user-only notes. A catalog may include `uncertainNames: string[]` for individual unreadable skill folders. These names receive neither note and are never added as guesses. Missing-skill notes identify the scopes that were searched. Loading the catalog never changes a page.

Review supplies its briefing names with `complete: false` and can set `allowSkillImport: true`. An editor can paste a SKILL.md or choose a file locally. The picker extracts the name and description into temporary suggestions. Selecting a host suggestion adds only its name. Selecting an imported suggestion starts an empty “When to use it” field with the first sentence of the description. The person can edit that text before saving. Imports accept UTF-8 text up to 256 KiB with a usable name. The import never sends file contents to the host or saves them in draft storage. Read-only views omit import.

Snapshots can list damaged files in `unreadable: {path, reason}[]`. Use `encoding`, `unreadable` or `parse` as the reason and supply every sound page as usual. A stale reply can include `changedPaths: string[]`. A refusal can identify its `path` and zero-based `actionIndex` when known. Review supplies a safe, human-readable sentence in `reason`. A save without a readable receipt throws. The screen names the attempted paths and calls `reload()` to reconcile them before another save.

Review may return the numeric version label in `Snapshot.versionNumber` when the version token is opaque. A confirmed read after a lost save reply advances the version and its comparison as a normal save does. An unreadable file in either snapshot is excluded from that comparison.
