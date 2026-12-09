import ast
import io
import tokenize
import re
import subprocess
from pathlib import Path


def is_test(path):
    name = Path(path).name
    return (name.startswith('test_') and name.endswith('.py')) or name.endswith(('.test.mjs', '.test.ts'))


def reader_ok(root, lines, line, literal, python):
    candidates = []
    if python:
        for token in tokenize.generate_tokens(io.StringIO('\n'.join(lines)).readline):
            if token.type == tokenize.COMMENT and token.start[0] in (line - 1, line):
                candidates.append(token.string)
    else:
        block = False
        quote = None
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


def python_assertions(text):
    tree = ast.parse(text)
    def is_parse(node):
        return isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr in ('loads', 'load', 'json')
    helpers = set()
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            returns = [x for x in ast.walk(node) if isinstance(x, ast.Return)]
            if returns and all(x.value is not None and any(is_parse(y) for y in (x.value.elts if isinstance(x.value, ast.Tuple) else [x.value])) for x in returns):
                helpers.add(node.name)
    def parsed_call(node):
        return is_parse(node) or isinstance(node, ast.Call) and isinstance(node.func, (ast.Name, ast.Attribute)) and (node.func.id if isinstance(node.func, ast.Name) else node.func.attr) in helpers
    scope_of, assigns = {}, {}
    def mark(node, scope):
        for child in ast.iter_child_nodes(node):
            inner = child if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda)) else scope
            scope_of[child] = scope
            if isinstance(child, ast.Assign):
                flag = any(parsed_call(x) for x in ast.walk(child.value))
                for target in child.targets:
                    for x in ast.walk(target):
                        if isinstance(x, ast.Name):
                            assigns.setdefault((scope, x.id), []).append((child.lineno, flag))
            mark(child, inner)
    mark(tree, tree)

    def is_parsed(name, node):
        scope = scope_of.get(node)
        while scope is not None:
            last = [e for e in assigns.get((scope, name), []) if e[0] <= node.lineno][-1:]
            if last:
                return last[0][1]
            scope = scope_of.get(scope) if scope is not tree else None
        return False

    def literal(node):
        if isinstance(node, ast.Constant) and isinstance(node.value, str) and len(node.value.split()) > 1:
            return [node.value]
        return []

    for n in ast.walk(tree):
        comparisons, kind = [], ''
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
                if not literals or any(isinstance(x, ast.Name) and is_parsed(x.id, n) or parsed_call(x) for x in ast.walk(subject)):
                    continue
                yield n.lineno, getattr(n, 'end_lineno', n.lineno), literals, ast.get_source_segment(text, subject) or '', kind


def js_arguments(text, opening):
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


def js_assertions(text):
    pattern = r'\b(assert(?:\.\w+)?|expect)\s*\('
    helper_pattern = r'\bfunction\s+([\w$]+)\s*\([^)]*\)\s*\{\s*return\s+JSON\s*\.\s*parse\s*\('
    arrow_pattern = r'\b(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s+)?(?:\([^)]*\)|[\w$]+)\s*=>\s*[^\n{;]{0,200}?(?:JSON\s*\.\s*parse\s*\(|\.\s*json\s*\()'
    json_method = r'(?:await\s+)?[\w$]+\s*\.\s*json\s*\('
    method_helper = r'\bfunction\s+([\w$]+)\s*\([^)]*\)\s*\{\s*return\s+' + json_method
    method_arrow = r'\b(?:const|let|var)\s+([\w$]+)\s*=\s*(?:\([^)]*\)|[\w$]+)\s*=>\s*' + json_method
    parsed_helpers = set(re.findall(helper_pattern, text)) | set(re.findall(arrow_pattern, text)) | set(re.findall(method_helper, text)) | set(re.findall(method_arrow, text))
    parse_rhs = re.compile(r'(?:await\s+)?(?:JSON\s*\.\s*parse|' + '|'.join(map(re.escape, sorted(parsed_helpers)) if parsed_helpers else ['(?!)']) + r')\s*\(')
    assigned = {}
    for m in re.finditer(r'(?<![\w$.])(?:(?:const|let|var)\s+)?([\w$]+)\s*=(?![=>])\s*([^\n]*)', text):
        assigned.setdefault(m.group(1), []).append((m.start(), bool(parse_rhs.match(m.group(2)))))
    assigned = {k: v for k, v in assigned.items() if any(e[1] for e in v)}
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
        parsed_names = [name for name, events in assigned.items() if (last := [e for e in events if e[0] < start][-1:]) and last[0][1]]
        if any(re.search(r'\b' + re.escape(name) + r'\s*\(', subject) for name in parsed_helpers):
            continue
        if any(re.search(r'\b' + re.escape(name) + r'\b', subject) for name in parsed_names):
            continue
        literals = [m.group(2) for m in re.finditer(r'([\'"`])((?:\\.|(?!\1)[^\\])*?)\1', value) if len(m.group(2).split()) > 1]
        regex = re.match(r'\s*/((?:\\.|[^/\\])+)/[a-z]*', value)
        if regex and not re.fullmatch(r'\^?[A-Za-z0-9_-]+\$?', regex.group(1)):
            literals.append(regex.group(1))
        if literals:
            yield text.count('\n', 0, start) + 1, text.count('\n', 0, end) + 1, literals, subject, kind


def source_aliases(text, python):
    assignments = []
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
    definitions = {}
    for name, value in assignments:
        definitions.setdefault(name, []).append(value[:1000])
    return definitions


def resolve_sources(code, definitions):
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


