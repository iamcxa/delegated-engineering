# Architecture

Delegated engineering is a method for building software with agents under one human, the Captain: four workflows form one loop from intent to a merged, recorded change, a fifth, the council, rules the questions that are not his, and one-page `PROTOCOL.md` binds them all. This page is the way in: where each thing is, then three pictures.

## Where things are

| Looking for | Open |
| --- | --- |
| the agreement every page and skill is bound by | [`PROTOCOL.md`](../PROTOCOL.md) |
| which model does which job | [`MODELS.md`](../MODELS.md) |
| a workflow's own page and skills | `workflows/<w>/` (plan, dev, review, learn, council) |
| the five workflows side by side: stages, loops, who decides what | [reference/workflows.md](reference/workflows.md) |
| `bin/de`: each subcommand, its exit codes, what a change must keep | [reference/de-command.md](reference/de-command.md) |
| the programs under `scripts/`, the hooks, who calls whom | [reference/scripts-and-hooks.md](reference/scripts-and-hooks.md) |
| how a project adopts the plugin; versions and release | [reference/adoption.md](reference/adoption.md) |
| rulings in force (decision records) | [`docs/adr/`](adr/) |
| what each closed task cost and taught | [`LEARNING.md`](../LEARNING.md) |
| how the reference pages are kept, and what no page covers yet | [reference/README.md](reference/README.md) |

Each arrow in the pictures below is proved by the checks in the reference pages.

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

Four workflows form one loop: work enters at `plan`, becomes dev tasks, is reviewed and merged, and ends as a learning entry; an accepted change of the method comes back as a plan, or as a dev task when it is one line. A review can also be entered with no dev task. The council is three models of three families that rule the questions PROTOCOL does not keep the Captain's. The Captain decides at the three gates (`try` in plan, `scope` in dev, `proposed` in learn when PROTOCOL keeps it his) and on what PROTOCOL keeps first-hand. The stage order and the loops inside each workflow are only in [workflows](reference/workflows.md).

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

Among these boxes the arrows only point down. Hooks reach outside tools only through a program; pages and skills may also call them directly. What starts the callers is not drawn: the agent host runs the hooks, and CI and the git pre-push hook run `bin/de` and the scripts. `bin/de` and `scripts/` call each other (`learn.py` runs `de check rulings`; `de check map` and `de progress` run `scripts/de_map.mjs`). Detail: [workflows](reference/workflows.md) for the pages and skills, [the `de` command](reference/de-command.md), [scripts and hooks](reference/scripts-and-hooks.md).
