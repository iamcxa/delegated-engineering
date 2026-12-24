#!/usr/bin/env bash
set -euo pipefail

if [[ ! "$TAG" =~ ^workflow-editor-v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "Missing or invalid workflow editor release tag." >&2
  exit 1
fi

test "$(git rev-parse --verify "refs/tags/$TAG^{commit}")" = "$RELEASE_SHA"
test "$(git rev-parse HEAD)" = "$RELEASE_SHA"
version=$(node -p 'require("./package.json").version')
test "$TAG" = "workflow-editor-v$version"
