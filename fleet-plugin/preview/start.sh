#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../.."
scratch="$PWD/.scratch"
if [[ -e "$scratch" ]]; then
  echo "Choose a fresh checkout, or use the existing preview under $scratch." >&2
  exit 1
fi
if lsof -nP -iTCP:48681 -sTCP:LISTEN -t >/dev/null; then
  echo "Port 48681 is already in use." >&2
  exit 1
fi

npm run typecheck --prefix fleet-plugin
export HOME="$scratch/home" PASEO_HOME="$scratch/paseo" PASEO_LISTEN=127.0.0.1:48681
mkdir -p "$HOME" "$PASEO_HOME" "$scratch/sample"
printf '*\n' > "$scratch/.gitignore"
web_dist="${FLEET_WEB_DIST:-/Applications/Paseo.app/Contents/Resources/app-dist}"
test -f "$web_dist/index.html"
node --input-type=module - "$web_dist" <<'JS'
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
writeFileSync(join(process.env.PASEO_HOME, 'config.json'), JSON.stringify({
  version: 1,
  pluginsEnabled: true,
  daemon: { listen: process.env.PASEO_LISTEN, relay: { enabled: false } },
  features: { webUi: { enabled: true, distDir: process.argv[2] },
    dictation: { enabled: false }, voiceMode: { enabled: false } },
}));
JS

# This local bootstrap command requires --home in Paseo 0.23.2.
paseo daemon start --home "$PASEO_HOME" --timeout 15
listener="$(lsof -anP -iTCP:48681 -sTCP:LISTEN -t)"
lsof -p "$listener" -Fn > "$scratch/listener.files"
grep -Fxq "n$PASEO_HOME/paseo.db" "$scratch/listener.files"
paseo --host 127.0.0.1:48681 plugin install "$PWD/fleet-plugin"
paseo --host 127.0.0.1:48681 plugin install "$PWD/fleet-plugin/preview/fixtures"
if [[ -n "${FLEET_PROGRESS_PLUGIN:-}" ]]; then
  paseo --host 127.0.0.1:48681 plugin install "$FLEET_PROGRESS_PLUGIN"
fi

workspace() {
  local folder="$1" title="$2"
  mkdir -p "$scratch/$folder"
  git -C "$scratch/$folder" init --quiet
  paseo --host 127.0.0.1:48681 workspace create --isolation local --path "$scratch/$folder" \
    --title "$title" --json > "$scratch/$folder.json"
}
workspace sample '樣品製作'
workspace finish '量測成品'
workspace frame '組裝外框'
node fleet-plugin/preview/seed.mjs "$scratch/sample" "$scratch/sample.json"
node fleet-plugin/preview/seed-agents.mjs
paseo --host 127.0.0.1:48681 host add ws://127.0.0.1:1 --label '離線測試機' --json > "$scratch/offline.json"
echo "Open http://localhost:48681/ and select Fleet. Supervisor PID is in $PASEO_HOME/paseo.pid."
