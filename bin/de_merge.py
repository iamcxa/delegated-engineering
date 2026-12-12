import json
import re
import subprocess
import sys

from de_title import valid_title


def merge(plugin_root, args):
    if (len(args) != 3 or not re.fullmatch(r'[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?/[A-Za-z0-9_.-]+', args[0])
            or args[0].split('/')[1] in ('.', '..') or not re.fullmatch(r'[1-9][0-9]*', args[1])
            or not re.fullmatch(r'[0-9a-fA-F]{40}', args[2])):
        print('expected owner/repo, pull request number and reviewed head', file=sys.stderr)
        return 2
    repo, number, head = args
    path = f'repos/{repo}/pulls/{number}'
    try:
        result = subprocess.run(['gh', 'api', path], capture_output=True, text=True, timeout=60)
        if result.returncode:
            raise ValueError('cannot read pull request')
        data = json.loads(result.stdout)
        title = data['title']
        current = data['head']['sha']
        if not isinstance(title, str) or not isinstance(current, str) or not re.fullmatch(r'[0-9a-fA-F]{40}', current):
            raise ValueError('cannot read pull request')
    except (OSError, ValueError, KeyError, TypeError, AttributeError, subprocess.TimeoutExpired):
        print('cannot run gh or read its answer', file=sys.stderr)
        return 2
    if title != title.strip() or not valid_title(title):
        print('not a title release-please can parse')
        return 1
    if current != head:
        print('pull request head differs from reviewed head')
        return 1
    try:
        base = data['base']['ref']
        if (not isinstance(base, str) or not re.fullmatch(r'[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*', base)
                or '..' in base or any(part == '.' for part in base.split('/'))):
            raise ValueError('cannot read base branch')
        # GitHub answers a tag of the same name when the branch is gone; the full ref makes that a 404. Not tested in the suite: the stand-in cannot answer as GitHub does for a tag.
        # An answer nested too deep to parse is left untested; it returns 2 before the merge call.
        result = subprocess.run(['gh', 'api', f'repos/{repo}/compare/refs/heads/{base}...{head}'],
                                capture_output=True, text=True, timeout=60)
        if result.returncode:
            raise ValueError('cannot compare with base')
        behind = json.loads(result.stdout)['behind_by']
        if isinstance(behind, bool) or not isinstance(behind, int) or behind < 0:
            raise ValueError('cannot read comparison')
    except (OSError, ValueError, KeyError, TypeError, AttributeError, RecursionError, subprocess.TimeoutExpired):
        print('cannot run gh or read its answer', file=sys.stderr)
        return 2
    if behind:
        print('head is behind its base: bring the branch up to date with its base and run the checks again on the new head')
        return 1
    try:
        result = subprocess.run(['gh', 'api', '-X', 'PUT', path + '/merge', '-f', 'merge_method=squash',
                                 '-f', 'sha=' + head, '-f', 'commit_title=' + title + f' (#{number})',
                                 '-f', 'commit_message='], capture_output=True, text=True, timeout=60)
        if result.returncode:
            for output in (result.stdout, result.stderr):
                try:
                    message = json.loads(output)['message']
                    if isinstance(message, str) and message.split():
                        print(' '.join(message.splitlines()))
                        return 1
                except (ValueError, KeyError, TypeError):
                    pass
            raise ValueError('cannot read merge refusal')
        data = json.loads(result.stdout)
        if data['merged'] is False:
            print('merge refused')
            return 1
        if data['merged'] is not True or not isinstance(data['sha'], str) or not re.fullmatch(r'[0-9a-fA-F]{40}', data['sha']):
            raise ValueError('cannot read merge result')
        print(data['sha'])
        return 0
    except (OSError, ValueError, KeyError, TypeError, AttributeError, subprocess.TimeoutExpired):
        print('merge may have happened; read the pull request state before a second try', file=sys.stderr)
        return 2
