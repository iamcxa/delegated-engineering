#!/usr/bin/env bash
# One line installs delegated-engineering for Claude Code and Codex (each that is on PATH), Blueprint (the blueprint command) and, when Paseo is here, the Watch side pane:
#   curl -fsSL https://raw.githubusercontent.com/iamcxa/delegated-engineering/main/install.sh | bash
# Running it again updates what is installed. The default channel is de-next from stable. Set DE_CHANNEL=edge for de-edge from next.
# DE_REF=<tag or branch> pins the plugin and the panel to that revision. A Claude Code marketplace registered at another source is replaced; for Codex the commands to do it are printed.
# DE_PROJECT=<path of a project that adopted the workflows> rewrites its five workflow pages from the installed plugin.
set -euo pipefail
# Read outside any function: inside one, a piped Bash may name `main` or the shell itself as the source.
script_file=${BASH_SOURCE[0]:-}

# Nothing runs until the last line calls main, and its braces keep a cut inside that line from running it.
main() {
repo=iamcxa/delegated-engineering
panel=watch

has_claude=; command -v claude >/dev/null 2>&1 && has_claude=1
has_codex=; command -v codex >/dev/null 2>&1 && has_codex=1
if [ -z "$has_claude$has_codex" ]; then
  echo "Neither Claude Code (claude) nor Codex (codex) is on PATH; install one of them and run this again." >&2
  exit 1
fi
missing=
for tool in git node npm python3 curl; do command -v "$tool" >/dev/null 2>&1 || missing="$missing $tool"; done
if [ -n "$missing" ]; then
  echo "Nothing was changed: these are not on PATH:$missing. Install them and run this again." >&2
  exit 1
fi
if ! node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 13) ? 0 : 1)'; then
  echo "Nothing was changed: node must be 22.13 or later; this is $(node --version)." >&2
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

if ! curl -fsSL "https://raw.githubusercontent.com/$repo/$source_ref/.claude-plugin/marketplace.json" 2>/dev/null |
  python3 -I -c 'import json, sys; sys.exit(json.load(sys.stdin).get("name") != sys.argv[1])' "$marketplace" 2>/dev/null; then
  echo "Nothing was changed: the marketplace file of $repo at $source_ref could not be read or does not name $marketplace." >&2
  exit 1
fi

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
  python3 -I - "$1" "$2" "${CLAUDE_CONFIG_DIR:-}" <<'PY'
import os, shlex, sys
claude, path, config = sys.argv[1:]
q = shlex.quote
print("; ".join([
    f"export PATH={q(path)}",
    *([f"export CLAUDE_CONFIG_DIR={q(os.path.abspath(config))}"] if config else []),
    'echo "edge update $(date)"',
    f"{q(claude)} plugin marketplace update de-edge 2>&1",
    f"{q(claude)} plugin update delegated-engineering@de-edge --scope user 2>&1",
]))
PY
}
# Sets `current` to the crontab. Only a user with no crontab reads as empty; any other failed read must not be written over.
read_crontab() {
  local errors
  errors=$(mktemp)
  if current=$(crontab -l 2>"$errors"); then :
  elif grep -q "no crontab for" "$errors"; then current=
  else
    cat "$errors" >&2
    rm -f "$errors"
    echo "The crontab could not be read, so the update timer was not changed." >&2
    return 1
  fi
  rm -f "$errors"
}
timer_install() {
  local job line
  job=$(timer_job "$(command -v claude)" "$PATH")
  case "$(uname -s)" in
    Darwin)
      mkdir -p "$(dirname "$timer_file")" "$(dirname "$timer_log")"
      python3 -I - "$timer_file" "$timer_label" "$job" "$timer_log" <<'PY'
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
      line=$(python3 -I - "$job" "$timer_tag" "$timer_log" <<'PY'
import shlex, sys
job, tag, log = sys.argv[1:]
text = f"0 * * * * /bin/sh -c {shlex.quote(job)} {tag} >> {shlex.quote(log)} 2>&1"
if "%" in text:
    sys.exit("a % in the timer line must be escaped for cron")
print(text)
PY
)
      read_crontab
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
      command -v crontab >/dev/null 2>&1 || return 0
      read_crontab
      if grep -q -F "$timer_tag" <<< "$current"; then
        { grep -v -F "$timer_tag" <<< "$current" || true; } | crontab -
        echo "Removed the edge update timer."
      fi
      ;;
  esac
}
other_plugin="delegated-engineering@$other_marketplace"
report() {
  local label=$1 before=$2 after=$3 version=$4 changed=$5
  if [ -z "$before" ]; then
    echo "$label: installed $plugin${version:+ $version}."
  elif [ "$before" != "$after" ]; then
    echo "$label: updated $plugin${version:+ to $version}."
  elif [ -n "$changed" ]; then
    echo "$label: $plugin $version is installed."
  else
    echo "$label: $plugin $version was already up to date; nothing changed."
  fi
}
claude_state() {
  claude plugin list --json | python3 -I -c '
import json, sys
for e in json.load(sys.stdin):
    if e.get("id") == sys.argv[1] and e.get("scope") == "user":
        print(e.get("version", ""), e.get("installPath", ""))
        break
' "$plugin"
}

