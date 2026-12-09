# Architecture

Delegated engineering is a method for building software with agents under one human, the Captain: five workflows carry work from intent to a merged, recorded change, bound by one-page `PROTOCOL.md`. This page is three pictures; the detail is in the [reference pages](reference/README.md), and each arrow below is proved by the checks there.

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

## Flow

```mermaid
flowchart TB
  CAP(["the Captain"])
  any["any workflow"]
  plan -->|task cards| dev
  dev -->|opens a review| review
  review -->|fixes, or merged| dev
  dev -->|learning entry| learn
  learn -->|accepted change, as a task or a plan| plan
  learn -->|accepted change, as a task or a plan| dev
  any -->|a question that is not his| council
  council -->|ruling| any
  council -->|his or unavailable| CAP
  CAP -.->|gate: try| plan
  CAP -.->|gate: scope| dev
  CAP -.->|gate: proposed, if PROTOCOL keeps it his| learn
```

Work enters at `plan`, becomes dev tasks, is reviewed and merged, and ends as a learning entry that may start a change of the method; a review can also be entered with no dev task. The council is three models of three families that rule the questions PROTOCOL does not keep the Captain's. The Captain decides at the three gates (dotted) and on what PROTOCOL keeps first-hand. The stage order and the loops inside each workflow are only in [workflows](reference/workflows.md).
