import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

PROGRESS_TIMEOUT = 10
MARK = re.compile(r'^[ \t]*(?:[-*][ \t]*)?Ruling:[ \t]*(\S+)[ \t]*\|[ \t]*ADR:[ \t]*(?:(?!none\b)[^\s|][^|\n]*|none[ \t]*—[ \t]*\S[^\n]*)[ \t]*$', re.M)
PASSING = re.compile(r'(?:compared? with|versus|vs\.?|unlike|instead of|besides|not|see|and not)\s+$', re.I)
CAPTAIN_BY = re.compile(r'(?m)^\s*by:\s*["\']?person:captain["\']?\s*$')
AT = re.compile(r'(?m)^\s*at:\s*["\']?([0-9T:.\-]+Z?)')
STATE = re.compile(r'(?m)^["\']?state["\']?[ \t]*:[ \t]*(.*?)[ \t]*$')


def moment(text):
    stamp = datetime.fromisoformat(text.strip().replace('Z', '+00:00'))
    return stamp if stamp.tzinfo else stamp.replace(tzinfo=timezone.utc)


def front_matter(body):
    found = re.match(r'---[ \t]*\n(.*?\n)---[ \t]*(?:\n|$)', body, re.S)
    return found.group(1) if found else ''


def state_folder(page):
    found = STATE.search(page.read_text())
    value = re.sub(r'\s+#.*$', '', found.group(1)).strip().strip('"\'') if found else '$inline'
    return page.parent if value in ('$inline', '') else page.parent / value


def state_cards(root):
    cards = []
    for page in sorted((root / 'docs').glob('*/README.md')):
        state = state_folder(page)
        if not state.is_dir():
            raise ValueError(f'{state}: state checkout missing')
        cards.extend(p for p in state.glob('*.md') if p.name not in ('README.md', 'rulings.md'))
        for folder in (state, state / '_archive'):
            cards.extend(folder.glob('*/index.md'))
        cards.extend((state / '_archive').glob('*.md'))
    return cards


def progress_answers(root):
    try:
        result = subprocess.run(['paseo-progress', 'show'], cwd=root, capture_output=True, text=True, timeout=PROGRESS_TIMEOUT)
    except subprocess.TimeoutExpired:
        raise ValueError(f'paseo-progress show did not finish within {PROGRESS_TIMEOUT}s')
    if result.returncode:
        raise ValueError('paseo-progress show failed: ' + (result.stderr.strip() or result.stdout.strip() or str(result.returncode)))
    section = re.search(r'(?m)^Answered[ \t]*$\n((?:[ \t]+.*(?:\n|$)|\n)*)', result.stdout)
    if not section:
        raise ValueError('paseo-progress show: Answered section missing')
    records = []
    for line in section.group(1).splitlines():
        if re.match(r'\s+Q\d+\b', line):
            records.append(line.strip())
        elif line.strip() and records:
            records[-1] += ' ' + line.strip()
        elif line.strip():
            raise ValueError(f'paseo-progress show: cannot parse answered line: {line.strip()}')
    answered = set()
    for record in records:
        found = re.match(r'Q(\d+)\s+\(.*\):\s*\S', record, re.S)
        if not found:
            raise ValueError(f'paseo-progress show: cannot parse answered record: {record}')
        answered.add(int(found.group(1)))
    return answered


def resolutions(record):
    out = []
    for chunk in re.split(r'(?m)^\s*(?:-\s*)?(?:resolution|withdrawal):\s*$', record)[1:]:
        chunk = re.split(r'(?m)^\s*application:\s*$', chunk)[0]
        ident = re.search(r'(?m)^\s*id:\s*["\']?(resolution:[^\s"\']+)', chunk)
        at = AT.search(chunk)
        text = chunk
        qs = {int(m.group(1)) for m in re.finditer(r'\bQ(\d+)\b', text) if not PASSING.search(text[:m.start()])}
        out.append((ident.group(1) if ident else None, moment(at.group(1)) if at and CAPTAIN_BY.search(chunk) else None, qs))
    return out


def check_rulings(plugin_root, args):
    if args:
        print('expected no arguments', file=sys.stderr)
        return 2
    try:
        root = Path(subprocess.run(['git', 'worktree', 'list', '--porcelain'], capture_output=True, text=True, check=True, timeout=PROGRESS_TIMEOUT).stdout.splitlines()[0][9:])
        answered = progress_answers(root)
        ledger = root / 'docs/plan/.spacedock-state/rulings.md'
        ledger_text = ledger.read_text()
        baseline = re.search(r'(?m)^Baseline:\s*Q(\d+)\s*$', ledger_text)
        cutoff = re.search(r'(?m)^Baseline-at:\s*(\S+)\s*$', ledger_text)
        if not baseline or not cutoff:
            raise ValueError(f'{ledger}: Baseline: Q<number> and Baseline-at: <timestamp> lines needed')
        baseline, cutoff = int(baseline.group(1)), moment(cutoff.group(1))
        ledger_marks = set(MARK.findall(ledger_text))
        missing = []
        asked = {}
        satisfied = set()
        for card in state_cards(root):
            body = card.read_text()
            front = front_matter(body)
            own = set(MARK.findall(body))
            if card.relative_to(root / 'docs').parts[0] == 'council':
                name = card.parent.name if card.name == 'index.md' else card.stem
                decided = re.search(r'(?m)^decided:\s*(\S+)', front)
                if re.search(r'(?m)^verdict:\s*ruled\s*$', front) and decided and moment(decided.group(1)) > cutoff \
                        and not {name, f'council:{name}'} & (own | ledger_marks):
                    missing.append(f'council:{name} | {card}')
                continue
            for record in re.split(r'(?m)^\s*- id:\s*(?=gate:)', front)[1:]:
                gate = re.match(r'\S+', record).group(0)
                found = resolutions(record)
                single = sum(1 for _, at, _ in found if at) == 1
                for ident, at, qs in found:
                    for q in qs:
                        asked.setdefault(q, []).append(card)
                        if f'Q{q}' in own:
                            satisfied.add((q, card))
                    if {ident, *(gate,) * single} & own:
                        satisfied.update((q, card) for q in qs)
                        continue
                    if qs and all(f'Q{q}' in own for q in qs):
                        continue
                    if at and at > cutoff and not any(q in answered and q > baseline for q in qs):
                        missing.append(f'{gate if single else ident} | {card}')
        for q in sorted(answered):
            if q <= baseline:
                continue
            cards = asked.get(q)
            if cards:
                if not any((q, card) in satisfied for card in cards):
                    missing.append(f'Q{q} | {cards[0]}')
            elif f'Q{q}' not in ledger_marks:
                missing.append(f'Q{q} | paseo-progress show')
        if missing:
            print('\n'.join(missing))
            return 1
        print('ok')
        return 0
    except (OSError, ValueError, IndexError, subprocess.SubprocessError) as error:
        print(f'de check rulings: {error}', file=sys.stderr)
        return 2
