#!/bin/bash
set -eu
repo=$1
project=$2
mkdir -p "$project"
cd "$project"
git init -q -b main
version=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$repo/.claude-plugin/plugin.json")
printf 'version: %s\nstate: .spacedock-state\n' "$version" > .delegated-engineering.yaml
"$repo/bin/de" pages write .
for w in plan dev review council learn; do
  mkdir -p "docs/$w/.spacedock-state"
  git -C "docs/$w/.spacedock-state" init -q -b "spacedock-state/$w"
  git -C "docs/$w/.spacedock-state" -c user.name=Eval -c user.email=eval@example.invalid commit --allow-empty -qm init
done
git -c user.name=Eval -c user.email=eval@example.invalid add .
git -c user.name=Eval -c user.email=eval@example.invalid commit -qm init
