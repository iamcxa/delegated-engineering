import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORKFLOWS = ("plan", "dev", "review", "council", "learn")
EXTENSIONS_LINE = re.compile(rb"^extensions: \[.*\]$")
FENCE = b"---"


def lines_of(path):
    return path.read_bytes().splitlines(keepends=True)


def without_extensions(lines):
    if not lines or lines[0].rstrip(b"\r\n") != FENCE:
        return list(lines)
    closing = next(
        (i for i in range(1, len(lines)) if lines[i].rstrip(b"\r\n") == FENCE),
        None,
    )
    if closing is None:
        return list(lines)
    result = list(lines)
    for i in range(1, closing):
        if EXTENSIONS_LINE.match(result[i].rstrip(b"\r\n")):
            del result[i]
            break
    return result


def first_difference(expected, actual):
    for i, (e, a) in enumerate(zip(expected, actual)):
        if e != a:
            return i, e, a
    i = min(len(expected), len(actual))
    e = expected[i] if i < len(expected) else b""
    a = actual[i] if i < len(actual) else b""
    return i, e, a


class AdoptedPagesMatchDistributed(unittest.TestCase):
    def test_adopted_pages_match_distributed(self):
        for workflow in WORKFLOWS:
            with self.subTest(workflow=workflow):
                distributed = lines_of(ROOT / "workflows" / workflow / "workflow" / "README.md")
                adopted = without_extensions(lines_of(ROOT / "docs" / workflow / "README.md"))
                if adopted != distributed:
                    line, expected, actual = first_difference(distributed, adopted)
                    self.fail(
                        f"{workflow}: docs/{workflow}/README.md differs from "
                        f"workflows/{workflow}/workflow/README.md at line {line + 1}\n"
                        f"  distributed: {expected.decode('utf-8', 'backslashreplace')!r}\n"
                        f"  adopted:     {actual.decode('utf-8', 'backslashreplace')!r}"
                    )