def check_tests(plugin_root, args):
    if len(args) != 1 or args[0].startswith('-') or args[0].count('..') != 1 or any(not x for x in args[0].split('..')):
        raise ValueError('expected a range')
    root = Path(subprocess.run(['git', 'rev-parse', '--show-toplevel'], capture_output=True, text=True, check=True).stdout.strip()).resolve()
    paths = subprocess.run(['git', 'diff', '--name-only', '--diff-filter=ACM', '--no-renames', '-z', args[0], '--'], cwd=root, capture_output=True, check=True).stdout.decode().split('\0')
    changed = {}
    for path in filter(is_test, paths):
        diff = subprocess.run(['git', 'diff', '--no-ext-diff', '--no-renames', '--unified=0', args[0], '--', path], cwd=root, capture_output=True, text=True, check=True).stdout
        for line in diff.splitlines():
            if line.startswith('@@'):
                match = re.search(r'\+(\d+)(?:,(\d+))?', line)
                if match:
                    start, count = int(match[1]), int(match[2] or 1)
                    changed.setdefault(path, set()).update(range(start, start + count))
    refused = {}
    for path in filter(is_test, paths):
        text = (root / path).read_text(encoding='utf-8')
        lines = text.splitlines()
        try:
            aliases = source_aliases(text, path.endswith('.py'))
            assertions = python_assertions(text) if path.endswith('.py') else js_assertions(text)
            caught = set(re.findall(r'\bcatch\s*\(\s*([\w$]+)', text))
            caught.update(re.findall(r'\.catch\s*\(\s*(?:\(\s*)?([\w$]+)\s*(?:\)\s*)?=>', text))
            caught.update(re.findall(r'\b(?:const|let|var)\s+([\w$]+)\s*=\s*(?:await\s+)?[^;\n]{0,300}\.catch\s*\(', text))
            caught.update(re.findall(r'\b(?:throws|rejects)\s*\([^;]{0,400}?,\s*(?:async\s+)?\(?\s*([\w$]+)\s*\)?\s*=>', text))
            for validator in re.findall(r'\b(?:throws|rejects)\s*\([^,;]{1,200},\s*([\w$]+)\s*[,)]', text):
                caught.update(re.findall(r'\bfunction\s+' + re.escape(validator) + r'\s*\(\s*([\w$]+)', text))
                caught.update(re.findall(r'\b(?:const|let|var)\s+' + re.escape(validator) + r'\s*=\s*(?:async\s+)?\(?\s*([\w$]+)', text))
            caught.update(re.findall(r'\bexcept\s+[^:\n]+\s+as\s+(\w+)', text))
            caught.update(re.findall(r'\b(?:const|let|var)\s+([\w$]+)\s*=\s*new\s+\w*Error\s*\(', text))
            raised = set(re.findall(r'\bassert(?:Raises|Warns)(?:Regex)?\s*\([^\n]*\)\s+as\s+(\w+)', text))
            error_helpers = set(re.findall(r'\b(?:const|let|var)\s+([\w$]+)\s*=\s*(?:\([^)]*\)|[\w$]+)\s*=>\s*\{[^{}]*\{[^{}]*\}\s*catch\s*\(\s*([\w$]+)\s*\)\s*\{\s*return\s+\2\b', text))
            error_helpers = {name for name, _ in error_helpers}
            error_helpers.update(re.findall(r'\bfunction\s+([\w$]+)\s*\([^)]*\)\s*\{\s*return\s+new\s+\w*Error\s*\(', text))
            for start, end, literals, segment, kind in assertions:
                if not changed.get(path, set()).intersection(range(start, end + 1)):
                    continue
                exception_subject = kind in ('assert.throws', 'assert.rejects', 'assertRaisesRegex', 'assertWarnsRegex') or any(re.search(r'\b' + re.escape(name) + r'\s*(?:as\s+[\w.<>]+\s*)?\)?\s*!?\s*\??\.\s*message\b', segment) for name in caught) or any(re.search(r'\b' + re.escape(name) + r'\s*\.\s*exception\b', segment) for name in raised) or any(re.search(r'\b' + re.escape(name) + r'\s*\(', segment) for name in error_helpers)
                for literal in literals:
                    code = re.sub(r'''(["'`])(?:\\.|(?!\1)[^\\])*?\1''', '', segment)
                    sources = resolve_sources(code, aliases)
                    parsed_fields = re.findall(r'\b([A-Za-z_$][\w$]*)\s*:\s*JSON\s*\.\s*parse\s*\(', sources)
                    if not re.search(r'\.error\b', code) and any(re.search(r'\.' + re.escape(field) + r'(?:\.|\[)', code) for field in parsed_fields):
                        continue
                    context = (segment + ' ' + sources + ' ' + kind).lower()
                    code_context = (code + ' ' + sources + ' ' + kind).lower()
                    if not exception_subject:
                        code_context = re.sub(r'\bmessage\b', '', code_context)
                    from_page = bool(re.search(r'\.md\b', context) and re.search(r'read_text|\.read\s*\(|readfilesync|readfile|read_file', context))
                    if not from_page and not re.search(r'\.read\s*\(|\b(?:stdout|stderr|output|exception|read_text|readfilesync|readfile|read_file|message|throws|rejects|assertRaisesRegex)\b', code_context, re.I):
                        continue
                    category = 'error' if re.search(r'stderr|exception|assertRaisesRegex|\.message|throws|rejects', code_context, re.I) else 'page' if from_page else 'text'
                    if category != 'error' and reader_ok(root, lines, start, literal, path.endswith('.py')):
                        continue
                    key = (path, start)
                    rank = {'text': 0, 'page': 1, 'error': 2}
                    if key not in refused or rank[category] > rank[refused[key]]:
                        refused[key] = category
        except SyntaxError as error:
            raise ValueError(f'{path}: {error}') from error
    for (path, line), category in sorted(refused.items()):
        print(f'{path}:{line}: {category}')
    return int(bool(refused))
