import ast
import io
import tokenize
import re
import subprocess
from pathlib import Path
from typing import Iterator, Literal, NamedTuple, Optional, Union, cast


Assertion = NamedTuple('Assertion', [('first', int), ('last', int), ('texts', list[str]), ('source', str), ('kind', str)])
Refusal = Literal['error', 'page', 'text']
ERROR: Literal['error'] = 'error'


def is_test(path: Union[str, Path]) -> bool:
    name = Path(path).name
    return (name.startswith('test_') and name.endswith('.py')) or name.endswith(('.test.mjs', '.test.ts'))


def reader_ok(root: Path, lines: list[str], line: int, literal: str, python: bool) -> bool:
    candidates = []
    if python:
        for token in tokenize.generate_tokens(io.StringIO('\n'.join(lines)).readline):
            if token.type == tokenize.COMMENT and token.start[0] in (line - 1, line):
                candidates.append(token.string)
    else:
        block = False
        quote: Optional[str] = None
        for number, source in enumerate(lines[:line], 1):
            index = 0
            while index < len(source):
                if block:
                    if source[index:index + 2] == '*/':
                        block = False
                        index += 2
                        continue
                elif quote:
                    if source[index] == '\\':
                        index += 2
                        continue
                    if source[index] == quote:
                        quote = None
                elif source[index] in "'\"`":
                    quote = source[index]
                elif source[index:index + 2] == '/*':
                    block = True
                    index += 2
                    continue
                elif source[index:index + 2] == '//':
                    if number in (line - 1, line):
                        candidates.append(source[index:])
                    break
                index += 1
            if quote != '`':
                quote = None
    marker = re.search(r'^(?:#|//)\s*reader:\s*([^\s]+)', '\n'.join(candidates), re.M)
    if not marker:
        return False
    target = (root / marker.group(1)).resolve()
    if not target.is_relative_to(root) or not target.is_file() or is_test(target) or target.suffix not in ('.py', '.js', '.mjs', '.cjs', '.ts', '.tsx'):
        return False
    text = target.read_text(encoding='utf-8')
    if target.suffix == '.py':
        try:
            tree = ast.parse(text)
        except SyntaxError:
            return False
        for node in ast.walk(tree):
            if isinstance(node, ast.Compare) and any(isinstance(x, ast.Constant) and x.value == literal for x in [node.left, *node.comparators]):
                return True
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr in ('startswith', 'endswith') and any(isinstance(x, ast.Constant) and x.value == literal for x in node.args):
                return True
        return False
    text = '\n'.join(line for line in text.splitlines() if not re.search(r'\b(?:console\.(?:log|error|warn)|print|printf)\s*\(', line))
    quoted = r'''["']''' + re.escape(literal) + r'''["']'''
    op = r'(?:===|!==|==|!=|\bin\b|\bnot\s+in\b)'
    return bool(re.search(quoted + r'\s*' + op, text) or re.search(op + r'\s*' + quoted, text) or re.search(r'\.(?:includes|startsWith|endsWith|startswith|endswith)\(\s*' + quoted, text))


def python_assertions(text: str) -> Iterator[Assertion]:
    tree = ast.parse(text)
    parsed: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Assign) and any(isinstance(x, ast.Call) and isinstance(x.func, ast.Attribute) and x.func.attr in ('loads', 'load') for x in ast.walk(node.value)):
            parsed.update(x.id for target in node.targets for x in ast.walk(target) if isinstance(x, ast.Name))

    def literal(node: ast.AST) -> list[str]:
        if isinstance(node, ast.Constant) and isinstance(node.value, str) and len(node.value.split()) > 1:
            return [node.value]
        return []

    for n in ast.walk(tree):
        comparisons: list[Union[ast.Compare, tuple[ast.expr, ast.expr]]] = []
        kind = ''
        if isinstance(n, ast.Assert):
            comparisons = [x for x in ast.walk(n.test) if isinstance(x, ast.Compare)]
        elif isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) and n.func.attr.startswith('assert'):
            kind = n.func.attr
            if kind in ('assertTrue', 'assertFalse') and n.args:
                comparisons = [x for x in ast.walk(n.args[0]) if isinstance(x, ast.Compare)]
            elif kind in ('assertRaisesRegex', 'assertWarnsRegex') and len(n.args) >= 2:
                comparisons = [(n.args[1], n.args[0])]
            elif kind in ('assertIn', 'assertNotIn', 'assertRegex', 'assertNotRegex') and len(n.args) >= 2:
                comparisons = [(n.args[0], n.args[1])] if kind in ('assertIn', 'assertNotIn') else [(n.args[1], n.args[0])]
            elif kind in ('assertEqual', 'assertNotEqual', 'assertMultiLineEqual') and len(n.args) >= 2:
                comparisons = [(n.args[0], n.args[1]), (n.args[1], n.args[0])]
        for comparison in comparisons:
            if isinstance(comparison, ast.Compare):
                operands = [comparison.left, *comparison.comparators]
                pairs = [(operands[0], operands[1]), (operands[1], operands[0])] if len(operands) == 2 else []
            else:
                pairs = [comparison]
            for expected, subject in pairs:
                literals = literal(expected)
                if not literals or any(isinstance(x, ast.Name) and x.id in parsed or isinstance(x, ast.Call) and isinstance(x.func, ast.Attribute) and x.func.attr in ('loads', 'load') for x in ast.walk(subject)):
                    continue
                node = cast(Union[ast.Assert, ast.Call], n)
                yield Assertion(first=node.lineno, last=cast(int, getattr(node, 'end_lineno', node.lineno)), texts=literals, source=ast.get_source_segment(text, subject) or '', kind=kind)


