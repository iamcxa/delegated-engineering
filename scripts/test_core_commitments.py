"""Cross-process tests over disposable project records and original sources."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest


DE = Path(__file__).resolve().parents[1] / 'bin/de'


def sha(data):
    return hashlib.sha256(data).hexdigest()


class Project:
    def __init__(self, root, project_id):
        self.root = root / project_id
        self.root.mkdir()
        self.private = root / f'{project_id}-private'
        self.private.mkdir(mode=0o700)
        self.project_id = project_id
        self.agent_id = f'{project_id}-assigned-agent'
        self.binding = self.private / 'binding.json'
        self.record = self.private / 'records.json'
        binding = {'schema': 1, 'agent_id': self.agent_id, 'project_id': project_id,
                   'role': 'main-fo', 'project_root': str(self.root.resolve())}
        self.write(self.binding, binding)
        self.pin = sha(self.binding.read_bytes())
        self.outcome = {'id': 'service', 'goal': f'Restore {project_id}',
                        'acceptance': ['Operator confirms recovery'],
                        'source': self.source('goal.txt', f'{project_id} recovery objective')}
        self.decision = {'id': 'limits', 'restriction': f'{project_id}: isolated run only',
                         'source': self.source('limits.txt', 'Original scope decision')}
        self.snapshot = {'schema': 1, 'project_id': project_id,
                         'outcomes': [self.outcome], 'decisions': [self.decision],
                         'events': [], 'evidence': []}
        self.persist()

    @staticmethod
    def write(path, value):
        path.write_text(json.dumps(value), encoding='utf-8')
        path.chmod(0o600)

    def source(self, name, content):
        path = self.private / name
        path.write_text(content, encoding='utf-8')
        path.chmod(0o600)
        return {'path': name, 'sha256': sha(path.read_bytes())}

    def persist(self):
        self.write(self.record, self.snapshot)

    def capture(self):
        self.snapshot = json.loads(self.record.read_bytes())

    def event(self, key='first', revision=1, kind='commitment', **details):
        row = dict(kind=kind, id=key, project_id=self.project_id, revision=revision,
                   source=self.source(f'{key}-{revision}-{kind}.txt', f'{kind} {key} r{revision}'))
        if kind == 'commitment':
            row.update(outcome_id='service', deliverable=f'Pending result for {key}',
                       owner=f'{self.project_id}-owner', next_action='Prepare the evidence',
                       waiting_on=None, decisions=['limits'])
        return {**row, **details}

    def evidence(self, key, number=1):
        work = dict(id=f'{key}-work', commitment_id=key, revision=number,
                    project_id=self.project_id, kind='work', status='complete', ticket='T41',
                    source=self.source(f'{key}-r{number}-work.txt', f'Independent work verification r{number}'))
        delivery = dict(id=f'{key}-receipt', commitment_id=key, revision=number,
                        project_id=self.project_id, kind='delivery', status='delivered',
                        work_id=work['id'], work_sha256=work['source']['sha256'],
                        source=self.source(f'{key}-r{number}-receipt.txt', f'Original delivery confirmation r{number}'))
        return work, delivery

    def invoke(self, verb, value=None, **overrides):
        args = {'binding': self.binding, 'binding-sha256': self.pin, 'project-root': self.root,
                'agent-id': self.agent_id, 'role': 'main-fo', **overrides}
        flags = [str(value) for name, item in args.items() for value in (f'--{name}', item)]
        return subprocess.run([DE, 'core', verb, *flags], cwd=self.root,
                              input=json.dumps(value), capture_output=True, text=True)

    def bytes(self):
        return {file.relative_to(self.private): file.read_bytes()
                for file in self.private.rglob('*') if file.is_file()}


class CoreCommitments(unittest.TestCase):
    def setUp(self):
        fixture = tempfile.TemporaryDirectory()
        self.addCleanup(fixture.cleanup)
        self.base = Path(fixture.name)
        self.project = Project(self.base, 'river')
        self.other = Project(self.base, 'orchard')

    def run_cli(self, verb='brief', value=None, **overrides):
        result = self.project.invoke(verb, value, **overrides)
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)

    def refused(self, verb, value=None, **overrides):
        before = self.project.bytes()
        result = self.project.invoke(verb, value, **overrides)
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stdout, '')
        self.assertEqual(before, self.project.bytes())

    def test_reopen_reads_original_outcome_limits_and_unfiled_commitment_without_side_effects(self):
        self.assertEqual(self.run_cli()['open'], [])
        event = self.project.event()
        self.assertEqual(self.run_cli('record', event)['status'], 'recorded')
        before = self.project.bytes()
        item = self.run_cli()
        self.assertEqual(item['project_id'], self.project.project_id)
        self.assertEqual(item['role'], 'main-fo')
        as_of = datetime.fromisoformat(item['as_of'].replace('Z', '+00:00'))
        self.assertIsNotNone(as_of.tzinfo)
        self.assertEqual(item['snapshot_sha256'], sha(self.project.record.read_bytes()))
        self.assertEqual(item['outcomes'], [self.project.outcome])
        self.assertEqual(item['decisions'], [self.project.decision])
        self.assertEqual(item['open'][0]['owner'], event['owner'])
        self.assertEqual(item['open'][0]['next_action'], event['next_action'])
        self.assertEqual(item['open'][0]['source'], event['source'])
        self.assertEqual(item['open'][0]['phase'], 'no_linked_evidence')
        self.assertEqual(self.run_cli('record', event)['status'], 'already_recorded')
        self.assertEqual(before, self.project.bytes())
        self.assertEqual(list(self.project.root.iterdir()), [])

    def test_distinguishes_open_waiting_work_complete_and_delivered_using_original_evidence(self):
        records = {
            'open': self.project.event('open'),
            'wait': self.project.event('wait', waiting_on='Operator acceptance slot'),
            'work': self.project.event('work', delivery_action='Confirm receiver acceptance'),
            'shipped': self.project.event('shipped'),
        }
        for event in records.values():
            self.run_cli('record', event)
        self.project.capture()
        work, delivery = self.project.evidence('shipped')
        only_work, _ = self.project.evidence('work')
        other_work, _ = self.other.evidence('open')
        unmapped, _ = self.project.evidence('unknown')
        self.project.snapshot['evidence'] = [work, only_work, delivery, other_work, unmapped]
        self.project.persist()
        brief = self.run_cli()
        self.assertEqual({row['id']: row['phase'] for row in brief['open']},
                         {'open': 'no_linked_evidence', 'work': 'awaiting_delivery'})
        self.assertEqual(brief['waiting'][0]['waiting_on'], records['wait']['waiting_on'])
        completed_work = next(row for row in brief['open'] if row['id'] == 'work')
        self.assertEqual(completed_work['next_action'], records['work']['delivery_action'])
        self.assertEqual(brief['delivered'][0]['evidence'], {'work': work, 'delivery': delivery})
        self.assertIsNone(brief['delivered'][0]['next_action'])
        self.assertEqual(brief['unmatched_work'], [unmapped])
        self.assertEqual(len(brief['unknown']), 1)

        # Reusing a ticket in another project cannot associate it with this promise.
        different = self.other.event('open', deliverable='New fixture with the same work ticket')
        answer = self.other.invoke('record', different)
        self.assertEqual(answer.returncode, 0, answer.stderr)
        reopened = json.loads(self.other.invoke('brief').stdout)
        self.assertEqual(reopened['open'][0]['deliverable'], different['deliverable'])
        self.assertFalse(reopened['delivered'])

    def test_withdrawal_survives_replayed_old_reminder_and_rejects_conflicts(self):
        original = self.project.event()
        self.run_cli('record', original)
        withdrawal = self.project.event(revision=2, kind='withdrawal')
        self.run_cli('withdraw', withdrawal)
        before = self.project.bytes()
        self.assertEqual(self.run_cli('record', original)['status'], 'already_recorded')
        self.assertEqual(self.run_cli('withdraw', withdrawal)['status'], 'already_recorded')
        self.assertEqual(self.project.bytes(), before)
        brief = self.run_cli()
        self.assertEqual(brief['withdrawn'][0]['source'], withdrawal['source'])
        self.assertFalse(brief['open'] or brief['waiting'] or brief['delivered'])
        self.refused('record', {**original, 'owner': 'different owner'})
        self.refused('record', self.project.event(revision=4))
        self.refused('withdraw', self.project.event('never-recorded', kind='withdrawal'))
        self.project.capture()
        self.project.snapshot['events'].append({
            **self.project.snapshot['events'][-1], 'event': {**withdrawal, 'source': original['source']},
        })
        self.project.persist()
        conflict = self.run_cli()
        self.assertFalse(conflict['withdrawn'] or conflict['open'])
        self.assertEqual(conflict['unknown'][0]['id'], original['id'])

    def test_stale_receipts_keep_current_open_and_waiting_actions(self):
        ready = self.project.event('ready', revision=2, delivery_action='Send the current result')
        waiting = self.project.event('waiting', revision=2, waiting_on='Next handover window')
        for event in (ready, waiting):
            self.run_cli('record', self.project.event(event['id']))
            self.run_cli('record', event)
        self.project.capture()
        old_work, old_receipt = self.project.evidence('ready')
        work, receipt = self.project.evidence('ready', number=2)
        _, other_receipt = self.project.evidence('waiting')
        self.project.snapshot['evidence'] = [old_work, old_receipt, work, other_receipt]
        self.project.persist()
        before = self.project.bytes()

        brief = self.run_cli()
        self.assertFalse(brief['delivered'] or brief['unknown'])
        current = brief['open'][0]
        self.assertEqual((current['id'], current['revision']), (ready['id'], 2))
        self.assertEqual(current['phase'], 'awaiting_delivery')
        self.assertEqual(current['next_action'], ready['delivery_action'])
        self.assertEqual(current['evidence'], {'work': work})
        self.assertEqual([entry['source'] for entry in current['historical_evidence']],
                         [old_work['source'], old_receipt['source']])
        self.assertEqual({entry['status'] for entry in current['historical_evidence']},
                         {'stale_not_delivery_proof'})
        pending = brief['waiting'][0]
        self.assertEqual(pending['id'], waiting['id'])
        self.assertEqual(pending['phase'], 'no_linked_evidence')
        self.assertEqual(pending['next_action'], waiting['next_action'])
        self.assertEqual(pending['waiting_on'], waiting['waiting_on'])
        self.assertEqual(pending['historical_evidence'][0]['source'], other_receipt['source'])
        self.assertEqual(self.project.bytes(), before)

        self.project.snapshot['evidence'].append(receipt)
        self.project.persist()
        delivered = self.run_cli()['delivered'][0]
        self.assertEqual(delivered['revision'], 2)
        self.assertEqual(delivered['evidence']['delivery'], receipt)
        self.assertEqual(delivered['historical_evidence'], current['historical_evidence'])

    def test_historical_source_diagnostics_do_not_block_current_work_or_reopen_withdrawal(self):
        old = self.project.event()
        current = self.project.event(revision=2, delivery_action='Hand over the current result')
        self.run_cli('record', old)
        self.run_cli('record', current)
        old_work, old_receipt = self.project.evidence(old['id'])
        work, _ = self.project.evidence(old['id'], number=2)
        self.project.capture()
        self.project.snapshot['evidence'] = [old_work, old_receipt, work]
        self.project.persist()
        (self.project.private / old['source']['path']).write_text('Edited historical commitment')
        (self.project.private / old_receipt['source']['path']).unlink()

        brief = self.run_cli()
        active = brief['open'][0]
        self.assertEqual(active['next_action'], current['delivery_action'])
        self.assertEqual(active['evidence'], {'work': work})
        self.assertFalse(brief['unknown'] or brief['delivered'])
        self.assertEqual([entry['source'] for entry in active['diagnostics']],
                         [old['source'], old_receipt['source']])
        self.assertEqual({entry['code'] for entry in active['diagnostics']},
                         {'historical_source_unconfirmed'})

        withdrawal = self.project.event(revision=3, kind='withdrawal')
        self.run_cli('withdraw', withdrawal)
        before = self.project.bytes()
        brief = self.run_cli()
        self.assertFalse(brief['open'] or brief['waiting'] or brief['delivered'])
        inactive = brief['withdrawn'][0]
        self.assertEqual(inactive['source'], withdrawal['source'])
        self.assertEqual(inactive['diagnostics'], active['diagnostics'])
        self.assertEqual([entry['revision'] for entry in inactive['historical_evidence']], [1, 1, 2])
        self.assertEqual(self.project.bytes(), before)

    def test_current_evidence_conflicts_and_future_evidence_fail_closed(self):
        self.run_cli('record', self.project.event())
        changed = self.project.event(revision=2, owner='new owner')
        self.run_cli('record', changed)
        self.project.capture()
        old_work, old_receipt = self.project.evidence('first')
        work, receipt = self.project.evidence('first', number=2)
        for evidence in ([work, {**receipt, 'work_sha256': '0' * 64}],
                         [work, receipt, {**receipt, 'id': 'another receipt'}],
                         [work, {**work, 'id': 'conflicting work record'}],
                         [{**work, 'source': {'path': 'missing', 'sha256': '0' * 64}}, receipt],
                         [work, {**receipt, 'revision': 3}], [receipt]):
            with self.subTest(evidence=evidence):
                self.project.snapshot['evidence'] = [old_work, old_receipt, *evidence]
                self.project.persist()
                brief = self.run_cli()
                self.assertFalse(brief['delivered'] or brief['open'] or brief['waiting'])
                disputed = brief['unknown'][0]
                self.assertEqual(disputed['owner'], changed['owner'])
                self.assertEqual([entry['source'] for entry in disputed['historical_evidence']],
                                 [old_work['source'], old_receipt['source']])
                self.assertNotIn('next_action', disputed)

        self.project.snapshot['evidence'] = [old_work, old_receipt, work]
        self.project.persist()
        (self.project.private / work['source']['path']).write_text('Changed current work source')
        brief = self.run_cli()
        self.assertFalse(brief['delivered'] or brief['open'] or brief['waiting'])
        self.assertEqual(brief['unknown'][0]['revision'], 2)

    def test_missing_original_source_and_identity_fail_closed(self):
        valid = self.project.event()
        self.refused('record', {**valid, 'source': None})
        self.refused('record', {**valid, 'kind': 'idea'})
        self.refused('record', {**valid, 'project_id': self.other.project_id})
        self.refused('brief', **{'agent-id': self.other.agent_id})
        self.refused('brief', **{'project-root': self.other.root})
        self.refused('brief', **{'binding-sha256': '0' * 64})
        self.refused('brief', role='verify')
        self.run_cli('record', valid)
        (self.project.private / valid['source']['path']).write_text('new bytes')
        current = self.run_cli()
        self.assertFalse(current['open'])
        self.assertEqual(current['unknown'][0]['id'], valid['id'])
        self.project.capture()
        self.project.snapshot['project_id'] = self.other.project_id
        self.project.persist()
        self.refused('brief')

    def test_concurrent_writes_and_retries_do_not_lose_commitments(self):
        events = [self.project.event(str(index)) for index in range(6)]
        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(lambda event: self.project.invoke('record', event),
                                    events + [events[0], events[1]]))
        counts = {'recorded': 0, 'already_recorded': 0}
        for result in results:
            self.assertEqual(result.returncode, 0, result.stderr)
            counts[json.loads(result.stdout)['status']] += 1
        self.assertEqual(counts, {'recorded': 6, 'already_recorded': 2})
        self.assertEqual({row['id'] for row in self.run_cli()['open']},
                         {event['id'] for event in events})
