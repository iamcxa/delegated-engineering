#!/usr/bin/env python3
"""Where a workflow keeps its cards: ask Spacedock, never guess from folders or the page's `state:` text.

  state_root.py <workflow-dir> [<root>]   print the cards' folder and the backend (`single-root` or `split-root`);
                                          exit 3 naming the clone command when the state checkout is missing;
                                          exit 2 with a message for every other failure;
                                          exit 1 and print usage when run with no argument
"""
import json
from functools import lru_cache
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Callable, Literal, Optional, TypedDict, TypeVar, Union, cast

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "bin"))
from de_spacedock import binary as spacedock_binary


Backend = Literal["single-root", "split-root"]
SPLIT_ROOT: Backend = "split-root"
BACKENDS: tuple[Backend, Backend] = ("single-root", SPLIT_ROOT)
BootReply = TypedDict("BootReply", {"error": str, "entity_dir": str, "message": str, "state_backend": Backend}, total=False)
Resolve = TypeVar("Resolve", bound=Callable[..., object])


@cast(Callable[[Resolve], Resolve], lru_cache(maxsize=None))
def resolve(root: Union[Path, str], folder: Union[Path, str], who: str) -> tuple[Path, Backend]:
    """(entity_dir, backend) of `folder` (relative to `root`), as `spacedock status --boot --json` reports; exits 3 with a diagnostic when the state checkout is not checked out and 2 on any other failure, a missing `spacedock` command included."""
    binary = spacedock_binary()
    if not shutil.which(binary):
        sys.exit(_fail(who, f"reading the cards of {folder} needs the `spacedock` command, "
                            f"which is not installed ({binary!r} not found on PATH or SPACEDOCK_BIN)"))
    try:
        done = subprocess.run([binary, "status", "--boot", "--json", "--workflow-dir", str(folder)], cwd=root,
                              capture_output=True, text=True, timeout=60)
        data: BootReply = json.loads(done.stdout)
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        sys.exit(_fail(who, f"cannot ask Spacedock where {folder} keeps its cards ({type(error).__name__}: {error})"))
    if not isinstance(data, dict):
        sys.exit(_fail(who, f"Spacedock answered for {folder} with {type(data).__name__}, not an object"))
    error_code: Optional[str] = data.get("error")
    if error_code == "state-checkout-missing":
        sys.exit(_fail(who, f"{folder} keeps its cards in a state checkout that is not checked out; "
                            f"clone its branch there: `git clone -b spacedock-state/{Path(str(folder)).name} <records repository> {folder}/.spacedock-state` "
                            f"(README.md, \"Use in a project\"; `spacedock state init` fetches only from the code repository's origin and cannot get it)", 3))
    entity_dir: Optional[str] = data.get("entity_dir")
    if done.returncode or not isinstance(entity_dir, str) or not entity_dir:
        message: Optional[str] = data.get("message")
        sys.exit(_fail(who, f"Spacedock could not read {folder}: {message or done.stderr.strip() or 'no usable entity_dir'}"))
    backend: Optional[Backend] = data.get("state_backend")
    if backend not in BACKENDS:
        sys.exit(_fail(who, f"Spacedock reported state_backend {backend!r} for {folder}, neither single-root nor split-root"))
    return Path(entity_dir), backend


def _fail(who: str, message: str, status: int = 2) -> int:
    print(f"{who}: {message}", file=sys.stderr)
    return status


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    path, backend = resolve(Path(sys.argv[2] if len(sys.argv) > 2 else "."), sys.argv[1], "state_root.py")
    print(path, backend)
