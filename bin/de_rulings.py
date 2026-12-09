import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

MARK = re.compile(r'^\s*(?:[-*]\s*)?Ruling:\s*(\S+)\s*\|\s*ADR:\s*(?:\S[^|\n]*|none\s*—\s*\S.+)\s*$', re.M)
QUESTION = re.compile(r'\bQ(\d+)\b')
CAPTAIN = re.compile(r'by:\s*["\']?person:captain["\']?\s*\n\s*at:\s*["\']?([0-9T:.\-]+Z?)')


def moment(text):
    stamp = datetime.fromisoformat(text.strip().replace('Z', '+00:00'))
    return stamp if stamp.tzinfo else stamp.replace(tzinfo=timezone.utc)


def front_matter(body):
    parts = body.split('---', 2)
    return parts[1] if body.startswith('---') and len(parts) == 3 else ''


def state_cards(root):
    cards = []
    for page in sorted((root / 'docs').glob('*/README.md')):
        if not re.search(r'(?m)^state:\s*\.spacedock-state\s*$', page.read_text()):
            continue
        state = page.parent / '.spacedock-state'
        if not state.is_dir():
            raise ValueError(f'{state}: state checkout missing')
        cards.extend(p for p in state.glob('*.md') if p.name not in ('README.md', 'rulings.md'))
        for folder in (state, state / '_archive'):
            cards.extend(folder.glob('*/index.md'))
        cards.extend((state / '_archive').glob('*.md'))
    return cards


def progress_answers(root):
    result = subprocess.run(['paseo-progress', 'show'], cwd=root, capture_output=True, text=True)
    if result.returncode:
        raise ValueError('paseo-progress show failed: ' + (result.stderr.strip() or result.stdout.strip() or str(result.returncode)))
    section = re.search(r'(?m)^Answered\s*$\n((?:[ \t]+.*\n|\n)*)', result.stdout)
    if not section:
        raise ValueError('paseo-progress show: Answered section missing')
    return {int(n) for n in re.findall(r'(?m)^\s*Q(\d+)\s+\(.*\):\s*\S', section.group(1))}


def check_rulings(plugin_root, args):
    if args:
        print('expected no arguments', file=sys.stderr)
        return 2
    try:
        root = Path(subprocess.run(['git', 'worktree', 'list', '--porcelain'], capture_output=True, text=True, check=True).stdout.splitlines()[0][9:])
        answered = progress_answers(root)
        ledger = root / 'docs/plan/.spacedock-state/rulings.md'
        ledger_text = ledger.read_text()
        baseline = re.search(r'(?m)^Baseline:\s*Q(\d+)\s*$', ledger_text)
        cutoff = re.search(r'(?m)^Baseline-at:\s*(\S+)\s*$', ledger_text)
        if not baseline or not cutoff:
            raise ValueError(f'{ledger}: Baseline: Q<number> and Baseline-at: <timestamp> lines needed')
        baseline, cutoff = int(baseline.group(1)), moment(cutoff.group(1))
        contents = {p: p.read_text() for p in state_cards(root)}
        marked = set(MARK.findall(ledger_text))
        for body in contents.values():
            marked.update(MARK.findall(body))
        missing = []
        asked = {}
        for card, body in contents.items():
            front = front_matter(body)
            if card.parent.parent.name == 'council':
                decided = re.search(r'(?m)^decided:\s*(\S+)', front)
                if re.search(r'(?m)^verdict:\s*ruled\s*$', front) and decided and moment(decided.group(1)) > cutoff \
                        and card.stem not in marked and f'council:{card.stem}' not in marked:
                    missing.append(f'council:{card.stem} | {card}')
                continue
            for record in re.split(r'(?m)^\s*- id:\s*(?=gate:)', front)[1:]:
                gate = re.match(r'\S+', record).group(0)
                resolutions = re.findall(r'(?m)^\s*id:\s*["\']?(resolution:[^\s"\']+)', record)
                stamps = [moment(at) for at in CAPTAIN.findall(record)]
                questions = {int(n) for n in QUESTION.findall(record)}
                for q in questions:
                    asked.setdefault(q, card)
                if not stamps or max(stamps) <= cutoff:
                    continue
                if {gate, *resolutions, *(f'Q{q}' for q in questions)} & marked:
                    marked.update(f'Q{q}' for q in questions)
                    continue
                if not any(q in answered and q > baseline for q in questions):
                    missing.append(f'{gate} | {card}')
        for q in sorted(answered):
            if q > baseline and f'Q{q}' not in marked:
                missing.append(f'Q{q} | {asked.get(q, "paseo-progress show")}')
        if missing:
            print('\n'.join(missing))
            return 1
        print('ok')
        return 0
    except (OSError, ValueError, subprocess.SubprocessError, IndexError) as error:
        print(f'de check rulings: {error}', file=sys.stderr)
        return 2
