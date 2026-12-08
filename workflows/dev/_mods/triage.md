---
name: triage
description: Triage all open work when a card exists that the last triage did not see
version: 0.1.0
---

# Triage

A workflow mod. When the first officer reaches `startup` or `idle` and a card is open that the last report does not name, one fresh worker triages all open work (`delegated-engineering:triage`). Spacedock has no "card filed" hook point; these two are the earliest boundaries it has.

The check reads the open cards of `docs/dev` and `docs/plan` and the `Seen:` line of the report, `_triage/latest.md` in the folder where `spacedock status --boot --json` says `docs/dev` keeps its cards (its `entity_dir`: the state checkout under split root, the workflow folder inline; a folder of the other kind is ignored). It prints one `workflow/slug` per open card (status not terminal) the report does not name, and nothing when every open card is named. It runs `${SPACEDOCK_BIN:-spacedock}`. It exits 2 and prints why when it cannot read a workflow, or when Spacedock reports a workflow's state checkout missing (clone its `spacedock-state/<w>` branch into `docs/<w>/.spacedock-state`, README.md "Use in a project"); that is a failure, never "nothing new".

```bash
bin=${SPACEDOCK_BIN:-spacedock}
seen=
for w in dev plan; do
  [ -d "docs/$w" ] || continue
  boot=$("$bin" status --boot --json --workflow-dir "docs/$w" 2>/dev/null); status=$?
  if [ "$(printf '%s' "$boot" | jq -r '.error // empty' 2>/dev/null)" = state-checkout-missing ]; then
    echo "triage check failed: docs/$w keeps its cards in a state checkout that is not checked out; clone its branch there: git clone -b spacedock-state/$w <records repository> docs/$w/.spacedock-state (README.md, Use in a project)" >&2
    exit 2
  fi
  dir=$(printf '%s' "$boot" | jq -r 'select(.state_backend == "single-root" or .state_backend == "split-root") | .entity_dir | select(type == "string")' 2>/dev/null)
  if [ "$status" -ne 0 ] || [ -z "$dir" ]; then
    echo "triage check failed: docs/$w" >&2
    exit 2
  fi
  [ "$w" = dev ] && seen=$(sed -n 's/^Seen: //p' "$dir/_triage/latest.md" 2>/dev/null | tr -d '\r')
  ended=$(awk '/^ *- name:/{n=$3} /^ *terminal: true/{print n}' "docs/$w/README.md")
  json=$("$bin" status --workflow-dir "docs/$w" --fields slug,status --json) || { echo "triage check failed: docs/$w" >&2; exit 2; }
  rows=$(printf '%s' "$json" | jq -r '.entities[] | [.status, .slug] | @tsv') || { echo "triage check failed: docs/$w" >&2; exit 2; }
  while IFS=$'\t' read -r st s; do
    [ -n "$s" ] || continue
    case $'\n'"$ended"$'\n' in *$'\n'"$st"$'\n'*) continue ;; esac
    case " $seen " in *" $w/$s "*) ;; *) echo "$w/$s" ;; esac
  done <<< "$rows"
done
```

## Hook: startup

Run the check once. If it prints a card, dispatch one triage worker as below. If it prints nothing, dispatch nothing. If it exits 2, report that to the captain and dispatch nothing.

## Hook: idle

Run the check once. Same rule as `startup`. A triage worker already dispatched in this session and not yet returned counts as the triage for every card the check prints now: dispatch no second one.

## Dispatch

One worker, in the background: `subagent_type: general-purpose`, `model: sonnet`. Its prompt is `Skill(skill="delegated-engineering:triage")`, then the printed cards as "new since the last report", then the report path: `_triage/latest.md` under the `entity_dir` that `spacedock status --boot --json --workflow-dir docs/dev` reports. If the skill is not registered (an installed plugin older than the skill), the prompt instead says: read the file this block prints and follow it as the skill. The plugin's copy is used if it exists, else this repository's.

```bash
for f in "$HOME"/.claude/plugins/cache/*/delegated-engineering/*/workflows/dev/skills/triage/SKILL.md workflows/dev/skills/triage/SKILL.md; do
  [ -f "$f" ] && { echo "$f"; exit 0; }
done
echo "no triage skill file found" >&2; exit 1
```

When it returns, do what the skill's "After the report" says.
