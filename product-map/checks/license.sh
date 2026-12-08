#!/bin/bash
set -euo pipefail
upstream=${1:?Usage: bash checks/license.sh INSTALLED_KC_JOURNEY_MAP_1_11_0}
fork=$(cd "$(dirname "$0")/.." && pwd)

for package in tldraw "$upstream"/node_modules/@tldraw/*; do
  name=${package##*/}
  if [[ $package == tldraw ]]; then
    package=$upstream/node_modules/tldraw
    relative=tldraw
  else
    relative=@tldraw/$name
  fi
  if [[ -f "$package/LICENSE.md" ]]; then
    cmp "$package/LICENSE.md" "$fork/third-party/tldraw/$name-LICENSE.md"
    cmp "$package/LICENSE.md" "$fork/node_modules/$relative/LICENSE.md"
  fi
done
test -s "$fork/third-party/tldraw/tldraw-LICENSE.md"
test -s "$fork/third-party/tldraw/editor-LICENSE.md"
diff -qr "$upstream/node_modules/tldraw" "$fork/node_modules/tldraw"
diff -qr "$upstream/node_modules/@tldraw" "$fork/node_modules/@tldraw"
for dir in src dist-cjs dist-esm; do
  diff -qr "$upstream/node_modules/@tldraw/editor/$dir/lib/license" "$fork/node_modules/@tldraw/editor/$dir/lib/license"
done
cmp "$upstream/package-lock.json" "$fork/package-lock.json"
for app in "$upstream/server/client/App.tsx" "$fork/server/client/App.tsx"; do
  rg '^\s*licenseKey=' "$app"
done
diff -u <(rg '^\s*licenseKey=' "$upstream/server/client/App.tsx") <(rg '^\s*licenseKey=' "$fork/server/client/App.tsx")
printf '%s\n' 'Byte comparisons passed for retained licences, both installed drawing packages (including notices), source and built managers, the lockfile and the app licenseKey binding.'
