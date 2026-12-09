# Architecture

Delegated engineering is a method for building software with agents under one human, the Captain. Five Spacedock workflows (plan, dev, review, learn, council) carry work from intent to a merged, recorded change. Spacedock is the outside tool that keeps the cards and gates of a workflow; the first officer is the agent that runs a workflow page for the Captain; the council is three models of three families that rule the questions PROTOCOL does not keep his. `PROTOCOL.md` is the one-page agreement that binds every page and skill. It ships as a plugin with a small command (`bin/de`), scripts and hooks. This page is pictures only; the detail is in the [reference pages](reference/).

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
  PROTO -->|binds| WF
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
flowchart TB
  PG["workflow pages and skills"] --> DE["bin/de"]
  PG --> SC["scripts/*.py"]
  PG --> SD["spacedock"]
  PG --> PP["paseo-progress"]
  PG --> GH["gh"]
  HK["hooks/hooks.json"] --> SC
  HK --> EXT["extensions/progress/sync.py"]
  SC -->|imports| SC
  SC --> SD
  SC --> GH
  SC --> DE
  EXT --> SC
  EXT --> PP
  DE --> GH
  DE --> PP
  DE --> MAP["scripts/de_map.mjs"]
  MAP --> BP["product-map/cli/blueprint.mjs"]
  MC["scripts/map_check.mjs"] --> MAP
  CI[".github/workflows"] --> TESTS["scripts/test_*.py"]
  CI --> DE
  CI --> SD
```

An arrow means "calls or imports". Pages and skills call `de` subcommands and scripts; hooks call scripts and the progress extension; pages call `gh` and `paseo-progress` directly; scripts call `spacedock` through `state_root.py`, `gh`, and `bin/de check rulings`. Detail: [the `de` command](reference/de-command.md), [scripts and hooks](reference/scripts-and-hooks.md).

## Flow

```mermaid
flowchart TB
  CAP(["the Captain"])
  E["a small change, a colleague's pull request, or existing comments"]
  subgraph plan
    direction LR
    P1[intent] --> P2[cut] --> P3{{try}} --> P4[filed]
    P3 -->|a guess fails| P2
  end
  subgraph dev
    direction LR
    D1{{scope}} --> D2[build] --> D3[verify] --> D4[review] --> D5[learn] --> D6[done]
    D3 -->|rejected| D2
  end
  subgraph review
    direction LR
    R1[intake] --> R2[review] --> R4[closed]
    R2 --> R3[repair]
    R3 --> R1
  end
  CAP -->|decides at try| plan
  plan -->|task cards| dev
  CAP -->|decides at scope| dev
  dev -->|review opens a review| review
  E -->|entered directly| review
  review -->|repair sends fixes to build| dev
  review -->|closed and merged: learn begins| dev
```

Work enters at `plan`, becomes dev tasks, is reviewed and merged. A review can also be entered with no task. The Captain decides at the gates (hexagons). Detail: [workflows](reference/workflows.md).

```mermaid
flowchart TB
  CAP(["the Captain"])
  A["the card that asked: plan, dev, review or learn"]
  DL["dev: learn stage"]
  subgraph learn
    direction LR
    L1{{proposed}} --> L2[trial] --> L3[closed]
  end
  subgraph council
    direction LR
    C1[frame] --> C2[check] --> C3[deliberate] --> C4[rule] --> C5[done]
  end
  DL -->|entry in LEARNING.md; the same Hurt or Skipped on two tasks, or the nightly pass| L1
  L1 -->|filed as a task| T["dev: scope"]
  L1 -->|filed as a plan| PI["plan: intent"]
  L1 -->|asked_by learn/slug| C1
  A -->|a question that is not his by PROTOCOL| C1
  C5 -->|ruled: the first officer acts| A
  C5 -->|his or unavailable| CAP
  CAP -->|decides if PROTOCOL keeps it his| L1
```

A learning entry can start one change of the method at a time; the council rules most questions, and a ruling returns to the card that asked. Detail: [workflows](reference/workflows.md).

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
3. Each of the 21 arrows of the dependency diagram has a line of code or configuration that proves it; the command below prints `edges found: 21 of 21` (the `SC --> SC` arrow is the `import learn` line of `scope_check.py`).

```
n=0; t=0; while IFS='@' read -r where what; do t=$((t+1)); if grep -rqF -- "$what" "$where"; then n=$((n+1)); else echo "missing: $where @ $what"; fi; done <<'EOF'
workflows@bin/de
workflows@scripts/learn.py
workflows@spacedock gate
workflows@paseo-progress question ask
workflows@gh pr view
hooks/hooks.json@scripts/learn.py
hooks/hooks.json@extensions/progress/sync.py
scripts/scope_check.py@import learn
scripts/state_root.py@SPACEDOCK_BIN
scripts/pr_comments.py@"gh"
bin/de_merge.py@'gh'
bin/de_check_map.py@de_map.mjs
scripts/de_map.mjs@blueprint.mjs
scripts/map_check.mjs@de_map.mjs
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

4. The stage order of the flow diagrams: check 3 of [workflows](reference/workflows.md) prints the five stage lines, and check 4 prints the three gates `scope`, `proposed` and `try`.
5. The cross edges: `grep -c 'feedback-to: build' workflows/dev/workflow/README.md` prints `1`; `grep -c "opens a review of the task's pull request" workflows/dev/workflow/README.md` prints `1`; ``grep -c 'A new head returns to `intake`' workflows/review/workflow/README.md`` prints `1`; `grep -c 'spacedock new <task-slug> --workflow-dir' workflows/plan/workflow/README.md` prints `1`; `grep -c 'learn/<slug>' workflows/learn/workflow/README.md` prints `1`; `grep -c 'feedback-to: cut' workflows/plan/workflow/README.md` prints `1`; ``grep -c 'the same `Hurt:` or `Skipped:` appears' workflows/learn/skills/learn/SKILL.md`` prints `1`; ``grep -c '`ruled`: do what the choice says' workflows/council/skills/council/SKILL.md`` prints `1`; `grep -c 'It is entered four ways' workflows/review/workflow/README.md` prints `1`.
