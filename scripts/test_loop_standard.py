import importlib.util
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PAGE = ROOT / 'docs/reference/de-command.md'
HEADING = '## The loop of a stage'
MARKER = 'not yet accepted by `de flow`'

spec = importlib.util.spec_from_file_location('de_flow', ROOT / 'bin' / 'de_flow.py')
de_flow = importlib.util.module_from_spec(spec)
spec.loader.exec_module(de_flow)

FIELD = re.compile(r'^- `([a-z-]+)`(.*)$')
VALUE = re.compile(r'^  - `([a-z-]+)`(.*)$')


def section_lines():
    lines = PAGE.read_text(encoding='utf-8').splitlines()
    start = lines.index(HEADING) + 1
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


if __name__ == '__main__':
    unittest.main()
