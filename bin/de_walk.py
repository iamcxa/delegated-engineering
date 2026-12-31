import json
import re
import subprocess
import sys
from pathlib import Path
from typing import Literal, NamedTuple, Optional, cast


PAGE_NAMES = ('SKILL.md', 'AGENTS.md', 'CLAUDE.md', 'PROTOCOL.md')
PAGE_PATHS = (r'workflows/[^/]+/workflow/README\.md', r'docs/[^/]+/README\.md')


Reader = Literal['user', 'agent']
WalkStatus = Literal['outstanding', 'walked', 'declined']
Walk = tuple[Reader, str]
WalkFacts = NamedTuple('WalkFacts', [('owed', list[Walk]), ('exempt', bool), ('walked', set[Walk]), ('declined', set[str])])
READERS: tuple[Reader, ...] = ('user', 'agent')
OUTSTANDING: Literal['outstanding'] = 'outstanding'


def is_page(path: str) -> bool:
    return path.rsplit('/', 1)[-1] in PAGE_NAMES or any(re.fullmatch(pattern, path) for pattern in PAGE_PATHS)


def changed_pages(revision_range: str) -> Optional[list[str]]:
    if revision_range.startswith('-') or '..' not in revision_range:
        print('expected a git range <base>..<head>', file=sys.stderr)
        return None
    done = subprocess.run(['git', 'diff', '--name-only', '--no-renames', '--no-relative', '-z', revision_range, '--'], capture_output=True, text=True)
    if done.returncode != 0:
        print('cannot read the git range: ' + ' '.join(done.stderr.split()), file=sys.stderr)
        return None
    paths = [path for path in done.stdout.split('\0') if path]
    if not paths:
        print('the range changes no file', file=sys.stderr)
        return None
    return [path for path in paths if is_page(path)]


def read_walks(card: str) -> WalkFacts:
    sections = re.split(r'(?m)^## (.+?)\s*$', card)
    scope = next((sections[i + 1] for i in range(1, len(sections) - 1, 2) if sections[i] == 'Scope'), '')
    reports = [sections[i + 1] for i in range(1, len(sections) - 1, 2) if re.fullmatch(r'Stage Report: verify(?: \(.*\))?', sections[i])]
    def normalize(value: str) -> str:
        return ' '.join(value.split())

    owed: list[Walk] = []
    for line in scope.splitlines():
        match = re.fullmatch(r'(?:[-*] )?Walk: (user|agent) \| (.+)', line.strip())
        if match and normalize(match[2]):
            owed.append((cast(Reader, match[1]), normalize(match[2])))
    exempt = any(
        (match := re.fullmatch(r'(?:[-*] )?Walk: none \((.+)\)', line.strip())) and normalize(match[1])
        for line in scope.splitlines()
    )
    walked: set[Walk] = set()
    declined = set()
    for line in (reports[-1] if reports else '').splitlines():
        match = re.fullmatch(r'\s*(?:[-*] )?(?:[A-Z]+: )?Walk run: (.+)', line)
        if not match:
            continue
        fields = [normalize(field) for field in match[1].split(' | ')]
        if len(fields) == 4 and fields[0] in READERS and all(fields):
            walked.add((cast(Reader, fields[0]), fields[3]))
        elif len(fields) >= 3 and fields[0] == 'none' and any(fields[1:-1]) and fields[-1]:
            declined.add(fields[-1])
    return WalkFacts(owed=owed, exempt=exempt, walked=walked, declined=declined)


def walk_status(reader: Reader, criterion: str, walked: set[Walk], declined: set[str]) -> WalkStatus:
    if '|' in criterion:
        return OUTSTANDING
    if (reader, criterion) in walked:
        return 'walked'
    return 'declined' if criterion in declined else OUTSTANDING


def list_walks(rest_args: list[str]) -> int:
    if len(rest_args) != 1:
        print('expected a task card path', file=sys.stderr)
        return 2
    try:
        card = Path(rest_args[0]).read_text(encoding='utf-8')
    except (OSError, UnicodeError) as exc:
        print(f'cannot read task card: {exc}', file=sys.stderr)
        return 2
    owed, _, walked, declined = read_walks(card)
    print(json.dumps([
        {'reader': reader, 'criterion': criterion, 'status': walk_status(reader, criterion, walked, declined)}
        for reader, criterion in owed
    ], ensure_ascii=False))
    return 0


def check_walk(plugin_root: Path, rest_args: list[str]) -> int:
    if rest_args[:1] == ['--json']:
        return list_walks(rest_args[1:])
    if len(rest_args) not in (1, 2):
        print('expected a task card path and an optional git range', file=sys.stderr)
        return 2
    try:
        card = Path(rest_args[0]).read_text(encoding='utf-8')
    except (OSError, UnicodeError) as exc:
        print(f'cannot read task card: {exc}', file=sys.stderr)
        return 2
    pages = None
    if len(rest_args) == 2:
        pages = changed_pages(rest_args[1])
        if pages is None:
            return 2
    owed, exempt, walked, declined = read_walks(card)
    missing = [criterion for reader, criterion in owed if walk_status(reader, criterion, walked, declined) == OUTSTANDING]
    if pages and not owed and not exempt:
        missing = pages
    if missing:
        print('\n'.join(missing))
        return 1
    print('ok')
    return 0
