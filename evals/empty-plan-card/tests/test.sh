#!/bin/bash
set -eu
reward_dir=${REWARD_DIR:-/logs/verifier}
mkdir -p "$reward_dir"
status=$(spacedock status --workflow-dir docs/plan)
if printf '%s\n' "$status" | awk '$2 == "say-hello" {found=1} END {exit !found}'; then
  echo 1 > "$reward_dir/reward.txt"
else
  echo 0 > "$reward_dir/reward.txt"
fi
