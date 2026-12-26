# Workflow editor

Embed a visual editor for workflow README files in a web page. Give it Markdown for one or more workflows. It returns edited Markdown when someone saves. A workflow README lists stages in its front matter and describes each stage in a Markdown section. Your product owns the files, permissions and storage.

## Install

From your project, or from an empty folder for the example below, run:

```sh
npm install spacedock-workflow-editor
```

From your project, run `npm install /path/to/editor-archive.tgz` using the actual path and filename of the archive. The package has no runtime dependencies and runs no install scripts. In a project with a bundler, import `mountWorkflowEditor` by package name. The browser-only example uses an import map to resolve that same name.

## Try it

**1.** Save this as `article.md`:

```markdown
---
commissioned-by: spacedock@0.1
entity-type: article
entity-label: article
id-style: slug
stages:
  defaults:
    worktree: false
    concurrency: 2
  states:
    - name: outline
      initial: true
    - name: draft
    - name: edit
      feedback-to: draft
      rounds: 3
      fresh: true
    - name: published
      terminal: true
---

# Article workflow

One article moves from an outline to publication.

## Stages

### `outline`

Agree what the article says and who it is for.

- **Inputs:** a topic and the reader it serves.
- **Outputs:** an outline with one claim per section.
- **Good:** each section answers one question the reader has.
- **Bad:** a list of topics with no claim.

### `draft`

Write the full article from the outline.

- **Inputs:** the approved outline.
- **Outputs:** a complete draft.
- **Good:** the first paragraph gives the answer.
- **Bad:** claims with no source.

### `edit`

Check the draft against the outline and its sources.

- **Inputs:** the draft.
- **Outputs:** a verdict, with each fault quoted.
- **Good:** every claim was checked.
- **Bad:** comments on style only.

### `published`

The article is live.
```

**2.** Save this as `index.html`, run `python3 -m http.server 8000 --bind 127.0.0.1`, and open `http://127.0.0.1:8000`:

```html
<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Workflow editor</title>
<script type="importmap">
  {"imports":{"spacedock-workflow-editor":"./node_modules/spacedock-workflow-editor/dist/editor.mjs"}}
</script>
<style>html, body { margin: 0; height: 100% } #editor { height: 100vh }</style>
<div id="editor"></div>
<script type="module">
  import { mountWorkflowEditor } from 'spacedock-workflow-editor';

  const path = 'docs/article/README.md';
  const text = await (await fetch('./article.md')).text();
  let current = { version: '1', pages: { [path]: text } };

  const editor = mountWorkflowEditor(document.querySelector('#editor'), {
    kind: 'paseo',
    language: 'en',
    canEdit: true,
    draftKey: 'article-demo',
    snapshot: current,

    async loadSkills() {
      return {
        complete: true,
        skills: [{ name: 'fact-check', description: 'Checks each claim against its source.', source: 'project' }],
      };
    },

    async reload() { return current; },

    async save({ base, pages }) {
      if (base.version !== current.version) return { status: 'stale', current };
      current = { version: String(Number(current.version) + 1), pages: { ...current.pages, ...pages } };
      console.log(current.pages[path]);
      return { status: 'saved', current };
    },
  });

  // Call editor.destroy() when your app removes the editor.
  window.addEventListener('beforeunload', event => { if (editor.pending()) event.preventDefault(); });
</script>
</html>
```

Open the `draft` stage, open the **Good · Full text** row, press **Edit**, then change the text and press **Save to file**. The new `README.md` appears in the browser console with only that line changed.

The example keeps its changes in memory until you reload the page.

## Connect it to your product

Mount once inside an element with an explicit height. Allow about 760 px of width for the desktop layout. Use `kind: 'paseo'` with `language: 'en'` for the plain English view. Set `canEdit: false` for a read-only view. Call `destroy()` when your app removes the editor. Use `pending()` before navigation to check for unsaved work or requests in flight.

