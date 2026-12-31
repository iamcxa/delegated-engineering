import fnmatch
import re
import subprocess
from pathlib import Path


def matches(path: str, pattern: str) -> bool:
    if path == pattern or path.startswith(pattern.rstrip('/') + '/'):
        return True
    parts = path.split('/')
    patterns = pattern.split('/')
    if len(parts) != len(patterns):
        return False
    return all(fnmatch.fnmatchcase(part, glob) for part, glob in zip(parts, patterns))


def check_docs(plugin_root: Path, args: list[str]) -> int:
    if len(args) != 1 or args[0].startswith('-') or args[0].count('..') != 1 or any(not side for side in args[0].split('..')):
        raise ValueError('expected a range')
    root = Path(subprocess.run(['git', 'rev-parse', '--show-toplevel'], capture_output=True, text=True, check=True).stdout.rstrip('\n'))
    diff = subprocess.run(['git', 'diff', '--name-only', '--no-renames', '-z', args[0], '--'], cwd=root, capture_output=True, check=True)
    pages = subprocess.run(['git', 'ls-files', '-z', '--', '*.md'], cwd=root, capture_output=True, check=True)
    changed = [p.decode() for p in diff.stdout.split(b'\0') if p]
    matched_pages = []
    for raw in pages.stdout.split(b'\0'):
        if not raw:
            continue
        page = raw.decode()
        text = (root / page).read_text(encoding='utf-8')
        front = re.match(r'\A---\s*\n(.*?)\n---(?:\n|$)', text, re.S)
        if not front:
            continue
        lines = front[1].splitlines()
        for index, line in enumerate(lines):
            if not re.match(r'^claims:', line):
                continue
            if line.strip() != 'claims:':
                raise ValueError(f'{page}: unreadable claims')
            patterns = []
            saw_item = False
            for item in lines[index + 1:]:
                if item and not item[0].isspace():
                    break
                item = item.strip()
                if not item:
                    continue
                if item.startswith('#'):
                    saw_item = True
                    continue
                if not item.startswith('- '):
                    raise ValueError(f'{page}: unreadable claims')
                saw_item = True
                value = re.split(r'\s+#', item[2:], maxsplit=1)[0].strip()
                if not value or value.startswith('#'):
                    continue
                patterns.append(value.strip('"\''))
            if not saw_item:
                raise ValueError(f'{page}: unreadable claims')
            if any(matches(path, pattern) for pattern in patterns for path in changed):
                matched_pages.append(page)
            break
    for page in sorted(matched_pages):
        print(f'Docs: {page} | rerun')
    if not matched_pages:
        print('Docs: none')
    return 0