claude_side() {
before=$(claude_state)
changed=
registered=$(claude plugin marketplace list --json | python3 -I -c '
import json, sys
entry = next((e for e in json.load(sys.stdin) if e.get("name") == sys.argv[1]), None)
print("" if entry is None else (entry.get("repo") or "?") + "#" + (entry.get("ref") or ""))
' "$marketplace")
if [ -n "$registered" ] && [ "$registered" != "$repo#$source_ref" ]; then
  # Removing a marketplace uninstalls every plugin that came from it, in every scope.
  lost=$(claude plugin list --json | python3 -I -c '
import json, shlex, sys
marketplace, own, profile = sys.argv[1:]
for e in json.load(sys.stdin):
    name, scope = e.get("id", ""), e.get("scope")
    if not name.endswith("@" + marketplace) or (scope == "user" and name == own):
        continue
    command = profile + "claude plugin uninstall " + shlex.quote(name) + " --scope " + str(scope)
    if scope != "user":
        command = "cd " + shlex.quote(e.get("projectPath", "?")) + " && " + command
    print("  " + command)
' "$marketplace" "$plugin" "$(assignments CLAUDE_CONFIG_DIR)")
  if [ -n "$lost" ]; then
    echo "Claude Code was left as it is: reaching $source_ref replaces the marketplace $marketplace, which would remove these installs. Run each line, run this installer again, then install those plugins again:" >&2
    printf '%s\n' "$lost" >&2
    return 1
  fi
  claude plugin marketplace remove "$marketplace"
  changed=1
  printf 'Removed marketplace %s. Reinstall its project-scope plugins and reapply saved plugin options.\n' "$marketplace"
fi
echo "Claude Code may try SSH first; a line saying that failed and HTTPS is being tried is not an error."
claude plugin marketplace add "$repo#$source_ref"
if [ "$marketplace" = de-edge ]; then
  # Claude Code has no command for auto-update; it reads autoUpdate on the entry in user settings.
  python3 -I - "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/settings.json" "$marketplace" <<'PY'
import json, os, shutil, sys, tempfile
path, name = sys.argv[1:]
path = os.path.realpath(path)
try:
    with open(path) as f:
        settings = json.load(f)
except FileNotFoundError:
    settings = {}
entry = settings.get("extraKnownMarketplaces", {}).get(name)
if entry is None:
    sys.exit(f"{name} is not declared in {path}; auto-update was not turned on.")
entry["autoUpdate"] = True
handle, new = tempfile.mkstemp(dir=os.path.dirname(path), prefix=".settings-")
try:
    with os.fdopen(handle, "w") as f:
        json.dump(settings, f, indent=2)
        f.write("\n")
    shutil.copymode(path, new)
    os.replace(new, path)
finally:
    if os.path.exists(new):
        os.unlink(new)
PY
fi
claude plugin marketplace update "$marketplace"
claude plugin install "$plugin"
claude plugin update --scope user "$plugin"

other_installed=$(claude plugin list --json | python3 -I -c '
import json, sys
plugin = sys.argv[1]
entries = json.load(sys.stdin)
print("yes" if any(e.get("id") == plugin and e.get("scope") == "user" for e in entries) else "")
' "$other_plugin")
if [ -n "$other_installed" ]; then
  claude plugin uninstall "$other_plugin" --scope user
  printf 'Removed user-scope plugin %s.\n' "$other_plugin"
  changed=1
fi
if [ "$marketplace" = de-edge ]; then
  timer_install
else
  timer_remove
fi
after=$(claude_state)
report "Claude Code" "$before" "$after" "${after%% *}" "$changed"
}

# The tree of one Codex plugin install, as a digest: on edge the version stays the same while the files change.
tree_digest() {
  python3 -I - "$1" <<'PY'
import hashlib, os, sys
digest, found = hashlib.sha256(), False
for folder, dirs, files in os.walk(sys.argv[1]):
    dirs[:] = sorted(d for d in dirs if d != ".git")
    for name in sorted(files):
        path = os.path.join(folder, name)
        if os.path.isfile(path):
            with open(path, "rb") as f:
                digest.update(os.path.relpath(path, sys.argv[1]).encode() + b"\0" + hashlib.sha256(f.read()).digest())
            found = True
print(digest.hexdigest() if found else "")
PY
}
codex_has() {
  local list
  list=$(codex plugin list --json) || return
  python3 -I -c '
import json, sys
print("yes" if any(e.get("pluginId") == sys.argv[2] for e in json.loads(sys.argv[1])["installed"]) else "")
' "$list" "$1"
}
codex_disabled() {
  local list
  list=$(codex plugin list --json) || return
  python3 -I -c '
import json, sys
print("yes" if any(e.get("pluginId") == sys.argv[2] and e.get("enabled") is False for e in json.loads(sys.argv[1])["installed"]) else "")
' "$list" "$1"
}
# NAME=value for each named variable that is set, a folder made absolute, for a command printed to be run elsewhere.
assignments() {
  local name value
  for name in "$@"; do
    value=${!name:-}
    [ -n "$value" ] || continue
    case $name in DE_CHANNEL | DE_REF) ;; *) [[ $value = /* ]] || value=$PWD/$value ;; esac
    printf '%s=%q ' "$name" "$value"
  done
}
# The installer command that repeats this run, from any folder and with the same settings.
rerun_line() {
  local settings
  settings=$(assignments DE_CHANNEL DE_REF DE_PROJECT CODEX_HOME CLAUDE_CONFIG_DIR)
  if [ -f "$script_file" ]; then
    printf '%sbash %q\n' "$settings" "$(cd "$(dirname "$script_file")" && pwd -P)/$(basename "$script_file")"
  else
    printf 'curl -fsSL https://raw.githubusercontent.com/%s/main/install.sh | %sbash\n' "$repo" "$settings"
  fi
}
codex_conflict() {
  echo "Codex was left as it is: the marketplace $marketplace is registered from another source or ref. To replace it, run these two lines; settings recorded for that marketplace go with the removal:" >&2
  printf '  %scodex plugin marketplace remove %s\n  %s\n' "$(assignments CODEX_HOME)" "$marketplace" "$(rerun_line)" >&2
}
codex_upgrade() {
  local out
  out=$(codex plugin marketplace upgrade "$marketplace" --json) || return
  python3 -I -c 'import json, sys; sys.exit(1 if json.loads(sys.argv[1]).get("errors") else 0)' "$out" ||
    { printf '%s\n' "$out" >&2; return 1; }
}
codex_side() {
  before= changed=
  # Codex's add replaces some registrations without refusing, so the source is read first. The list names no ref:
  # a different ref is left to that refusal.
  listed=$(codex plugin marketplace list --json)
  if ! python3 -I -c 'import json, sys
sys.exit(any(m["name"] == sys.argv[2] and m.get("marketplaceSource", {}).get("source") != sys.argv[3] for m in json.loads(sys.argv[1])["marketplaces"]))' \
    "$listed" "$marketplace" "https://github.com/$repo.git"; then
    codex_conflict
    return 1
  fi
  installed_before=$(codex_has "$plugin")
  [ -z "$installed_before" ] || before=$(tree_digest "${CODEX_HOME:-$HOME/.codex}/plugins/cache/$marketplace/delegated-engineering")
  if ! out=$(codex plugin marketplace add "$repo" --ref "$source_ref" --json 2>&1); then
    if ! grep -q "already added from a different source" <<< "$out"; then
      printf '%s\n' "$out" >&2
      return 1
    fi
    codex_conflict
    return 1
  fi
  disabled=$(codex_disabled "$plugin")
  if ! out=$(codex_upgrade 2>&1); then
    printf '%s\n' "$out" >&2
    grep -q "git clone marketplace source timed out" <<< "$out" || return 1
    # The limit is fixed inside Codex; no setting raises it.
    echo "Codex: its own 30 second clone limit was reached; trying once more." >&2
    codex_upgrade
  fi
  out=$(codex plugin add "$plugin" --json)
  path=$(python3 -I -c 'import json, sys; print(json.loads(sys.argv[1])["installedPath"])' "$out")
  version=$(python3 -I -c 'import json, sys; print(json.loads(sys.argv[1])["version"])' "$out")
  other_installed=$(codex_has "$other_plugin")
  if [ -n "$other_installed" ]; then
    codex plugin remove "$other_plugin" >/dev/null
    printf 'Codex: removed plugin %s.\n' "$other_plugin"
    changed=1
  fi
  after=$(tree_digest "$(dirname "$path")")
  if [ -n "$disabled" ]; then
    echo "Codex: $plugin was disabled and this run turned it on again; disable it again in Codex if you want it off."
    changed=1
  fi
  report Codex "$before" "$after" "$version" "$changed"
  if [ "$marketplace" = de-edge ]; then
    echo "Codex: this installer sets up no automatic update for Codex; run it again to update."
  fi
  printf '%s\n' "$path" > "$codex_path_file"
}

failed=
codex_path_file=$(mktemp)
finish() {
  status=$?
  rm -f "$codex_path_file"
  if [ -n "$failed" ]; then
    echo "Failed: $failed. See the error above, then run this again." >&2
    exit 1
  fi
  if [ "$status" = 0 ]; then
    local run=blueprint
    command -v blueprint >/dev/null 2>&1 || run=$(printf '%q' "$(cd "${BLUEPRINT_BIN:-$HOME/.local/bin}" && pwd -P)/blueprint")
    echo "Next: start a new session in your project."
    echo "Ask first: \"Use the blueprint command ($run --help) to cut <what you want built> into goals, bets and pieces.\""
  fi
  exit "$status"
}
trap finish EXIT
claude_ok= codex_ok=
if [ -n "$has_claude" ]; then
  set +e; (set -e; claude_side); status=$?; set -e
  if [ "$status" = 0 ]; then claude_ok=1; else failed="Claude Code"; echo "Claude Code: failed." >&2; fi
else
  echo "Claude Code: skipped (claude is not on PATH)."
fi
if [ -n "$has_codex" ]; then
  set +e; (set -e; codex_side); status=$?; set -e
  if [ "$status" = 0 ]; then codex_ok=1; else failed="${failed:+$failed and }Codex"; echo "Codex: failed." >&2; fi
else
  echo "Codex: skipped (codex is not on PATH)."
fi

user_install() {
  claude plugin list --json | python3 -I -c '
import json, os, shlex, sys
target, plugin, profile = sys.argv[1:]
entries = [e for e in json.load(sys.stdin) if e["id"] == plugin]
if target and any(e["scope"] == "project" and os.path.realpath(e.get("projectPath", "")) == target for e in entries):
    sys.exit("A project-scope install in this project takes precedence over the updated one; no page or schedule was written.\n"
             "Remove it, then run this install again: cd " + shlex.quote(target)
             + " && " + profile + "claude plugin uninstall " + shlex.quote(plugin) + " --scope project")
paths = [e["installPath"] for e in entries if e["scope"] == "user"]
if not paths:
    sys.exit(f"claude plugin list shows no user-scope {plugin}; no page or schedule was written.")
print(paths[0])
' "$1" "$plugin" "$(assignments CLAUDE_CONFIG_DIR)"
}
if [ -n "${DE_PROJECT:-}" ] && [ -n "$claude_ok$codex_ok" ]; then
  if ! target=$(cd "$DE_PROJECT" 2>/dev/null && pwd -P); then
    echo "DE_PROJECT is not a folder: $DE_PROJECT" >&2
    exit 1
  fi
  if [ -n "$claude_ok" ]; then installed=$(user_install "$target"); else installed=$(cat "$codex_path_file"); fi
  "$installed/bin/de" pages write "$target"
fi

if ! curl -fsSL "https://raw.githubusercontent.com/$repo/${BLUEPRINT_REF:-main}/product-map/install.sh" | bash; then
  echo "Blueprint was not installed; the rest continues." >&2
  failed="${failed:+$failed and }Blueprint"
fi

if ! command -v paseo >/dev/null 2>&1; then
  echo "Paseo is not on PATH: Watch was not installed."
  exit 0
fi
source="git:$repo:watch-plugin"
ref=(); [ -n "${DE_REF:-}" ] && ref=(--ref "$DE_REF")
# Do not start Watch alongside an older pane or remove one we cannot restore.
plugins=$(paseo plugin ls --json) || { echo "Cannot list Paseo plugins. Watch was not installed." >&2; exit 1; }
legacy=$(printf '%s\n' "$plugins" | python3 -I -c '
import json, os, re, sys
try:
    entries = json.load(sys.stdin)
except ValueError:
    sys.exit("Cannot read the Paseo plugin list.")
if not isinstance(entries, list) or not all(isinstance(item, dict) for item in entries):
    sys.exit("Cannot read the Paseo plugin list.")
old = [item for item in entries if item.get("id") == "watcher-activity"]

def editor_only(item):
    # Both versions share an ID. Only a readable folder can rule out the old pane.
    path = item.get("path")
    if not isinstance(path, str) or not os.path.isabs(path):
        return False
    try:
        return "client" not in os.listdir(path) or "panel.tsx" not in os.listdir(os.path.join(path, "client"))
    except (OSError, ValueError):
        return False

if all(editor_only(item) for item in old):
    sys.exit(0)
item = old[0]
install = item.get("installation") or {}
identity = install.get("identity") or {}
remote = identity.get("remote", item.get("remote", ""))
repo = sys.argv[1]
if (len(old) != 1 or identity.get("kind", item.get("source")) != "git"
        or identity.get("pluginPath", "paseo-plugin") != "paseo-plugin"
        or remote.removesuffix(".git") not in ("https://github.com/" + repo, "git@github.com:" + repo, "ssh://git@github.com/" + repo)):
    sys.exit("Left watcher-activity from another source in place. If it includes the old side pane, do not use both panes together.\n"
             "To switch, run paseo plugin remove watcher-activity and rerun the installer.")
revision = item.get("commit") or install.get("currentRevision")
if not isinstance(revision, str) or not re.fullmatch("[a-fA-F0-9]{40}", revision):
    sys.exit("No recorded commit for watcher-activity. Left it in place and skipped Watch.")
print(revision + (":disabled" if item.get("enabled") is False else ""))
' "$repo")
current=$(printf '%s\n' "$plugins" | python3 -I -c '
import json, os, sys
watch = [item for item in json.load(sys.stdin) if item.get("id") == sys.argv[1]]
if not watch:
    sys.exit(0)
if len(watch) != 1:
    sys.exit("More than one Watch installation. Check paseo plugin ls before retrying.")
item = watch[0]
identity = (item.get("installation") or {}).get("identity") or {}
if identity.get("kind") == "directory" or item.get("source") == "directory":
    path = item.get("path")
    if not isinstance(path, str) or not path.isprintable() or not os.path.isabs(path) or not os.path.isdir(path):
        sys.exit("Cannot restore Watch from its folder. No plugin was removed.\n"
                 "Restore the folder or run paseo plugin remove watch and rerun the installer.")
    print(path)
elif item.get("source") == "git" and item.get("remote") in (sys.argv[2], sys.argv[2] + ".git"):
    print("update")
else:
    print("replace")
' "$panel" "https://github.com/$repo")
remove_former_pane() {
  if [ -n "$legacy" ]; then
    echo "Replacing watcher-activity with Watch. The workflow editor is available separately in paseo-plugin."
    paseo plugin remove watcher-activity
  fi
}
if [ "$current" = update ]; then
  remove_former_pane
  if [ ${#ref[@]} -gt 0 ]; then paseo plugin update "$panel" "${ref[@]}"; else paseo plugin update "$panel" --yes; fi
else
  if [ -n "$current" ]; then
    paseo plugin remove "$panel"
  fi
  remove_former_pane
  if ! paseo plugin install "$source" ${ref[@]+"${ref[@]}"}; then
    if [ -n "$legacy" ]; then
      restore=(paseo plugin install "git:$repo:paseo-plugin" --ref "${legacy%:disabled}")
      echo "Watch install failed. Restoring watcher-activity with this command:" >&2
      echo "${restore[*]}" >&2
      if [[ "$legacy" == *:disabled ]]; then echo "paseo plugin disable watcher-activity" >&2; fi
      if "${restore[@]}"; then
        if [[ "$legacy" == *:disabled ]]; then
          paseo plugin disable watcher-activity || echo "Could not disable the restored plugin. Retry the disable command above." >&2
        fi
      else
        echo "Restore failed. Retry the commands above." >&2
      fi
    fi
    if [[ "$current" == /* ]]; then
      printf 'The Watch install failed. Restoring the local folder with this command:\npaseo plugin install %q\n' "$current" >&2
      paseo plugin install "$current" || echo "Restore failed. Retry the command above." >&2
    fi
    exit 1
  fi
fi
paseo plugin logs "$panel" | tail -n 3
}
{ main "$@"; exit; }
