# Architecture

Delegated engineering is a method for building software with agents under one human, the Captain. Five Spacedock workflows (plan, dev, review, learn, council) carry work from intent to a merged, recorded change; `PROTOCOL.md` is the one-page agreement that binds them. It ships as a plugin with a small command (`bin/de`), scripts and hooks. This page is pictures only; the detail is in the [reference pages](reference/).

## Structure

```mermaid
flowchart TB
  subgraph plugin["The plugin (this repository)"]
    PROTO["PROTOCOL.md, MODELS.md"]
    WF["workflows/&lt;w&gt;: workflow page and skills"]
    DE["bin/de"]
    SC["scripts/"]
    HK["hooks/hooks.json"]
    EX["extensions/"]
  end
  subgraph project["An adopting project"]
    PAGES["docs/&lt;w&gt;/README.md: copied pages"]
    CODE["the project's code"]
  end
  subgraph records["Records repository"]
    ST["docs/&lt;w&gt;/.spacedock-state: cards"]
  end
  subgraph outside["Outside tools"]
    SD["Spacedock"]
    GH["gh"]
    HOST["agent host"]
  end
  WF -->|copied to| PAGES
  PAGES -->|state: .spacedock-state| ST
  ST -.->|cards about work on| CODE
  HOST -->|loads| plugin
  HOST -->|runs| HK
  plugin -->|calls| SD
  plugin -->|calls| GH
```

The plugin supplies skills, `bin/de`, scripts and hooks; a project copies five workflow pages and keeps its cards in a separate records repository. Detail: [adoption](reference/adoption.md), [workflows](reference/workflows.md).

## Dependencies

```mermaid
flowchart LR
  PG["workflow pages and skills"] --> DE["bin/de"]
  PG --> SC["scripts/*.py"]
  PG --> SD["spacedock"]
  HK["hooks/hooks.json"] --> SC
  HK --> EXT["extensions/progress/sync.py"]
  SC -->|imports| SC
  SC --> SD
  SC --> GH["gh"]
  SC --> DE
  EXT --> SC
  EXT --> PP["paseo-progress"]
  DE --> GH
  DE --> PP
  DE --> MAP["scripts/de_map.mjs"]
  MAP --> BP["product-map/cli/blueprint.mjs"]
  CI[".github/workflows"] --> TESTS["scripts/test_*.py"]
  CI --> DE
  CI --> SD
```

An arrow means "calls or imports". Pages and skills call `de` subcommands and scripts; hooks call scripts and the progress extension; scripts call `spacedock` through `state_root.py`, `gh`, and `bin/de check rulings`. Detail: [the `de` command](reference/de-command.md), [scripts and hooks](reference/scripts-and-hooks.md).

## Flow

```mermaid
flowchart LR
  CAP(["the Captain"])
  subgraph plan
    P1[intent] --> P2[cut] --> P3{{try}} --> P4[filed]
  end
  subgraph dev
    D1{{scope}} --> D2[build] --> D3[verify] --> D4[review] --> D5[learn] --> D6[done]
    D3 -->|rejected| D2
  end
  subgraph review
    R1[intake] --> R2[review]
    R2 --> R4[closed]
    R2 --> R3[repair]
    R3 --> R1
  end
  subgraph learn
    L1{{proposed}} --> L2[trial] --> L3[closed]
  end
  subgraph council
    C1[frame] --> C2[check] --> C3[deliberate] --> C4[rule] --> C5[done]
  end
  P4 -->|task cards| D1
  D4 -->|opens| R1
  R3 -->|fixes| D2
  R4 -->|merged| D5
  D5 -->|entry in LEARNING.md| L1
  L1 -->|filed as a task| D1
  L1 -->|filed as a plan| P1
  L1 -->|asked_by learn/slug| C1
  Q["a question that is not his by PROTOCOL"] --> C1
  C5 -->|his or unavailable| CAP
  CAP -->|decides| P3
  CAP -->|decides| D1
  CAP -->|decides if PROTOCOL keeps it his| L1
```

Work enters at `plan`, becomes dev tasks, is reviewed and merged, and ends as a learning entry that may start a change of the method. The Captain decides at the three gates (hexagons) and wherever PROTOCOL keeps a decision his; the council rules the rest. Detail: [workflows](reference/workflows.md).

## How this baseline is kept

These are the owner's rules; nothing enforces them yet, and nothing yet matches a change to a reference page by machine.

- A reference page is updated after the change it describes is merged, by a worker that did not build the change.
- A change that departs from what a page rules is decided first through a decision record in [`docs/adr/`](adr/), then the page is updated.
- Each reference page lists the paths it governs under `claims:` and ends with `## Checks`.

## Not covered yet

No reference page claims `product-map/`, `paseo-plugin/`, `watcher/` beyond its skill, `extensions/*/skills/`, or `docs/adr/`.

## Checks

Run from the repository root.

1. `test -e PROTOCOL.md -a -e MODELS.md -a -e bin/de -a -e hooks/hooks.json -a -d workflows -a -d scripts -a -d extensions && echo ok` prints `ok`.
2. `grep -L '^state: .spacedock-state' workflows/*/workflow/README.md` prints nothing, and `ls docs/*/README.md` prints the five adopted pages.
3. Each of the 18 arrows of the dependency diagram has a line of code or configuration that proves it; the command below prints `edges found: 18 of 18` (the `SC --> SC` arrow is the `import learn` line of `scope_check.py`).

```
n=0; t=0; while IFS='@' read -r where what; do t=$((t+1)); if grep -rqF -- "$what" "$where"; then n=$((n+1)); else echo "missing: $where @ $what"; fi; done <<'EOF'
workflows@bin/de
workflows@scripts/learn.py
workflows@spacedock gate
hooks/hooks.json@scripts/learn.py
hooks/hooks.json@extensions/progress/sync.py
scripts/scope_check.py@import learn
scripts/state_root.py@SPACEDOCK_BIN
scripts/pr_comments.py@"gh"
bin/de_merge.py@'gh'
bin/de_check_map.py@de_map.mjs
scripts/de_map.mjs@blueprint.mjs
scripts/learn.py@bin/de
bin/de_rulings.py@paseo-progress
extensions/progress/sync.py@import state_root
extensions/progress/sync.py@"paseo-progress"
.github/workflows/ci.yml@unittest discover
.github/workflows/pr-title.yml@bin/de check title
.github/workflows/ci.yml@Install Spacedock
EOF
echo "edges found: $n of $t"
```

4. The stage order of the flow diagram: check 3 of [workflows](reference/workflows.md) prints the five stage lines, and check 4 prints the three gates `scope`, `proposed` and `try`.
5. The cross edges: `grep -c 'feedback-to: build' workflows/dev/workflow/README.md` prints `1`; `grep -c "opens a review of the task's pull request" workflows/dev/workflow/README.md` prints `1`; ``grep -c 'A new head returns to `intake`' workflows/review/workflow/README.md`` prints `1`; `grep -c 'spacedock new <task-slug> --workflow-dir' workflows/plan/workflow/README.md` prints `1`; `grep -c 'learn/<slug>' workflows/learn/workflow/README.md` prints `1`.
