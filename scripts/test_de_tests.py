import os
import re
import subprocess
import tempfile
import textwrap
import unittest
from pathlib import Path

COMMAND = Path(__file__).resolve().parents[1] / 'bin/de'


class CheckTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.git('init', '-q')
        self.git('config', 'user.email', 'test@example.invalid')
        self.git('config', 'user.name', 'Test')

    def git(self, *args):
        return subprocess.run(['git', *args], cwd=self.root, capture_output=True, check=True)

    def write(self, path, text):
        p = self.root / path
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text)

    def commit(self):
        self.git('add', '-A')
        self.git('commit', '-qm', 'snapshot')

    def run_check(self, range_='HEAD~1..HEAD', cwd=None, timeout=None):
        p = subprocess.run([str(COMMAND), 'check', 'tests', range_], cwd=cwd or self.root, capture_output=True, text=True, timeout=timeout)
        places = {(m.group(1), int(m.group(2))) for m in re.finditer(r'^([^\n:]+):(\d+):', p.stdout, re.M)}
        return p.returncode, places

    def test_refused_and_allowed(self):
        self.write('test_sample.py', 'assert result.stdout == "old printed text"\n')
        self.write('sample.test.mjs', 'assert.equal(result.stdout, "old printed text");\n')
        self.write('subdir/placeholder', 'x')
        self.write('guide.md', 'page wording here\n')
        self.write('reader.py', 'if value == "printed output text": pass\nif value == "page wording here": pass\n')
        self.write('printer.py', 'print("printed output text in a line")\n')
        self.commit()
        py = ['assert result.stdout == "old printed text"',
              'assert Path("guide.md").read_text() == "page wording here"',
              'assert result.stderr == "error sentence here"',
              'assert result.stdout == "printed output text"',
              '# reader: reader.py', 'assert result.stdout == "printed output text"',
              '# reader: missing.py', 'assert result.stdout == "printed output text"',
              '# reader: test_sample.py', 'assert result.stdout == "printed output text"',
              '# reader: printer.py', 'assert result.stdout == "printed output text in a line"',
              '# reader: reader.py', 'assert Path("guide.md").read_text() == "page wording here"',
              'assert result.returncode == 1', 'assert count == 2', 'assert value == "ready"',
              'assert ok, "a failure message"', 'data = json.loads(result.stdout)', 'assert data["value"] == "structured text value"', 'assert normalize_name("  blue   sky  ") == "Blue Sky"', 'assert normalize_name("output result") == "Output Result"', 'captured = result.stdout', 'assert captured == "captured output here"', '"# reader: reader.py"', 'assert result.stdout == "printed output text"']
        js = ['assert.equal(result.stdout, "old printed text");',
              'assert.equal(readFileSync("guide.md", "utf8"), "page wording here");',
              'assert.equal(result.stderr, "error sentence here");',
              'assert.equal(result.stdout, "printed output text");',
              '// reader: reader.py', 'assert.equal(result.stdout, "printed output text");',
              '// reader: printer.py', 'assert.equal(result.stdout, "printed output text in a line");',
              'assert.equal(result.status, 1);', 'assert.equal(value, "ready");',
              'assert.equal(value, "ready", "a failure message");', '// reader: missing.py', 'assert.equal(result.stdout, "printed output text");', '// reader: sample.test.mjs', 'assert.equal(result.stdout, "printed output text");', 'const data = JSON.parse(result.stdout);', 'assert.equal(data.value, "structured text value");', 'assert.match(result.stderr, /error sentence here/);', '"// reader: reader.py";', 'assert.equal(result.stdout, "printed output text");']
        self.write('test_sample.py', '\n'.join(py) + '\n')
        self.write('sample.test.mjs', '\n'.join(js) + '\n')
        self.commit()
        expected = {('test_sample.py', n) for n in (2, 3, 4, 8, 10, 12, 24, 26)} | {('sample.test.mjs', n) for n in (2, 3, 4, 8, 13, 15, 18, 20)}
        self.assertEqual(self.run_check(), (1, expected))
        self.assertEqual(self.run_check(cwd=self.root / 'subdir'), (1, expected))

    def test_parsed_helper_and_raw_helper(self):
        self.write('base', 'x')
        self.commit()
        self.write('test_parsed.py', "def parsed():\n    return json.loads(run().stdout)\ndef raw():\n    return run().stdout\nassert parsed()['value'] == 'structured data value'\nassert raw() == 'printed output value'\ndef mixed(flag):\n    if flag: return json.loads(run().stdout)\n    return run().stdout\nassert mixed(False) == 'printed output value'\n")
        self.write('parsed.test.mjs', "function parsed() { return JSON.parse(run().stdout); }\nfunction raw() { return run().stdout; }\nassert.equal(parsed().value, 'structured data value');\nassert.equal(raw(), 'printed output value');\nfunction responseData() { return response.json(); }\nassert.equal(responseData().value, 'structured data value');\n")
        self.commit()
        self.assertEqual(self.run_check(), (1, {('test_parsed.py', 6), ('test_parsed.py', 10), ('parsed.test.mjs', 4)}))

    def test_parsed_helper_wrapper_fields(self):
        self.write('base', 'x')
        self.commit()
        self.write('wrapper.test.mjs', "const parsed = result => ({ payload: JSON.parse(result.stdout), stderr: result.stderr });\nfunction run() { return parsed(process()); }\nconst value = run();\nassert.equal(value.payload.title, 'structured data value');\nassert.equal(value.stderr, 'error sentence here');\nassert.equal(value.payload.error, 'error sentence here');\n")
        self.commit()
        self.assertEqual(self.run_check(), (1, {('wrapper.test.mjs', 5), ('wrapper.test.mjs', 6)}))

    def test_message_fields_and_exceptions(self):
        self.write('base', 'x')
        self.commit()
        self.write('test_message.py', "data = {'message': 'structured data message'}\nassert data['message'] == 'structured data message'\ntry:\n    run()\nexcept ValueError as err:\n    assert err.message == 'error sentence here'\n")
        self.write('message.test.mjs', "const data = {message: 'structured data message'};\nassert.equal(data.message, 'structured data message');\ntry { run(); } catch (err) {\n  assert.equal(err.message, 'error sentence here');\n}\nassert.throws(run, {message: 'error sentence here'});\nconst getError = fn => { try { fn(); } catch (error) { return error } };\nassert.match(getError(run).message, /error sentence here/);\npromise.catch(err => assert.equal(err.message, 'error sentence here'));\nfunction thrownError() { return new Error('failed'); }\nassert.equal(thrownError().message, 'error sentence here');\nassert.throws(run, (problem) => { assert.match(problem.message, /error sentence here/); return true; });\nconst failure = await run().catch((reason) => reason);\nassert.equal(failure.message, 'error sentence here');\n")
        self.commit()
        self.assertEqual(self.run_check(), (1, {('test_message.py', 6), ('message.test.mjs', 4), ('message.test.mjs', 6), ('message.test.mjs', 8), ('message.test.mjs', 9), ('message.test.mjs', 11), ('message.test.mjs', 12), ('message.test.mjs', 14)}))

    def test_caught_error_forms_stay_refused(self):
        self.write('base', 'x')
        self.commit()
        self.write('caught.test.ts', "try { run(); } catch (err) {\n  assert.equal((err as Error).message, 'bad input given');\n  assert.equal(err?.message, 'bad input given');\n}\nassert.throws(() => run(), (problem) => {\n  assert.match(problem.message, /bad input given/);\n  return true;\n});\nfunction check(issue) { assert.match(issue.message, /bad input given/); return true; }\nassert.throws(run, check);\nconst fine = { message: 'plain data message' };\nassert.equal(fine.message, 'plain data message');\n")
        self.write('test_caught.py', "with self.assertRaises(ValueError) as cm:\n    run()\nself.assertEqual(cm.exception.message, 'bad input given')\ndata = {'message': 'plain data message'}\nself.assertEqual(data['message'], 'plain data message')\n")
        self.commit()
        self.assertEqual(self.run_check(), (1, {('caught.test.ts', 2), ('caught.test.ts', 3), ('caught.test.ts', 6), ('caught.test.ts', 9), ('test_caught.py', 3)}))

    def test_message_field_follows_the_ordinary_decision(self):
        self.write('base', 'x')
        self.commit()
        self.write('test_notice.py', "sent = run().stdout\nself.assertIn('a sentence for the agent', sent[0]['message'])\nself.assertIn('a sentence for the agent', sent[0]['body'])\nself.assertEqual(sent[0]['message'], 'token')\n")
        self.write('notice.test.mjs', "const sent = run().stdout;\nassert.equal(sent[0].message, 'a sentence for the agent');\nassert.equal(sent[0].body, 'a sentence for the agent');\nassert.equal(sent[0].message, 'token');\n")
        self.commit()
        self.assertEqual(self.run_check(), (1, {('test_notice.py', 2), ('test_notice.py', 3), ('notice.test.mjs', 2), ('notice.test.mjs', 3)}))

    def test_a_reused_name_is_judged_by_its_nearest_assignment(self):
        self.write('base', 'x')
        self.commit()
        self.write('reuse.test.mjs', "test('a', () => { const result = JSON.parse(x); assert.equal(result.k, 'data value here'); });\ntest('b', () => { const result = run(); assert.equal(result.stderr, 'missing file error'); });\ntest('c', () => {\n  let value = JSON.parse(x);\n  value = run();\n  assert.equal(value.stderr, 'missing file error');\n});\n")
        self.write('test_reuse.py', "def first():\n    out = json.loads(x)\n    assert out['k'] == 'data value here'\ndef second():\n    out = run().stderr\n    assert out == 'missing file error'\ndef third():\n    out = run().stderr\n    out = json.loads(x)\n    assert out['k'] == 'data value here'\n")
        self.commit()
        self.assertEqual(self.run_check(), (1, {('reuse.test.mjs', 2), ('reuse.test.mjs', 6), ('test_reuse.py', 6)}))

    def test_long_line_with_many_declarations_finishes(self):
        self.write('base', 'x')
        self.commit()
        self.write('many.test.mjs', 'const a = b ' * 20000 + '\nassert.equal(run().stdout, "long output sentence");\n')
        self.commit()
        self.assertEqual(self.run_check(timeout=3), (1, {('many.test.mjs', 2)}))

    def test_simple_word_regex_and_error_regex(self):
        self.write('base', 'x')
        self.commit()
        self.write('regex.test.mjs', "assert.match(result.stderr, /^missing-word$/);\nassert.match(result.stderr, /missing two words/);\nassert.match(result.stderr, /PORT=<port>/);\n")
        self.commit()
        self.assertEqual(self.run_check(), (1, {('regex.test.mjs', 2), ('regex.test.mjs', 3)}))

    def test_nested_javascript_calls_and_messages(self):
        self.write('docs/guide.md', 'A sentence from this page.\n')
        self.commit()
        lines = [
            "assert.equal(run('de','check').stdout, 'checked all the things here');",
            "assert.equal(run('de','check').stderr, 'unable to complete operation');",
            "assert.strictEqual(run('de','x').stderr.trim(), 'unable to complete operation');",
            "assert.equal(readFileSync('docs/guide.md','utf8').trim(), 'A sentence from this page.');",
            "expect(run('a','b').stderr).toBe('unable to complete operation');",
            "expect(run('a','b').stdout).toEqual('checked all the things here');",
            "expect(run('a','b').stdout).toContain('checked all the things here');",
            "expect(run('a','b').stdout).toMatch(/checked all the things here/);",
            "assert.equal(run('a', [1, 2], /a,b/).stdout, 'checked all the things here', 'a failure message');",
            "assert.equal(run(`a,${{key: 'b,c'}}`, 'x').stdout, 'checked all the things here');",
            "assert.deepEqual(run('a', 'b').stdout, 'checked all the things here');",
            "assert.ok(result.stdout, 'a failure message');",
            "assert.ok(result.stdout.includes('checked all the things here'), 'a failure message');",
            "assert.equal(status, 0, 'a failure message');",
            "assert.deepEqual(out, [{ id: 'b', text: 'two words' }]);",
        ]
        self.write('fixture.test.mjs', '\n'.join(lines) + '\n')
        self.commit()
        self.assertEqual(self.run_check(), (1, {('fixture.test.mjs', n) for n in list(range(1, 12)) + [13]}))

    def test_expected_error_object_messages(self):
        self.write('base', 'x')
        self.commit()
        lines = [
            "assert.throws(() => run('de'), { message: 'boom sentence here' });",
            "assert.throws(() => run('de'), { message: /boom sentence here/ });",
            "assert.rejects(() => run('de'), { message: 'boom sentence here' });",
            "assert.throws(() => run('de'), { code: 'BAD CODE' });",
            "assert.rejects(() => run('de'), { name: 'Error Name' });",
        ]
        self.write('errors.test.mjs', '\n'.join(lines) + '\n')
        self.commit()
        self.assertEqual(self.run_check(), (1, {('errors.test.mjs', n) for n in (1, 2, 3)}))

    def test_long_regular_expression_finishes(self):
        self.write('base', 'x')
        self.commit()
        pattern = '/^["\']?go' + r'\w' * 26 + '/'
        self.write('long.test.mjs', 'assert.match(result.stdout, ' + pattern + ');\n' + 'assert.equal(run(' + pattern + ').stdout, \"long output sentence\");\n')
        self.commit()
        self.assertEqual(self.run_check(timeout=3), (1, {('long.test.mjs', 1), ('long.test.mjs', 2)}))

    def test_source_file_text(self):
        self.write('panel.tsx', 'const marker = "visible output marker";\n')
        self.commit()
        self.write('source.test.mjs', "assert.ok(readFileSync('panel.tsx', 'utf8').includes('visible output marker'));\nconst src = readFileSync('panel.tsx', 'utf8');\nassert.equal(src, 'visible output marker');\n")
        self.write('test_source.py', "src = open('panel.tsx').read()\nassert src == 'visible output marker'\n")
        self.commit()
        self.assertEqual(self.run_check(), (1, {('source.test.mjs', 1), ('source.test.mjs', 3), ('test_source.py', 2)}))

    def test_page_sources_and_data(self):
        self.write('guide.md', 'Open the pull request and wait for review.\n')
        self.write('reader.js', 'if (text.includes("pull request")) {}\n')
        self.commit()
        py = ["from pathlib import Path", "PAGE = Path('guide.md')", "def read_page():", "    return PAGE.read_text()", "assert Path('guide.md').read_text() == 'pull request'", "assert read_page() == 'pull request'", "assert PAGE.read_text() == 'pull request'", "assert open('guide.md').read() == 'pull request'", "CONTENTS = PAGE.read_text()", "assert CONTENTS == 'pull request'", "assert x.state == 'pull request'", "assert json.loads(result.stdout)['state'] == 'pull request'", "self.assertEqual(x, 1, msg='pull request')"]
        js = ["const PAGE = 'guide.md';", "function readPage() { return readFileSync(PAGE, 'utf8'); }", "assert.equal(readFileSync('guide.md', 'utf8'), 'pull request');", "assert.equal(readPage(), 'pull request');", "assert.equal(readFileSync(PAGE, 'utf8'), 'pull request');", "const CONTENTS = readFileSync(PAGE, 'utf8');", "assert.equal(CONTENTS, 'pull request');", "assert.equal(x.state, 'pull request');", "assert.equal(JSON.parse(result.stdout).state, 'pull request');", "assert.deepEqual(x, [{text: 'pull request'}]);", "// reader: reader.js", "assert.equal(readFileSync(PAGE, 'utf8'), 'pull request');"]
        self.write('test_pages.py', '\n'.join(py) + '\n')
        self.write('pages.test.mjs', '\n'.join(js) + '\n')
        self.commit()
        expected = {('test_pages.py', n) for n in (5, 6, 7, 8, 10)} | {('pages.test.mjs', n) for n in (3, 4, 5, 7)}
        self.assertEqual(self.run_check(), (1, expected))

    def test_shell_and_block_comment_markers_do_not_authorize(self):
        self.write('reader.sh', 'test "$value" = "printed output text"\n')
        self.write('reader.js', 'if (value === "printed output text") {}\n')
        self.commit()
        lines = ['// reader: reader.sh', 'assert.equal(result.stdout, "printed output text");',
                 '/* // reader: reader.js */', 'assert.equal(result.stdout, "printed output text");',
                 '/*', '// reader: reader.js', '*/', 'assert.equal(result.stdout, "printed output text");']
        self.write('example.test.mjs', '\n'.join(lines) + '\n')
        self.commit()
        self.assertEqual(self.run_check(), (1, {('example.test.mjs', n) for n in (2, 4, 8)}))

    def test_changed_line_in_multiline_assertion(self):
        self.write('test_multi.py', 'assert (\n    result.stdout\n    == "original text here"\n)\n')
        self.commit()
        self.write('test_multi.py', 'assert (\n    result.stdout\n    == "changed text here"\n)\n')
        self.commit()
        self.assertEqual(self.run_check(), (1, {('test_multi.py', 1)}))

    def test_caught_exception_message(self):
        self.write('other', 'x')
        self.commit()
        self.write('test_error.py', 'def test_error():\n    try:\n        raise ValueError()\n    except ValueError as e:\n        assert str(e) == "unable to complete operation"\n')
        self.commit()
        self.assertEqual(self.run_check(), (1, {('test_error.py', 5)}))

    def test_ci_range_uses_branch_point(self):
        self.write('test_first.py', 'assert result.stdout == "old untouched text"\n')
        self.commit()
        self.git('branch', 'base')
        self.git('switch', '-qc', 'work')
        self.write('ordinary', 'x')
        self.commit()
        self.git('switch', '-q', 'base')
        self.write('test_first.py', 'assert result.stdout == "new base text"\n')
        self.write('test_base.py', 'assert result.stdout == "base only text"\n')
        self.commit()
        base = self.git('rev-parse', 'HEAD').stdout.decode().strip()
        self.git('switch', '-q', 'work')
        workflow = (COMMAND.parents[1] / '.github/workflows/ci.yml').read_text()
        script = re.search(r'      - name: Detect changed test files\n.*?        run: \|\n(.*?)(?=\n      - name:)', workflow, re.S).group(1)
        output = self.root / 'output'

        def detect():
            head = self.git('rev-parse', 'HEAD').stdout.decode().strip()
            env = {**os.environ, 'BASE_SHA': base, 'HEAD_SHA': head, 'RUNNER_TEMP': str(self.root), 'GITHUB_OUTPUT': str(output)}
            output.write_text('')
            result = subprocess.run(['bash', '-e', '-c', textwrap.dedent(script)], cwd=self.root, env=env, capture_output=True)
            self.assertEqual(result.returncode, 0)
            return dict(line.split('=', 1) for line in output.read_text().splitlines())

        self.assertEqual(detect()['changed'], 'false')
        self.write('test_first.py', 'assert result.stdout == "old untouched text"\n# note\n')
        self.commit()
        detected = detect()
        self.assertEqual(detected['changed'], 'true')
        self.assertEqual(self.run_check(detected['range_base'] + '..HEAD'), (0, set()))

    def test_path_with_spaces(self):
        self.write('a', 'x')
        self.commit()
        self.write('dir with space/test_example.py', 'assert result.stdout == "printed text here"\n')
        self.commit()
        self.assertEqual(self.run_check(), (1, {('dir with space/test_example.py', 1)}))

    def test_invalid_python_is_unreadable(self):
        self.write('base', 'x')
        self.commit()
        self.write('test_invalid.py', 'def broken(:\n')
        self.commit()
        self.assertEqual(self.run_check(), (2, set()))

    def test_range_errors(self):
        self.write('a', 'x')
        self.commit()
        self.assertEqual(self.run_check('missing..HEAD'), (2, set()))
        self.assertEqual(self.run_check('--bad..HEAD'), (2, set()))
