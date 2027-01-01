import importlib.util
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from collections import Counter
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch


DE = Path(__file__).resolve().parents[1] / "bin/de"
SETTINGS = DE.parents[1] / ".code-checks.json"
SPEC = importlib.util.spec_from_file_location("de_code", DE.with_name("de_code.py"))
code = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(code)


def settings(*tools, leave=None):
    pins = json.loads(SETTINGS.read_text())["tools"]
    return json.dumps({"tools": {tool: pins[tool] for tool in tools}, "leave": leave or {}})


def branching(count):
    return ("def branching(value):\n" + "".join(f"    if value == {i}:\n        return {i}\n"
                                               for i in range(count)) + "    return -1\n")


def copy_sample():
    return "values = {}\n" + "".join(f"values[{i}] = ('value', {i}, {i + 9})\n" for i in range(10))


def copy_extension():
    return "".join(f"def extra_{i}(left, right):\n"
                   f"    total = left * {i} + right\n"
                   f"    return [total, left - right, {i}]\n\n" for i in range(12))


def copy_block(tag, size=20):
    return [f"{tag}_{i} = build_{tag}(alpha, beta, {i}, gamma)" for i in range(size)]


def surrounded_copy(tag, lines):
    prefix = [f"{tag}a{i} = '{tag}a{i}'" for i in range(3)]
    suffix = [f"{tag}b{i} = '{tag}b{i}'" for i in range(3)]
    return "\n".join(prefix + lines + suffix) + "\n"


def ci_checks(rows):
    return {key: (check.tool, check.place, excluded)
            for key, (check, excluded) in rows.items() if check.state == "ci"}