The editor renders in a same-origin `about:blank` iframe using workflow content supplied by the host. The host’s Content Security Policy must allow the mounting JavaScript and the editor’s inline stylesheet and style attributes. Chrome and WebKit worked with `frame-src 'none'` because the editor loads no separate page. The sandbox restricts forms, popups and top-level navigation. Chrome warns that `allow-scripts` with `allow-same-origin` can let same-origin scripts escape the sandbox. The frame sets `script-src 'none'` to block its own scripts. Treat the frame as part of the host, without a security boundary between them.

- **Load.** Supply the original UTF-8 source in `snapshot.pages` under keys like `docs/article/README.md`, regardless of where you store it. Use `null` for an absent page. The version token can be any string your server uses to identify the complete snapshot. Use a stable `draftKey` per project to offer to restore unsaved edits after navigation.
- **Save.** Check permission and compare the base version on your server before writing. `save({ base, actions, pages })` receives the original snapshot, the ordered editing actions and the new text for each changed page. Apply the changes together and return `{ status: 'saved', current }` with the new complete snapshot.
- **Stale save.** If someone saved first, return `{ status: 'stale', current }` with the latest complete snapshot. Every stale reply pauses the save, even when the edits do not conflict. Press **Continue on the new file**, choose **Keep mine** or **Use theirs** for any text conflict, then press **Save to file** if edits remain.
- **Refused save.** Return `{ status: 'refused', kind, reason }`. The plain English view hides the host’s `reason` and uses the messages below. No code describes a host freeze or a lock unrelated to file permissions. For the generic message, use `other` or omit `kind`, and leave out `actionIndex`.
- **Failed request.** Throw when you cannot confirm the outcome. The editor keeps the draft and waits. Press **Read again** to call `reload()` and check whether the write landed. Confirming that you want to discard the draft also reloads.
- **Skills.** Optionally supply `loadSkills()` with names, descriptions and sources. Set `complete: true` only if all relevant sources were readable. Without a catalog, readers can pick a name the pages already use or type one. Open the added skill and fill in **When to use it**. The stage’s `skills:` in the README front matter stores a bare name, or `skill:` and `if:` for a name with usage text. Your product holds the skill files.

| Refusal `kind` | What the reader sees |
| --- | --- |
| `line-break` | Remove the line break. This field takes one line. |
| `comment` | This entry has a comment in the file. Edit the file to remove it. |
| `no-line` | Choose a return destination first. |
| `forward` | Choose an earlier stage for this return. |
| `taken` | That name is already in use or unavailable. |
| `gone` | The workflow or stage is missing. Read the pages again. |
| `clauses` | Check the section headings, code fences and working clauses. |
| `locked` | This file cannot be written. Check its permissions. |
| `node` | Writing requires Node.js 20.19.6 or later. |
| `tool` | The workflow writer is unavailable. |

For `other`, a missing `kind`, or an unrecognized code such as `freeze`, the view can show a field hint based on the zero-based `actionIndex`. For example, a rounds edit shows “Enter a whole number greater than zero.” Without an applicable hint it shows “The writer could not apply this change. Check the value and try again.” Avoid object-property names such as `constructor` as custom codes, which can make the view treat the reply as a failed request.

The package exports TypeScript types such as `EditorHost`, `Snapshot`, `SaveRequest`, `SaveReply` and `SkillCatalog`. The ESM subpath `spacedock-workflow-editor/writer` works without a browser. Use `batch({ pages, actions })` to apply the ordered actions without I/O, `read({ path, text })` to parse a workflow, and `problems(pages, workflow)` to list issues. Pass the workflow’s folder name under `docs/` as `workflow`. A refused batch throws with its zero-based action index.

## Limits and updates

Your product supplies storage and any export of skill files. The editor does not run workflow steps or offer custom colours, fonts or button labels. Its public API consists of the two documented entry points and their types.

Before 1.0, patch releases aim to preserve the public API within a minor version. Minor releases may change it. Pin an exact version if you want to review every update before accepting it. To upgrade, install the new version in the same project.
