#!/usr/bin/env bash
# One line installs Blueprint, the map tool, as the blueprint command:
#   curl -fsSL https://raw.githubusercontent.com/iamcxa/delegated-engineering/main/product-map/install.sh | bash
# Running it again updates it in place; local canvas rooms in its folder are kept.
# BLUEPRINT_REF=<branch, tag or commit> selects the revision; BLUEPRINT_HOME and BLUEPRINT_BIN move the folder and the command.
set -euo pipefail

repo=${BLUEPRINT_REPO:-https://github.com/iamcxa/delegated-engineering.git}
ref=${BLUEPRINT_REF:-main}
home=${BLUEPRINT_HOME:-$HOME/.local/share/blueprint}
bin=${BLUEPRINT_BIN:-$HOME/.local/bin}

for tool in git node npm; do
  command -v "$tool" >/dev/null 2>&1 || { echo "Blueprint needs $tool on PATH; install it first." >&2; exit 1; }
done
node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 13) ? 0 : 1)' \
  || { echo "Blueprint needs Node 22.13 or later; this is $(node --version)." >&2; exit 1; }

mkdir -p "$home" "$bin"
home=$(cd "$home" && pwd -P)
bin=$(cd "$bin" && pwd -P)
launcher="$bin/blueprint"
mark='BLUEPRINT_COMMAND=blueprint exec node'
ours=$(printf '#!/usr/bin/env bash\n%s %q "$@"' "$mark" "$home/product-map/cli/blueprint.mjs")
if [ -L "$launcher" ] || { [ -e "$launcher" ] && ! printf '%s\n' "$ours" | cmp -s - "$launcher"; }; then
  echo "$launcher exists and was not written by this installer; move it away, or set BLUEPRINT_BIN to another folder." >&2
  exit 1
fi

if [ ! -d "$home/.git" ]; then
  git clone -q --filter=blob:none --no-checkout "$repo" "$home"
  git -C "$home" sparse-checkout set product-map
fi
git -C "$home" fetch -q --depth 1 origin "$ref"
git -C "$home" checkout -q --detach FETCH_HEAD
(cd "$home/product-map" && npm_config_update_notifier=false npm ci --no-audit --no-fund --loglevel=error </dev/null)

new=$(mktemp "$bin/.blueprint.XXXXXX")
trap 'rm -f "$new"' EXIT
printf '%s\n' "$ours" > "$new"
chmod +x "$new"
mv -f "$new" "$launcher"

echo "Blueprint $(git -C "$home" rev-parse --short HEAD) installed: $launcher"
case ":$PATH:" in
  *":$bin:"*) echo "Run: blueprint --help" ;;
  *) printf '%s is not on PATH. Add it, or run: %q --help\n' "$bin" "$launcher" ;;
esac
