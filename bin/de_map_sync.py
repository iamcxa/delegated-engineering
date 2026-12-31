import json
import subprocess
from pathlib import Path
from typing import Callable, Optional, Sequence, TypedDict, Union

from de_map_deps import asks_help as _asks_help, map_packages_missing as _map_packages_missing

asks_help: Callable[[Sequence[str]], bool] = _asks_help
map_packages_missing: Callable[[Path], bool] = _map_packages_missing
WaitingSlice = TypedDict("WaitingSlice", {"id": str, "text": str})


def map_sync(plugin_root: Path, args: Sequence[str], waiting: Optional[list[WaitingSlice]] = None) -> int:
    if not asks_help(args) and map_packages_missing(plugin_root):
        return 2
    command: list[Union[str, Path]] = ["node", plugin_root / "scripts" / "de_map.mjs", "sync", *args]
    if waiting is None:
        return subprocess.run(command).returncode
    # In a close, hold the machine-readable waiting slices until the guard succeeds.
    result = subprocess.run([*command, "--close-summary"], stdout=subprocess.PIPE, text=True)
    if result.returncode == 0:
        slices: list[WaitingSlice] = json.loads(result.stdout)
        waiting.extend(slices)
    return result.returncode
