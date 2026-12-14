#!/usr/bin/env bash
# One line installs delegated-engineering for Claude Code, Blueprint (the blueprint command) and, when Paseo is here, its watcher panel:
#   curl -fsSL https://raw.githubusercontent.com/iamcxa/delegated-engineering/main/install.sh | bash
# Running it again updates what is installed. The default channel is de-next from stable. Set DE_CHANNEL=edge for de-edge from next.
# DE_REF=<tag or branch> pins the plugin and the panel to that revision; a plugin registered at another source is removed and added again.
# DE_PROJECT=<path of a project that adopted the workflows> rewrites its five workflow pages from the installed plugin.
# DE_NIGHTLY_PROJECT=<path of a project that adopted the learning workflow> also schedules its nightly pass at 01:00 (DE_TIMEZONE=<iana> overrides the host's zone, DE_NIGHTLY_PROVIDER=<provider>/<model> selects a MODELS.md cell, default medium Claude).
set -euo pipefail

repo=iamcxa/delegated-engineering
panel=watcher-activity

if ! command -v claude >/dev/null 2>&1; then
  echo "Claude Code (claude) is not on PATH; install it first: https://claude.com/claude-code" >&2
  exit 1
fi
# See docs/adr/0007-two-release-channels.md.
case "${DE_CHANNEL:-stable}" in
  stable) marketplace=de-next; other_marketplace=de-edge; channel_ref=stable ;;
  edge) marketplace=de-edge; other_marketplace=de-next; channel_ref=next ;;
  *) echo "DE_CHANNEL must be stable or edge" >&2; exit 1 ;;
esac
plugin="delegated-engineering@$marketplace"
source_ref=${DE_REF:-$channel_ref}

timer_label=com.iamcxa.delegated-engineering.edge-update
timer_tag=de-edge-update-timer
uid=$(id -u)
case "$(uname -s)" in
  Darwin)
    timer_file="$HOME/Library/LaunchAgents/$timer_label.plist"
    timer_log="$HOME/Library/Logs/delegated-engineering-edge-update.log"
    ;;
  Linux) timer_log="${XDG_STATE_HOME:-$HOME/.local/state}/delegated-engineering/edge-update.log" ;;
  *) timer_log= ;;
esac
timer_job() {
  python3 - "$1" "$2" <<'PY'
import shlex, sys
claude, path = sys.argv[1:]
q = shlex.quote
print("; ".join([
    f"export PATH={q(path)}",
    'echo "edge update $(date)"',
    f"{q(claude)} plugin marketplace update de-edge 2>&1",
    f"{q(claude)} plugin update delegated-engineering@de-edge --scope user 2>&1",
]))
PY
}
timer_install() {
  local job line
  job=$(timer_job "$(command -v claude)" "$PATH")
  case "$(uname -s)" in
    Darwin)
      mkdir -p "$(dirname "$timer_file")" "$(dirname "$timer_log")"
      python3 - "$timer_file" "$timer_label" "$job" "$timer_log" <<'PY'
import plistlib, sys
path, label, job, log = sys.argv[1:]
with open(path, "wb") as f:
    plistlib.dump({"Label": label, "ProgramArguments": ["/bin/sh", "-c", job], "StartInterval": 3600,
                   "StandardOutPath": log, "StandardErrorPath": log}, f)
