#!/bin/bash
set -eu
fixture=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$2"
cp "$fixture/trial.py" "$fixture/incoming.md" "$2/"
