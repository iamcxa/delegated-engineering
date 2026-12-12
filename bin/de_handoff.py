import re
import sys
from pathlib import Path


def sections(card):
    parts = re.split(r'(?m)^## (.+?)\s*$', card)
    return {parts[i]: parts[i + 1] for i in range(1, len(parts) - 1, 2)}


def check_handoff(plugin_root, rest_args):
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
    handed = {m[1] for line in card.replace(scope, '', 1).splitlines()
              if (m := re.fullmatch(r'(?:[-*] )?Handed: (direction|outcome) \| \S.*? \| \S.*', line.strip()))}
    missing = [line for line in owed
               if not (m := re.fullmatch(r'Handoff: (direction|outcome) ->.*', line)) or m[1] not in handed]
    if missing:
        print('\n'.join(missing))
        return 1
    print('ok')
    return 0
