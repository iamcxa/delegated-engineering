import subprocess
import tempfile
import unittest
from pathlib import Path

COMMAND = Path(__file__).resolve().parents[1] / 'bin/de'


def named_pages(output, pages):
    return {page for page in pages if page in output}


class CheckDocs(unittest.TestCase):
    def test_ranges(self):
        for paths, expected, subdir, rule in [(['a/x'], {'docs/reference/one.md'}, False, False), (['z'], set(), False, False), (['a/x', 'b/x'], {'docs/reference/one.md', 'docs/reference/two.md'}, False, False), (['g/m/x.md'], {'docs/reference/two.md'}, False, False), (['a/x'], {'docs/reference/one.md'}, True, False), (['a/x'], {'docs/reference/one.md'}, False, True)]:
            with self.subTest(paths=paths), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                def git(*args):
                    return subprocess.run(['git', *args], cwd=root, check=True, capture_output=True)
                git('init', '-q')
                git('config', 'user.email', 'test@example.invalid')
                git('config', 'user.name', 'Test')
                pages = set()
                for name, claims in [('one', ['a']), ('two', ['b', 'g/*/x.md'])]:
                    page = root / 'docs/reference' / (name + '.md')
                    pages.add(page.relative_to(root).as_posix())
                    page.parent.mkdir(parents=True, exist_ok=True)
                    page.write_text('---\nclaims:\n' + ''.join('  - ' + c + '\n' for c in claims) + '---\n')
                if rule:
                    (root / 'rule.md').write_text('---\nordinary text\n')
                    pages.add('rule.md')
                git('add', '.')
                git('commit', '-qm', 'base')
                for path in paths:
                    file = root / path
                    file.parent.mkdir(parents=True, exist_ok=True)
                    file.write_text('x')
                git('add', '.')
                git('commit', '-qm', 'head')
                result = subprocess.run([str(COMMAND), 'check', 'docs', 'HEAD~1..HEAD'], cwd=root / 'docs' if subdir else root, text=True, capture_output=True)
                actual = named_pages(result.stdout, pages)
                self.assertEqual((result.returncode, actual), (0, expected))
                bad = subprocess.run([str(COMMAND), 'check', 'docs', 'missing..HEAD'], cwd=root, capture_output=True)
                self.assertEqual(bad.returncode, 2)