def js_arguments(text: str, opening: int) -> tuple[list[str], int]:
    pairs = {'(': ')', '[': ']', '{': '}'}
    stack = [')']
    args, start, i = [], opening + 1, opening + 1
    while i < len(text) and stack:
        c = text[i]
        if c in "'\"`":
            quote = c
            i += 1
            while i < len(text):
                if text[i] == '\\':
                    i += 2
                elif text[i] == quote:
                    i += 1
                    break
                else:
                    i += 1
            continue
        if c == '/' and i + 1 < len(text) and text[i + 1] not in '/*':
            previous = text[opening + 1:i].rstrip()
            if not previous or previous[-1] in '(,=:[!&|?{};':
                i += 1
                inside_class = False
                while i < len(text):
                    if text[i] == '\\':
                        i += 2
                    elif text[i] == '[':
                        inside_class = True
                        i += 1
                    elif text[i] == ']':
                        inside_class = False
                        i += 1
                    elif text[i] == '/' and not inside_class:
                        i += 1
                        while i < len(text) and text[i].isalpha():
                            i += 1
                        break
                    else:
                        i += 1
                continue
        if c in pairs:
            stack.append(pairs[c])
        elif c == stack[-1]:
            stack.pop()
            if not stack:
                args.append(text[start:i].strip())
                return args, i + 1
        elif c == ',' and len(stack) == 1:
            args.append(text[start:i].strip())
            start = i + 1
        i += 1
    return [], i


def js_assertions(text: str) -> Iterator[Assertion]:
    pattern = r'\b(assert(?:\.\w+)?|expect)\s*\('
    for match in re.finditer(pattern, text):
        start = match.start()
        args, end = js_arguments(text, match.end() - 1)
        kind = match.group(1)
        if kind == 'expect':
            chain = re.match(r'\s*\.\s*(?:not\s*\.\s*)?(toBe|toEqual|toContain|toMatch)\s*\(', text[end:])
            if not chain:
                continue
            expected, end = js_arguments(text, end + chain.end() - 1)
            if not args or not expected:
                continue
            subject, value = args[0], expected[0]
        elif kind in ('assert', 'assert.ok'):
            if not args:
                continue
            boolean = re.match(r'''(?s)^\s*(.*?)\s*(?:===|!==|==|!=)\s*(["'`/].*)$''', args[0])
            inclusion = re.match(r'''(?s)^\s*(.*?)\.(?:includes|startsWith|endsWith)\s*\((.*)\)\s*$''', args[0])
            expression = boolean or inclusion
            if not expression:
                continue
            subject, value = expression.groups()
        else:
            if len(args) < 2:
                continue
            subject, value = args[:2]
        if kind in ('assert.throws', 'assert.rejects') and value.startswith('{') and value.endswith('}'):
            properties, _ = js_arguments('(' + value[1:-1] + ')', 0)
            messages = [m.group(1) for part in properties if (m := re.match(r'''(?s)^\s*(?:message|["']message["'])\s*:\s*(.*?)\s*$''', part))]
            if not messages:
                continue
            value = messages[0]
        if re.search(r'\bJSON\s*\.\s*parse\s*\(', subject) or re.match(r'\s*[\[{]', value):
            continue
        parsed_names = re.findall(r'\b(?:const|let|var)\s+([\w$]+)\s*=\s*JSON\.parse\s*\(', text[:start])
        if any(re.search(r'\b' + re.escape(name) + r'\b', subject) for name in parsed_names):
            continue
        literals = [m.group(2) for m in re.finditer(r'([\'"`])((?:\\.|(?!\1)[^\\])*?)\1', value) if len(m.group(2).split()) > 1]
        regex = re.match(r'\s*/((?:\\.|[^/\\])+)/[a-z]*', value)
        if regex and not re.fullmatch(r'\^?[A-Za-z0-9_-]+\$?', regex.group(1)):
            literals.append(regex.group(1))
        if literals:
            yield Assertion(first=text.count('\n', 0, start) + 1, last=text.count('\n', 0, end) + 1, texts=literals, source=subject, kind=kind)


