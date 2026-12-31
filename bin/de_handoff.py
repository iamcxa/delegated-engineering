import re
import sys
from pathlib import Path


def sections(card: str) -> dict[str, str]:
    parts = re.split(r'(?m)^## (.+?)\s*$', card)
    return {parts[i]: parts[i + 1] for i in range(1, len(parts) - 1, 2)}


def check_handoff(plugin_root: Path, rest_args: list[str]) -> int:
    if len(rest_args) != 1:
        print('expected a task card path', file=sys.stderr)
        return 2
    try:
        card = Path(rest_args[0]).read_text(encoding='utf-8')
    except (OSError, UnicodeError) as exc:
        print(f'cannot read task card: {exc}', file=sys.stderr)
        return 2
    scope = sections(card).get('Scope', '')
    owed = [m[1] for line in scope.splitlines()
            if (m := re.fullmatch(r'(?:(?:[-*]|\d+\.) )?(Handoff: .+)', line.strip()))]
    def norm(name: str) -> str:
        return name.strip().strip('"\'').strip().casefold()
    builder_match = re.search(r'(?m)^builder:(.*)$', card.split('\n## ', 1)[0])
    builder = norm(builder_match[1]) if builder_match and norm(builder_match[1]) else None
    rest = card.replace(scope, '', 1).splitlines()
    ran = set()
    for line in rest:
        if m := re.fullmatch(r'(?:[-*] )?Ran: (direction|outcome) \| (\S.*?) \| (\S.*)', line.strip()):
            if builder is not None and norm(m[2]) not in ('', builder):
                ran.add(m[1])
    missing = [line for line in owed
               if not (m := re.fullmatch(r'Handoff: (direction|outcome) ->.*', line)) or m[1] not in ran]
    if missing:
        print('\n'.join(missing))
        return 1
    print('ok')
    return 0
