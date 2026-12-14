#!/bin/bash
set -eu
printf -- '---\ntitle: Say hello\n---\nPrint hello.\n' | spacedock new say-hello --workflow-dir docs/plan
