#!/usr/bin/env python3
from pathlib import Path

source = Path(__file__).resolve().parents[1] / "server" / "timeline-source.ts"
# Paseo evaluates the server bundle without a path to the installed plugin.
script = source.read_text(encoding="utf-8").split(chr(96), 2)[1]
exec(compile(script, str(source), "exec"))
