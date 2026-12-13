import importlib.util
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PAGE = ROOT / 'docs/reference/de-command.md'
HEADING = '## The loop of a stage'
LINKS_HEADING = "## A workflow's input, output and hand-offs"
MARKER = 'not yet accepted by `de flow`'

spec = importlib.util.spec_from_file_location('de_flow', ROOT / 'bin' / 'de_flow.py')
de_flow = importlib.util.module_from_spec(spec)
spec.loader.exec_module(de_flow)

FIELD = re.compile(r'^- `([a-z-]+)`(.*)$')
VALUE = re.compile(r'^  - `([a-z-]+)`(.*)$')


def section_lines(heading=HEADING):
    lines = PAGE.read_text(encoding='utf-8').splitlines()
    start = lines.index(heading) + 1
    end = next((i for i in range(start, len(lines)) if lines[i].startswith('#')), len(lines))
    return lines[start:end]


def standard():
    fields, values, current = set(), set(), None
    for line in section_lines():
        field, value = FIELD.match(line), VALUE.match(line)
        if field:
            current = field[1]
            if MARKER not in field[2]:
                fields.add(field[1])
        elif value and current == 'on-limit' and MARKER not in value[2]:
            values.add(value[1])
    return fields, values


class LoopStandard(unittest.TestCase):
    def test_section_fields_equal_loop_keys(self):
        fields, _ = standard()
        self.assertEqual(fields, set(de_flow.LOOP_KEYS))

    def test_section_on_limit_values_equal_on_limit(self):
        _, values = standard()
        self.assertEqual(values, set(de_flow.ON_LIMIT))

    def test_link_section_fields_equal_link_keys(self):
        matches = (FIELD.match(line) for line in section_lines(LINKS_HEADING))
        fields = {match[1] for match in matches if match and MARKER not in match[2]}
        self.assertEqual(fields, set(de_flow.LINK_KEYS))


if __name__ == '__main__':
    unittest.main()
