import json
import os
import sqlite3
import subprocess
import tempfile
import unittest
import sys
from contextlib import closing
from unittest.mock import patch
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "bin"))

ROOT = Path(__file__).resolve().parents[1]
DE = ROOT / 'bin' / 'de'


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value))


def jsonl(path, entries):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(''.join(json.dumps(e) + '\n' for e in entries))


class Score(unittest.TestCase):
    def test_score_and_show_from_synthetic_sessions(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); run = root / 'run'; run.mkdir()
            paseo = root / 'agents'; claude = root / 'claude'; codex = root / 'codex'
            write(paseo / 'workspace' / 'a.json', {'provider': 'claude', 'persistence': {'sessionId': 's1'}})
            write(paseo / 'workspace' / 'b.json', {'provider': 'codex', 'persistence': {'sessionId': 's2'}})
            usage = {'input_tokens': 1000000, 'output_tokens': 0, 'iterations': [{'type': 'advisor_message', 'input_tokens': 1000000, 'output_tokens': 0}]}
            jsonl(claude / 'projects' / 'p' / 's1.jsonl', [
                {'timestamp': '2026-01-01T00:00:00Z', 'message': {'id': 'm', 'model': 'sonnet', 'usage': usage}},
                {'timestamp': '2026-01-01T00:01:00Z', 'message': {'id': 'm', 'model': 'opus', 'usage': usage}},
            ])
            jsonl(codex / 'sessions' / 'rollout-s2.jsonl', [
                {'type': 'session_meta', 'timestamp': '2026-01-01T00:00:00Z', 'payload': {}},
                {'type': 'turn_context', 'timestamp': '2026-01-01T00:00:01Z', 'payload': {'model': 'test-model'}},
                {'type': 'event_msg', 'timestamp': '2026-01-01T00:01:00Z', 'payload': {'info': {'total_token_usage': {'input_tokens': 10}}}},
                {'type': 'event_msg', 'timestamp': '2026-01-01T00:02:00Z', 'payload': {'info': {'total_token_usage': {'input_tokens': 20}}}},
            ])
            jsonl(codex / 'sessions' / 'guardian.jsonl', [
                {'type': 'session_meta', 'payload': {'parent_thread_id': 's2', 'thread_source': 'guardian_review'}},
                {'type': 'turn_context', 'payload': {'model': 'test-model'}},
                {'type': 'event_msg', 'payload': {'info': {'total_token_usage': {'input_tokens': 7}}}},
            ])
            jsonl(run / 'one.jsonl', [{'event': 'dispatch', 'seat': 'build', 'agentId': 'a'}, {'event': 'dispatch', 'seat': 'review', 'agentId': 'b'}, {'event': 'verdict', 'seat': 'review', 'note': 'passed'}])
            write(run / 'run.json', {'case': 'sample', 'roots': {'paseo': str(paseo), 'claude': str(claude), 'codex': str(codex)}, 'arms': {'one': {'ledger': 'one.jsonl', 'check': {'pass': True}}}})
            result = subprocess.run([str(DE), 'eval', 'score', str(run)], text=True, capture_output=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            data = json.loads((run / 'score.json').read_text())['arms']['one']
            self.assertEqual(data['claude_usd_without_advisor'], 4.0)
            self.assertEqual(data['claude_usd_with_advisor'], 12.0)
            self.assertEqual(data['tokens']['build']['opus']['input_tokens'], 1000000)
            self.assertEqual(len(data['missing']), 2)
            self.assertEqual(data['tokens']['review']['test-model']['input_tokens'], 27)
            self.assertEqual(data['returns']['review'], ['passed'])
            self.assertEqual(data['net_minutes'], 2)
            shown = subprocess.run([str(DE), 'eval', 'show', str(run), '--learn'], text=True, capture_output=True)
            self.assertEqual(shown.returncode, 0, shown.stderr)
            self.assertEqual(json.loads((run / 'score.json').read_text())['arms']['one'], data)

    def test_archived_codex_rollout_and_guardian_are_counted_once(self):
        from de_eval_score import score_arm
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            roots = {key: root / key for key in ('paseo', 'claude', 'codex')}
            write(roots['paseo'] / 'w' / 'b.json', {'provider': 'codex', 'persistence': {'sessionId': 'session'}})
            events = [
                {'type': 'session_meta', 'timestamp': '2026-01-01T00:00:00Z', 'payload': {'id': 'session'}},
                {'type': 'event_msg', 'timestamp': '2026-01-01T00:01:00Z', 'payload': {'info': {'total_token_usage': {'input_tokens': 10}}}},
            ]
            jsonl(roots['codex'] / 'archived_sessions' / 'rollout-session.jsonl', events)
            jsonl(roots['codex'] / 'archived_sessions' / 'guardian.jsonl', [
                {'type': 'session_meta', 'payload': {'id': 'guard', 'parent_thread_id': 'session', 'thread_source': 'guardian_review'}},
                {'type': 'event_msg', 'payload': {'info': {'total_token_usage': {'input_tokens': 3}}}},
            ])
            jsonl(root / 'ledger.jsonl', [{'event': 'dispatch', 'seat': 'build', 'agentId': 'b'}])
            result = score_arm(root / 'ledger.jsonl', [], roots, {}, None)
            self.assertEqual(result['tokens']['build']['unknown']['input_tokens'], 13)
            self.assertEqual(result['missing'], [])
            jsonl(roots['codex'] / 'sessions' / 'rollout-session.jsonl', events)
            result = score_arm(root / 'ledger.jsonl', [], roots, {}, None)
            self.assertEqual(result['tokens']['build']['unknown']['input_tokens'], 13)

    def test_blocked_worker_while_first_officer_idles_is_not_net_time(self):
        from de_eval_score import score_arm
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            roots = {key: root / key for key in ('paseo', 'claude', 'codex')}
            for seat in ('fo', 'build'):
                write(roots['paseo'] / 'w' / (seat + '.json'), {'provider': 'claude', 'persistence': {'sessionId': seat}})
            def msg(minute, content):
                return {'timestamp': f'2026-01-01T00:{minute}:00Z', 'message': {'id': minute, 'model': 'opus', 'usage': {'input_tokens': 1}, 'content': content}}
            jsonl(roots['claude'] / 'projects' / 'p' / 'fo.jsonl', [msg('00', []), msg('32', [])])
            jsonl(roots['claude'] / 'projects' / 'p' / 'build.jsonl', [msg('01', [{'type': 'tool_use', 'id': 'x'}]),
                {'timestamp': '2026-01-01T00:31:00Z', 'message': {'content': [{'type': 'tool_result', 'tool_use_id': 'x'}]}}])
            jsonl(root / 'ledger.jsonl', [{'event': 'dispatch', 'seat': seat, 'agentId': seat} for seat in ('fo', 'build')] + [{'event': 'permission', 'seat': 'build', 'agentId': 'build', 't': '2026-01-01T00:02:00Z'}])
            prices = {'models': {'opus': dict.fromkeys(('input_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens', 'output_tokens'), 0)}}
            result = score_arm(root / 'ledger.jsonl', [], roots, prices, None)
            self.assertEqual(result['blocked_minutes'], 30)
            self.assertEqual(result['net_minutes'], 2)

    def test_command_is_work_unless_ledger_shows_human_wait(self):
        from de_eval_score import session_time, timestamp
        events = [
            {'timestamp': '2026-01-01T00:00:00Z', 'message': {'content': [{'type': 'tool_use', 'id': 'x', 'name': 'Bash', 'input': {'command': 'node --test'}}]}},
            {'timestamp': '2026-01-01T00:02:00Z', 'message': {'content': [{'type': 'tool_result', 'tool_use_id': 'x'}]}},
        ]
        _, waits = session_time(events, 'claude')
        self.assertEqual(len(waits), 0)
        _, waits = session_time(events, 'claude', [timestamp('2026-01-01T00:01:00Z')])
        self.assertEqual((waits[0][1] - waits[0][0]).total_seconds(), 120)

    def test_short_permission_wait_is_counted_and_resolution_is_not_wait_evidence(self):
        from de_eval_score import session_time, timestamp, waiting_event
        events = [
            {'timestamp': '2026-01-01T00:00:00Z', 'type': 'response_item', 'payload': {'type': 'function_call', 'call_id': 'x', 'name': 'exec'}},
            {'timestamp': '2026-01-01T00:00:30Z', 'type': 'response_item', 'payload': {'type': 'function_call_output', 'call_id': 'x'}},
        ]
        _, waits = session_time(events, 'codex', [timestamp('2026-01-01T00:00:10Z')])
        self.assertEqual((waits[0][1] - waits[0][0]).total_seconds(), 30)
        self.assertFalse(waiting_event({'event': 'permission', 'effective': 'allow (once)'}))
        self.assertTrue(waiting_event({'event': 'permission'}))
        self.assertFalse(waiting_event({'event': 'intervention', 'note': 'test finished'}))

    def test_agent_record_is_counted_once_across_prefix_spellings(self):
        from de_eval_score import score_arm
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); roots = {k: root / k for k in ('paseo', 'claude', 'codex')}
            full = 'sample-agent-record'
            write(roots['paseo'] / 'w' / (full + '.json'), {'provider': 'claude', 'persistence': {'sessionId': 's'}})
            jsonl(roots['claude'] / 'projects' / 'p' / 's.jsonl', [
                {'timestamp': '2026-01-01T00:00:00Z', 'message': {'id': 'm', 'model': 'opus', 'usage': {'input_tokens': 10}}},
            ])
            prices = {'models': {'opus': dict.fromkeys(('input_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens', 'output_tokens'), 1)}}
            for ledger_id, extra_id in ((full, full[:8]), (full[:8], full)):
                jsonl(root / 'ledger.jsonl', [{'event': 'done', 'seat': 'fo', 'agentId': ledger_id}])
                result = score_arm(root / 'ledger.jsonl', [{'seat': 'fo', 'agentId': extra_id}], roots, prices, None)
                self.assertEqual(result['tokens']['fo']['opus']['input_tokens'], 10)
                self.assertAlmostEqual(result['claude_usd_without_advisor'], 0.00001)
                with self.assertRaises(ValueError):
                    score_arm(root / 'ledger.jsonl', [{'seat': 'build', 'agentId': extra_id}], roots, prices, None)

    def test_manifest_adds_unlisted_agent_and_done_includes_first_officer(self):
        from de_eval_score import score_arm
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); roots = {k: root / k for k in ('paseo', 'claude', 'codex')}
            for agent, count in (('a', 10), ('b', 20)):
                write(roots['paseo'] / 'w' / (agent + '.json'), {'provider': 'claude', 'persistence': {'sessionId': agent}})
                jsonl(roots['claude'] / 'projects' / 'p' / (agent + '.jsonl'), [
                    {'timestamp': '2026-01-01T00:00:00Z', 'message': {'id': agent, 'model': 'opus', 'usage': {'input_tokens': count}}},
                ])
            jsonl(root / 'ledger.jsonl', [{'event': 'done', 'seat': 'fo', 'agentId': 'a'}])
            prices = {'models': {'opus': dict.fromkeys(('input_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens', 'output_tokens'), 1)}}
            result = score_arm(root / 'ledger.jsonl', [{'seat': 'review', 'agentId': 'b'}], roots, prices, None)
            self.assertEqual(result['tokens']['fo']['opus']['input_tokens'], 10)
            self.assertEqual(result['tokens']['review']['opus']['input_tokens'], 20)

    def test_intervention_in_ledger_marks_wait_for_same_agent(self):
        from de_eval_score import score_arm
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); roots = {k: root / k for k in ('paseo', 'claude', 'codex')}
            write(roots['paseo'] / 'w' / 'a.json', {'provider': 'claude', 'persistence': {'sessionId': 's'}})
            jsonl(roots['claude'] / 'projects' / 'p' / 's.jsonl', [
                {'timestamp': '2026-01-01T00:00:00Z', 'message': {'id': 'm', 'model': 'opus', 'usage': {'input_tokens': 1}, 'content': [{'type': 'tool_use', 'id': 'x', 'name': 'Bash'}]}},
                {'timestamp': '2026-01-01T00:02:00Z', 'message': {'content': [{'type': 'tool_result', 'tool_use_id': 'x'}]}},
            ])
            dispatch = {'event': 'dispatch', 'seat': 'build', 'agentId': 'a'}
            event = {'event': 'intervention', 'seat': 'build', 'agentId': 'a', 't': '2026-01-01T00:01:00Z', 'note': 'permission pending for human'}
            prices = {'models': {'opus': dict.fromkeys(('input_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens', 'output_tokens'), 0)}}
            jsonl(root / 'ledger.jsonl', [dispatch, event])
            self.assertEqual(score_arm(root / 'ledger.jsonl', [], roots, prices, None)['blocked_minutes'], 2)
            event['agentId'] = 'other'
            jsonl(root / 'ledger.jsonl', [dispatch, event])
            self.assertEqual(score_arm(root / 'ledger.jsonl', [], roots, prices, None)['blocked_minutes'], 0)

    def test_user_input_tool_is_a_wait_without_ledger_event(self):
        from de_eval_score import session_time
        events = [
            {'timestamp': '2026-01-01T00:00:00Z', 'type': 'response_item', 'payload': {'type': 'function_call', 'call_id': 'x', 'name': 'request_user_input'}},
            {'timestamp': '2026-01-01T00:00:30Z', 'type': 'response_item', 'payload': {'type': 'function_call_output', 'call_id': 'x'}},
        ]
        _, waits = session_time(events, 'codex')
        self.assertEqual(len(waits), 1)
        self.assertEqual((waits[0][1] - waits[0][0]).total_seconds(), 30)

    def test_synthetic_claude_message_is_excluded(self):
        from de_eval_score import claude
        with tempfile.TemporaryDirectory() as tmp:
            log = Path(tmp) / 'log.jsonl'
            jsonl(log, [{'message': {'id': 'a', 'model': '<synthetic>', 'usage': {'input_tokens': 200}}},
                        {'message': {'id': 'b', 'model': 'opus', 'usage': {'input_tokens': 10}}}])
            prices = {'models': {'opus': dict.fromkeys(('input_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens', 'output_tokens'), 1)}}
            models, dollars, advisor = claude([log], prices)
            self.assertEqual(sum(v['input_tokens'] for v in models.values()), 10)
            self.assertAlmostEqual(dollars, 0.00001)
            self.assertEqual(advisor, 0)

    def test_project_verifier_is_run_by_score(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); run = root / 'run'; run.mkdir()
            paseo = root / 'agents'; claude = root / 'claude'
            write(paseo / 'w' / 'a.json', {'provider': 'claude', 'persistence': {'sessionId': 's'}})
            jsonl(claude / 'projects' / 'p' / 's.jsonl', [{'timestamp': '2026-01-01T00:00:00Z', 'message': {'id': 'm', 'model': 'opus', 'usage': {'input_tokens': 1}}}])
            jsonl(run / 'ledger.jsonl', [{'event': 'dispatch', 'seat': 'fo', 'agentId': 'a'}])
            script = run / 'case' / 'tests' / 'test.sh'; script.parent.mkdir(parents=True)
            script.write_text('echo 1 > "$REWARD_DIR/reward.txt"\n')
            (run / 'project').mkdir()
            write(run / 'run.json', {'case': 'case', 'roots': {'paseo': str(paseo), 'claude': str(claude)}, 'arms': {'arm': {'ledger': 'ledger.jsonl', 'project': 'project'}}})
            result = subprocess.run([str(DE), 'eval', 'score', str(run)], text=True, capture_output=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            data = json.loads((run / 'score.json').read_text())['arms']['arm']
            self.assertTrue(data['check']['pass'])
            self.assertEqual(data['check']['exit_code'], 0)

    def test_show_includes_incomplete_and_learning_sections(self):
        from de_eval_score import show_eval
        with tempfile.TemporaryDirectory() as tmp:
            run = Path(tmp)
            arm = {'tokens': {'fo': {}}, 'participants_complete': True, 'missing': [], 'claude_usd_without_advisor': 1,
                   'claude_usd_with_advisor': 1, 'net_minutes': 1, 'wall_minutes': 1, 'blocked_minutes': 0,
                   'time_method': 'ledger-wait-evidence-v1', 'check': None, 'returns': {}, 'review_findings': []}
            data = {'case': 'sample', 'price_date': '2026-01-01', 'arms': {'arm': arm}}
            write(run / 'score.json', data)
            with patch('builtins.print') as printer:
                show_eval(ROOT, [str(run)])
                baseline = printer.call_count
            arm['missing'] = ['unavailable']
            write(run / 'score.json', data)
            with patch('builtins.print') as printer:
                show_eval(ROOT, [str(run)])
                warned = printer.call_count
            with patch('builtins.print') as printer:
                show_eval(ROOT, [str(run), '--learn'])
                learned = printer.call_count
            self.assertEqual(warned, baseline + 1)
            self.assertEqual(learned, warned + 2)

    def test_only_simultaneous_blocked_time_is_subtracted(self):
        from de_eval_score import blocked_wall, timestamp
        t = [timestamp(f'2026-01-01T00:0{i}:00Z') for i in range(5)]
        waits = blocked_wall([(t[0], t[4], [(t[1], t[3])]), (t[0], t[4], [(t[2], t[4])])])
        self.assertEqual(waits, [(t[2], t[3])])

    def test_participant_coverage_requires_first_officer_and_confirmation(self):
        from de_eval_score import coverage_warnings
        arm = {'tokens': {'build': {}}, 'participants_complete': True, 'missing': []}
        self.assertEqual(len(coverage_warnings(arm)), 1)
        arm['tokens']['fo'] = {}
        self.assertEqual(len(coverage_warnings(arm)), 0)
        del arm['participants_complete']
        self.assertEqual(len(coverage_warnings(arm)), 1)

    def test_price_threshold_is_per_message(self):
        from de_eval_score import rate
        prices = json.loads((ROOT / 'evals' / 'prices.yaml').read_text())
        self.assertEqual(rate('haiku', {'input_tokens': 100000}, prices)['input_tokens'], 0.1)
        self.assertEqual(rate('haiku', {'input_tokens': 100001}, prices)['input_tokens'], 0.5)

    def test_missing_record_fails_without_writing_score(self):
        with tempfile.TemporaryDirectory() as tmp:
            run = Path(tmp)
            jsonl(run / 'one.jsonl', [{'event': 'dispatch', 'seat': 'build', 'agentId': 'missing'}])
            write(run / 'run.json', {'roots': {'paseo': str(run / 'none')}, 'arms': {'one': {'ledger': 'one.jsonl'}}})
            result = subprocess.run([str(DE), 'eval', 'score', str(run)], text=True, capture_output=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertFalse((run / 'score.json').exists())


class PaseoDatabase(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.home = Path(temporary.name)
        self.run_dir = self.home / 'run'
        self.legacy = self.home / '.paseo' / 'agents'
        self.legacy.mkdir(parents=True)
        self.database = self.legacy.parent / 'paseo.db'
        jsonl(self.home / '.claude' / 'projects' / 'p' / 'session.jsonl', [{
            'timestamp': '2026-01-01T00:00:00Z',
            'message': {'id': 'message', 'model': 'opus', 'usage': {'input_tokens': 10}},
        }])

    def records(self, *ids, persistence=None):
        record = {'provider': 'claude', 'persistence': persistence}
        with closing(sqlite3.connect(self.database)) as database, database:
            database.execute('CREATE TABLE agents (id TEXT PRIMARY KEY, record_json TEXT NOT NULL)')
            database.executemany('INSERT INTO agents VALUES (?, ?)', [(agent, json.dumps(record)) for agent in ids])
        for agent in ids:
            write(self.legacy / 'workspace' / (agent + '.json'), record)

    def score(self, agent, root=None, extra=()):
        jsonl(self.run_dir / 'one.jsonl', [{'event': 'dispatch', 'seat': 'fo', 'agentId': agent}])
        arm = {'ledger': 'one.jsonl', 'agents': extra, 'participants_complete': True}
        manifest = {'arms': {'one': arm}}
        if root is not None:
            manifest['roots'] = {'paseo': str(root)}
        write(self.run_dir / 'run.json', manifest)
        self.score_file = self.run_dir / 'score.json'
        self.score_file.unlink(missing_ok=True)
        return subprocess.run([str(DE), 'eval', 'score', str(self.run_dir)], text=True, capture_output=True,
                              env={**os.environ, 'HOME': str(self.home)})

    def test_default_database_and_legacy_folder_produce_identical_scores(self):
        full = 'sample-agent-record'
        self.records(full, persistence={'sessionId': 'session'})
        extra = [{'agentId': full, 'seat': 'fo'}]
        self.database.rename(self.database.with_suffix('.saved'))
        fallback = self.score('sample', extra=extra)
        self.assertEqual(fallback.returncode, 0, fallback.stderr)
        expected = self.score_file.read_bytes()

        self.database.with_suffix('.saved').rename(self.database)
        self.legacy.rename(self.legacy.with_suffix('.migrated'))
        database = self.score('sample', extra=extra)
        self.assertEqual(database.returncode, 0, database.stderr)
        self.assertEqual(self.score_file.read_bytes(), expected)

    def test_database_path_and_agent_pattern_characters_are_literal(self):
        agent = 'agent[*]?_%'
        self.records(agent + '-record', 'agentX12-record', persistence={'sessionId': 'session'})
        named_database = self.database.with_name('agents ?#.db')
        self.database.rename(named_database)
        found = self.score(agent, named_database)
        self.assertEqual(found.returncode, 0, found.stderr)
        self.assertTrue(self.score_file.is_file())
        missing = self.score('agent*', named_database)
        expected = self.score('absent', self.legacy)
        self.assertEqual((missing.returncode, missing.stderr), (expected.returncode, expected.stderr))
        self.assertFalse(self.score_file.exists())

    def test_database_missing_and_ambiguous_ids_match_folder_errors(self):
        self.records('shared-first', 'shared-second')
        for agent in ('absent', 'shared'):
            with self.subTest(agent=agent):
                expected = self.score(agent, self.legacy)
                database = self.score(agent, self.database)
                self.assertEqual(database.returncode, 1)
                self.assertEqual(database.stderr, expected.stderr)
                self.assertFalse(self.score_file.exists())

    def test_database_seat_conflict_and_null_session_match_folder_errors(self):
        full = 'sample-agent-record'
        self.records(full)
        for extra in ([], [{'agentId': full, 'seat': 'build'}]):
            with self.subTest(extra=extra):
                expected = self.score('sample', self.legacy, extra)
                database = self.score('sample', self.database, extra)
                self.assertEqual(database.returncode, 1)
                self.assertEqual(database.stderr, expected.stderr)
                self.assertFalse(self.score_file.exists())

    def test_unreadable_database_and_missing_table_are_cli_errors(self):
        missing = self.score('sample', self.legacy)
        corrupt = self.database.with_name('corrupt.db')
        corrupt.write_bytes(b'invalid database')
        with closing(sqlite3.connect(self.database)) as database:
            database.execute('CREATE TABLE unrelated (id TEXT)')
        for path in (corrupt, self.database):
            with self.subTest(path=path.name):
                result = self.score('sample', path)
                self.assertEqual(result.returncode, 1)
                self.assertTrue(result.stderr.startswith('de: '))
                self.assertEqual(len(result.stderr.splitlines()), 1)
                self.assertNotEqual(result.stderr, missing.stderr)
                self.assertFalse(self.score_file.exists())

    def wal_database(self):
        database = sqlite3.connect(self.database)
        self.addCleanup(database.close)
        database.execute('PRAGMA journal_mode=WAL')
        database.execute('PRAGMA wal_autocheckpoint=0')
        record = {'provider': 'claude', 'persistence': {'sessionId': 'session'}}
        with database:
            database.execute('CREATE TABLE agents (id TEXT PRIMARY KEY, record_json TEXT NOT NULL)')
            database.execute('INSERT INTO agents VALUES (?, ?)', ('sample-agent-record', json.dumps(record)))
        return database

    def closed_wal_database(self):
        database = self.wal_database()
        database.execute('PRAGMA wal_checkpoint(TRUNCATE)').fetchone()
        database.close()
        for suffix in ('-wal', '-shm'):
            self.database.with_name(self.database.name + suffix).unlink(missing_ok=True)

    def test_closed_wal_database_with_nothing_beside_it_is_scored(self):
        self.closed_wal_database()
        link = self.home / 'link.db'
        link.symlink_to(self.database)
        before = self.database.read_bytes()
        for root in (None, link):
            with self.subTest(root=root):
                result = self.score('sample', root)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(self.database.read_bytes(), before)

    def test_rows_still_only_in_the_wal_are_seen_through_a_link(self):
        self.wal_database()
        link = self.home / 'link.db'
        link.symlink_to(self.database)
        for root in (None, link):
            with self.subTest(root=root):
                result = self.score('sample', root)
                self.assertEqual(result.returncode, 0, result.stderr)

    def test_scoring_leaves_nothing_beside_a_closed_wal_database(self):
        self.closed_wal_database()
        folder = self.database.parent
        names = sorted(os.listdir(folder))
        before = self.database.read_bytes()
        self.score('sample')
        self.assertEqual(sorted(os.listdir(folder)), names)
        self.assertEqual(self.database.read_bytes(), before)


if __name__ == '__main__':
    unittest.main()
