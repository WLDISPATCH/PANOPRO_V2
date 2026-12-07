from collections.abc import Callable
from pathlib import PureWindowsPath


def download_filename(suggested: str, unavailable: Callable[[str], bool]) -> str:
    """Choose a basename, numbering collisions before the last extension."""
    name = PureWindowsPath(suggested).name
    if not name or name in {".", ".."}:
        name = "download"
    path = PureWindowsPath(name)
    candidate = name
    number = 0
    while unavailable(candidate):
        number += 1
        candidate = f"{path.stem} ({number}){path.suffix}"
    return candidate