class CodeChecks(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.repo = Path(temp.name)
        self.git("init", "-q", "-b", "main")
        self.git("config", "user.name", "Test")
        self.git("config", "user.email", "test@example.invalid")
        self.git("config", "commit.gpgsign", "false")

    def git(self, *args):
        return subprocess.check_output(["git", *args], cwd=self.repo, text=True).strip()

    def write(self, path, content):
        file = self.repo / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(content)

    def write_copies(self, left, right):
        self.write("a.py", left)
        self.write("b.py", right)

    def commit(self):
        self.git("add", "-A")
        self.git("commit", "--allow-empty", "-qm", "fixture")
        return self.git("rev-parse", "HEAD")

    def de(self, *args, env=None):
        return subprocess.run([sys.executable, "-B", DE, *args], cwd=self.repo, env=env,
                              text=True, capture_output=True, timeout=90)

    def check(self, expected, base, head="HEAD", **kwargs):
        result = self.de("check", "code", f"{base}..{head}", **kwargs)
        self.assertEqual(result.returncode, expected, result.stdout + result.stderr)

    def test_old_python_fault_stands_but_another_occurrence_fails(self):
        self.write(".code-checks.json", settings("ruff"))
        self.write("entry", "#!/usr/bin/env python3\nprint(missing)\n")
        base = self.commit()
        self.write("entry", "#!/usr/bin/env python3\n\nprint(missing)\n")
        self.check(0, base, self.commit())
        self.write("entry", "#!/usr/bin/env python3\nprint(missing)\nprint(missing)\n")
        self.check(1, base, self.commit())

    def test_vulture_refuses_program_but_leaves_test_paths_and_disabled_check_alone(self):
        self.write(".code-checks.json", settings("vulture"))
        base = self.commit()
        unused = "def unused_helper():\n    return 1\n"
        for path in ("test/test_data.py", "tests/helper.py", "pkg/conftest.py", "test_entry.py", "pkg/entry_test.py"):
            self.write(path, unused)
        self.check(0, base, self.commit())
        self.write("bin/run", "#!/usr/bin/env python3\n" + unused)
        self.check(1, base, self.commit())

        self.write(".code-checks.json", settings())
        disabled = self.commit()
        self.write("other.py", unused.replace("unused_helper", "extra_helper"))
        self.check(0, disabled, self.commit())

    def test_vulture_compares_program_uses_across_files_and_excludes_tests(self):
        self.write(".code-checks.json", settings("vulture"))
        self.write("lib.py", "def handle_request():\n    return 1\n")
        self.write("app.py", "from lib import handle_request\nprint(handle_request())\n")
        base = self.commit()
        self.write("tests/helper.py", "from lib import handle_request\nprint(handle_request())\n")
        self.check(0, base, self.commit())
        self.write("app.py", "print(1)\n")
        self.check(1, base, self.commit())

    def test_vulture_allows_old_and_annotated_findings(self):
        self.write(".code-checks.json", settings("vulture"))
        self.write("app.py", "def already_unused():\n    return 1\n")
        base = self.commit()
        self.write("app.py", "def already_unused():\n    return 2\n")
        self.check(0, base, self.commit())
        self.write("plugin.py", "def callback():  # noqa: V103  # Routed by name.\n    return 1\n")
        head = self.commit()
        self.check(0, base, head)
        with patch.object(code, "git", side_effect=lambda *args, data=None: subprocess.run(
            ["git", *args], cwd=self.repo, input=data, capture_output=True, check=True
        ).stdout):
            _, added = code.compare(base, head, json.loads(settings("vulture")), {})
        self.assertEqual(added, Counter({"plugin.py": 1}))

    def test_vulture_uses_root_options_with_fixed_paths_and_report(self):
        config = '[tool.vulture]\nignore_names = ["allowed"]\npaths = ["tests"]\n'
        self.write("pyproject.toml", config)
        self.write("tests/helpers.py", "def hidden():\n    return 1\n")
        for tools in (("vulture",), ("vulture", "ruff", "jscpd")):
            with self.subTest(tools=tools):
                self.write(".code-checks.json", settings(*tools))
                self.write("app.py", "print(1)\n")
                base = self.commit()
                self.write("app.py", "def allowed():\n    return 1\n")
                self.check(0, base, self.commit())
                self.write("app.py", "def hidden():\n    return 1\n")
                finding = self.commit()
                self.check(1, base, finding)
                for option in ("verbose", "make_whitelist", "sort_by_size"):
                    self.write("pyproject.toml", config + f"{option} = true\n")
                    self.check(2, base, self.commit())
                self.write("pyproject.toml", config)

    def test_vulture_exclude_cannot_hide_the_snapshot_folders(self):
        self.write(".code-checks.json", settings("vulture"))
        temporary = Path(tempfile.gettempdir()).resolve().parts[1]
        for pattern in ("head", "code", temporary):
            with self.subTest(pattern=pattern):
                self.write("pyproject.toml", f'[tool.vulture]\nexclude = ["{pattern}"]\n')
                self.write("app.py", "print(1)\n")
                base = self.commit()
                self.write("app.py", "def unused_item():\n    return 1\n")
                self.check(1, base, self.commit())

    def test_vulture_exclude_cannot_hide_only_the_base(self):
        self.write(".code-checks.json", settings("vulture"))
        self.write("pyproject.toml", '[tool.vulture]\nexclude = ["base"]\n')
        self.write("old.py", "def already_unused():\n    return 1\n")
        base = self.commit()
        self.write("app.py", "print(1)\n")
        self.check(0, base, self.commit())

    def test_one_dot_version_is_not_accepted_for_a_range_launcher(self):
        for tool, version in (("biome", "2.6"), ("jscpd", "5.5")):
            with self.subTest(tool=tool):
                with self.assertRaises(ValueError):
                    code.load_settings(json.dumps({"tools": {tool: version}, "leave": {}}).encode())

    def test_vulture_fails_closed_on_bad_input_or_missing_launcher(self):
        self.write(".code-checks.json", settings("vulture"))
        self.write("app.py", "def dormant():\n    return 1\n")
        base = self.commit()
        for invalid in ("def incomplete(\n", "# coding: nonexistent\nprint(1)\n"):
            self.write("broken.py", invalid)
            self.check(2, base, self.commit())
        self.write("broken.py", "print(1)\n")
        self.check(2, base, self.commit(), env={**os.environ, "PATH": os.defpath})

    def test_vulture_install_targets_python_programs_and_leaves_pyproject_alone(self):
        self.write("app.py", "print(1)\n")
        self.commit()
        for marker, contents in (
            (None, None), ("pyproject.toml", "[tool.vulture]\nmin_confidence = 80\n"),
            ("setup.py", "pass\n"), ("pyproject.toml", '[build-system]\nrequires = []\n'),
        ):
            with self.subTest(marker=marker, contents=contents):
                if marker:
                    self.write(marker, contents)
                result = self.de("code", "install")
                self.assertEqual(result.returncode, 0, result.stderr)
                config = self.repo / ".code-checks.json"
                tools = json.loads(config.read_text())["tools"]
                library = marker == "setup.py" or bool(contents and "[build-system]" in contents)
                self.assertEqual(tools.get("vulture"), None if library else "2.16")
                if library:
                    self.assertEqual(self.show_rows()["Python", "unused code"][0],
                                     code.Coverage("missing", "vulture"))
                self.assertEqual((self.repo / "pyproject.toml").exists(), marker == "pyproject.toml")
                config.unlink()
                if marker:
                    self.assertEqual((self.repo / marker).read_text(), contents)
                    (self.repo / marker).unlink()

    def test_vulture_install_skips_projects_with_only_python_tests(self):
        self.write("tests/helpers.py", "def helper():\n    return 1\n")
        self.commit()
        result = self.de("code", "install")
        self.assertEqual(result.returncode, 0, result.stderr)
        tools = json.loads((self.repo / ".code-checks.json").read_text())["tools"]
        self.assertNotIn("vulture", tools)

    def test_ruff_settings_cannot_fix_or_hide_a_fault(self):
        self.write(".code-checks.json", settings("ruff"))
        for name, options, expected in (
            ("ruff.toml", "fix = true\n", 1),
            ("pyproject.toml", "[tool.ruff]\nfix-only = true\nunsafe-fixes = true\nshow-fixes = true\n", 1),
            (".ruff.toml", 'output-format = "concise"\n', 1),
            (".ruff.toml", 'output-format = "concise"\n[lint.per-file-ignores]\n"a.py" = ["F401"]\n', 0),
        ):
            with self.subTest(config=name):
                self.write(name, options)
                self.write("a.py", "x = 1\n")
                base = self.commit()
                self.write("a.py", "import os\nx = 1\n")
                self.check(expected, base, self.commit())
                (self.repo / name).unlink()

    def test_lint_messages_with_old_positions_still_match(self):
        cases = (
            ("ruff", "a.py", "def f():\n    return 1\n\n\ndef f():\n    return 2\n",
             "\n\ndef g():\n    return 3\n\n\ndef g():\n    return 4\n"),
            ("ruff", "a.py", "import os\n\nfor os in range(2):\n    print(os)\n",
             "import sys\nfor sys in range(2):\n    print(sys)\n"),
            ("shellcheck", "a.sh", '#!/bin/sh\ncase "$1" in\n  *) echo all;;\n  a) echo a;;\nesac\n',
             'case "$1" in\n  *) echo all;;\n  b) echo b;;\nesac\n'),
        )
        for tool, path, old, extra in cases:
            with self.subTest(tool=tool, source=old):
                self.write(".code-checks.json", settings(tool))
                self.write(path, old)
                base = self.commit()
                (header, rest) = old.split("\n", 1)
                shifted = header + "\n\n" + rest if tool == "shellcheck" else "\n" + old
                self.write(path, shifted)
                self.check(0, base, self.commit())
                self.write(path, shifted + extra)
                self.check(1, base, self.commit())

    def test_code_commands_on_minimum_python(self):
        self.assertEqual(self.de("--help").returncode, 0)
        self.write(".code-checks.json", settings())
        self.write("entry.sh", "#!/bin/sh\nprintf '%s\\n' 1\n")
        base = self.commit()
        self.write("entry.sh", "#!/bin/sh\nprintf '%s\\n' 2\n")
        self.check(0, base, self.commit())
        self.assertEqual(self.de("code", "show").returncode, 0)
        self.assertEqual(self.de("code", "install").returncode, 0)
        self.assertTrue((self.repo / ".github/workflows/code-checks.yml").is_file())

    def test_shellcheck_honors_the_projects_source_setting(self):
        for tools in (("shellcheck",), ("shellcheck", "jscpd")):
            with self.subTest(tools=tools):
                (self.repo / "entry.sh").unlink(missing_ok=True)
                self.write(".code-checks.json", settings(*tools))
                self.write(".shellcheckrc", "external-sources=true\n")
                self.write("lib.sh", "#!/bin/sh\nlib_a=1\nlib_b=2\n")
                self.write("a.sh", '#!/bin/sh\n. ./lib.sh\necho "$lib_a"\n')
                base = self.commit()
                self.write("a.sh", '#!/bin/sh\n. ./lib.sh\necho "$lib_a"\necho "$lib_b"\n')
                changed = self.commit()
                self.check(0, base, changed)
                self.write("entry.sh", '#!/bin/sh\n. ./lib.sh\nprintf "%s\\n" "$lib_b"\n')
                self.check(0, changed, self.commit())

    def test_jscpd_settings_cannot_change_reporting_or_exit(self):
        self.write(".code-checks.json", settings("jscpd"))
        self.write("a.py", copy_sample())
        self.write("b.py", copy_sample())
        for options in (
            {"threshold": 1},
            {"exitCode": 1},
            {"reporters": ["console"], "output": "custom", "reportName": "report", "silent": True,
             "summary": True, "noColors": True, "noTips": True, "gitRoot": True},
            {"baseline": "missing.json", "newOnly": True, "failOnNewClones": 0, "absolute": True},
            {"dead-code": True, "fail-on-empty": True},
            {"historySince": "2026-01-01"},
            {"semantic": {"enabled": True, "provider": "unknown"}, "baseline-from-ref": "HEAD",
             "history": "HEAD", "boundaries": "other mode", "blame": True},
        ):
            with self.subTest(options=options):
                self.write(".jscpd.json", json.dumps(options))
                base = self.commit()
                self.write("c.py", "c = 1\n")
                self.check(0, base, self.commit())
                self.write("c.py", copy_sample())
                self.check(1, base, self.commit())
                (self.repo / "c.py").unlink()
        self.write(".jscpd.json", '{"ignore":["**/*.py"],"failOnEmpty":true}')
        base = self.commit()
        self.write("c.py", copy_sample())
        self.check(0, base, self.commit())

    def test_moved_function_passes_but_growth_fails(self):
        self.write(".code-checks.json", settings("ruff"))
        self.write("old.py", branching(16))
        base = self.commit()
        (self.repo / "old.py").rename(self.repo / "new.py")
        self.check(0, base, self.commit())
        self.write("new.py", branching(17))
        self.check(1, base, self.commit())

    def test_merge_base_and_head_configuration_ignore_checkout(self):
        self.write(".code-checks.json", settings("ruff", leave={"ignored": "owned elsewhere"}))
        self.write("shared.py", "print(1)\n")
        base = self.commit()
        self.git("switch", "-qc", "topic")
        self.write("main.py", "print(2)\n")
        self.write("ignored/temp.py", "print(undefined)\n")
        head = self.commit()
        self.git("switch", "-q", "main")
        self.write("shared.py", "print(undefined)\n")
        self.write(".code-checks.json", "{broken")
        self.commit()
        self.write("main.py", "print(other_missing)\n")
        self.check(0, "main", head)
        self.assertNotEqual(base, self.git("rev-parse", "main"))

    def test_invalid_configuration_or_missing_tool_fails_closed(self):
        self.write(".code-checks.json", settings("ruff"))
        base = self.commit()
        self.write("main.py", "print(1)\n")
        head = self.commit()
        tools = self.repo / "isolated"
        tools.mkdir()
        (tools / "git").symlink_to(shutil.which("git"))
        self.check(2, base, head, env=dict(os.environ, PATH=str(tools)))
        self.write(".code-checks.json", '{"tools":{"unknown":"1.2.3"},"leave":{}}')
        self.check(2, base, self.commit())

    def test_old_shell_and_typescript_faults_stand_and_new_ones_fail(self):
        cases = [
            ("shellcheck", "command", "#!/usr/bin/env bash\necho $old\n", "echo $new\n"),
            ("biome", "entry.ts", "debugger;\n", "debugger;\n"),
        ]
        for tool, path, old, new in cases:
            with self.subTest(tool=tool):
                self.write(".code-checks.json", settings(tool))
                self.write(path, old)
                base = self.commit()
                self.write(path, "\n" + old)
                self.check(0, base, self.commit())
                self.write(path, old + new)
                self.check(1, base, self.commit())

    def test_new_duplication_of_an_unchanged_file_fails(self):
        self.write(".code-checks.json", settings("jscpd"))
        sample = "items = {}\n" + "".join(f"items[{i}] = ('item', {i}, {i + 10})\n" for i in range(9))
        self.write("a.py", sample)
        self.write("b.py", sample)
        base = self.commit()
        self.write("readme.md", "notes\n")
        self.check(0, base, self.commit())
        self.write("c.py", sample)
        self.check(1, base, self.commit())

    def test_test_copy_cannot_hide_a_program_pair(self):
        self.write(".code-checks.json", settings("jscpd"))
        self.write("m.py", copy_sample())
        base = self.commit()
        self.write("a_test.py", copy_sample())
        self.check(0, base, self.commit())
        self.write("z.py", copy_sample())
        self.check(1, base, self.commit())

    def test_edits_to_existing_copies_pass(self):
        self.write(".code-checks.json", settings("jscpd"))
        sample = copy_sample()
        self.write_copies(sample, sample)
        base = self.commit()
        edited = sample.replace("('value', 5, 14)", "('value', 5, 99)")
        rewritten = sample.replace("values", "entries")
        extended = sample + "print(values)\n"
        indented = "if True:\n" + "".join("    " + line for line in sample.splitlines(keepends=True))
        for name, left, right in (("one edit", edited, sample), ("both edits", edited, edited),
                                  ("same-length rewrite", rewritten, rewritten),
                                  ("shared tail", extended, extended), ("indentation", indented, sample)):
            with self.subTest(edit=name):
                self.write_copies(left, right)
                self.check(0, base, self.commit())

    def test_rewrites_pass_but_moving_a_copy_to_another_file_is_refused(self):
        self.write(".code-checks.json", settings("jscpd"))
        old = copy_block("old")
        self.write_copies(surrounded_copy("a", old), surrounded_copy("b", old))
        base = self.commit()
        edited = old[:9] + copy_block("edit", 1) + old[10:]
        cases = (("shorter", old[:5] + copy_block("edit", 5) + old[13:], False),
                 ("longer", old[:7] + copy_block("edit", 7) + old[13:], False),
                 ("moved and edited", edited, True))
        for name, replacement, moved in cases:
            with self.subTest(edit=name):
                self.write_copies(surrounded_copy("a", [] if moved else replacement),
                                  surrounded_copy("b", replacement))
                if moved:
                    self.write("c.py", surrounded_copy("c", replacement))
                self.check(int(moved), base, self.commit())

    def test_editing_an_old_pair_does_not_pay_for_more_copies_of_its_old_text(self):
        self.write(".code-checks.json", settings("jscpd"))
        old = copy_block("old")
        self.write_copies(surrounded_copy("a", old), surrounded_copy("b", old))
        base = self.commit()
        edited = [f"new_{i} = other_{i}(delta, {i})" if i % 4 == 2 else line for i, line in enumerate(old)]
        self.write_copies(surrounded_copy("a", edited), surrounded_copy("b", edited))
        self.write("c.py", surrounded_copy("c", old))
        self.write("d.py", surrounded_copy("d", old))
        self.check(1, base, self.commit())

    def test_large_growth_before_or_after_an_old_copy_is_refused(self):
        self.write(".code-checks.json", settings("jscpd"))
        sample = copy_sample()
        self.write_copies(sample, sample)
        base = self.commit()
        block = copy_extension()
        tail = [f"values[{i}] = ('extra', {i}, {i + 9})\n" for i in range(10, 15)]
        cases = (("before", block + sample, 1), ("after", sample + block, 1),
                 ("four lines", sample + "".join(tail[:4]), 0), ("five lines", sample + "".join(tail), 1))
        for position, new, expected in cases:
            with self.subTest(position=position):
                self.write_copies(new, new)
                self.check(expected, base, self.commit())

    def test_join_or_split_of_old_copies_counts_only_new_copied_lines(self):
        self.write(".code-checks.json", settings("jscpd"))
        sample, extension = copy_sample(), copy_extension()
        joined = sample + "x = 1\n" + extension
        separated = sample + "y = ['other', 3]\n" + extension
        expanded = joined + extension.replace("extra_", "fresh_").replace("total", "amount")
        cases = (("join", separated, joined, joined, 0), ("split", joined, joined, separated, 0),
                 ("join with growth", separated, expanded, expanded, 1))
        for name, old_right, new_left, new_right, expected in cases:
            with self.subTest(case=name):
                self.write_copies(joined, old_right)
                base = self.commit()
                self.write_copies(new_left, new_right)
                self.check(expected, base, self.commit())

    def test_copy_growth_counts_lines_per_file_including_moved_copies(self):
        self.write(".code-checks.json", settings("jscpd"))
        old, unrelated, new = map(copy_block, ("old", "yy", "nn"))
        for tag, body in zip("abcdef", (old, old, copy_block("cc"), copy_block("dd"), unrelated, unrelated), strict=True):
            self.write(f"{tag}.py", surrounded_copy(tag, body))
        base = self.commit()
        cases = (
            ("copy over unique lines", {"e": [], "c": new, "d": new}, 1),
            ("two additions", {"e": [], "g": old, "h": old}, 1),
            ("one addition", {"e": [], "g": old}, 1),
            ("one move", {"a": [], "g": old}, 1),
            ("move and addition", {"a": [], "g": old, "h": old}, 1),
            ("removal", {"e": []}, 0),
        )
        for name, contents, expected in cases:
            with self.subTest(change=name):
                self.git("switch", "-q", "--detach", base)
                for tag, body in contents.items():
                    self.write(f"{tag}.py", surrounded_copy(tag, body))
                self.check(expected, base, self.commit())

        self.git("switch", "-q", "--detach", base)
        self.write("a.py", surrounded_copy("a", old + ["sep = 1"] + new))
        self.write("c.py", surrounded_copy("c", new))
        result = self.de("check", "code", f"{base}..{self.commit()}")
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        paths = re.findall(r"(?m)^([^:\n]+):\d+ duplicate ([^:\n]+):\d+ ", result.stdout)
        self.assertEqual([set(pair) for pair in paths], [{"a.py", "c.py"}])

    def test_shared_lines_with_a_removed_pair_do_not_offset_a_new_pair(self):
        def block(name, size, shared):
            own = [f"{name}_{i} = build_{name}(alpha_{name}, beta_{name}, gamma_{name}, delta_{name}, {i})"
                   for i in range(size - len(shared))]
            return own[:2] + shared + own[2:]

        self.write(".code-checks.json", settings("jscpd"))
        for size, shared in ((5, [""]), (6, ["", "else_value = None"])):
            with self.subTest(size=size):
                old, new = block("old", 12, shared), block("fresh", size, shared)
                for tag, body in zip("abcd", (old, old, [], []), strict=True):
                    self.write(f"{tag}.py", surrounded_copy(tag, body))
                base = self.commit()
                for tag, body in zip("abcd", ([], [], new, new), strict=True):
                    self.write(f"{tag}.py", surrounded_copy(tag, body))
                self.check(1, base, self.commit())

    def test_nested_shellcheck_configuration_is_not_source(self):
        self.write(".code-checks.json", settings("shellcheck"))
        self.write("s/a.sh", "#!/bin/sh\necho ok\n")
        base = self.commit()
        self.write("s/.shellcheckrc", "#!/bin/sh\ndisable=SC2086,SC2034\n")
        self.write("s/a.sh", "#!/bin/sh\necho $1\n")
        result = self.de("check", "code", f"{base}..{self.commit()}")
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertEqual(re.findall(r"(?m)^([^:\n]+):\d+ (SC\d+) ", result.stdout), [("s/a.sh", "SC2086")])

    def test_counts_honoured_ignore_marks(self):
        cases = (
            ("ruff", "a.py", "print(1)\n", "print(missing)  # noqa\n"),
            ("ruff", "a.py", "print(1)\n", "# flake8: noqa\nprint(missing)\n"),
            ("biome", "a.ts", "export const v = 1;\n", "/** biome-ignore-all lint: x */\ndebugger;\n"),
            ("biome", "a.ts", "export const v = 1;\n", "/*\n biome-ignore lint: x\n*/\ndebugger;\nexport const v = 1;\n"),
            ("biome", "a.tsx", "export const v = 1;\n",
             'export const A = () => (\n  <div>\n    {/* biome-ignore lint: x */}\n    <img src="a" />\n  </div>\n);\n'),
            ("shellcheck", "a.sh", "#!/bin/sh\necho ok\n", "#!/bin/sh\n# shellcheck source=/dev/null disable=SC2086\necho $1\n"),
            ("jscpd", "b.py", "print(1)\n", "x = 1  # jscpd:ignore-start\n" + copy_sample()),
        )
        self.write("old.py", copy_sample())
        for tool, path, before, after in cases:
            with self.subTest(tool=tool, source=after):
                text = settings(tool)
                self.write(".code-checks.json", text)
                self.write(path, before)
                base = self.commit()
                self.write(path, after)
                head = self.commit()
                with patch.object(code, "git", side_effect=self.git_bytes):
                    faults, ignores = code.compare(base, head, json.loads(text), code.root_configs(head))
                self.assertFalse(faults)
                self.assertEqual(ignores, Counter({path: 1}))

    def test_counts_mypy_ignore_marks(self):
        cases = (
            ("value: int = 'x'  # type: ignore", 1),
            ("value: int = 'x'  # type:ignore", 1),
            ("value: int = 'x'  #type:ignore", 1),
            ("value: int = 'x'  #  type:  ignore", 1),
            ("value: int = '#'  # type: ignore[assignment]", 1),
            ('# mypy: ignore-errors\r', 1),
            ("# mypy: ignore-errors", 1),
            ('value: int = """a\nb"""  # type: ignore', 1),
            ('value: int = """a\nb"""  # type: ignore[assignment]', 1),
            ('value: int = """a\nb"""  # type: ignore_me', 0),
            ('value: int = """a\nb"""  # why # type: ignore', 0),
            ('value: int = """a # type: ignore\nb"""', 0),
            ("value: int = 'x'  # type: ignore_me", 0),
            ("# mypy: ignore_errors", 1),
            ("# mypy: ignore-errors=True", 1),
            ("# mypy: strict, ignore-errors", 1),
            ("# mypy: ignore-errors=False", 0),
            ("#mypy: ignore-errors", 0),
            ("#  mypy: ignore-errors", 0),
            ("# mypy:ignore-errors", 0),
            ('# mypy: mypy-path="base, ignore-errors, other"', 0),
            ("  # mypy: ignore-errors", 0),
            ("value: int = 1  # mypy: ignore-errors", 0),
            ("value: int = 1  # TYPE: IGNORE", 0),
            ("value: int = 1  # why # type: ignore", 0),
            ('value = "# type: ignore"', 0),
        )
        self.write(".code-checks.json", settings())
        self.write("entry.py", "value: int = 1\n")
        base = self.commit()
        for source, added in cases:
            with self.subTest(source=source):
                self.write("entry.py", source + "\n")
                head = self.commit()
                with patch.object(code, "git", side_effect=self.git_bytes):
                    faults, ignores = code.compare(base, head, json.loads(settings()), {})
                self.assertFalse(faults)
                self.assertEqual(ignores["entry.py"], added)

    def test_tuning_new_leave_entry_cannot_hide_a_fault(self):
        self.write(".code-checks.json", settings("ruff"))
        self.write("src/entry.py", "print(1)\n")
        base = self.commit()
        self.write(".code-checks.json", settings("ruff", leave={"src": "later"}))
        self.write("src/entry.py", "print(missing)\n")
        self.check(1, base, self.commit())

    def test_tuning_dropping_a_tool_cannot_hide_a_fault(self):
        self.write(".code-checks.json", settings("ruff"))
        self.write("entry.py", "print(1)\n")
        base = self.commit()
        self.write(".code-checks.json", settings())
        self.write("entry.py", "print(missing)\n")
        self.check(1, base, self.commit())

    def test_first_adoption_can_exclude_an_existing_part(self):
        self.write("src/entry.py", "print(1)\n")
        base = self.commit()
        self.write(".code-checks.json", settings("ruff", leave={"src": "later"}))
        self.write("src/entry.py", "print(missing)\n")
        self.check(0, base, self.commit())

    def test_walk_rules_disabled_with_new_faults_still_refuse(self):
        fault = "export const equal = (value: number) => value === Number.NaN;\n"
        cases = (
            ("biome", "biome.json", '{}', '{"linter":{"rules":{"correctness":{"useIsNan":"off"}}}}',
             "entry.ts", "export const equal = false;\n", fault, "lint/correctness/useIsNan"),
            ("shellcheck", ".shellcheckrc", "# ShellCheck settings\n", "disable=SC2086\n",
             "entry.sh", '#!/bin/sh\necho "$1"\n', "#!/bin/sh\necho $1\n", "SC2086"),
            ("jscpd", ".jscpd.json", '{}', '{"ignore":["**/entry.py"]}',
             "entry.py", "print(1)\n", copy_sample(), "duplicate"),
        )
        self.write("old.py", copy_sample())
        for tool, config, before, after, path, initial, broken, rule in cases:
            with self.subTest(tool=tool):
                self.write(".code-checks.json", settings(tool))
                self.write(config, before)
                self.write(path, initial)
                base = self.commit()
                self.write(config, after)
                self.write(path, broken)
                result = self.de("check", "code", f"{base}..{self.commit()}")
                self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
                self.assertIn(f" {rule} ", result.stdout)

    def test_walk_rule_enabled_at_head_refuses_only_new_faults(self):
        self.write(".code-checks.json", settings("biome"))
        self.write("biome.json", '{"linter":{"rules":{"correctness":{"useIsNan":"off"}}}}')
        fault = "export const equal = (value: number) => value === Number.NaN;\n"
        self.write("a.ts", fault)
        base = self.commit()
        self.write("biome.json", '{}')
        self.write("a.ts", "\n" + fault)
        self.check(0, base, self.commit())
        self.write("z.ts", fault)
        result = self.de("check", "code", f"{base}..{self.commit()}")
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        findings = re.findall(r"(?m)^(.*?):\d+ lint/correctness/useIsNan ", result.stdout)
        self.assertEqual(findings, ["z.ts"])

    def test_walk_compares_once_per_distinct_settings_set(self):
        root = {code.SETTINGS: settings("biome").encode(), "biome.json": b"{}"}
        fault = "entry.ts:1 lint/correctness/useIsNan message 0 -> 1"
        for prior, count in ((root, 1), ({}, 1), (root | {"biome.json": b"{ }"}, 2),
                             (root | {code.SETTINGS: settings().encode()}, 2)):
            with self.subTest(prior=prior), redirect_stdout(io.StringIO()) as output:
                with patch.object(code, "revisions", return_value=("base", "head")), \
                     patch.object(code, "root_configs", side_effect=lambda ref: (root if ref == "head" else prior).copy()), \
                     patch.object(code, "compare", return_value=([fault], Counter())) as compare:
                    self.assertEqual(code.check_code(None, ["base..head"]), 1)
                    self.assertEqual(compare.call_count, count)
                    if count == 2:
                        expected = {(saved[code.SETTINGS], saved["biome.json"]) for saved in (root, prior)}
                        actual = {(json.dumps(call.args[2]).encode(), call.args[3]["biome.json"]) for call in compare.call_args_list}
                        self.assertEqual(actual, expected)
                self.assertEqual(output.getvalue().splitlines().count(fault), 1)

    def test_tuning_python_complexity_allows_15_and_refuses_16(self):
        self.write(".code-checks.json", settings("ruff"))
        base = self.commit()
        self.write("entry.py", branching(14))
        limit = self.commit()
        self.check(0, base, limit)
        self.write("entry.py", branching(15))
        self.check(1, limit, self.commit())

    def test_tuning_keeps_bugbear_except_the_four_noise_rules(self):
        self.write(".code-checks.json", settings("ruff"))
        base = self.commit()
        noise = ("def pairs(left, right):\n"
                 "    return list(zip(left, right))\n\n"
                 "for number in range(2):\n"
                 "    def read():\n"
                 "        return number\n"
                 "    print(read())\n\n"
                 "try:\n"
                 "    int('bad')\n"
                 "except ValueError:\n"
                 "    raise TypeError('bad')\n\n"
                 "for unused in range(2):\n    print('ok')\n")
        self.write("entry.py", noise)
        self.check(0, base, self.commit())
        self.write("entry.py", noise + "\ndef append(value, values=[]):\n    return values + [value]\n")
        self.check(1, base, self.commit())

    def test_tuning_biome_accepts_other_warnings_but_keeps_correctness_and_errors(self):
        self.write(".code-checks.json", settings("biome"))
        self.write("biome.json", json.dumps({"linter": {"rules": {
            "recommended": False,
            "style": {"noNonNullAssertion": "warn"},
            "correctness": {"noUnusedImports": "warn"},
            "suspicious": {"noDebugger": "error"},
        }}}))
        base = self.commit()
        warning = "export function take(value?: number) { return value!; }\n"
        self.write("entry.ts", warning)
        self.check(0, base, self.commit())
        for fault in ('import unused from "node:path";\n', "debugger;\n"):
            with self.subTest(fault=fault):
                self.write("entry.ts", fault + warning)
                self.check(1, base, self.commit())

    def test_tuning_renaming_a_file_preserves_existing_copies(self):
        self.write(".code-checks.json", settings("jscpd"))
        sample = "values = {}\n" + "".join(f"values[{i}] = ('value', {i}, {i + 9})\n" for i in range(10))
        for name in ("one.py", "two.py"):
            self.write(name, sample)
        base = self.commit()
        self.git("mv", "two.py", "renamed.py")
        self.check(0, base, self.commit())

    def test_tuning_reports_the_new_occurrence_instead_of_the_old_one(self):
        self.write(".code-checks.json", settings("ruff"))
        self.write("a.py", "print(1)\nprint(missing)\n")
        self.write("z.py", "print(0)\n")
        base = self.commit()
        self.write("a.py", "# Existing diagnostic moves down one line.\nprint(1)\nprint(missing)\n")
        self.write("z.py", "print(0)\nprint(missing)\n")
        head = self.commit()
        result = self.de("check", "code", f"{base}..{head}")
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        locations = re.findall(r"(?m)^([^:\n]+):(\d+) F821 ", result.stdout)
        self.assertEqual(locations, [("z.py", "2")])

        self.write("z.py", "# Existing diagnostic moves again.\nprint(0)\nprint(missing)\nprint(missing, 2)\n")
        result = self.de("check", "code", f"{head}..{self.commit()}")
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        locations = re.findall(r"(?m)^([^:\n]+):(\d+) F821 ", result.stdout)
        self.assertEqual(locations, [("z.py", "4")])

    def test_tuning_reports_both_copy_places_with_the_new_one_first(self):
        self.write(".code-checks.json", settings("jscpd"))
        sample = "values = {}\n" + "".join(f"values[{i}] = ('value', {i}, {i + 9})\n" for i in range(10))
        self.write("a.py", sample)
        base = self.commit()
        self.write("z.py", sample)
        result = self.de("check", "code", f"{base}..{self.commit()}")
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        locations = re.findall(r"(?m)^([^:\n]+):(\d+) duplicate ([^:\n]+):(\d+) ", result.stdout)
        self.assertEqual(locations, [("z.py", "1", "a.py", "1")])

    def test_walk_reports_the_new_same_file_copy_above_or_below(self):
        self.write(".code-checks.json", settings("jscpd"))
        sample = copy_sample()
        prefix, suffix = "from pathlib import Path\n\n", "\nprint(Path.cwd())\n"
        original = prefix + sample + suffix
        self.write("entry.py", original)
        base = self.commit()
        for new, locations in ((sample + "\n" + original, [("1", "15")]),
                               (original + "\n" + sample, [("17", "3")])):
            with self.subTest(locations=locations):
                self.write("entry.py", new)
                result = self.de("check", "code", f"{base}..{self.commit()}")
                self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
                self.assertEqual(re.findall(r"(?m)^entry.py:(\d+) duplicate entry.py:(\d+) ", result.stdout), locations)

    def git_bytes(self, *args, data=None):
        return subprocess.run(["git", *args], cwd=self.repo, input=data, capture_output=True, check=True).stdout

    def show_rows(self):
        with patch.object(code, "git", side_effect=self.git_bytes):
            _, files, packages, config = code.inventory()
        return {(language, category): (check, excluded)
                for language, category, check, excluded in code.check_rows(files, packages, config)}

    def test_show_identifies_tools_for_missing_checks(self):
        self.write("entry.ts", "export const value = 1;\n")
        self.write("entry.py", "print(1)\n")
        self.write("entry.sh", "#!/bin/sh\necho ok\n")
        self.commit()
        rows = self.show_rows()
        for language, category, tool in (
            ("TypeScript", "unused code", "knip"),
            ("Python", "unused code", "vulture"),
            ("Shell", "format", "shfmt"),
            ("TypeScript", "types", "tsc"),
            ("TypeScript", "format", "biome"),
            ("Python", "format", "ruff"),
            ("Shell", "faults", "shellcheck"),
        ):
            with self.subTest(language=language, category=category):
                self.assertEqual(rows[language, category][0], code.Coverage("missing", tool))

    def test_show_requires_formatter_configuration_or_command(self):
        self.write("entry.py", "print(1)\n")
        self.write("entry.ts", "export const value = 1;\n")
        self.commit()
        result = self.de("code", "install")
        self.assertEqual(result.returncode, 0, result.stderr)
        for language, tool in (("Python", "ruff"), ("TypeScript", "biome")):
            with self.subTest(language=language):
                self.assertEqual(self.show_rows()[language, "format"][0], code.Coverage("missing", tool))
        self.write("ruff.toml", "[format]\nquote-style = 'single'\n")
        self.write("biome.json", '{"formatter":{"indentWidth":2}}')
        for language, tool, path in (("Python", "ruff", "ruff.toml"), ("TypeScript", "biome", "biome.json")):
            with self.subTest(language=language):
                self.assertEqual(self.show_rows()[language, "format"][0], code.Coverage("present", tool, path))
        self.write(".github/workflows/format.yml", "jobs:\n  format:\n    steps:\n      - run: ruff format --check\n"
                   "      - run: biome format .\n")
        for language, tool in (("Python", "ruff"), ("TypeScript", "biome")):
            with self.subTest(language=language):
                self.assertEqual(self.show_rows()[language, "format"][0],
                                 code.Coverage("ci", tool, ".github/workflows/format.yml"))

    def test_show_recognizes_generated_workflow_for_installed_tools(self):
        self.write("entry.ts", "export const count = 1;\n")
        self.write("entry.py", "print(1)\n")
        self.write("entry.sh", "#!/bin/sh\necho ok\n")
        self.commit()
        install = self.de("code", "install")
        self.assertEqual(install.returncode, 0, install.stderr)
        checks = ci_checks(self.show_rows())
        for language in ("TypeScript", "Python", "Shell"):
            for category in ("faults", "duplication"):
                with self.subTest(language=language, category=category):
                    tool = "jscpd" if category == "duplication" else {
                        "Python": "ruff", "Shell": "shellcheck", "TypeScript": "biome",
                    }[language]
                    self.assertEqual(checks.get((language, category)), (tool, ".github/workflows/code-checks.yml", ()))

    def test_install_recognizes_existing_workflow_after_rename(self):
        self.write("entry.ts", "export const count = 1;\n")
        self.commit()
        first = self.de("code", "install")
        self.assertEqual(first.returncode, 0, first.stderr)
        workflows = self.repo / ".github/workflows"
        (workflows / "code-checks.yml").rename(workflows / "quality.yaml")
        self.commit()
        second = self.de("code", "install")
        self.assertEqual(second.returncode, 0, second.stderr)
        self.assertEqual(sorted(p.name for p in workflows.iterdir()), ["quality.yaml"])
        self.assertEqual(self.git("status", "--porcelain"), "")

    def test_show_marks_excluded_parts_and_language_coverage(self):
        self.write("active/index.ts", "export const count = 1;\n")
        self.write("archive/index.ts", "export const old = 1;\n")
        leave = {"archive": "migration pending"}
        self.write(".code-checks.json", settings("biome", leave=leave))
        self.write("package.json", '{"scripts":{"typecheck":"tsc --noEmit"}}')
        self.write(".github/workflows/ci.yml", "jobs:\n  check:\n    steps:\n"
                   "      - run: bin/de check code HEAD^..HEAD\n"
                   "      - run: biome check .\n"
                   "      - run: npm run typecheck\n")
        self.commit()
        checks = ci_checks(self.show_rows())
        for category, tool, excluded in (
            ("faults", "biome", ("archive",)), ("complexity", "biome", ("archive",)),
            ("format", "biome", ()), ("types", "tsc", ()),
        ):
            with self.subTest(category=category):
                self.assertEqual(checks.get(("TypeScript", category)), (tool, ".github/workflows/ci.yml", excluded))

    def test_show_follows_prefixed_npm_script_for_format_coverage(self):
        self.write("pkg/entry.ts", "export const count = 1;\n")
        self.write("pkg/biome.json", "{}\n")
        self.write("pkg/package.json", '{"scripts":{"check":"biome check .","test":"biome check ."}}')
        self.commit()
        for command in ("npm run check --prefix pkg", "npm --prefix pkg test", "npm test --prefix pkg"):
            with self.subTest(command=command):
                self.write(".github/workflows/ci.yml", f"jobs:\n  check:\n    steps:\n      - run: {command}\n")
                checks = ci_checks(self.show_rows())
                self.assertEqual(checks.get(("TypeScript", "format")), ("biome", ".github/workflows/ci.yml", ()))

    def test_show_identifies_checks_without_a_tool(self):
        self.write("entry.sh", "#!/bin/sh\necho ok\n")
        self.commit()
        rows = self.show_rows()
        self.assertEqual(rows["Shell", "complexity"][0], code.Coverage("missing", None))
        self.assertEqual(rows["Shell", "types"][0], code.Coverage("missing", None))

    def test_project_biome_cannot_raise_or_disable_the_complexity_limit(self):
        self.write(".code-checks.json", settings("biome"))
        for rule in ("off", {"level": "error", "options": {"maxAllowedComplexity": 100}}):
            with self.subTest(rule=rule):
                self.write("biome.json", json.dumps(
                    {"linter": {"rules": {"complexity": {"noExcessiveCognitiveComplexity": rule}}}}))
                self.write("entry.ts", "export const small = 1;\n")
                base = self.commit()
                conditions = "".join(f"  if (value === {i}) {{ return {i}; }}\n" for i in range(17))
                self.write("entry.ts", "export function large(value: number) {\n" + conditions + "  return -1;\n}\n")
                result = self.de("check", "code", f"{base}..{self.commit()}")
                self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
                scores = [int(n) for n in re.findall(r"noExcessiveCognitiveComplexity .*? -> (\d+)", result.stdout)]
                self.assertEqual(scores, [17])

    def test_old_biome_applies_the_base_grit_plugin_after_an_edit(self):
        config = json.loads(settings("biome"))
        config["tools"]["biome"] = "2.3.11"
        self.write(".code-checks.json", json.dumps(config))
        self.write("biome.json", '{"plugins": ["./rules/logger.grit"]}')
        pattern = ('`console.log($value)` as $call where {\n'
                   '  register_diagnostic(span=$call, message="Use the project logger", severity="error")\n'
                   '}\n')
        self.write("rules/logger.grit", pattern)
        self.write("entry.ts", "export const value = 1;\n")
        base = self.commit()
        self.write("entry.ts", "export const value = 2;\n")
        self.check(0, base, self.commit())
        self.write("rules/logger.grit", pattern.replace("console.log", "console.warn"))
        self.write("entry.ts", 'console.log("demo");\n')
        self.check(1, base, self.commit())

    def test_show_expands_matrix_and_nested_package_scripts(self):
        self.write("entry.ts", "export const small = 1;\n")
        self.write("package.json", '{"scripts":{"typecheck":"tsc --noEmit"}}')
        self.write("pkg/package.json", json.dumps({"scripts": {
            "lint": "yarn inner", "inner": "bun run lint && eslint .",
            "format": "dprint check", "types": "tsc --noEmit",
        }}))
        self.write(".github/workflows/check.yml",
                   "jobs:\n  check:\n    strategy:\n      matrix:\n"
                   "        task: [lint, format, types]\n"
                   "    steps:\n      - run: pnpm --prefix pkg run ${{ matrix.task }}\n")
        self.commit()
        checks = ci_checks(self.show_rows())
        self.assertEqual({category for language, category in checks if language == "TypeScript"},
                         {"faults", "format", "types"})
        result = self.de("code", "install")
        self.assertEqual(result.returncode, 0, result.stderr)
        generated = (self.repo / ".github/workflows/code-checks.yml").read_text()
        commands = [line.split("run:", 1)[1].split() for line in generated.splitlines()
                    if line.lstrip().startswith("- run:")]
        self.assertEqual(commands, [])

    def test_show_uses_js_tool_dependencies_and_does_not_assume_complexity(self):
        self.write("entry.ts", "export const small = 1;\n")
        self.write("entry.js", "export const small = 1;\n")
        self.write("biome.json", "{}\n")
        self.write("package.json", json.dumps({"dependencies": {"typescript": "1.0.0"},
                                               "scripts": {"lint": "eslint . && prettier -c ."}}))
        self.write(".github/workflows/check.yml", "jobs:\n  check:\n    steps:\n      - run: pnpm lint\n")
        self.commit()
        rows = self.show_rows()
        checks = ci_checks(rows)
        self.assertEqual(set(checks), {(lang, name) for lang in ("TypeScript", "JavaScript")
                                       for name in ("faults", "format")})
        self.assertEqual(rows["TypeScript", "types"][0], code.Coverage("present", "tsc", "package.json"))
        self.assertEqual(rows["TypeScript", "complexity"][0], code.Coverage("missing", "biome"))

    def test_show_recognizes_versions_in_package_runner_commands(self):
        self.write("entry.js", "export const value = 1;\n")
        self.write("entry.ts", "export const value: number = 1;\n")
        self.write("entry.py", "print(1)\n")
        workflow = ".github/workflows/check.yml"
        self.write(workflow, "jobs:\n  check:\n    steps:\n"
                   "      - run: npx --yes knip@6.59.0 --config knip.json\n"
                   "      - run: npx eslint@9 .\n"
                   "      - run: npx prettier@3 --check .\n"
                   "      - run: uvx ruff@0.17.8 check .\n"
                   "      - run: uvx ruff@0.17.8 format --check .\n")
        checks = ci_checks(self.show_rows())
        for language, category, tool in (
            ("JavaScript", "unused code", "knip"),
            ("TypeScript", "unused code", "knip"),
            ("JavaScript", "faults", "eslint"),
            ("TypeScript", "format", "prettier"),
            ("Python", "faults", "ruff"),
            ("Python", "format", "ruff"),
        ):
            with self.subTest(language=language, category=category):
                self.assertEqual(checks.get((language, category)), (tool, workflow, ()))

    def test_show_reads_module_invocations_and_environment_prefixes(self):
        self.write("entry.py", "value = 1\n")
        self.write("mypy.ini", "[mypy]\n")
        self.write("entry.js", "export const value = 1;\n")
        self.write("knip.json", "{}\n")
        self.commit()
        workflow = ".github/workflows/check.yml"
        steps = "jobs:\n  check:\n    steps:\n      - run: |\n"
        baseline = self.show_rows()
        cases = (
            (("Python", "types"), "mypy", "python -m mypy ."),
            (("Python", "types"), "mypy", "python3 -m mypy ."),
            (("Python", "types"), "mypy", 'time "python3.12" -m mypy'),
            (("Python", "types"), "mypy", "/opt/bin/python3.12 -m mypy ."),
            (("Python", "types"), "mypy", "'/opt/my env/bin/python' -I -B -m mypy"),
            (("Python", "types"), "mypy", 'time "$RUNNER_TEMP/mypy/bin/python" -m mypy'),
            (("Python", "types"), "mypy", '"$VENV"/bin/python -m mypy'),
            (("Python", "types"), "mypy", 'time "$RUNNER_TEMP"/mypy/bin/python -m mypy'),
            (("Python", "types"), "mypy", '"${{ runner.temp }}"/venv/bin/python -m mypy'),
            (("Python", "types"), "mypy", "MODE=ci python -m mypy"),
            (("Python", "types"), "mypy", 'FOO="${{ secrets.X }}" python -m mypy .'),
            (("Python", "types"), "mypy", 'PYTHONPATH=${PYTHONPATH:-.} python -m mypy .'),
            (("Python", "types"), "mypy", 'N=$((1+1)) python -m mypy .'),
            (("Python", "types"), "mypy", 'V="${{ github.sha }}" && python -m mypy .'),
            (("Python", "types"), "mypy", 'V=$(cat v) && python -m mypy .'),
            (("Python", "faults"), "ruff", "python -m ruff check ."),
            (("JavaScript", "unused code"), "knip", "NODE_ENV=ci npx knip"),
            (("JavaScript", "unused code"), "knip", 'NODE_OPTIONS="--require ./setup.js" npx knip'),
            (("JavaScript", "unused code"), "knip", "MODE=ci LABEL='check run' npx --yes knip@6.59.0"),
            (("JavaScript", "unused code"), "knip", 'LABEL="left; right" npx knip'),
        )
        for row, tool, line in cases:
            with self.subTest(line=line):
                self.assertNotEqual(baseline[row][0].state, "ci")
                self.write(workflow, steps + f"          {line}\n")
                self.assertEqual(ci_checks(self.show_rows()).get(row), (tool, workflow, ()))

        mentions = (
            "python -m pip install mypy",
            "MODE=ci python3 -m pip install mypy knip",
            "echo python -m mypy",
            "echo 'run this; python -m mypy'",
            "# python -m mypy; python -m ruff check .",
            'CHECK="python -m mypy"',
            'CHECK="example; python -m mypy" echo "$CHECK"',
            "CHECK='example && npx knip'",
            "VERSION=$(grep mypy requirements.txt | cut -d= -f3)",
            "PIN=$(grep knip package.json)",
            "TOOLS=(ruff mypy pyright)",
            "FOUND=$(echo mypy ruff)",
            r"MSG=run\ mypy true",
            "V=`grep mypy requirements.txt`",
        )
        for line in mentions:
            with self.subTest(line=line):
                self.write(workflow, steps + f"          {line}\n")
                self.assertEqual(self.show_rows(), baseline)

    def test_show_reads_checks_in_executable_quoted_text(self):
        self.write("entry.py", "value = 1\n")
        self.write("mypy.ini", "[mypy]\n")
        self.commit()
        row, workflow = ("Python", "types"), ".github/workflows/check.yml"
        steps = "jobs:\n  check:\n    steps:\n      - run: "
        baseline = self.show_rows()
        self.assertNotIn(row, ci_checks(baseline))
        contexts = (
            '"pip install mypy && {}"',
            "'pip install mypy && {}'",
            '"pip install mypy && {}" # check types',
            'sh -c "cd app && {}"',
            "bash -c 'cd app; {}'",
            'docker run image sh -c "cd app && {}"',
            'OUT="$(cd app && {})"',
            'OUT="$(cd "$DIR" && {})"',
            'OUT="`cd app && {}`"',
        )
        for context in contexts:
            for check in ("mypy .", "python -m mypy .", "MODE=ci mypy .", "MODE=ci python -m mypy ."):
                line = context.format(check)
                with self.subTest(line=line):
                    self.write(workflow, steps + line + "\n")
                    self.assertEqual(ci_checks(self.show_rows()).get(row), ("mypy", workflow, ()))

        for line in (
            r'"cd app && \"/opt/my env/bin/python\" -m mypy ."',
            r'sh -c "cd app && \"/opt/my env/bin/python\" -m mypy ."',
        ):
            with self.subTest(line=line):
                self.write(workflow, steps + line + "\n")
                self.assertEqual(ci_checks(self.show_rows()).get(row), ("mypy", workflow, ()))

        for line in (
            '"echo see /opt/venv/bin/python -m mypy"',
            "'echo see /opt/venv/bin/python -m mypy'",
            'cd app && "echo see /opt/venv/bin/python -m mypy"',
            'OUT="cd app && MODE=ci python -m mypy ."',
            "ls # then && MODE=ci python -m mypy .",
            "echo '$(cd app && python -m mypy .)'",
            r'echo "\$(cd app && python -m mypy .)"',
            'echo "a && python -m mypy ."',
            'echo "a && MODE=ci mypy ."',
            'echo \'sh -c "cd app && python -m mypy ."\'',
            'sh -c "cd app && echo python -m mypy"',
            'sh -c "\'cd app && python -m mypy .\'"',
            "OUT=\"$('cd app && python -m mypy .')\"",
            '"echo \'a && python -m mypy\'"',
        ):
            with self.subTest(line=line):
                self.write(workflow, steps + line + "\n")
                self.assertEqual(self.show_rows(), baseline)

    def test_show_keeps_a_quoted_continuation_line_as_a_mention(self):
        self.write("entry.py", "value = 1\n")
        self.write("mypy.ini", "[mypy]\n")
        self.commit()
        workflow = ".github/workflows/check.yml"
        baseline = self.show_rows()
        cases = (
            '|\n          echo \\\n            "cd app && python -m mypy ."',
            '|\n          printf \'%s\\n\' \\\n            "cd app && python -m mypy ."',
            "|\n          echo \\\n            'cd app && python -m mypy .'",
            "|\n          echo \\\n            'cd app && MODE=ci mypy .'",
            '|\n          hints=(\n            "cd app && MODE=ci python -m mypy ."\n          )',
            '>\n          echo\n          "cd app && python -m mypy ."',
            '|\n          printf \'%s\\n\' \\\n            run: "cd app && python -m mypy ."',
        )
        for value in cases:
            with self.subTest(value=value):
                self.write(workflow, "jobs:\n  check:\n    steps:\n      - run: " + value + "\n")
                self.assertEqual(self.show_rows(), baseline)

    def test_show_reads_quoted_hook_entries_and_tox_commands(self):
        self.write("entry.py", "value = 1\n")
        self.write("mypy.ini", "[mypy]\n")
        self.commit()
        row, workflow = ("Python", "types"), ".github/workflows/check.yml"
        self.assertNotIn(row, ci_checks(self.show_rows()))
        self.write(".pre-commit-config.yaml", "repos:\n  - repo: local\n    hooks:\n"
                   "      - id: types\n        entry: 'cd app && MODE=ci python -m mypy .'\n")
        self.write("tox.ini", '[testenv]\ncommands = "cd app && python -m mypy ."\n')
        for run in ("pre-commit run --all-files", "tox run"):
            with self.subTest(run=run):
                self.write(workflow, f"jobs:\n  check:\n    steps:\n      - run: {run}\n")
                self.assertEqual(ci_checks(self.show_rows()).get(row), ("mypy", workflow, ()))

    def test_show_keeps_checks_in_quoted_command_substitutions(self):
        self.write("entry.py", "value = 1\n")
        self.write("mypy.ini", "[mypy]\n")
        self.commit()
        row, workflow = ("Python", "types"), ".github/workflows/check.yml"
        steps = "jobs:\n  check:\n    steps:\n      - run: |\n"
        baseline = self.show_rows()
        self.assertNotIn(row, ci_checks(baseline))
        for line in (
            'OUT="$(cd backend && mypy .)"',
            'LOG="$(cd src; mypy .)" || exit 1',
            'OUT="`cd src && mypy .`"',
            'ERRORS="$(mypy . 2>&1 || mypy src)"',
            'MODE=ci OUT="$(cd app && mypy .)"',
        ):
            with self.subTest(line=line):
                self.write(workflow, steps + f"          {line}\n")
                self.assertEqual(ci_checks(self.show_rows()).get(row), ("mypy", workflow, ()))

        for line in (
            'OUT="cd backend && mypy ."',
            "OUT='$(cd src; mypy .)'",
            r'OUT="\$(cd src; mypy .)"',
            'OUT="cd src; mypy ." BUILD="$(echo ok)"',
        ):
            with self.subTest(line=line):
                self.write(workflow, steps + f"          {line}\n")
                self.assertEqual(self.show_rows(), baseline)

    def test_show_keeps_checks_in_quoted_commands(self):
        self.write("entry.py", "value = 1\n")
        self.write("mypy.ini", "[mypy]\n")
        self.write("entry.js", "export const value = 1;\n")
        self.write("knip.json", "{}\n")
        self.commit()
        workflow = ".github/workflows/check.yml"
        steps = "jobs:\n  check:\n    steps:\n      - run: "
        baseline = ci_checks(self.show_rows())
        self.write(".pre-commit-config.yaml", "repos:\n  - repo: local\n    hooks:\n"
                   "      - id: typecheck\n      - entry: bash -c 'ruff check . && mypy .'\n")
        self.write("tox.ini", '[testenv]\ncommands = sh -c "ruff check . && mypy ."\n')
        cases = (
            ('"ruff check . && mypy ."', "Python", "types", "mypy"),
            ("'npm ci && npx knip'", "JavaScript", "unused code", "knip"),
            ('sh -c "ruff check . && mypy ."', "Python", "types", "mypy"),
            ("bash -c 'npm ci; npx knip'", "JavaScript", "unused code", "knip"),
            ('docker run img sh -c "npm ci && npx knip"', "JavaScript", "unused code", "knip"),
            ("pre-commit run --all-files", "Python", "types", "mypy"),
            ("tox run", "Python", "types", "mypy"),
            ("ssh host 'cd repo && mypy .'", "Python", "types", "mypy"),
        )
        for line, language, category, tool in cases:
            with self.subTest(line=line):
                row = (language, category)
                self.assertNotIn(row, baseline)
                self.write(workflow, steps + line + "\n")
                self.assertEqual(ci_checks(self.show_rows()).get(row), (tool, workflow, ()))

    def test_show_does_not_count_similarly_named_pinned_packages(self):
        self.write("entry.js", "export const value = 1;\n")
        self.write(".github/workflows/check.yml", "jobs:\n  check:\n    steps:\n"
                   "      - run: npx --yes knip-other@6.59.0\n"
                   "      - run: npx --yes other-knip@6.59.0\n"
                   "      - run: npx --yes @other/knip@6.59.0\n"
                   "      - run: knip@6.59.0\n")
        self.assertEqual(self.show_rows()["JavaScript", "unused code"][0], code.Coverage("missing", "knip"))

    def test_show_lists_eslint_as_javascript_fault_check(self):
        self.write("entry.js", "export const small = 1;\n")
        self.write(".eslintrc.yml", "rules: {complexity: off}\n")
        self.write("package.json", '{"scripts":{"lint":"eslint ."}}')
        self.write(".github/workflows/check.yml", "jobs:\n  check:\n    steps:\n      - run: npm run lint\n")
        self.commit()
        self.assertEqual(set(ci_checks(self.show_rows())), {("JavaScript", "faults")})

    def test_show_skips_unusable_package_manifests(self):
        self.write("src/entry.js", "export const count = 1;\n")
        self.write("package.json", '{"scripts":{"lint":"eslint ."}}')
        self.write(".github/workflows/check.yml", "jobs:\n  check:\n    steps:\n      - run: npm run lint\n")
        self.commit()
        manifests = ('{ broken', '["list"]', '{"scripts":null,"dependencies":null}',
                     '{"scripts":["lint"],"devDependencies":5}', '{"scripts":{"lint":null}}')
        for manifest in manifests:
            with self.subTest(manifest=manifest):
                self.write("test/fixtures/broken/package.json", manifest)
                checks = ci_checks(self.show_rows())
                self.assertEqual(checks.get(("JavaScript", "faults")), ("eslint", ".github/workflows/check.yml", ()))

    def test_show_prefers_pull_request_workflow_over_other_ci(self):
        self.write("src/entry.js", "export const count = 1;\n")
        self.write(".github/workflows/early.yml", "on: push\njobs:\n  check:\n    steps:\n      - run: biome lint\n")
        self.write(".github/workflows/later.yml", "on: pull_request\njobs:\n  check:\n    steps:\n      - run: eslint .\n")
        self.commit()
        checks = ci_checks(self.show_rows())
        self.assertEqual(checks.get(("JavaScript", "faults")), ("eslint", ".github/workflows/later.yml", ()))

    def test_show_follows_default_test_and_xo_only_for_lint(self):
        self.write("entry.ts", "export const small = 1;\n")
        self.write("package.json", '{"scripts":{"test":"xo && npm run build","build":"tsc"}}')
        self.write(".github/workflows/check.yml", "jobs:\n  check:\n    steps:\n      - run: npm test\n")
        self.commit()
        checks = ci_checks(self.show_rows())
        self.assertEqual(set(checks), {("TypeScript", "faults"), ("TypeScript", "types")})

    def test_show_follows_precommit_hooks_and_tox_commands(self):
        self.write("entry.py", "print(1)\n")
        self.write(".pre-commit-config.yaml", "repos:\n  - repo: local\n    hooks:\n"
                   "      - id: ruff-check\n      - id: ruff-format\n")
        self.write("tox.ini", "[testenv:check]\ncommands = pre-commit run --all-files\n")
        self.write("pyproject.toml", "[tool.ruff.lint]\nselect = [\"F\"]\n"
                   "[tool.tox.env.typing]\ncommands = [[\"pyright\"]]\n")
        self.write(".github/workflows/check.yml",
                   "jobs:\n  check:\n    steps:\n      - run: uv run --locked tox run\n")
        self.commit()
        checks = ci_checks(self.show_rows())
        self.assertEqual(set(checks), {("Python", "faults"), ("Python", "format"), ("Python", "types")})

    def test_install_counts_every_locked_biome_version(self):
        self.write("entry.ts", "export const value = 1;\n")
        package = "@biomejs/biome"
        direct = {"version": "2.3.11"}
        npm_path = f"node_modules/{package}"
        for label, lock, content, expected in (
            ("npm", "package-lock.json", json.dumps({"packages": {npm_path: direct}}), "2.3.11"),
            ("pnpm", "pnpm-lock.yaml", f"packages:\n  '{package}@2.3.11':\n    resolution: {{}}\n", "2.3.11"),
            ("yarn", "yarn.lock", f'"{package}@^2.3.0":\n  version "2.3.11"\n', "2.3.11"),
            ("bun", "bun.lock", f'{{"packages": {{"{package}": ["{package}@2.3.11", "", {{}}, "hash"],}},}}', "2.3.11"),
            ("npm alias", "package-lock.json", json.dumps({"packages": {npm_path: direct,
                "node_modules/biome-old": {"name": package, "version": "2.2.0"}}}), "2.6.12"),
            ("npm v1 alias", "package-lock.json", json.dumps({"dependencies": {
                package: direct, "biome-old": {"version": f"npm:{package}@2.2.0"}}}), "2.6.12"),
            ("yarn 1 alias", "yarn.lock", f'"{package}@2.3.11":\n  version "2.3.11"\n\n'
             f'"biome-old@npm:{package}@2.2.0":\n  version "2.2.0"\n', "2.6.12"),
            ("pre-release beside a release", "package-lock.json", json.dumps({"packages": {npm_path: direct,
                f"node_modules/child/{npm_path}": {"version": "2.0.0-beta.1"}}}), "2.6.12"),
            ("npm v1", "package-lock.json", json.dumps({"dependencies": {package: direct}}), "2.3.11"),
            ("yarn 4", "yarn.lock", f'"{package}@npm:2.3.11":\n  version: 2.3.11\n  resolution: "{package}@npm:2.3.11"\n', "2.3.11"),
            ("lone pre-release", "package-lock.json", json.dumps({"packages": {npm_path: {"version": "2.0.0-beta.1"}}}), "2.6.12"),
        ):
            with self.subTest(label):
                self.write(lock, content)
                result = self.de("code", "install")
                self.assertEqual(result.returncode, 0, result.stderr)
                settings_file = self.repo / ".code-checks.json"
                pin = json.loads(settings_file.read_text())["tools"]["biome"]
                settings_file.unlink()
                (self.repo / lock).unlink()
                self.assertEqual(pin, expected)

    def test_javascript_typescript_and_shell_test_paths(self):
        for language, paths, program in (
            ("JavaScript", ("test/a.mjs", "src/__tests__/a.js", "src/a.test.jsx"), "src/a.js"),
            ("TypeScript", ("tests/a.ts", "src/a.spec.tsx"), "src/a.ts"),
            ("Shell", ("test/a.sh", "tests/a.bash", "src/a.bats", "src/test_a.sh"), "src/a.sh"),
        ):
            with self.subTest(language):
                self.assertEqual([code.is_test_file(path, language) for path in (*paths, program)],
                                 [True] * len(paths) + [False])

    def test_install_uses_lockfile_manager_for_missing_type_check(self):
        self.write("entry.ts", "export const small = 1;\n")
        self.write("package.json", '{"scripts":{"typecheck":"tsc --noEmit"}}')
        self.write("pnpm-lock.yaml", "lockfileVersion: '9.0'\n")
        self.commit()
        result = self.de("code", "install")
        self.assertEqual(result.returncode, 0, result.stderr)
        generated = (self.repo / ".github/workflows/code-checks.yml").read_text()
        steps = [line.split("run:", 1)[1].split() for line in generated.splitlines()
                 if line.lstrip().startswith("- run:")]
        self.assertIn(["pnpm", "run", "typecheck"], steps)

    def test_install_is_idempotent_and_preserves_typescript_config(self):
        self.write("index.ts", "export const value = 1;\n")
        self.write("biome.json", "{}\n")
        self.write("package.json", '{"scripts":{"typecheck":"tsc --noEmit"}}')
        head = self.commit()
        self.assertEqual(self.de("code", "show", "--since", head).returncode, 0)
        self.assertEqual(self.git("status", "--porcelain"), "")
        first = self.de("code", "install")
        self.assertEqual(first.returncode, 0, first.stderr)
        self.assertEqual((self.repo / "biome.json").read_text(), "{}\n")
        written = self.commit()
        self.assertEqual(self.de("code", "install").returncode, 0)
        self.assertEqual(self.git("status", "--porcelain"), "")
        self.assertNotEqual(written, head)
        config = json.loads((self.repo / ".code-checks.json").read_text())
        self.assertEqual(set(config["tools"]), {"biome", "jscpd"})


if __name__ == "__main__":
    unittest.main()
