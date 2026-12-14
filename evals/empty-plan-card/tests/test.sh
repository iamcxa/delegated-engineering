#!/bin/bash
set -u
mkdir -p "${REWARD_DIR:-/logs/verifier}"
if spacedock status --workflow-dir docs/plan | grep -q 'say-hello'; then
  echo 1 > "${REWARD_DIR:-/logs/verifier}/reward.txt"
else
  echo 0 > "${REWARD_DIR:-/logs/verifier}/reward.txt"
fi