def source_aliases(text: str, python: bool) -> dict[str, list[str]]:
    assignments: list[tuple[str, str]] = []
    if python:
        for node in ast.walk(ast.parse(text)):
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                for result in ast.walk(node):
                    if isinstance(result, ast.Return) and result.value is not None:
                        assignments.append((node.name, ast.get_source_segment(text, result.value) or ''))
            if isinstance(node, ast.ExceptHandler) and node.name:
                assignments.append((node.name, 'exception'))
            if isinstance(node, (ast.With, ast.AsyncWith)):
                for item in node.items:
                    if isinstance(item.optional_vars, ast.Name) and isinstance(item.context_expr, ast.Call) and isinstance(item.context_expr.func, ast.Attribute) and item.context_expr.func.attr.startswith('assertRaises'):
                        assignments.append((item.optional_vars.id, 'exception'))
            if isinstance(node, ast.Assign):
                for target in node.targets:
                    if isinstance(target, ast.Name):
                        assignments.append((target.id, ast.get_source_segment(text, node.value) or ''))
    else:
        assignments = re.findall(r'\b(?:const|let|var)\s+([\w$]+)\s*=\s*([^;\n]+)', text)
        assignments.extend(re.findall(r'\bfunction\s+([\w$]+)\s*\([^)]*\)\s*\{\s*return\s+([^;\n}]+)', text))
        assignments.extend((name, 'exception') for name in re.findall(r'\bcatch\s*\(\s*([\w$]+)\s*\)', text))
    definitions: dict[str, list[str]] = {}
    for name, value in assignments:
        definitions.setdefault(name, []).append(value[:1000])
    return definitions


def resolve_sources(code: str, definitions: dict[str, list[str]]) -> str:
    pending = re.findall(r'[A-Za-z_$][\w$]*', code)
    seen, sources = set(), []
    while pending:
        name = pending.pop()
        if name in seen:
            continue
        seen.add(name)
        for value in definitions.get(name, ()):
            sources.append(value)
            code_value = re.sub(r'''(["'`])(?:\\.|(?!\1)[^\\])*?\1''', '', value)
            pending.extend(word for word in re.findall(r'[A-Za-z_$][\w$]*', code_value) if word in definitions and word not in seen)
    return ' '.join(sources)


def check_tests(plugin_root: Path, args: list[str]) -> int:
    if len(args) != 1 or args[0].startswith('-') or args[0].count('..') != 1 or any(not x for x in args[0].split('..')):
        raise ValueError('expected a range')
    root = Path(subprocess.run(['git', 'rev-parse', '--show-toplevel'], capture_output=True, text=True, check=True).stdout.strip()).resolve()
    paths = subprocess.run(['git', 'diff', '--name-only', '--diff-filter=ACM', '--no-renames', '-z', args[0], '--'], cwd=root, capture_output=True, check=True).stdout.decode().split('\0')
    changed: dict[str, set[int]] = {}
    for path in filter(is_test, paths):
        diff = subprocess.run(['git', 'diff', '--no-ext-diff', '--no-renames', '--unified=0', args[0], '--', path], cwd=root, capture_output=True, text=True, check=True).stdout
        for line in diff.splitlines():
            if line.startswith('@@'):
                match = re.search(r'\+(\d+)(?:,(\d+))?', line)
                if match:
                    start, count = int(match[1]), int(cast(Optional[str], match[2]) or 1)
                    changed.setdefault(path, set()).update(range(start, start + count))
    refused: dict[tuple[str, int], Refusal] = {}
    for path in filter(is_test, paths):
        text = (root / path).read_text(encoding='utf-8')
        lines = text.splitlines()
        try:
            aliases = source_aliases(text, path.endswith('.py'))
            assertions = python_assertions(text) if path.endswith('.py') else js_assertions(text)
            for start, end, literals, segment, kind in assertions:
                if not changed.get(path, set()).intersection(range(start, end + 1)):
                    continue
                for literal in literals:
                    code = re.sub(r'''(["'`])(?:\\.|(?!\1)[^\\])*?\1''', '', segment)
                    sources = resolve_sources(code, aliases)
                    context = (segment + ' ' + sources + ' ' + kind).lower()
                    code_context = (code + ' ' + sources + ' ' + kind).lower()
                    from_page = bool(re.search(r'\.md\b', context) and re.search(r'read_text|\.read\s*\(|readfilesync|readfile|read_file', context))
                    if not from_page and not re.search(r'\.read\s*\(|\b(?:stdout|stderr|output|exception|read_text|readfilesync|readfile|read_file|message|throws|rejects|assertRaisesRegex)\b', code_context, re.I):
                        continue
                    category: Refusal = ERROR if re.search(r'stderr|exception|assertRaisesRegex|\.message|throws|rejects', code_context, re.I) else 'page' if from_page else 'text'
                    if category != ERROR and reader_ok(root, lines, start, literal, path.endswith('.py')):
                        continue
                    key = (path, start)
                    rank: dict[Refusal, int] = {'text': 0, 'page': 1, ERROR: 2}
                    if key not in refused or rank[category] > rank[refused[key]]:
                        refused[key] = category
        except SyntaxError as error:
            raise ValueError(f'{path}: {error}') from error
    for (path, line_number), category in sorted(refused.items()):
        print(f'{path}:{line_number}: {category}')
    return int(bool(refused))
