#!/usr/bin/env python3
"""Decide whether the open release pull request may be merged.

usage: release_ready.py PULLS_JSON CHECKS_JSON

PULLS_JSON is `gh pr list --json number,headRefOid,isCrossRepository,isDraft` of the release
branch; CHECKS_JSON is `gh pr view <n> --json headRefOid,statusCheckRollup`, or {} with no
pull request. Exit 0 prints "<number> <head>", 1 prints why not, 2 means unreadable input.
"""
import json
import sys

PASSED = ('SUCCESS', 'NEUTRAL', 'SKIPPED')


class Refused(Exception):
    pass


def passed(check, conclusions=PASSED):
    if check['__typename'] == 'StatusContext':
        return check['state'] == 'SUCCESS'
    return check['__typename'] == 'CheckRun' and check['status'] == 'COMPLETED' and check['conclusion'] in conclusions


def succeeded(check):
    return passed(check, ('SUCCESS',))


def replaced(check, checks):
    """A cancelled run counts for nothing once a run of the same check passed after it."""
    return check.get('conclusion') == 'CANCELLED' and any(
        succeeded(other) and other.get('__typename') == 'CheckRun'
        and (other['workflowName'], other['name']) == (check['workflowName'], check['name'])
        and other['startedAt'] >= check['startedAt']
        for other in checks)


def decide(pulls, rollup):
    releases = [pull for pull in pulls if not pull['isCrossRepository']]
    if not releases:
        raise Refused('no release pull request')
    if len(releases) > 1:
        raise Refused('more than one release pull request')
    number, head = releases[0]['number'], releases[0]['headRefOid']
    if releases[0]['isDraft']:
        raise Refused(f'pull request {number} is a draft')
    if rollup['headRefOid'] != head:
        raise Refused(f'pull request {number}: the head moved while its checks were read')
    checks = rollup['statusCheckRollup']
    blocking = [check.get('name') or check.get('context') for check in checks
                if not (passed(check) or replaced(check, checks))]
    if blocking:
        raise Refused(f'pull request {number}: not passed: {", ".join(blocking)}')
    if not any(succeeded(check) for check in checks):
        raise Refused(f'pull request {number}: no check has passed')
    return number, head


def main(args):
    try:
        pulls_path, checks_path = args
        with open(pulls_path) as pulls, open(checks_path) as checks:
            number, head = decide(json.load(pulls), json.load(checks))
    except Refused as why:
        print(why)
        return 1
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
        print(f'cannot read the input: {error!r}', file=sys.stderr)
        return 2
    print(number, head)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
