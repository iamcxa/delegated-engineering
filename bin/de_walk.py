import re
import sys
from pathlib import Path


def check_walk(plugin_root, rest_args):
    if len(rest_args) != 1:
        print('expected one task card path', file=sys.stderr)
        return 2
    try:
        card = Path(rest_args[0]).read_text(encoding='utf-8')
    except (OSError, UnicodeError) as exc:
        print(f'cannot read task card: {exc}', file=sys.stderr)
        return 2
    sections = re.split(r'(?m)^## (.+?)\s*$', card)
    scope = next((sections[i + 1] for i in range(1, len(sections) - 1, 2) if sections[i] == 'Scope'), '')
    reports = [sections[i + 1] for i in range(1, len(sections) - 1, 2) if re.fullmatch(r'Stage Report: verify(?: \(.*\))?', sections[i])]
    normalize = lambda value: ' '.join(value.split())
    owed = []
    for line in scope.splitlines():
        match = re.fullmatch(r'(?:[-*] )?Walk: (user|agent) \| (.+)', line.strip())
        if match and normalize(match[2]):
            owed.append((match[1], normalize(match[2])))
    answered = set()
    for line in (reports[-1] if reports else '').splitlines():
        match = re.fullmatch(r'\s*(?:[-*] )?(?:[A-Z]+: )?Walk run: (.+)', line)
        if not match:
            continue
        fields = [normalize(field) for field in match[1].split(' | ')]
        if len(fields) == 4 and fields[0] in ('user', 'agent') and all(fields):
            answered.add((fields[0], fields[3]))
        elif len(fields) >= 3 and fields[0] == 'none' and any(fields[1:-1]) and fields[-1]:
            answered.update((reader, fields[-1]) for reader in ('user', 'agent'))
    missing = [criterion for reader, criterion in owed if '|' in criterion or (reader, criterion) not in answered]
    if missing:
        print('\n'.join(missing))
        return 1
    print('ok')
    return 0

