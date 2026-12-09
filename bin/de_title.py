import re
import sys


def valid_title(value):
    return re.fullmatch(r'\s*[^\s()!:]+(?:\([^()\n]+\))?!?:[^\n]*', value) is not None


def check_title(plugin_root, rest_args):
    if not rest_args:
        lines = sys.stdin.read().splitlines()
        if len(lines) != 1:
            print('not a title release-please can parse')
            return 1
        rest_args = lines
    if len(rest_args) != 1:
        print('expected one title', file=sys.stderr)
        return 2
    if valid_title(rest_args[0]):
        print('ok')
        return 0
    print('not a title release-please can parse')
    return 1