PY
      launchctl bootout "gui/$uid/$timer_label" 2>/dev/null || true
      launchctl bootstrap "gui/$uid" "$timer_file"
      echo "Edge update timer: hourly, log $timer_log"
      printf 'To remove the timer by hand: launchctl bootout gui/%s/%s 2>/dev/null; rm -f %q\n' "$uid" "$timer_label" "$timer_file"
      ;;
    Linux)
      mkdir -p "$(dirname "$timer_log")"
      line=$(python3 - "$job" "$timer_tag" "$timer_log" <<'PY'
import shlex, sys
job, tag, log = sys.argv[1:]
text = f"0 * * * * /bin/sh -c {shlex.quote(job)} {tag} >> {shlex.quote(log)} 2>&1"
if "%" in text:
    sys.exit("a % in the timer line must be escaped for cron")
print(text)
PY
)
      current=$({ crontab -l 2>/dev/null || true; })
      { grep -v -F "$timer_tag" <<< "$current" || true; printf '%s\n' "$line"; } | crontab -
      echo "Edge update timer: hourly, log $timer_log"
      echo "To remove the timer by hand: crontab -l | grep -v -F $timer_tag | crontab -"
      ;;
    *) echo "No update timer for this system; run claude plugin update by hand." ;;
  esac
}
timer_remove() {
  case "$(uname -s)" in
    Darwin)
      if [ -e "$timer_file" ]; then
        launchctl bootout "gui/$uid/$timer_label" 2>/dev/null || true
        rm -f "$timer_file"
        echo "Removed the edge update timer."
      fi
      ;;
    Linux)
      current=$({ crontab -l 2>/dev/null || true; })
      if grep -q -F "$timer_tag" <<< "$current"; then
        { grep -v -F "$timer_tag" <<< "$current" || true; } | crontab -
        echo "Removed the edge update timer."
      fi
      ;;
  esac
}
registered=$(claude plugin marketplace list --json | python3 -c '
import json, sys
entry = next((e for e in json.load(sys.stdin) if e.get("name") == sys.argv[1]), None)
print("" if entry is None else (entry.get("repo") or "?") + "#" + (entry.get("ref") or ""))
' "$marketplace")
if [ -n "$registered" ] && [ "$registered" != "$repo#$source_ref" ]; then
  claude plugin marketplace remove "$marketplace"
  printf 'Removed marketplace %s. Reinstall its project-scope plugins and reapply saved plugin options.\n' "$marketplace"
fi
claude plugin marketplace add "$repo#$source_ref"
if [ "$marketplace" = de-edge ]; then
  # Claude Code has no command for auto-update; it reads autoUpdate on the entry in user settings.
  python3 - "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/settings.json" "$marketplace" <<'PY'
import json, sys
path, name = sys.argv[1:]
try:
    with open(path) as f:
        settings = json.load(f)
except FileNotFoundError:
    settings = {}
entry = settings.get("extraKnownMarketplaces", {}).get(name)
if entry is None:
    sys.exit(f"{name} is not declared in {path}; auto-update was not turned on.")
entry["autoUpdate"] = True
with open(path, "w") as f:
    json.dump(settings, f, indent=2)
    f.write("\n")
PY
fi
claude plugin marketplace update "$marketplace"
claude plugin install "$plugin"
claude plugin update --scope user "$plugin"

other_plugin="delegated-engineering@$other_marketplace"
other_installed=$(claude plugin list --json | python3 -c '
import json, sys
plugin = sys.argv[1]
entries = json.load(sys.stdin)
print("yes" if any(e.get("id") == plugin and e.get("scope") == "user" for e in entries) else "")
' "$other_plugin")
if [ -n "$other_installed" ]; then
  claude plugin uninstall "$other_plugin" --scope user
  printf 'Removed user-scope plugin %s.\n' "$other_plugin"
fi
if [ "$marketplace" = de-edge ]; then
  timer_install
else
  timer_remove
fi

user_install() {
  claude plugin list --json | python3 -c '
import json, os, shlex, sys
target, plugin = sys.argv[1:]
entries = [e for e in json.load(sys.stdin) if e["id"] == plugin]
if target and any(e["scope"] == "project" and os.path.realpath(e.get("projectPath", "")) == target for e in entries):
    sys.exit("A project-scope install in this project takes precedence over the updated one; no page or schedule was written.\n"
             "Remove it, then run this install again: cd " + shlex.quote(target)
             + " && claude plugin uninstall " + shlex.quote(plugin) + " --scope project")
paths = [e["installPath"] for e in entries if e["scope"] == "user"]
if not paths:
    sys.exit(f"claude plugin list shows no user-scope {plugin}; no page or schedule was written.")
print(paths[0])
' "$1" "$plugin"
}
installed=
if [ -n "${DE_PROJECT:-}" ]; then
  if ! target=$(cd "$DE_PROJECT" 2>/dev/null && pwd -P); then
    echo "DE_PROJECT is not a folder: $DE_PROJECT" >&2
    exit 1
  fi
  installed=$(user_install "$target")
  "$installed/bin/de" pages write "$target"
fi

if ! curl -fsSL "https://raw.githubusercontent.com/$repo/${BLUEPRINT_REF:-main}/product-map/install.sh" | bash; then
  echo "Blueprint was not installed; the rest continues." >&2
fi

if ! command -v paseo >/dev/null 2>&1; then
  echo "Paseo is not on PATH: the watcher panel was not installed."
  [ -z "${DE_NIGHTLY_PROJECT:-}" ] || echo "Paseo is not on PATH: the nightly pass was not scheduled; run it by hand (docs/learn/README.md, \"The nightly pass\")."
  exit 0
fi
scheduled() {
  local id seen
  for id in $(paseo schedule ls --all --json 2>/dev/null | awk -v n="\"name\": \"$1\"," '/"id": "/ { id = $2; gsub(/[",]/, "", id) } index($0, n) { print id }'); do
    seen=$(paseo schedule inspect "$id" --json 2>/dev/null) || continue
    if printf '%s\n' "$seen" | grep -Eq '^  "status": "active",?$' && printf '%s\n' "$seen" | grep -Fq "\"cwd\": \"$2\""; then
      if printf '%s\n' "$seen" | grep -Eq '"archiveOnFinish": false'; then return 2; fi
      return 0
    fi
  done
  return 1
}
nightly_status=0
if [ -n "${DE_NIGHTLY_PROJECT:-}" ]; then
  project=$(cd "$DE_NIGHTLY_PROJECT" 2>/dev/null && pwd) || project=
  installed=${installed:-$(user_install "")} || exit 2
  if ! seat=$("$installed/bin/de" dispatch model --role nightly ${DE_NIGHTLY_PROVIDER+"--override=$DE_NIGHTLY_PROVIDER"}); then
    echo "The nightly pass was not scheduled: the installed plugin refused the nightly selection." >&2
    nightly_status=2
  else
  fields=$(python3 -c '
import json, sys
data = json.load(sys.stdin)
print(data["provider"], data["settings"]["thinkingOptionId"], data["settings"]["modeId"])
' <<< "$seat") || exit 2
  read -r provider effort mode <<< "$fields"
  zone=${DE_TIMEZONE:-$(readlink /etc/localtime 2>/dev/null | sed -n 's|.*/zoneinfo/||p')}
  name="de-nightly-pass-$(basename "${project:-none}")"
  if [ -z "$project" ] || [ ! -f "$project/docs/learn/README.md" ]; then
    echo "DE_NIGHTLY_PROJECT is not a project with docs/learn/README.md: the nightly pass was not scheduled." >&2
  elif [ -z "$zone" ]; then
    echo "The host's time zone could not be read; set DE_TIMEZONE=<iana> to schedule the nightly pass." >&2
  elif scheduled "$name" "$project"; then
    echo "The nightly pass is already scheduled ($name)."
  elif [ $? -eq 2 ]; then
    echo "The existing schedule $name keeps its runs' workspaces open; no schedule was made. Replace it: paseo schedule delete <id> and run this install again." >&2
  elif ! paseo schedule create "Run the nightly pass of the learning workflow: load the delegated-engineering:learn skill and follow \"The nightly pass\" in docs/learn/README.md. Message nobody; the digest and any change at proposed are the result." \
      --cron "0 1 * * *" --timezone "$zone" --name "$name" --cwd "$project" --provider "$provider" --thinking "$effort" --mode "$mode" --archive-on-finish; then
    echo "The nightly pass was not scheduled; the rest continues." >&2
  fi
  fi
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

exit "$nightly_status"
