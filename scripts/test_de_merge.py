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
elif '/compare/' in sys.argv[2]:
    print(os.environ['COMPARE_ANSWER'])
    sys.exit(int(os.environ.get('COMPARE_EXIT', '0')))
else:
    print(os.environ['ANSWER'])
''')
        gh.chmod(0o755)
        self.env = dict(os.environ, PATH=str(self.directory) + os.pathsep + os.environ.get('PATH', ''),
                        CALL_LOG=str(self.log), MERGED=MERGED,
                        COMPARE_ANSWER=json.dumps({'behind_by': 0}),
                        ANSWER=json.dumps({'title': 'fix: example', 'head': {'sha': HEAD}, 'base': {'ref': 'main'}}))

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
                self.env['ANSWER'] = json.dumps({'title': value, 'head': {'sha': HEAD}, 'base': {'ref': 'main'}})
                done = self.call('owner/repo', '7', HEAD)
                self.assertEqual((done.returncode, done.stdout, done.stderr), (0, MERGED + '\n', ''))
                self.assertFalse(marker.exists())
                self.assertEqual(self.calls(), [
                    ['api', 'repos/owner/repo/pulls/7'],
                    ['api', 'repos/owner/repo/compare/refs/heads/main...' + HEAD],
                    ['api', '-X', 'PUT', 'repos/owner/repo/pulls/7/merge', '-f', 'merge_method=squash',
                     '-f', 'sha=' + HEAD, '-f', 'commit_title=' + value + ' (#7)', '-f', 'commit_message=']])

    def test_invalid_title_is_refused_without_put(self):
        self.env['ANSWER'] = json.dumps({'title': 'invalid', 'head': {'sha': HEAD}, 'base': {'ref': 'main'}})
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
        self.assertEqual(len(self.calls()), 3)

    def test_special_prefixes_are_one_literal_argument(self):
        for value in ('@fix: example', '-fix: example'):
            with self.subTest(value=value):
                self.log.unlink(missing_ok=True)
                self.env['ANSWER'] = json.dumps({'title': value, 'head': {'sha': HEAD}, 'base': {'ref': 'main'}})
                done = self.call('owner/repo', '7', HEAD)
                self.assertEqual(done.returncode, 0, done.stderr)
                self.assertIn('commit_title=' + value + ' (#7)', self.calls()[2])

    def test_leading_space_title_is_refused(self):
        self.env['ANSWER'] = json.dumps({'title': ' fix: example', 'head': {'sha': HEAD}, 'base': {'ref': 'main'}})
        done = self.call('owner/repo', '7', HEAD)
        self.assertEqual(done.returncode, 1)
        self.assertEqual(len(self.calls()), 1)

    def test_merge_answer_refused(self):
        self.env['MERGE_ANSWER'] = json.dumps({'merged': False, 'message': 'not mergeable'})
        done = self.call('owner/repo', '7', HEAD)
        self.assertEqual(done.returncode, 1)
        self.assertEqual(len(done.stdout.splitlines()), 1)

    def test_unreadable_successful_merge_warns_before_retry(self):
        for answer in ('not json', '{}', json.dumps({'merged': True})):
            with self.subTest(answer=answer):
                self.env['MERGE_ANSWER'] = answer
                done = self.call('owner/repo', '7', HEAD)
                self.assertEqual(done.returncode, 2)
                self.assertIn('may have happened', done.stderr)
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
        initial = subprocess.CompletedProcess([], 0, json.dumps({'title': 'fix: example', 'head': {'sha': HEAD}, 'base': {'ref': 'main'}}), '')
        compared = subprocess.CompletedProcess([], 0, json.dumps({'behind_by': 0}), '')
        for calls in ([subprocess.TimeoutExpired('gh', 60)], [initial, subprocess.TimeoutExpired('gh', 60)],
                      [initial, compared, subprocess.TimeoutExpired('gh', 60)]):
            with self.subTest(count=len(calls)), patch.object(module.subprocess, 'run', side_effect=calls) as run, \
                    contextlib.redirect_stderr(io.StringIO()) as err:
                self.assertEqual(module.merge(ROOT, ['owner/repo', '7', HEAD]), 2)
                self.assertEqual(len(err.getvalue().splitlines()), 1)
                self.assertTrue(all(call.kwargs['timeout'] == 60 for call in run.call_args_list))

    def merge_calls(self):
        return [call for call in self.calls() if '-X' in call]

    def test_head_behind_base_is_refused_without_put(self):
        self.env['COMPARE_ANSWER'] = json.dumps({'behind_by': 1})
        done = self.call('owner/repo', '7', HEAD)
        self.assertEqual(done.returncode, 1)
        self.assertEqual(self.merge_calls(), [])

    def test_comparison_names_the_base_branch_by_its_full_ref(self):
        self.env['ANSWER'] = json.dumps({'title': 'fix: example', 'head': {'sha': HEAD}, 'base': {'ref': 'release/1.x'}})
        done = self.call('owner/repo', '7', HEAD)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(self.calls()[1], ['api', 'repos/owner/repo/compare/refs/heads/release/1.x...' + HEAD])

    def test_head_not_behind_base_merges(self):
        self.env['COMPARE_ANSWER'] = json.dumps({'behind_by': 0, 'ahead_by': 3})
        done = self.call('owner/repo', '7', HEAD)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(len(self.merge_calls()), 1)

    def test_unreadable_comparison_exits_two_without_put(self):
        cases = (('not json', '0'), ('{}', '0'), (json.dumps({'behind_by': 'x'}), '0'),
                 (json.dumps({'behind_by': True}), '0'), (json.dumps({'behind_by': 0}), '1'))
        for answer, code in cases:
            with self.subTest(answer=answer, code=code):
                self.log.unlink(missing_ok=True)
                self.env['COMPARE_ANSWER'] = answer
                self.env['COMPARE_EXIT'] = code
                done = self.call('owner/repo', '7', HEAD)
                self.assertEqual(done.returncode, 2)
                self.assertEqual(len(done.stderr.splitlines()), 1)
                self.assertEqual(self.merge_calls(), [])

    def test_unsafe_base_name_exits_two_without_compare_or_put(self):
        for ref in ('', '..', 'a/../b', 'a b', 'a/', '/a', 'a//b', 'a$b', 5, None):
            with self.subTest(ref=ref):
                self.log.unlink(missing_ok=True)
                self.env['ANSWER'] = json.dumps({'title': 'fix: example', 'head': {'sha': HEAD}, 'base': {'ref': ref}})
                done = self.call('owner/repo', '7', HEAD)
                self.assertEqual(done.returncode, 2)
                self.assertEqual(len(self.calls()), 1)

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
