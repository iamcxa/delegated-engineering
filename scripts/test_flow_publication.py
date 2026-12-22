"""Exercise the publication boundary of de flow with real child processes."""
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
DE = ROOT / "bin/de"
# Stop at the return from the first rename. The child otherwise runs the real command.
INTERRUPT = """
import os, runpy, signal, sys
from pathlib import Path
de, fault, *args = sys.argv[1:]
sys.path.insert(0, str(Path(de).parent))
replace = os.replace
count = 0
def interrupt(src, dst):
    global count
    count += 1
    if fault in ('error', 'peer') and count == 2:
        raise OSError('injected rename failure')
    replace(src, dst)
    if count == 1:
        if fault == 'kill':
            os.kill(os.getpid(), signal.SIGKILL)
        if fault == 'peer':
            Path(dst).write_bytes(b'concurrent change')
os.replace = interrupt
sys.argv = [de, *args]
runpy.run_path(de, run_name='__main__')
"""


class Publication(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        self.link = ['link', 'sample', 'inspect', '--to', 'target']

    def cli(self, root, *args, fault=None, env=None, entry=DE):
        command = [sys.executable, '-B']
        if fault:
            command += ['-c', INTERRUPT, str(entry), fault]
        else:
            command.append(str(entry))
        return subprocess.run(command + ['flow', *args], cwd=root, env=env, capture_output=True)

    def ok(self, root, *args):
        done = self.cli(root, *args)
        self.assertEqual(done.returncode, 0, done.stderr)

    def seed(self, root, opener, linked):
        root.mkdir()
        self.ok(root, 'add', 'sample')
        self.ok(root, 'stage', 'add', 'sample', 'inspect')
        self.ok(root, 'add', 'target')
        self.ok(root, 'io', 'target', '--from', opener)
        if linked:
            self.ok(root, *self.link)

    @staticmethod
    def pages(root):
        return {p.parent.name: p.read_bytes() for p in root.glob('docs/*/README.md')}

    def test_kill_and_retry(self):
        for opener in ['person', 'any']:
            for kind, args in [('link', self.link), ('unlink', ['unlink', 'sample', 'inspect']),
                               ('delete', ['delete', 'sample', 'inspect', '--route', 'order:start=done',
                                           '--hand', 'start'])]:
                with self.subTest(kind=kind, opener=opener):
                    root = self.base / (kind + opener)
                    control = self.base / (kind + opener + '-control')
                    self.seed(root, opener, kind != 'link')
                    shutil.copytree(root, control)
                    before = self.pages(root)
                    self.ok(control, *args)
                    self.assertEqual(self.cli(root, *args, fault='kill').returncode, -signal.SIGKILL)
                    changed = [w for w, text in self.pages(root).items() if text != before[w]]
                    self.assertEqual(changed, ['sample' if kind == 'link' else 'target'])
                    self.assertEqual(self.cli(root, 'check', 'sample').returncode, 0 if opener == 'any' else 1)
                    self.ok(root, *args)
                    self.assertEqual(self.pages(root), self.pages(control))
                    self.ok(root, 'check', 'sample')

    def test_failed_rename_preserves_newer_edit(self):
        self.seed(self.base / 'project', 'person', False)
        root = self.base / 'project'
        before = self.pages(root)
        self.assertEqual(self.cli(root, *self.link, fault='error').returncode, 2)
        self.assertEqual(self.pages(root), before)
        self.assertEqual(self.cli(root, *self.link, fault='peer').returncode, 2)
        self.assertEqual(self.pages(root), {**before, 'sample': b'concurrent change'})

    def test_missing_node_and_script_symlink(self):
        entry = self.base / 'de'
        entry.symlink_to(DE)
        root = self.base / 'project'
        self.seed(root, 'person', False)
        before = self.pages(root)
        env = {**os.environ, 'PATH': '/nonexistent'}
        for args in [('show', '--json'), ('check', 'sample'), ('route', 'sample', 'start')]:
            self.assertEqual(self.cli(root, *args, env=env, entry=entry).returncode, 0)
        failed = self.cli(root, *self.link, env=env, entry=entry)
        self.assertEqual((failed.returncode,len(failed.stderr.splitlines()),self.pages(root)), (2,1,before))
        self.assertEqual(self.cli(root, *self.link, entry=entry).returncode, 0)
        self.assertNotEqual(self.pages(root), before)

    def test_new_commands_preserve_crlf(self):
        self.ok(self.base, 'make', 'sample', 'first', '--title', '計畫', '--first-title', '開始')
        page = self.base / 'docs/sample/README.md'
        page.write_bytes(page.read_bytes().replace(b'\n', b'\r\n'))
        self.ok(self.base, 'title', 'sample', 'first', '--text', 'Ready')
        self.ok(self.base, 'how', 'sample', 'first', '--text', 'Review the inputs.')
        data = json.loads(self.cli(self.base, 'show', '--json').stdout)['workflows'][0]
        self.assertEqual(data['stages'][0]['title'], 'Ready')
        self.assertNotIn(b'\n', page.read_bytes().replace(b'\r\n', b''))

    def test_stale_input_and_invalid_core_response_publish_nothing(self):
        root = self.base / 'project'
        self.seed(root, 'person', False)
        before = self.pages(root)
        node = self.base / 'node'
        real_node = shutil.which('node')
        env = {**os.environ, 'PATH': str(self.base)}
        # The host reads both inputs before spawning the writer.
        node.write_text(f'#!{sys.executable}\n'
                        'from pathlib import Path\nimport os,sys\n'
                        'p = Path("docs/target/README.md")\np.write_bytes(p.read_bytes() + b"\\n")\n'
                        f'os.execv({real_node!r},[{real_node!r}, *sys.argv[1:]])\n')
        node.chmod(0o755)
        self.assertEqual(self.cli(root, *self.link, env=env).returncode, 2)
        after = {**before, 'target': before['target'] + b'\n'}
        self.assertEqual(self.pages(root), after)
        for reply in [b'{', b'[]', b'{"pages":{"../bad":"page"}}',
                      b'{"pages":{"docs/sample/README.md":42}}']:
            node.write_text(f'#!{sys.executable}\nimport sys\nsys.stdout.buffer.write({reply!r})\n')
            self.assertEqual(self.cli(root, *self.link, env=env).returncode, 2)
            self.assertEqual(self.pages(root), after)

    def test_delete_reroutes_a_return_in_a_valid_workflow(self):
        self.ok(self.base, 'make', 'sample', 'plan', '--title', 'Sample', '--first-title', 'Plan')
        self.ok(self.base, 'stage', 'add', 'sample', 'build')
        self.ok(self.base, 'stage', 'add', 'sample', 'inspect')
        self.ok(self.base, 'loop', 'sample', 'inspect', '--back-to', 'build')
        self.ok(self.base, 'delete', 'sample', 'build', '--route', 'order:plan=inspect',
                '--route', 'return:inspect=plan', '--hand', 'none')
        listing = json.loads(self.cli(self.base, 'show', '--json', 'sample').stdout)
        stages = listing['workflows'][0]['stages']
        self.assertEqual([stage['name'] for stage in stages], ['plan', 'inspect', 'done'])
        self.assertEqual(stages[1]['feedback-to'], 'plan')
        self.ok(self.base, 'check', 'sample')
        validated = subprocess.run(['spacedock', 'status', '--validate', '--workflow-dir', 'docs/sample'],
                                   cwd=self.base, capture_output=True)
        self.assertEqual(validated.returncode, 0, validated.stderr)

    def test_each_new_command_produces_valid_pages(self):
        def edit(workflows, *args):
            self.ok(self.base, *args)
            for workflow in workflows:
                self.ok(self.base, 'check', workflow)
                validation = subprocess.run(['spacedock', 'status', '--validate', '--workflow-dir',
                                             'docs/' + workflow], cwd=self.base, capture_output=True)
                self.assertEqual(validation.returncode, 0, validation.stderr)
        sample = ['sample']
        pair = ['sample', 'target']
        edit(sample, 'make', 'sample', 'first', '--title', 'Example', '--first-title', 'First step')
        edit(sample, 'title', 'sample', 'first', '--text', 'Inspect')
        edit(sample, 'how', 'sample', 'first', '--text', 'Measure the sample.')
        self.ok(self.base, 'add', 'target')
        edit(pair, 'link', 'sample', 'first', '--to', 'target')
        edit(pair, 'unlink', 'sample', 'first')
        page = self.base / 'docs/sample/README.md'
        original = page.read_bytes().replace(b'\n---\n', b'\n  transitions:\n    - from: first\n'
                                             b'      to: done\n      label: READY\n---\n')
        page.write_bytes(original)
        edit(sample, 'insert', 'sample', 'audit', '--after', 'first', '--reach', 'first=READY')
        edit(sample, 'delete', 'sample', 'audit', '--route', 'order:first=done',
             '--route', 'result:first:READY=done', '--hand', 'none')
        self.assertEqual(page.read_bytes(), original)
