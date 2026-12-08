#!/bin/zsh
set -eu
unsetopt BG_NICE

cd "${0:A:h:h}"
bin="${PREVIEW_PASEO_BIN:?Set PREVIEW_PASEO_BIN to the installed Paseo CLI}"
web_dist="${PREVIEW_WEB_DIST:?Set PREVIEW_WEB_DIST to the installed Paseo web distribution}"
port="${PREVIEW_PORT:-28743}"
[[ "$port" == <1024-65535> && -x "$bin" && -f "$web_dist/index.html" ]]
if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null; then
  print -u2 "Preview port is already in use."
  exit 1
fi

npm run typecheck
mkdir -p dist
runtime="$(mktemp -d "$PWD/dist/preview.XXXXXX")"
mkdir "$runtime/home" "$runtime/workspace"
git -C "$runtime/workspace" init --quiet
node preview/fixtures.mjs "$runtime/fixtures"
printf '{"pluginsEnabled":true}\n' > "$runtime/home/config.json"

if [[ "${PREVIEW_REAL_READ:-0}" == 1 ]]; then
  user_home="${PREVIEW_USER_HOME:?Set PREVIEW_USER_HOME to the home folder the daemon runs under}"
  [[ "$user_home" == /* && -d "$user_home" ]]
  [[ "$(cat "$user_home/.watcher-preview-home" 2>/dev/null)" == synthetic ]] || {
    print -u2 "Refusing $user_home: no synthetic marker (.watcher-preview-home)."
    exit 1
  }
  node preview/seed-real-read.mjs "$runtime"
  export HOME="$user_home"
else
  export WATCHER_PREVIEW_FIXTURES="$runtime/fixtures"
fi
export PASEO_LISTEN="127.0.0.1:$port" PASEO_RELAY_ENABLED=false PASEO_WEB_UI_ENABLED=true
export PASEO_WEB_UI_DIST_DIR="$web_dist" PASEO_VOICE_MODE_ENABLED=false PASEO_DICTATION_ENABLED=false
export PASEO_SERVICE_PROXY_ENABLED=false
export PASEO_HOME="$runtime/home"
export TZ=Asia/Singapore
base_url="http://127.0.0.1:$port"
nohup "$bin" daemon run --home "$runtime/home" < /dev/null > "$runtime/daemon.log" 2>&1 &
daemon_pid=$!
trap 'kill -TERM "$daemon_pid" 2>/dev/null || true' EXIT

for attempt in {1..80}; do
  kill -0 "$daemon_pid"
  curl --max-time 2 -fsS "$base_url/" > "$runtime/index.html" 2>/dev/null && break
  sleep 0.5
done
[[ -s "$runtime/index.html" ]]
lsof -nP -a -iTCP:"$port" -sTCP:LISTEN -Fpn | awk -v bind="n127.0.0.1:$port" '
  /^p/ { count++ }
  /^n/ { if ($0 != bind) bad = 1 }
  END { exit (count != 1 || bad) }
'
node preview/schedule-fixtures.mjs "$runtime/home"
"$bin" --home "$runtime/home" workspace create --isolation local --path "$runtime/workspace" --title 'Watcher preview' --json > "$runtime/workspace.json"
"$bin" --home "$runtime/home" plugin install "$PWD" --json > "$runtime/install.json"
"$bin" --home "$runtime/home" plugin ls --json > "$runtime/catalog.json"
node --input-type=module - "$runtime" "$base_url" "$daemon_pid" "$(git -C "$PWD" rev-parse HEAD)" "$([[ "${PREVIEW_REAL_READ:-0}" == 1 ]] && print -r -- "$HOME")" <<'JS'
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
const [runtime, url, pid, revision, userHome] = process.argv.slice(2);
writeFileSync(join(runtime, 'run.json'), JSON.stringify({ url, pid: Number(pid), revision, ...(userHome ? { userHome } : {}) }) + '\n');
console.log(JSON.stringify({ url, pid: Number(pid), revision, runtime, ...(userHome ? { userHome } : {}) }));
JS
trap - EXIT
