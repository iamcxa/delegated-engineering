"""Exercise the publication boundary of de flow with real child processes."""
import hashlib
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
import fcntl, os, runpy, signal, sys
from pathlib import Path
de, fault, *args = sys.argv[1:]
sys.path.insert(0, str(Path(de).parent))
replace = os.replace
count = 0
def interrupt(src, dst):
    global count
    if fault == 'lock':
        fd = os.open('.', os.O_RDONLY)
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            raise AssertionError('unlocked project')
        except BlockingIOError:
            pass
        finally:
            os.close(fd)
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

    def cli(self, root, *args, fault=None, env=None, entry=DE, request=None):
        command = [sys.executable, '-B']
        if fault:
            command += ['-c', INTERRUPT, str(entry), fault]
        else:
            command.append(str(entry))
        return subprocess.run(command + ['flow', *args], cwd=root, env=env, capture_output=True,
                              input=json.dumps(request).encode() if request else None)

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

    def apply(self, actions, fault=None, base=None):
        if base is None:
            base = {f'docs/{name}/README.md': hashlib.sha256(raw).hexdigest()
                    for name, raw in self.pages(self.base).items()}
        return self.cli(self.base, 'apply', fault=fault, request={'actions': actions, 'base': base})

    def test_apply_names_unknown_action_field_and_writes_nothing(self):
        result = self.apply([dict(kind='add', workflow='sample', titel='Typo')],
                            base={'docs/sample/README.md': None})
        self.assertEqual(result.returncode, 2)
        self.assertIn(b'titel', result.stderr)
        self.assertEqual(self.pages(self.base), {})

    def test_route_reports_missing_workflow_as_version_five_does(self):
        result = self.cli(self.base, 'route', 'missing', 'start')
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stderr, b'no workflow missing under docs/\n')

    def test_command_and_apply_name_line_break_and_preserve_page(self):
        self.ok(self.base, 'add', 'sample')
        before = self.pages(self.base)
        for separator in ('\u0085', '\u2028', '\u2029'):
            text = 'one' + separator + 'two'
            action = dict(kind='describe', workflow='sample', stage='start', text=text)
            for verb in ('set', 'apply'):
                with self.subTest(separator=ord(separator), verb=verb):
                    result = (self.apply([action]) if verb == 'apply' else
                              self.cli(self.base, 'set', 'sample', 'start', '--description', text))
                    self.assertEqual(result.returncode, 2)
                    self.assertIn(b'line break', result.stderr)
                    self.assertEqual(self.pages(self.base), before)

    def test_check_hand_off_notes_and_switch_a_titled_target(self):
        root = self.base / 'project'
        self.seed(root, 'person', True)
        self.ok(root, 'add', 'third')
        page = root / 'docs/sample/README.md'
        source = page.read_text()
        opening = 'Open a card in target (`target`). Do not wait for it.'
        titled = 'Open a card in Delivery Team (`target`).'
        note = 'Give it the scope.'
        for sentence, code in [
                ('Use target, copy third and attach `notes`.', 0),
                ('交給target處理。', 0),
                ('Use old-target or target-next.', 1),
                ('交給target2、target_extra 或 Xtarget 處理。', 1),
                ('Use target and `third`.', 1),
                ('Use `third`.', 1),
                (titled + ' ' + note + ' Do not wait for it.', 0)]:
            with self.subTest(sentence=sentence):
                page.write_text(source.replace(opening, sentence))
                result = self.cli(root, 'check', 'sample')
                self.assertEqual(result.returncode, code, result.stdout)
        self.ok(root, 'unlink', 'sample', 'inspect')
        self.ok(root, 'link', 'sample', 'inspect', '--to', 'third')
        self.assertNotIn(titled, page.read_text())
        self.assertEqual(page.read_text().count('Do not wait for it.'), 1)
        self.assertIn(note, page.read_text())
        self.ok(root, 'check', 'sample')
        custom = 'Send this to third.'
        page.write_text(page.read_text().replace(opening.replace('target', 'third'), custom))
        self.ok(root, 'check', 'sample')
        self.ok(root, 'unlink', 'sample', 'inspect')
        self.ok(root, 'link', 'sample', 'inspect', '--to', 'target')
        self.assertIn(custom, page.read_text())
        self.assertEqual(self.cli(root, 'check', 'sample').returncode, 1)

    def test_switch_and_remove_hand_off_keep_words_and_report_unmatched_text(self):
        root = self.base / 'project'
        self.seed(root, 'person', True)
        self.ok(root, 'add', 'third')
        page = root / 'docs/sample/README.md'
        source = page.read_text()
        opening = 'Open a card in target (`target`). Do not wait for it.'
        note = 'Give it the measurements.'
        self.assertIn(opening, source)
        page.write_text(source.replace(opening, opening + ' ' + note))
        self.ok(root, 'unlink', 'sample', 'inspect')
        self.assertNotIn(opening, page.read_text())
        self.assertIn(note, page.read_text())
        self.ok(root, 'link', 'sample', 'inspect', '--to', 'third')
        listing = json.loads(self.cli(root, 'show', '--json', 'sample').stdout)
        stages = listing['workflows'][0]['stages']
        self.assertEqual(next(s['calls'] for s in stages if s['name'] == 'inspect'), 'third')
        self.assertIn(note, page.read_text())
        self.ok(root, 'check', 'sample')
        custom = 'Ask the old workflow for its measurements.'
        page.write_text(source.replace(opening, custom))
        self.ok(root, 'unlink', 'sample', 'inspect')
        self.assertIn(custom, page.read_text())
        result = self.cli(root, 'check', 'sample')
        self.assertEqual(result.returncode, 1)
        self.assertIn(b'stage inspect: check the hand-off text', result.stdout)

    def test_apply_stale_batch_writes_nothing(self):
        self.ok(self.base, 'add', 'sample')
        before = self.pages(self.base)
        actions = [dict(kind='add', workflow='target'), dict(kind='purpose', workflow='sample', text='New')]
        result = self.apply(actions, base={'docs/target/README.md': None, 'docs/sample/README.md': '0'*64})
        self.assertEqual(result.returncode, 3)
        self.assertEqual(self.pages(self.base), before)

    def test_apply_refuses_symbolic_link(self):
        self.ok(self.base, 'add', 'sample')
        (self.base / 'docs/alias').symlink_to('sample')
        before = self.pages(self.base)
        self.assertEqual(self.apply([dict(kind='purpose', workflow='alias', text='New')]).returncode, 2)
        self.assertEqual(self.pages(self.base), before)

    def test_apply_invalid_digest_is_refused_before_comparison(self):
        for digest in ['a'*63, 'A'*64, 42]:
            self.assertEqual(self.apply([], base={'docs/sample/README.md': digest}).returncode, 2)

    def test_apply_hand_off_write_order(self):
        for name in ('sample', 'target'):
            self.ok(self.base, 'add', name)
        link = dict(kind='link', workflow='target', stage='start', to='sample', wait=False)
        for action, first in [(link, 'target'), (dict(kind='unlink', workflow='target', stage='start'), 'sample')]:
            before = self.pages(self.base)
            self.assertEqual(self.apply([action], fault='kill').returncode, -signal.SIGKILL)
            self.assertEqual([k for k, v in self.pages(self.base).items() if v != before[k]], [first])
            (self.base / f'docs/{first}/README.md').write_bytes(before[first])
            self.assertEqual(self.apply([action]).returncode, 0)

    def test_apply_holds_project_lock_at_publication(self):
        self.ok(self.base, 'add', 'sample')
        result = self.apply([dict(kind='purpose', workflow='sample', text='Changed.')], fault='lock')
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_apply_breaks_a_cycle_before_writing_a_dependent_page(self):
        for name in ('alpha', 'beta', 'gamma'):
            self.ok(self.base, 'add', name)
        self.ok(self.base, 'stage', 'add', 'gamma', 'inspect')
        before = self.pages(self.base)
        actions = [dict(kind='link', workflow=a, stage=stage, to=b, wait=False)
                   for a, stage, b in [('beta', 'start', 'gamma'), ('gamma', 'start', 'beta'),
                                       ('gamma', 'inspect', 'alpha')]]
        self.assertEqual(self.apply(actions, fault='kill').returncode, -signal.SIGKILL)
        self.assertEqual([k for k, v in self.pages(self.base).items() if v != before[k]], ['beta'])

    def test_opposing_hand_offs_save_and_roll_back(self):
        for name in ('target', 'sample'):
            self.ok(self.base, 'add', name)
        actions = [dict(kind='link', workflow=a, stage='start', to=b, wait=False)
                   for a, b in [('target', 'sample'), ('sample', 'target')]]
        before = self.pages(self.base)
        self.assertEqual(self.apply(actions, fault='error').returncode, 2)
        self.assertEqual(self.pages(self.base), before)
        self.assertEqual(self.apply(actions).returncode, 0)
        for name, raw in self.pages(self.base).items():
            self.assertNotEqual(raw, before[name])

    def test_command_holds_project_lock_at_publication(self):
        self.ok(self.base, 'add', 'sample')
        result = self.cli(self.base, 'set', 'sample', 'start', '--gate', fault='lock')
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_commands_repair_a_missing_hand_off(self):
        self.ok(self.base, 'add', 'sample')
        self.ok(self.base, 'stage', 'add', 'sample', 'inspect')
        self.ok(self.base, 'call', 'sample', 'inspect', '--to', 'ghost', '--wait')
        page = self.base / 'docs/sample/README.md'
        broken = page.read_bytes()
        self.ok(self.base, 'result', 'sample', 'inspect', '--label', 'GO', '--end')
        self.ok(self.base, 'link', 'sample', 'inspect', '--to', 'ghost', '--no-wait')
        self.ok(self.base, 'unlink', 'sample', 'inspect')
        self.ok(self.base, 'add', 'target')
        self.ok(self.base, *self.link)
        self.ok(self.base, 'check', 'sample')
        page.write_bytes(broken)
        self.ok(self.base, 'delete', 'sample', 'inspect', '--route', 'order:start=done', '--hand', 'none')
        self.ok(self.base, 'check', 'sample')
        self.assertFalse((self.base / 'docs/ghost').exists())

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
