import fnmatch
import re
import subprocess
from pathlib import Path


def check_docs(plugin_root, args):
    if len(args) != 1 or (args[0].count('..') != 1 or any(not side for side in args[0].split('..'))):
        raise ValueError('expected a range')
    root = Path(subprocess.run(['git', 'rev-parse', '--show-toplevel'], capture_output=True, text=True, check=True).stdout.rstrip('\n'))
    diff = subprocess.run(['git', 'diff', '--name-only', '--no-renames', '-z', args[0], '--'], cwd=root, capture_output=True, check=True)
    pages = subprocess.run(['git', 'ls-files', '-z', '--', '*.md'], cwd=root, capture_output=True, check=True)
    changed = [p.decode() for p in diff.stdout.split(b'\0') if p]
    matches = []
    for raw in pages.stdout.split(b'\0'):
        if not raw:
            continue
        page = raw.decode()
        text = (root / page).read_text(encoding='utf-8')
        front = re.match(r'\A---\s*\n(.*?)\n---(?:\n|$)', text, re.S)
        if not front:
            continue
        claims = re.search(r'(?m)^claims:\s*\n((?:[ \t]+-[ \t]+[^\n]+\n?)+)', front[1])
        if not claims:
            if re.search(r'(?m)^claims:', front[1]):
                raise ValueError(f'{page}: unreadable claims')
            continue
        patterns = [line.strip()[2:].strip().strip('"\'') for line in claims[1].splitlines()]
        if any(path == pattern or path.startswith(pattern.rstrip('/') + '/') or (len(path.split("/")) == len(pattern.split("/")) and all(fnmatch.fnmatchcase(part, glob) for part, glob in zip(path.split("/"), pattern.split("/")))) for pattern in patterns for path in changed):
            matches.append(page)
    for page in sorted(matches):
        print(f'Docs: {page} | rerun')
    if not matches:
        print('Docs: none')
    return 0
