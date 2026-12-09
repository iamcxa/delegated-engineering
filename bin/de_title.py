import re
import sys


def check_title(plugin_root, rest_args):
    if len(rest_args) != 1:
        print('expected one title', file=sys.stderr)
        return 2
    if re.fullmatch(r'\s*[^\s()!:]+(?:\([^()\n]+\))?!?:[^\n]*', rest_args[0]):
        print('ok')
        return 0
    print('not a title release-please can parse')
    return 1
