import argparse
import json
import re


def command(plugin_root, args):
    parser = argparse.ArgumentParser(prog='de dispatch model')
    parser.add_argument('--level', required=True, choices=('simple', 'medium', 'complex'))
    parser.add_argument('--role', required=True, choices=('build', 'test', 'verify', 'review'))
    parser.add_argument('--family', required=True, choices=('claude', 'codex', 'gemini'))
    options = parser.parse_args(args)
    text = (plugin_root / 'MODELS.md').read_text()
    lines = re.sub(r'<!--.*?-->', '', text, flags=re.S).splitlines()
    rows = {}
    for line in lines:
        cells = [cell.strip() for cell in line.strip().strip('|').split('|')]
        if not rows and not (line.lstrip().startswith('|') and cells[0].lower() == 'level'):
            continue
        if not line.lstrip().startswith('|'):
            break
        if all(re.fullmatch(r':?-+:?', cell) for cell in cells):
            continue
        key = cells[0].lower()
        if key in rows:
            raise ValueError(f'MODELS.md repeats {key}')
        rows[key] = cells[1:]
    headers = [cell.split()[0].lower() if cell.split() else '' for cell in rows.get('level', [])]
    if headers.count(options.family) != 1 or options.level not in rows:
        raise ValueError('MODELS.md missing level or family')
    index = headers.index(options.family)
    row = rows[options.level]
    cell = row[index] if index < len(row) else ''
    if options.level == 'medium' and options.family == 'codex' and options.role in ('build', 'test'):
        matches = re.findall(r'`(gpt-6\.1-terra at [\w]+)`', text)
        if len(matches) != 1:
            raise ValueError('MODELS.md missing or ambiguous Terra seat')
        cell = matches[0]
    match = re.fullmatch(r'`?([\w.-]+)`?[ \t]+at[ \t]+(\w+)', cell)
    if not match:
        raise ValueError(f'MODELS.md: missing or invalid {options.level} {options.family} cell: {cell!r}')
    provider = {'claude': 'claude', 'codex': 'codex', 'gemini': 'antigravity'}[options.family]
    mode = {'claude': 'auto', 'codex': 'auto-review', 'gemini': 'auto'}[options.family]
    print(json.dumps({'provider': f'{provider}/{match.group(1)}', 'settings': {'thinkingOptionId': match.group(2), 'modeId': mode}}))
    return 0
