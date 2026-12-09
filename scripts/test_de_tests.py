import re
import subprocess
import tempfile
import unittest
from pathlib import Path

COMMAND = Path(__file__).resolve().parents[1] / 'bin/de'


class CheckTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.git('init', '-q')
        self.git('config', 'user.email', 'test@example.invalid')
        self.git('config', 'user.name', 'Test')

    def git(self, *args):
        return subprocess.run(['git', *args], cwd=self.root, capture_output=True, check=True)

    def write(self, path, text):
        p = self.root / path
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text)

    def commit(self):
        self.git('add', '-A')
        self.git('commit', '-qm', 'snapshot')

    def run_check(self, range_='HEAD~1..HEAD', cwd=None):
        p = subprocess.run([str(COMMAND), 'check', 'tests', range_], cwd=cwd or self.root, capture_output=True, text=True)
        places = {(m.group(1), int(m.group(2))) for m in re.finditer(r'^([^\n:]+):(\d+):', p.stdout, re.M)}
        return p.returncode, places

    def test_refused_and_allowed(self):
        self.write('test_sample.py', 'assert result.stdout == "old printed text"\n')
        self.write('sample.test.mjs', 'assert.equal(result.stdout, "old printed text");\n')
        self.write('subdir/placeholder', 'x')
        self.write('reader.py', 'if value == "printed output text": pass\nif value == "page wording here": pass\n')
        self.write('printer.py', 'print("printed output text in a line")\n')
        self.commit()
        py = ['assert result.stdout == "old printed text"',
              'assert page.read_text() == "page wording here"',
              'assert result.stderr == "error sentence here"',
              'assert result.stdout == "printed output text"',
              '# reader: reader.py', 'assert result.stdout == "printed output text"',
              '# reader: missing.py', 'assert result.stdout == "printed output text"',
              '# reader: test_sample.py', 'assert result.stdout == "printed output text"',
              '# reader: printer.py', 'assert result.stdout == "printed output text in a line"',
              '# reader: reader.py', 'assert page.read_text() == "page wording here"',
              'assert result.returncode == 1', 'assert count == 2', 'assert value == "ready"',
              'assert ok, "a failure message"', 'data = json.loads(result.stdout)', 'assert data["value"] == "structured text value"', 'assert normalize_name("  blue   sky  ") == "Blue Sky"', 'assert normalize_name("output result") == "Output Result"', 'captured = result.stdout', 'assert captured == "captured output here"', '"# reader: reader.py"', 'assert result.stdout == "printed output text"']
        js = ['assert.equal(result.stdout, "old printed text");',
              'assert.equal(page.readFile("guide.md"), "page wording here");',
              'assert.equal(result.stderr, "error sentence here");',
              'assert.equal(result.stdout, "printed output text");',
              '// reader: reader.py', 'assert.equal(result.stdout, "printed output text");',
              '// reader: printer.py', 'assert.equal(result.stdout, "printed output text in a line");',
              'assert.equal(result.status, 1);', 'assert.equal(value, "ready");',
              'assert.equal(value, "ready", "a failure message");', '// reader: missing.py', 'assert.equal(result.stdout, "printed output text");', '// reader: sample.test.mjs', 'assert.equal(result.stdout, "printed output text");', 'const data = JSON.parse(result.stdout);', 'assert.equal(data.value, "structured text value");', 'assert.match(result.stderr, /error sentence here/);', '"// reader: reader.py";', 'assert.equal(result.stdout, "printed output text");']
        self.write('test_sample.py', '\n'.join(py) + '\n')
        self.write('sample.test.mjs', '\n'.join(js) + '\n')
        self.commit()
        expected = {('test_sample.py', n) for n in (2, 3, 4, 8, 10, 12, 24, 26)} | {('sample.test.mjs', n) for n in (2, 3, 4, 8, 13, 15, 18, 20)}
        self.assertEqual(self.run_check(), (1, expected))
        self.assertEqual(self.run_check(cwd=self.root / 'subdir'), (1, expected))

    def test_caught_exception_message(self):
        self.write('other', 'x')
        self.commit()
        self.write('test_error.py', 'def test_error():\n    try:\n        raise ValueError()\n    except ValueError as e:\n        assert str(e) == "unable to complete operation"\n')
        self.commit()
        self.assertEqual(self.run_check(), (1, {('test_error.py', 5)}))

    def test_path_with_spaces(self):
        self.write('a', 'x')
        self.commit()
        self.write('dir with space/test_example.py', 'assert result.stdout == "printed text here"\n')
        self.commit()
        self.assertEqual(self.run_check(), (1, {('dir with space/test_example.py', 1)}))

    def test_range_errors(self):
        self.write('a', 'x')
        self.commit()
        self.assertEqual(self.run_check('missing..HEAD'), (2, set()))
        self.assertEqual(self.run_check('--bad..HEAD'), (2, set()))
