#!/usr/bin/env bash
# One line installs delegated-engineering for Claude Code, Blueprint (the blueprint command) and, when Paseo is here, its watcher panel:
#   curl -fsSL https://raw.githubusercontent.com/iamcxa/delegated-engineering/main/install.sh | bash
# Running it again updates what is installed. DE_REF=<tag or commit> selects the panel's revision.
set -euo pipefail

repo=iamcxa/delegated-engineering
panel=watcher-activity

if ! command -v claude >/dev/null 2>&1; then
  echo "Claude Code (claude) is not on PATH; install it first: https://claude.com/claude-code" >&2
  exit 1
fi
claude plugin marketplace add "$repo"
claude plugin marketplace update de-next
claude plugin install delegated-engineering@de-next
claude plugin update delegated-engineering@de-next

if ! curl -fsSL "https://raw.githubusercontent.com/$repo/${BLUEPRINT_REF:-main}/product-map/install.sh" | bash; then
  echo "Blueprint was not installed; the rest continues." >&2
fi

if ! command -v paseo >/dev/null 2>&1; then
  echo "Paseo is not on PATH: the watcher panel was not installed."
  exit 0
fi
source="git:$repo:paseo-plugin"
ref=(); [ -n "${DE_REF:-}" ] && ref=(--ref "$DE_REF")
current=$(paseo plugin ls "$panel" --json 2>/dev/null) || current=
has() { printf '%s\n' "$current" | grep -Eq "$1"; }
if has '^    "remote": "https://github\.com/iamcxa/delegated-engineering(\.git)?",?$' && has '^    "source": "git",?$'; then
  if [ ${#ref[@]} -gt 0 ]; then paseo plugin update "$panel" "${ref[@]}"; else paseo plugin update "$panel" --yes; fi
else
  previous=
  aside=$(printf '\001')
  if has '^        "kind": "directory",?$'; then
    raw=$(printf '%s\n' "$current" | sed -n 's/^    "path": "\(.*\)",$/\1/p' | head -n 1)
    # JSON escapes: an escaped backslash pair is set aside first, so "\\t" is a backslash and a t, never a tab.
    held=$(printf '%s' "$raw" | sed "s/\\\\\\\\/$aside/g")
    printf '%s' "$held" | grep -q '\\[^"/]' || previous=$(printf '%s' "$held" | sed -e 's/\\\(["/]\)/\1/g' -e "s/$aside/\\\\/g")
  fi
  if [ -n "$current" ]; then
    if has '^        "kind": "directory",?$' && [ ! -d "$previous" ]; then
      echo "The installed panel's folder could not be read back from Paseo, so it was left in place." >&2
      echo "Replace it by hand: paseo plugin remove $panel && paseo plugin install $source" >&2
      exit 1
    fi
    paseo plugin remove "$panel"
  fi
  if ! paseo plugin install "$source" ${ref[@]+"${ref[@]}"}; then
    if [ -n "$previous" ]; then
      echo "The GitHub install failed; putting back the panel from $previous" >&2
      paseo plugin install "$previous"
    fi
    exit 1
  fi
fi
paseo plugin logs "$panel" | tail -n 3
