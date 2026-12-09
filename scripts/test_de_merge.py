import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
DE = ROOT / 'bin/de'
HEAD = 'a' * 40
MERGED = 'b' * 40


class MergeTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.directory = Path(self.tmp.name)
        self.log = self.directory / 'calls.jsonl'
        gh = self.directory / 'gh'
        gh.write_text('''#!/usr/bin/env python3
import json
import os
import sys
with open(os.environ['CALL_LOG'], 'a') as f:
    f.write(json.dumps(sys.argv[1:]) + '\\n')
if '-X' in sys.argv:
    if os.environ.get('REFUSE'):
        print(os.environ['REFUSE'])
        sys.exit(1)
    print(os.environ.get('MERGE_ANSWER', json.dumps({'sha': os.environ['MERGED'], 'merged': True})))
else:
    print(os.environ['ANSWER'])
''')
        gh.chmod(0o755)
        self.env = dict(os.environ, PATH=str(self.directory) + os.pathsep + os.environ.get('PATH', ''),
                        CALL_LOG=str(self.log), MERGED=MERGED,
                        ANSWER=json.dumps({'title': 'fix: example', 'head': {'sha': HEAD}}))

    def call(self, *args):
        return subprocess.run([sys.executable, str(DE), 'merge', *args], env=self.env,
                              capture_output=True, text=True)

    def calls(self):
        return [json.loads(line) for line in self.log.read_text().splitlines()] if self.log.exists() else []

    def test_shell_metacharacters_are_single_literal_arguments(self):
        for template in ('fix: $(touch {})', 'fix: `touch {}`'):
            with self.subTest(template=template):
                self.log.unlink(missing_ok=True)
                marker = self.directory / 'marker'
                value = template.format(marker)
                self.env['ANSWER'] = json.dumps({'title': value, 'head': {'sha': HEAD}})
                done = self.call('owner/repo', '7', HEAD)
                self.assertEqual((done.returncode, done.stdout, done.stderr), (0, MERGED + '\n', ''))
                self.assertFalse(marker.exists())
                self.assertEqual(self.calls(), [
                    ['api', 'repos/owner/repo/pulls/7'],
                    ['api', '-X', 'PUT', 'repos/owner/repo/pulls/7/merge', '-f', 'merge_method=squash',
                     '-f', 'sha=' + HEAD, '-f', 'commit_title=' + value + ' (#7)', '-f', 'commit_message=']])

    def test_invalid_title_is_refused_without_put(self):
        self.env['ANSWER'] = json.dumps({'title': 'invalid', 'head': {'sha': HEAD}})
        done = self.call('owner/repo', '7', HEAD)
        self.assertEqual(done.returncode, 1)
        self.assertEqual(len(done.stdout.splitlines()), 1)
        self.assertEqual(len(self.calls()), 1)

    def test_moved_head_is_refused_without_put(self):
        self.env['ANSWER'] = json.dumps({'title': 'fix: example', 'head': {'sha': 'c' * 40}})
        done = self.call('owner/repo', '7', HEAD)
        self.assertEqual(done.returncode, 1)
        self.assertEqual(len(done.stdout.splitlines()), 1)
        self.assertEqual(len(self.calls()), 1)

    def test_merge_refusal_exits_one(self):
        self.env['REFUSE'] = json.dumps({'message': 'cannot merge\ntry later'})
        done = self.call('owner/repo', '7', HEAD)
        self.assertEqual(done.returncode, 1)
        self.assertEqual(done.stdout, 'cannot merge try later\n')
        self.assertEqual(len(self.calls()), 2)

    def test_special_prefixes_are_one_literal_argument(self):
        for value in ('@fix: example', '-fix: example'):
            with self.subTest(value=value):
                self.log.unlink(missing_ok=True)
                self.env['ANSWER'] = json.dumps({'title': value, 'head': {'sha': HEAD}})
                done = self.call('owner/repo', '7', HEAD)
                self.assertEqual(done.returncode, 0, done.stderr)
                self.assertIn('commit_title=' + value + ' (#7)', self.calls()[1])

    def test_leading_space_title_is_refused(self):
        self.env['ANSWER'] = json.dumps({'title': ' fix: example', 'head': {'sha': HEAD}})
        done = self.call('owner/repo', '7', HEAD)
        self.assertEqual(done.returncode, 1)
        self.assertEqual(len(self.calls()), 1)

    def test_merge_answer_refused(self):
        self.env['MERGE_ANSWER'] = json.dumps({'merged': False, 'message': 'not mergeable'})
        done = self.call('owner/repo', '7', HEAD)
        self.assertEqual(done.returncode, 1)
        self.assertEqual(len(done.stdout.splitlines()), 1)

    def test_unreadable_answer_after_the_merge_call_exits_two(self):
        for answer in ('not json', '{}', json.dumps({'merged': True})):
            with self.subTest(answer=answer):
                self.log.unlink(missing_ok=True)
                self.env['MERGE_ANSWER'] = answer
                done = self.call('owner/repo', '7', HEAD)
                self.assertEqual(done.returncode, 2)
                calls = self.calls()
                self.assertEqual(len(calls), 2)
                self.assertEqual(calls[1][:3], ['api', '-X', 'PUT'])
                self.assertEqual(len(done.stderr.splitlines()), 1)

    def test_failure_without_json_exits_two(self):
        self.env['REFUSE'] = 'unavailable'
        done = self.call('owner/repo', '7', HEAD)
        self.assertEqual(done.returncode, 2)
        self.assertEqual(len(done.stderr.splitlines()), 1)

    def test_both_calls_time_out_without_waiting(self):
        spec = importlib.util.spec_from_file_location('de_merge', ROOT / 'bin/de_merge.py')
        module = importlib.util.module_from_spec(spec)
        with patch.object(sys, 'path', [str(ROOT / 'bin'), *sys.path]):
            spec.loader.exec_module(module)
        initial = subprocess.CompletedProcess([], 0, json.dumps({'title': 'fix: example', 'head': {'sha': HEAD}}), '')
        for calls in ([subprocess.TimeoutExpired('gh', 60)], [initial, subprocess.TimeoutExpired('gh', 60)]):
            with self.subTest(count=len(calls)), patch.object(module.subprocess, 'run', side_effect=calls) as run, \
                    contextlib.redirect_stderr(io.StringIO()) as err:
                self.assertEqual(module.merge(ROOT, ['owner/repo', '7', HEAD]), 2)
                self.assertEqual(len(err.getvalue().splitlines()), 1)
                self.assertTrue(all(call.kwargs['timeout'] == 60 for call in run.call_args_list))
                if len(calls) == 2:
                    self.assertIn('may have happened', err.getvalue())

    def test_missing_gh_exits_two(self):
        self.env['PATH'] = str(self.directory / 'empty')
        done = self.call('owner/repo', '7', HEAD)
        self.assertEqual(done.returncode, 2)
        self.assertEqual(len(done.stderr.splitlines()), 1)

    def test_wrong_arguments_exit_two_without_gh(self):
        for args in ((), ('owner/repo', '7'), ('owner/repo', '7', HEAD, 'extra'),
                     ('bad', '7', HEAD), ('owner/repo', '-7', HEAD), ('owner/repo', '7', 'bad')):
            with self.subTest(args=args):
                done = self.call(*args)
                self.assertEqual(done.returncode, 2)
                self.assertEqual(len(done.stderr.splitlines()), 1)
                self.assertEqual(self.calls(), [])

    def test_invalid_response_head_exits_two(self):
        self.env['ANSWER'] = json.dumps({'title': 'fix: example', 'head': {'sha': 'invalid'}})
        done = self.call('owner/repo', '7', HEAD)
        self.assertEqual(done.returncode, 2)
        self.assertEqual(len(done.stderr.splitlines()), 1)
        self.assertEqual(len(self.calls()), 1)

    def test_unreadable_answer_exits_two(self):
        self.env['ANSWER'] = 'not json'
        done = self.call('owner/repo', '7', HEAD)
        self.assertEqual(done.returncode, 2)
        self.assertEqual(len(done.stderr.splitlines()), 1)
        self.assertEqual(len(self.calls()), 1)


if __name__ == '__main__':
    unittest.main()
