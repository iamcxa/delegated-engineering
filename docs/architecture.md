# Architecture

Where each part of delegated engineering lives and how the parts connect; the [README](../README.md) says what it is and how to install it.

## Where things are

| Looking for | Open |
| --- | --- |
| **The plugin (this repository)** | |
| the agreement every page and skill is bound by | [`PROTOCOL.md`](../PROTOCOL.md) |
| which model does which job | [`MODELS.md`](../MODELS.md) |
| one workflow's page and skills | `workflows/<w>/` (plan, dev, review, learn, council) |
| the five workflows side by side | [reference/workflows.md](reference/workflows.md) |
| what the `de` command does | `bin/`, [reference/de-command.md](reference/de-command.md) |
| what each script does, and the hooks | `scripts/`, `hooks/hooks.json`, [reference/scripts-and-hooks.md](reference/scripts-and-hooks.md) |
| optional joins to other tools | `extensions/` |
| rulings in force (decision records) | [`docs/adr/`](adr/) |
| what each closed task cost and taught | [`LEARNING.md`](../LEARNING.md) |
| what is not built | [`LATER.md`](../LATER.md) |
| **An adopting project** | |
| how a project adopts the plugin; versions and release | [reference/adoption.md](reference/adoption.md) |
| the workflow pages a project copied | `docs/<w>/README.md` in that project |
| **Records** | |
| the cards of plans, tasks, reviews, changes and questions | `docs/<w>/.spacedock-state`, usually a separate records repository |
| **This baseline** | |
| how the reference pages are kept, and what no page covers yet | [reference/README.md](reference/README.md) |

## The loop

```mermaid
flowchart LR
  P[plan: intent, cut, try] -->|tasks| D[dev: scope, build, verify, review, learn]
  D <-->|findings and verdict| R[review: intake, review, repair, closed]
  D -->|one entry per task in LEARNING.md| L[learn: proposed, trial, closed]
  L -->|an accepted change is planned and built like any work| P
  C[council: frame, check, deliberate, rule]
  P -.->|a question not his| C
  D -.-> C
  R -.-> C
  L -.-> C
```

The Captain decides at three gates: `try` in plan, `scope` in dev, and `proposed` in learn when PROTOCOL keeps it his. The stage order and the loops inside each workflow are in [workflows](reference/workflows.md).

## Structure

```mermaid
flowchart TB
  subgraph plugin["The plugin (this repository)"]
    direction LR
    PROTO["PROTOCOL.md, MODELS.md"]
    WF["workflow pages and skills"]
    PRG["bin/de, scripts/, hooks, extensions"]
    PROTO -->|binds| WF
  end
  subgraph project["An adopting project"]
    direction LR
    PAGES["docs/&lt;w&gt;/README.md: copied pages"]
    CODE["the project's code"]
    PAGES -.->|rules for work on| CODE
  end
  subgraph records["Records repository"]
    ST["cards: docs/&lt;w&gt;/.spacedock-state"]
  end
  plugin -->|workflow pages copied to| project
  project -->|cards kept in| records
```

The plugin supplies the rules, pages, skills and programs; a project copies five workflow pages and keeps its cards in a separate records repository, so a pull request carries code and method, not cards. Detail: [adoption](reference/adoption.md).

## Core entry and project records

The [standalone entry](reference/entry.md) resolves the agreement and role
from one pinned package. A trusted Paseo main-FO binding can also read a
separate private project record through the same Core brief as the terminal.
The brief relates explicit commitment revisions to outcomes, decisions and
current evidence. It has no dependency on the Fleet panel or watcher.

## Dependencies

```mermaid
flowchart TB
  subgraph callers["What starts things"]
    PG["workflow pages and skills"]
    HK["hooks"]
  end
  subgraph own["The plugin's own programs"]
    DE["bin/de"]
    SC["scripts/"]
    EXT["progress extension"]
  end
  subgraph outside["Outside tools"]
    SD["spacedock"]
    GH["gh"]
    PP["paseo-progress"]
  end
  callers -->|run| own
  own -->|call| outside
  PG -.->|also call directly| outside
```

Among these boxes the arrows only point down; what starts the callers (the agent host, CI, the git pre-push hook) is not drawn. Detail: [workflows](reference/workflows.md) for the pages and skills, [the `de` command](reference/de-command.md), [scripts and hooks](reference/scripts-and-hooks.md); the arrows are stated there, not proved by a check.
