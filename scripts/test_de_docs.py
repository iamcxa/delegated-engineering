import subprocess
import tempfile
import unittest
from pathlib import Path

COMMAND = Path(__file__).resolve().parents[1] / 'bin/de'


def named_pages(output, pages):
    return {page for page in pages if page in output}


class CheckDocs(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.git('init', '-q')
        self.git('config', 'user.email', 'test@example.invalid')
        self.git('config', 'user.name', 'Test')
        self.pages = {'docs/reference/one.md', 'docs/reference/two.md'}
        self.write('docs/reference/one.md', '---\nclaims:\n  - a\n---\n')
        self.write('docs/reference/two.md', '---\nclaims:\n  - b\n  - g/*/x.md\n---\n')

    def git(self, *args):
        return subprocess.run(['git', *args], cwd=self.root, check=True, capture_output=True)

    def write(self, path, text='x'):
        target = self.root / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text)

    def commit(self):
        self.git('add', '-A')
        self.git('commit', '-qm', 'snapshot')

    def check(self, expected, cwd=None):
        result = subprocess.run([str(COMMAND), 'check', 'docs', 'HEAD~1..HEAD'], cwd=cwd or self.root, text=True, capture_output=True)
        self.assertEqual((result.returncode, named_pages(result.stdout, self.pages)), (0, expected))
        return result.stdout

    def changed(self, paths):
        self.commit()
        for path in paths:
            self.write(path)
        self.commit()

    def test_one_claim(self):
        self.changed(['a/x'])
        self.check({'docs/reference/one.md'})

    def test_no_claim(self):
        self.changed(['z'])
        self.check(set())

    def test_two_claims_in_order(self):
        self.changed(['a/x', 'b/x'])
        output = self.check(self.pages)
        self.assertLess(output.index('docs/reference/one.md'), output.index('docs/reference/two.md'))

    def test_glob_claim(self):
        self.changed(['g/m/x.md'])
        self.check({'docs/reference/two.md'})

    def test_glob_does_not_cross_segments(self):
        self.changed(['g/m/n/x.md'])
        self.check(set())

    def test_directory_does_not_match_sibling_prefix(self):
        self.changed(['ab/x'])
        self.check(set())

    def test_subdirectory(self):
        self.changed(['a/x'])
        self.check({'docs/reference/one.md'}, self.root / 'docs')

    def test_unclosed_front_matter(self):
        self.write('rule.md', '---\nordinary text\n')
        self.pages.add('rule.md')
        self.changed(['a/x'])
        self.check({'docs/reference/one.md'})

    def test_renamed_file(self):
        self.write('a/old')
        self.commit()
        self.git('mv', 'a/old', 'outside')
        self.commit()
        self.check({'docs/reference/one.md'})

    def test_deleted_file(self):
        self.write('a/old')
        self.commit()
        self.git('rm', 'a/old')
        self.commit()
        self.check({'docs/reference/one.md'})

    def test_inline_and_comment_only_claims(self):
        self.write('docs/reference/one.md', '---\nclaims:\n  - # comment\n  # comment\n  - a  # comment\n---\n')
        self.changed(['a/x'])
        self.check({'docs/reference/one.md'})

    def test_unreadable_claims(self):
        self.write('docs/reference/one.md', '---\nclaims: invalid\n---\n')
        self.changed(['a/x'])
        result = subprocess.run([str(COMMAND), 'check', 'docs', 'HEAD~1..HEAD'], cwd=self.root, capture_output=True)
        self.assertEqual(result.returncode, 2)

    def test_unreadable_range(self):
        self.commit()
        result = subprocess.run([str(COMMAND), 'check', 'docs', 'missing..HEAD'], cwd=self.root, capture_output=True)
        self.assertEqual(result.returncode, 2)

    def test_option_like_range(self):
        self.commit()
        result = subprocess.run([str(COMMAND), 'check', 'docs', '--output=unused..HEAD'], cwd=self.root, capture_output=True)
        self.assertEqual(result.returncode, 2)
