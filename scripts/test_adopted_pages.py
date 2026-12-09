import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORKFLOWS = ("plan", "dev", "review", "council", "learn")
EXTENSIONS_LINE = re.compile(r"^extensions: \[.*\]$")


def without_extensions(text):
    lines = text.splitlines(keepends=True)
    end = next(i for i in range(1, len(lines)) if lines[i].rstrip("\r\n") == "---")
    for i in range(1, end):
        if EXTENSIONS_LINE.match(lines[i].rstrip("\r\n")):
            del lines[i]
            break
    return lines


def first_difference(expected, actual):
    for i, (e, a) in enumerate(zip(expected, actual)):
        if e != a:
            return i, e, a
    i = min(len(expected), len(actual))
    e = expected[i] if i < len(expected) else ""
    a = actual[i] if i < len(actual) else ""
    return i, e, a


class AdoptedPagesMatchDistributed(unittest.TestCase):
    def test_adopted_pages_match_distributed(self):
        for workflow in WORKFLOWS:
            with self.subTest(workflow=workflow):
                distributed_path = ROOT / "workflows" / workflow / "workflow" / "README.md"
                adopted_path = ROOT / "docs" / workflow / "README.md"
                distributed = distributed_path.read_text(encoding="utf-8").splitlines(keepends=True)
                adopted = without_extensions(adopted_path.read_text(encoding="utf-8"))
                if adopted != distributed:
                    line, expected, actual = first_difference(distributed, adopted)
                    self.fail(
                        f"{workflow}: docs/{workflow}/README.md differs from "
                        f"workflows/{workflow}/workflow/README.md at line {line + 1}\n"
                        f"  distributed: {expected!r}\n"
                        f"  adopted:     {actual!r}"
                    )

