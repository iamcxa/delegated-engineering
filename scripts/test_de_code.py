import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


DE = Path(__file__).resolve().parents[1] / "bin/de"
SETTINGS = DE.parents[1] / ".code-checks.json"


def settings(*tools, leave=None):
    pins = json.loads(SETTINGS.read_text())["tools"]
    return json.dumps({"tools": {tool: pins[tool] for tool in tools}, "leave": leave or {}})


def branching(count):
    return ("def branching(value):\n" + "".join(f"    if value == {i}:\n        return {i}\n"
                                               for i in range(count)) + "    return -1\n")


def ci_checks(rows):
    checks = {}
    for language, category, status in (row for row in rows if len(row) == 3):
        match = re.fullmatch(r"in CI \(([^)]+)\)(?:; de check code leaves out: (.+))?", status)
        if match:
            excluded = tuple(match[2].split(", ")) if match[2] else ()
            checks[language, category] = (match[1], excluded)
    return checks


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

    def test_moved_function_passes_but_growth_fails(self):
        self.write(".code-checks.json", settings("ruff"))
        self.write("old.py", branching(12))
        base = self.commit()
        (self.repo / "old.py").rename(self.repo / "new.py")
        self.check(0, base, self.commit())
        self.write("new.py", branching(13))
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

    def show_rows(self):
        result = self.de("code", "show")
        self.assertEqual(result.returncode, 0, result.stderr)
        return [tuple(field.strip() for field in line.split("|")) for line in result.stdout.splitlines()]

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
                    self.assertEqual(checks.get((language, category)), (".github/workflows/code-checks.yml", ()))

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
        rows = self.show_rows()
        archive = next(row for row in rows if row[0] == "archive")
        reason = re.fullmatch(r"left out \((.*)\)", archive[-1])
        self.assertIsNotNone(reason)
        self.assertEqual(reason[1], leave["archive"])
        checks = ci_checks(rows)
        for category in ("faults", "complexity"):
            with self.subTest(category=category):
                self.assertEqual(checks.get(("TypeScript", category)), (".github/workflows/ci.yml", ("archive",)))
        for category in ("format", "types"):
            with self.subTest(category=category):
                self.assertEqual(checks.get(("TypeScript", category)), (".github/workflows/ci.yml", ()))

    def test_show_follows_prefixed_npm_script_for_format_coverage(self):
        self.write("pkg/entry.ts", "export const count = 1;\n")
        self.write("pkg/biome.json", "{}\n")
        self.write("pkg/package.json", '{"scripts":{"check":"biome check .","test":"biome check ."}}')
        self.commit()
        for command in ("npm run check --prefix pkg", "npm --prefix pkg test", "npm test --prefix pkg"):
            with self.subTest(command=command):
                self.write(".github/workflows/ci.yml", f"jobs:\n  check:\n    steps:\n      - run: {command}\n")
                checks = ci_checks(self.show_rows())
                self.assertEqual(checks.get(("TypeScript", "format")), (".github/workflows/ci.yml", ()))

    def test_show_identifies_checks_without_a_tool(self):
        self.write("entry.sh", "#!/bin/sh\necho ok\n")
        self.commit()
        rows = self.show_rows()
        self.assertIn(("Shell", "complexity", "no tool fits"), rows)
        self.assertIn(("Shell", "types", "no tool fits"), rows)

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

    def test_show_expands_matrix_and_nested_package_scripts(self):
        self.write("entry.ts", "export const small = 1;\n")
        self.write("package.json", '{"scripts":{"typecheck":"tsc --noEmit"}}')
        self.write("pkg/package.json", json.dumps({"scripts": {
            "lint": "yarn inner", "inner": "bun run lint && eslint .",
            "format": "dprint check", "types": "tsc --noEmit",
        }}).replace('"bun lint && eslint ."', '"bun run lint && eslint ."'))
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
        locations = {(lang, category): re.search(r"\(([^)]*)\)", status)[1]
                     for lang, category, status in (row for row in rows if len(row) == 3)}
        self.assertEqual(locations["TypeScript", "types"], "package.json")
        self.assertEqual(locations["TypeScript", "complexity"], "biome")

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
                self.assertEqual(checks.get(("JavaScript", "faults")), (".github/workflows/check.yml", ()))

    def test_show_prefers_pull_request_workflow_over_other_ci(self):
        self.write("src/entry.js", "export const count = 1;\n")
        self.write(".github/workflows/early.yml", "on: push\njobs:\n  check:\n    steps:\n      - run: biome lint\n")
        self.write(".github/workflows/later.yml", "on: pull_request\njobs:\n  check:\n    steps:\n      - run: eslint .\n")
        self.commit()
        checks = ci_checks(self.show_rows())
        self.assertEqual(checks.get(("JavaScript", "faults")), (".github/workflows/later.yml", ()))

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
