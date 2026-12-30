"""Resolve the Spacedock executable for workflow commands."""
import os
import shutil


def binary() -> str:
    return os.environ.get("SPACEDOCK_BIN") or shutil.which("spacedock") or "spacedock"
