import re
import subprocess
import sys
from pathlib import Path

MARK = re.compile(r'^\s*(?:[-*]\s*)?Ruling:\s*(\S+)\s*\|\s*ADR:\s*(?:\S[^|\n]*|none\s*—\s*\S.+)\s*$', re.M)
QUESTION = re.compile(r'\bQ(\d+)\b')


def check_rulings(plugin_root, args):
    if args:
        print('expected no arguments', file=sys.stderr)
        return 2
    try:
        root = Path(subprocess.run(['git', 'worktree', 'list', '--porcelain'], capture_output=True, text=True, check=True).stdout.splitlines()[0][9:])
        result = subprocess.run(['paseo-progress', 'show'], cwd=root, capture_output=True, text=True)
        if result.returncode:
            raise ValueError('paseo-progress show failed: ' + (result.stderr.strip() or result.stdout.strip() or str(result.returncode)))
        section = re.search(r'(?m)^Answered\s*$\n((?:[ \t]+.*\n|\n)*)', result.stdout)
        if not section:
            raise ValueError('paseo-progress show: Answered section missing')
        questions = {int(n) for n in re.findall(r'(?m)^\s*Q(\d+)\s+\([^\n]*\):\s*\S', section.group(1))}
        ledger = root / 'docs/plan/.spacedock-state/rulings.md'
        text = ledger.read_text()
        baseline = re.search(r'(?m)^Baseline:\s*Q(\d+)\s*$', text)
        if not baseline:
            raise ValueError(f'{ledger}: Baseline: Q<number> missing')
        baseline = int(baseline.group(1))
        cards = []
        for page in sorted((root / 'docs').glob('*/README.md')):
            if not re.search(r'(?m)^state:\s*\.spacedock-state\s*$', page.read_text()):
                continue
            state = page.parent / '.spacedock-state'
            if not state.is_dir():
                raise ValueError(f'{state}: state checkout missing')
            cards.extend(p for p in state.glob('*.md') if p.name not in ('README.md', 'rulings.md'))
            cards.extend(state.glob('*/index.md'))
            cards.extend(state.glob('_archive/*.md'))
            cards.extend(state.glob('_archive/*/index.md'))
        contents = {p: p.read_text() for p in cards}
        marks = {p: set(MARK.findall(s)) for p, s in contents.items()}
        global_marks = set(MARK.findall(text))
        missing = []
        associated = {}
        marked_questions = set()
        for p, body in contents.items():
            front = body.split('---', 2)[1] if body.startswith('---') and body.count('---') >= 2 else ''
            if p.parent.parent.name == 'council' and not re.search(r'(?m)^verdict:\s*ruled\s*$', front):
                continue
            for block in re.split(r'(?m)^\s*resolution:\s*$', front)[1:]:
                block = re.split(r'(?m)^\s*application:\s*$', block)[0]
                if not re.search(r'(?m)^\s*by:\s*["\']?person:captain', block):
                    continue
                ref = re.search(r'(?m)^\s*id:\s*["\']?([^\s"\']+)', block)
                qs = {int(n) for n in QUESTION.findall(block)}
                for q in qs:
                    associated.setdefault(q, set()).add(p)
                    if ref and ref.group(1) in marks[p]:
                        marked_questions.add(q)
                if qs and max(qs) <= baseline:
                    continue
                if not qs:
                    if ref and ref.group(1) not in marks[p]:
                        missing.append(f'{ref.group(1)} | {p}: no Q number to compare with baseline')
                elif ref and ref.group(1) not in marks[p] and not any(f'Q{q}' in marks[p] for q in qs):
                    missing.append(f'{ref.group(1)} | {p}')
        for q in sorted(questions):
            if q <= baseline or q in marked_questions:
                continue
            ref = f'Q{q}'
            owners = associated.get(q, set())
            if owners:
                if any(ref in marks[p] for p in owners):
                    continue
                missing.append(f'{ref} | ' + ', '.join(str(p) for p in sorted(owners)))
            elif ref not in global_marks:
                missing.append(f'{ref} | paseo-progress show')
        if missing:
            print('\n'.join(missing))
            return 1
        print('ok')
        return 0
    except (OSError, ValueError, subprocess.SubprocessError, IndexError) as error:
        print(f'de check rulings: {error}', file=sys.stderr)
        return 2
