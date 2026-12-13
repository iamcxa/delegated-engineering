import argparse
import json
import re

LEVELS = ('simple', 'medium', 'complex')
PROVIDERS = {'claude': 'claude', 'codex': 'codex', 'gemini': 'antigravity'}


class Models:
    """One snapshot of the plugin's table and its two role-specific notes."""

    def __init__(self, path):
        try:
            self.text = re.sub(r'<!--.*?-->', '', path.read_text(), flags=re.S)
        except OSError as error:
            raise ValueError(f'cannot read {path}: {error}') from error
        self.rows = {}
        for line in self.text.splitlines():
            if not line.lstrip().startswith('|'):
                if self.rows:
                    break
                continue
            key, *cells = [cell.strip() for cell in line.strip()[1:].removesuffix('|').split('|')]
            key = key.lower()
            if not self.rows and key != 'level':
                continue
            if re.fullmatch(r':?-+:?', key):
                continue
            if key in self.rows:
                raise ValueError(f'MODELS.md repeats {key}')
            self.rows[key] = cells
        self.headers = [cell.split()[0].lower() if cell else '' for cell in self.rows.get('level', [])]
        if any(self.headers.count(family) != 1 for family in PROVIDERS):
            raise ValueError('MODELS.md needs one column each for Claude, Codex and Gemini')

    def cell(self, level, family):
        row = self.rows.get(level, [])
        index = self.headers.index(family)
        cell = row[index] if index < len(row) else ''
        match = re.fullmatch(r'`?([\w.-]+)`?[ \t]+at[ \t]+(\w+)', cell)
        if not match:
            raise ValueError(f'MODELS.md: missing or invalid {level} {family} cell: {cell!r}')
        return PROVIDERS[family], *match.groups()

    def note(self, prefix, count):
        lines = [line for line in self.text.splitlines() if line.startswith(prefix)]
        pairs = re.findall(r'`([\w.-]+) at (\w+)`', lines[0]) if len(lines) == 1 else []
        if len(pairs) != count:
            raise ValueError(f'MODELS.md: missing or ambiguous seats in {prefix}')
        return pairs

    def resolve(self, level, family, role, *, loose=False, model=None, reasoning=None, override=None):
        if role == 'nightly':
            seat = self.nightly(override)
        elif role == 'fo':
            # Preferred Claude, Codex, Gemini, then the optional Claude upgrade.
            seats = self.note("- The first officer's seat", 4)
            claude, codex, gemini, upgrade = seats
            pair = {'claude': claude, 'codex': codex, 'gemini': gemini}[family]
            if family == 'claude' and model == upgrade[0]:
                pair = upgrade
            seat = (PROVIDERS[family], *pair)
        elif level == 'medium' and family == 'codex' and role in ('build', 'test') and not loose:
            pair, = self.note('- At `medium`, dispatch a Codex build', 1)
            seat = (PROVIDERS[family], *pair)
        else:
            seat = self.cell(level, family)
        if ((model is not None and model != seat[1])
                or (reasoning is not None and reasoning != seat[2])):
            raise ValueError(f'unlisted selection for {role}: expected {seat[1]} at {seat[2]}')
        return seat

    def nightly(self, override):
        if override is None:
            return self.cell('medium', 'claude')
        matches = {}
        for family, provider in PROVIDERS.items():
            if override.startswith(provider + '/'):
                for level in LEVELS:
                    seat = self.cell(level, family)
                    if '/'.join(seat[:2]) == override:
                        matches[level] = seat
        # A provider/model alone cannot distinguish two reasoning levels.
        if 'medium' in matches:
            return matches['medium']
        if len(set(matches.values())) == 1:
            return next(iter(matches.values()))
        raise ValueError(f'{override!r} does not identify a nightly cell in MODELS.md')


def command(plugin_root, args):
    parser = argparse.ArgumentParser(prog='de dispatch model')
    parser.add_argument('--level', choices=LEVELS)
    parser.add_argument('--role', required=True, choices=('build', 'test', 'verify', 'review', 'fo', 'council', 'nightly'))
    parser.add_argument('--family', choices=PROVIDERS)
    parser.add_argument('--loose', action='store_true', help='use the row for loosely scoped build or test work')
    parser.add_argument('--model', help='require this model id or select the alternate Claude first officer')
    parser.add_argument('--reasoning', help='require this reasoning for the selected seat')
    parser.add_argument('--override', help='nightly provider/model from the table')
    options = parser.parse_args(args)
    if options.role == 'nightly':
        if options.family or options.level or options.loose:
            parser.error('nightly takes --override instead of --level, --family or --loose')
    else:
        if not options.family or not options.level or options.override is not None:
            parser.error('supply --family and --level without --override')
        if options.role == 'council' and options.level == 'simple':
            parser.error('council seats use the medium and complex rows')
    models = Models(plugin_root / 'MODELS.md')
    provider, model, reasoning = models.resolve(
        options.level, options.family, options.role, loose=options.loose,
        model=options.model, reasoning=options.reasoning, override=options.override)
    print(json.dumps({'provider': f'{provider}/{model}', 'settings': {'thinkingOptionId': reasoning, 'modeId': 'auto'}}))
    return 0
