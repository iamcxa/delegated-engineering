"""The scope check and its gate hook, run against a throwaway repository."""
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "scope_check.py"
HEAD = "---\ntitle: T\nstatus: scope\n---\n\n"
PATH = "Shortest path: one change\nDoes not touch: the guard\nWhy not shorter: nothing is left to drop\n"
FULL = "## Scope\n\nAn outcome.\n\nInputs: a card path\nOutputs: ok or a refusal\nCrosses: {crosses}\n{extra}\nProofs: x\n" + PATH
NONE = HEAD + FULL.format(crosses="none", extra="")
TWO = HEAD + FULL.format(crosses="plugin, Review Web", extra="")
NO_INPUTS = HEAD + FULL.format(crosses="none", extra="").replace("Inputs: a card path\n", "")
NO_SCOPE = HEAD + "## Notes\n\nnothing\n"
CHAIN = HEAD + FULL.format(crosses="a, b, c", extra="Contract: a -> b: json\n")


def run(*args, stdin=None, cwd=None):
    done = subprocess.run([sys.executable, "-B", str(SCRIPT), *args], input=stdin, cwd=cwd, capture_output=True, text=True)
    return done.returncode, done.stdout + done.stderr


class Check(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp()).resolve()
        self.addCleanup(shutil.rmtree, self.tmp, True)

    def card(self, text):
        path = self.tmp / "card.md"
        path.write_text(text)
        return str(path)

    def test_crosses_none_is_ok(self):
        self.assertEqual(run(self.card(NONE)), (0, "ok\n"))

    def test_two_places_without_a_contract_name_the_boundary(self):
        code, out = run(self.card(TWO))
        self.assertEqual(code, 1)
        self.assertIn("Contract: plugin -> Review Web", out)

    def test_a_contract_line_in_either_direction_clears_the_boundary(self):
        for line in ("Contract: plugin -> Review Web: a JSON file", "Contract: `Review Web` -> `plugin`: a JSON file"):
            self.assertEqual(run(self.card(HEAD + FULL.format(crosses="plugin, Review Web", extra=line + "\n"))), (0, "ok\n"), line)

    def test_each_neighbouring_pair_needs_its_contract(self):
        code, out = run("check", self.card(CHAIN))
        self.assertEqual((code, out.strip()), (1, "Contract: b -> c: is missing (a boundary named in Crosses:)"))

    def test_missing_inputs_is_named(self):
        code, out = run(self.card(NO_INPUTS))
        self.assertEqual((code, out.strip()), (1, "Inputs: is missing"))

    def test_an_empty_line_counts_as_missing(self):
        code, out = run(self.card(NONE.replace("Inputs: a card path", "Inputs:")))
        self.assertEqual((code, out.strip()), (1, "Inputs: is missing"))

    def test_no_scope_or_no_file_exits_2(self):
        self.assertEqual(run(self.card(NO_SCOPE))[0], 2)
        self.assertEqual(run(str(self.tmp / "absent.md"))[0], 2)

    def test_only_the_stated_form_of_crosses_is_read(self):
        for crosses in ("the plugin and Review Web", "plugin; Review Web", "none, plugin, Review Web", "none and Review Web",
                        "plugin", ",", "``", "plugin,", "none,"):
            code, out = run(self.card(HEAD + FULL.format(crosses=crosses, extra="")))
            self.assertEqual(code, 1, crosses)
            self.assertIn("Crosses:", out, crosses)

    def test_a_repeated_field_is_refused(self):
        code, out = run(self.card(NONE + "Crosses: plugin, Review Web\n"))
        self.assertEqual((code, out.strip()), (1, "Crosses: is stated more than once"))

    def test_fenced_blocks_are_not_scope(self):
        fence = "```\nInputs: a\nOutputs: b\nCrosses: none\n```\n"
        code, out = run(self.card(HEAD + "## Scope\n\n" + fence + PATH))
        self.assertEqual((code, out.strip()), (1, "Inputs: is missing\nOutputs: is missing\nCrosses: is missing"))
        code, out = run(self.card(TWO.replace("Crosses: plugin, Review Web\n", "Crosses: plugin, Review Web\n```\nContract: plugin -> Review Web: x\n```\n")))
        self.assertEqual((code, out.strip()), (1, "Contract: plugin -> Review Web: is missing (a boundary named in Crosses:)"))
        self.assertEqual(run(self.card(HEAD + "```\n## Scope\n\n" + FULL.format(crosses="none", extra="") + "```\n"))[0], 2)

    def test_a_fenced_heading_does_not_end_the_section(self):
        extra = "```\n## Example\n```\nContract: plugin -> Review Web: a JSON file"
        self.assertEqual(run(self.card(HEAD + FULL.format(crosses="plugin, Review Web", extra=extra)))[0], 0)

    def test_a_level_one_heading_ends_the_scope(self):
        code, out = run(self.card(HEAD + "## Scope\n\nnothing\n" + PATH + "\n# Notes\n\nInputs: a\nOutputs: b\nCrosses: none\n"))
        self.assertEqual((code, out.strip()), (1, "Inputs: is missing\nOutputs: is missing\nCrosses: is missing"))

    def test_a_blank_repeated_field_counts_as_repeated(self):
        code, out = run(self.card(NONE + "Inputs:\n"))
        self.assertEqual((code, out.strip()), (1, "Inputs: is stated more than once"))

    def test_the_two_places_must_differ(self):
        for crosses in ("plugin, plugin", "Plugin, `plugin`", "a,  A "):
            code, out = run(self.card(HEAD + FULL.format(crosses=crosses, extra="Contract: plugin -> plugin: x\nContract: a -> a: x")))
            self.assertEqual(code, 1, crosses)
            self.assertIn("at least two places", out)

    def test_each_missing_path_line_is_named(self):
        for name in ("Shortest path", "Does not touch", "Why not shorter"):
            code, out = run(self.card(re.sub(rf"^{name}:.*\n", "", NONE, flags=re.M)))
            self.assertEqual((code, out.strip()), (1, f"{name}: is missing"), name)

    def test_an_empty_path_line_is_named(self):
        code, out = run(self.card(NONE.replace("Why not shorter: nothing is left to drop", "Why not shorter:")))
        self.assertEqual((code, out.strip()), (1, "Why not shorter: is missing"))

    def test_a_path_line_stated_twice_is_named(self):
        code, out = run(self.card(NONE + "- **Does not touch:** the plan page\n"))
        self.assertEqual((code, out.strip()), (1, "Does not touch: is stated more than once"))

    def test_path_lines_in_a_fence_do_not_count(self):
        fenced = NONE.replace(PATH, "```\n" + PATH + "```\n")
        code, out = run(self.card(fenced))
        self.assertEqual((code, out.strip()), (1, "Shortest path: is missing\nDoes not touch: is missing\nWhy not shorter: is missing"))

    def test_the_list_and_bold_forms_of_the_path_lines_count(self):
        bold = NONE.replace("Shortest path: one change", "- **Shortest path:** one change").replace("Why not shorter:", "* Why not shorter:")
        self.assertEqual(run(self.card(bold)), (0, "ok\n"))

    def test_lines_in_another_section_do_not_count(self):
        code, out = run(self.card(HEAD + "## Scope\n\nnothing\n" + PATH + "\n## Notes\n\nInputs: a\nOutputs: b\nCrosses: none\n"))
        self.assertEqual((code, out.strip()), (1, "Inputs: is missing\nOutputs: is missing\nCrosses: is missing"))


@unittest.skipUnless(shutil.which("spacedock"), "needs the spacedock command on PATH")
class Repo(unittest.TestCase):
    """A repository with a development workflow (docs/dev), a review workflow and a plan workflow."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp()).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        for name in ("dev", "review", "plan"):
            page = (ROOT / "workflows" / name / "workflow" / "README.md").read_text()
            (self.root / "docs" / name).mkdir(parents=True)
            (self.root / "docs" / name / "README.md").write_text(page.replace("state: .spacedock-state", "state: $inline"))
        self.git("init", "-q", "-b", "main", ".")

    def git(self, *args, when=None):
        env = {**os.environ, **({"GIT_AUTHOR_DATE": when, "GIT_COMMITTER_DATE": when} if when else {})}
        base = ["git", "-C", str(self.root), "-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false"]
        return subprocess.run([*base, *args], capture_output=True, text=True, env=env, check=True).stdout

    def write(self, rel, text):
        (self.root / rel).write_text(text)

    def commit(self, subject, when="2026-12-07T10:00:00+08:00"):
        self.git("add", "-A")
        self.git("commit", "-q", "--allow-empty", "-m", subject, when=when)

    def prepare(self, slug="t", workflow="docs/dev", **extra):
        command = f"spacedock gate prepare {slug} --question Q --artifact r.md --summary S --workflow-dir {workflow}"
        return self.call(command, **extra)

    def call(self, command, cwd=None):
        return run("guard", stdin=json.dumps({"tool_name": "Bash", "tool_input": {"command": command}, "cwd": str(cwd or self.root)}))


class Guard(Repo):
    def test_a_failing_dev_card_is_refused_with_what_is_missing(self):
        self.write("docs/dev/t.md", TWO)
        code, out = self.prepare()
        self.assertEqual(code, 2)
        self.assertIn("t: Contract: plugin -> Review Web", out)

    def test_a_passing_card_and_the_other_workflows_pass(self):
        self.write("docs/dev/t.md", NONE)
        self.write("docs/plan/t.md", NO_SCOPE)
        self.write("docs/review/t.md", NO_SCOPE)
        self.assertEqual(self.prepare()[0], 0)
        self.assertEqual(self.prepare(workflow="docs/plan")[0], 0)
        self.assertEqual(self.prepare(workflow="docs/review")[0], 0)

    def test_a_card_past_scope_is_not_judged(self):
        for status in ("build", "review", "done"):
            self.write("docs/dev/t.md", TWO.replace("status: scope", f"status: {status}"))
            self.assertEqual(self.prepare(), (0, ""), status)

    def test_a_card_at_scope_is_judged_and_a_passing_one_is_let_through(self):
        self.write("docs/dev/t.md", TWO)
        code, out = self.prepare()
        self.assertEqual(code, 2)
        self.assertIn("Contract: plugin -> Review Web", out)
        self.write("docs/dev/t.md", NONE)
        self.assertEqual(self.prepare(), (0, ""))

    def test_only_a_plain_later_stage_skips_the_check(self):
        for line in ("status: scope # still at scope", 'status: "scope" # note', "status: 'scope' # note",
                     'status: "scope"', "status:", "status: nonsense"):
            with self.subTest(line=line):
                self.write("docs/dev/t.md", TWO.replace("status: scope", line))
                self.assertEqual(self.prepare()[0], 2)
        with self.subTest(line="no status line"):
            self.write("docs/dev/t.md", TWO.replace("status: scope\n", ""))
            self.assertEqual(self.prepare()[0], 2)
        page = (self.root / "docs/dev/README.md").read_text()
        later = re.findall(r"^\s+- name: ([a-z0-9-]+)", page.split("---")[1], re.M)[1:]
        self.assertTrue(later)
        for stage in later:
            with self.subTest(stage=stage):
                self.write("docs/dev/t.md", TWO.replace("status: scope", f"status: {stage}"))
                self.assertEqual(self.prepare(), (0, ""))

    def test_the_guard_is_installed_for_bash(self):
        hooks = json.loads((ROOT / "hooks/hooks.json").read_text())["hooks"]["PreToolUse"]
        entry = next(e for e in hooks if "scope_check.py" in e["hooks"][0]["command"])
        self.assertIn("Bash", entry["matcher"].split("|"))
        self.assertEqual(entry["hooks"][0]["command"], 'python3 -B "${CLAUDE_PLUGIN_ROOT}/scripts/scope_check.py" guard')

    def test_other_commands_and_tools_pass(self):
        self.write("docs/dev/t.md", NO_SCOPE)
        for call in ({"tool_name": "Bash", "tool_input": {"command": "spacedock gate record t --decision approve"}},
                     {"tool_name": "Bash", "tool_input": {"command": "git status"}},
                     {"tool_name": "Edit", "tool_input": {"file_path": "x", "new_string": "gate prepare t"}}):
            self.assertEqual(run("guard", stdin=json.dumps({**call, "cwd": str(self.root)}))[0], 0, call)

    def test_forms_of_the_command_are_read(self):
        self.write("docs/dev/t.md", NO_SCOPE)
        for command in ("spacedock gate prepare t --workflow-dir=docs/dev",
                        "cd x; ${SPACEDOCK_BIN:-spacedock} gate prepare t --question Q --workflow-dir docs/dev",
                        "git commit -m x && spacedock gate prepare t --workflow-dir docs/dev"):
            code, _ = run("guard", stdin=json.dumps({"tool_name": "Bash", "tool_input": {"command": command}, "cwd": str(self.root)}))
            self.assertEqual(code, 2, command)

    def test_a_directory_change_before_the_prepare_is_followed(self):
        self.write("docs/dev/t.md", TWO)
        for command in ("cd docs/dev && spacedock gate prepare t --question Q --workflow-dir .",
                        "cd docs && cd dev; spacedock gate prepare t --workflow-dir ."):
            self.assertEqual(self.call(command)[0], 2, command)
        self.assertEqual(self.call("cd docs/plan && spacedock gate prepare t --workflow-dir .")[0], 0)

    def test_the_workflow_is_the_one_a_prepare_resolves_to(self):
        self.write("docs/dev/t.md", TWO)
        self.write("docs/plan/t.md", NO_SCOPE)
        self.assertEqual(self.call("spacedock gate prepare t --question Q", cwd=self.root / "docs/plan")[0], 0)
        self.assertEqual(self.call("spacedock gate prepare t --question Q", cwd=self.root / "docs/dev")[0], 2)
        self.assertEqual(self.call("spacedock gate prepare t --question Q")[0], 0)

    def test_only_a_spacedock_command_is_a_prepare(self):
        self.write("docs/dev/t.md", TWO)
        self.assertEqual(self.call("echo gate prepare t --workflow-dir docs/dev")[0], 0)
        self.assertEqual(self.call("env FIXTURE=1 echo gate prepare t --workflow-dir docs/dev")[0], 0)
        self.assertEqual(self.call("grep -r gate prepare t --workflow-dir docs/dev")[0], 0)
        for command in ("env FIXTURE=1 spacedock gate prepare t --question Q --workflow-dir docs/dev",
                        "env -i A=1 B=2 spacedock gate prepare t --workflow-dir docs/dev",
                        "env -u HOME spacedock gate prepare t --workflow-dir docs/dev",
                        "SPACEDOCK_HOME=x spacedock gate prepare t --workflow-dir docs/dev",
                        "/Users/x/.local/bin/spacedock gate prepare t --workflow-dir docs/dev",
                        "$SPACEDOCK_BIN gate prepare t --workflow-dir docs/dev"):
            self.assertEqual(self.call(command)[0], 2, command)

    def test_an_unreadable_call_passes_and_says_so(self):
        code, out = run("guard", stdin="not json")
        self.assertEqual(code, 0)
        self.assertIn("let through", out)


class Audit(Repo):
    def attempt(self, slug, body, n=1):
        return body.replace("status: scope\n", f"status: scope\ngates:\n  records:\n    - attempts:\n        - id: gate-attempt:{slug}-scope-{n}\n")

    def room(self, slug, path, sha=None, rev=None, n=1, base="docs/dev"):
        """The gate room's record of the artifact a gate was prepared on: its commit, path and digest."""
        sha = sha or self.git("rev-parse", "HEAD").strip()
        blob = subprocess.run(["git", "-C", str(self.root), "show", f"{sha}:{path}"], capture_output=True, check=True).stdout
        room = self.root / base / slug / "review" / "scope" / f"briefing-{n}"
        room.mkdir(parents=True)
        (room / "index.json").write_text(json.dumps({"artifacts": [{"uri": f"git-root://main/{sha}/{path}",
                                                                    "rev": rev or "sha256:" + hashlib.sha256(blob).hexdigest()}]}))

    def test_one_line_per_scope_gate_read_from_the_card_the_gate_room_records(self):
        self.write("docs/dev/old.md", self.attempt("old", HEAD + "## Scope\n\nNo lines.\n"))
        self.commit("scope: old", "2026-12-07T10:00:00+08:00")
        self.room("old", "docs/dev/old.md")
        self.commit("state: update old", "2026-12-07T10:05:00+08:00")
        self.write("docs/dev/new.md", self.attempt("new", NONE))
        self.commit("scope: new", "2026-12-07T11:00:00+08:00")
        self.room("new", "docs/dev/new.md")
        self.write("docs/dev/old.md", self.attempt("old", NONE))  # fixed after the gate: the audit still reports what the gate saw
        self.write("docs/dev/never.md", NONE)
        self.commit("later")
        code, out = run("audit", str(self.root))
        lines = out.strip().splitlines()
        self.assertEqual(code, 0)
        self.assertEqual(len(lines), 2, out)
        self.assertRegex(lines[0], r"^docs/dev/old  attempt 1  [0-9a-f]{7}  Inputs: is missing; Outputs: is missing; Crosses: is missing; "
                                  r"Shortest path: is missing; Does not touch: is missing; Why not shorter: is missing$")
        self.assertRegex(lines[1], r"^docs/dev/new  attempt 1  [0-9a-f]{7}  ok$")

    def test_every_attempt_of_a_gate_gets_its_own_line_from_its_own_room(self):
        self.write("docs/dev/r.md", self.attempt("r", TWO).replace("        - id: gate-attempt:r-scope-1\n", "        - id: gate-attempt:r-scope-1\n        - id: gate-attempt:r-scope-2\n"))
        self.commit("scope: r, refused card", "2026-12-07T10:00:00+08:00")
        self.room("r", "docs/dev/r.md", n=1)
        first = self.git("rev-parse", "HEAD").strip()
        self.write("docs/dev/r.md", self.attempt("r", NONE).replace("        - id: gate-attempt:r-scope-1\n", "        - id: gate-attempt:r-scope-1\n        - id: gate-attempt:r-scope-2\n"))
        self.commit("scope: r, fixed", "2026-12-07T11:00:00+08:00")
        self.room("r", "docs/dev/r.md", n=2)
        self.commit("rooms", "2026-12-07T11:05:00+08:00")
        lines = run("audit", str(self.root))[1].strip().splitlines()
        self.assertEqual(len(lines), 2, lines)
        self.assertRegex(lines[0], r"^docs/dev/r  attempt 1  " + first[:7] + r"  Contract: plugin -> Review Web")
        self.assertRegex(lines[1], r"^docs/dev/r  attempt 2  [0-9a-f]{7}  ok$")

    def test_a_card_fixed_before_the_gate_was_recorded_still_reads_as_it_was_reviewed(self):
        self.write("docs/dev/f.md", self.attempt("f", TWO))
        self.commit("scope: f")
        reviewed = self.git("rev-parse", "HEAD").strip()
        self.write("docs/dev/f.md", self.attempt("f", NONE))
        self.commit("prepare recorded after a fix")
        self.room("f", "docs/dev/f.md", sha=reviewed)
        self.commit("state: update f")
        self.assertIn("Contract: plugin -> Review Web", run("audit", str(self.root))[1])

    def test_a_gate_whose_reviewed_card_cannot_be_proved_reads_unknown_never_ok(self):
        self.write("docs/dev/n.md", self.attempt("n", NONE))
        self.commit("gate with no room")
        self.write("docs/dev/m.md", self.attempt("m", NONE))
        self.commit("gate with a wrong digest")
        self.room("m", "docs/dev/m.md", rev="sha256:" + "0" * 64)
        self.commit("room")
        out = run("audit", str(self.root))[1]
        self.assertNotIn("  ok", out)
        self.assertEqual(out.count("unknown"), 2, out)

    def test_a_gate_prepared_on_another_document_reads_unknown(self):
        self.write("docs/dev/proof.md", self.attempt("proof", NONE))
        self.write("docs/dev/other.md", NONE)
        self.write("docs/dev/a.md", self.attempt("a", TWO))
        self.commit("scope: a, with an artifact that is not the card")
        self.room("a", "docs/dev/other.md")
        self.room("proof", "docs/dev/other.md")
        self.commit("rooms")
        out = run("audit", str(self.root))[1]
        self.assertNotIn("  ok", out)
        self.assertEqual(out.count("unknown (the gate's artifact is not this card)"), 2, out)

    def test_an_archived_card_is_audited_from_the_card_its_room_records(self):
        (self.root / "docs/dev/_archive").mkdir()
        self.write("docs/dev/gone.md", self.attempt("gone", TWO))
        self.commit("state: update gone")
        self.room("gone", "docs/dev/gone.md")
        self.commit("room")
        self.git("mv", "docs/dev/gone.md", "docs/dev/_archive/gone.md")
        self.git("mv", "docs/dev/gone", "docs/dev/_archive/gone")
        self.commit("archive gone")
        lines = run("audit", str(self.root))[1].strip().splitlines()
        self.assertEqual(len(lines), 1)
        self.assertIn("Contract: plugin -> Review Web", lines[0])


class SplitRoot(Repo):
    """The same cards kept inline and in docs/dev/.spacedock-state give the same audit rows."""

    state = None
    attempt = Audit.attempt

    def split(self):
        page = self.root / "docs/dev/README.md"
        page.write_text(page.read_text().replace("state: $inline", "state: .spacedock-state"))
        (self.root / ".gitignore").write_text("docs/dev/.spacedock-state/\n")
        self.commit("page", "2026-12-07T09:00:00+08:00")
        empty = self.git("hash-object", "-t", "tree", "/dev/null").strip()
        seed = self.git("commit-tree", empty, "-m", "seed").strip()
        self.git("worktree", "add", "-q", "-b", "spacedock-state/dev", "docs/dev/.spacedock-state", seed)
        self.state = self.root / "docs/dev/.spacedock-state"

    def commit_state(self, subject, when):
        self.git("-C", str(self.state), "add", "-A")
        self.git("-C", str(self.state), "commit", "-q", "--allow-empty", "-m", subject, when=when)

    @staticmethod
    def rows(out):
        return [re.sub(r"  [0-9a-f]{7}  ", "  SHA  ", line) for line in out.strip().splitlines()]

    def history(self, root_of_cards, rel):
        """The same two gates, a refused card and an accepted one, committed in `root_of_cards`."""
        for slug, body, when in (("old", HEAD + "## Scope\n\nNo lines.\n", "2026-12-07T10:00:00+08:00"), ("new", NONE, "2026-12-07T11:00:00+08:00")):
            (root_of_cards / f"{slug}.md").write_text(self.attempt(slug, body))
            self.commit_state(f"scope: {slug}", when) if root_of_cards == self.state else self.commit(f"scope: {slug}", when)
            sha = self.git("-C", str(root_of_cards), "rev-parse", "HEAD").strip()
            blob = subprocess.run(["git", "-C", str(root_of_cards), "show", f"{sha}:{rel(slug)}"], capture_output=True, check=True).stdout
            room = root_of_cards / slug / "review" / "scope" / "briefing-1"
            room.mkdir(parents=True)
            (room / "index.json").write_text(json.dumps({"artifacts": [{"uri": f"git-root://main/{sha}/{rel(slug)}",
                                                                        "rev": "sha256:" + hashlib.sha256(blob).hexdigest()}]}))
            self.commit_state(f"state: update {slug}", when) if root_of_cards == self.state else self.commit(f"state: update {slug}", when)

    def test_split_root_rows_equal_the_inline_rows(self):
        self.history(self.root / "docs/dev", lambda slug: f"docs/dev/{slug}.md")
        inline = self.rows(run("audit", str(self.root))[1])
        self.assertEqual(len(inline), 2, inline)
        other = SplitRoot("test_split_root_rows_equal_the_inline_rows")
        other.setUp()
        self.addCleanup(shutil.rmtree, other.root, True)
        other.split()
        other.history(other.state, lambda slug: f"{slug}.md")
        code, out = run("audit", str(other.root))
        self.assertEqual(code, 0, out)
        self.assertEqual(self.rows(out), inline)

    def test_a_missing_state_checkout_fails_naming_state_init_never_empty(self):
        self.split()
        self.git("worktree", "remove", "--force", "docs/dev/.spacedock-state")
        code, out = run("audit", str(self.root))
        self.assertEqual(code, 2, out)
        self.assertIn("git clone -b spacedock-state/dev", out)

    def test_under_split_root_a_stale_inline_card_of_the_same_name_hides_no_gate_row(self):
        self.split()
        self.history(self.state, lambda slug: f"{slug}.md")
        (self.root / "docs/dev/old.md").write_text(HEAD + "## Scope\n\nStale.\n")
        code, out = run("audit", str(self.root))
        self.assertEqual(code, 0, out)
        self.assertEqual(len(self.rows(out)), 2, out)

    def test_gates_recorded_on_the_trunk_before_the_move_still_read_as_they_did(self):
        self.history(self.root / "docs/dev", lambda slug: f"docs/dev/{slug}.md")
        inline = self.rows(run("audit", str(self.root))[1])
        self.split()
        for slug in ("old", "new"):
            shutil.move(str(self.root / "docs/dev" / f"{slug}.md"), self.state / f"{slug}.md")
            shutil.move(str(self.root / "docs/dev" / slug), self.state / slug)
        self.commit("move", "2026-12-07T12:00:00+08:00")
        self.commit_state("scope: moved", "2026-12-07T12:00:00+08:00")
        code, out = run("audit", str(self.root))
        self.assertEqual(code, 0, out)
        self.assertEqual(sorted(self.rows(out)), sorted(inline))

    def test_under_inline_state_a_stray_state_checkout_is_ignored(self):
        self.history(self.root / "docs/dev", lambda slug: f"docs/dev/{slug}.md")
        stray = self.root / "docs/dev/.spacedock-state"
        stray.mkdir()
        self.git("init", "-q", "-b", "stray", str(stray))
        (stray / "ghost.md").write_text(self.attempt("ghost", NONE))
        self.git("-C", str(stray), "add", "-A")
        self.git("-C", str(stray), "commit", "-q", "-m", "ghost")
        code, out = run("audit", str(self.root))
        self.assertEqual(code, 0, out)
        self.assertEqual(len(self.rows(out)), 2, out)
        self.assertNotIn("ghost", out)

    def test_a_quoted_declaration_with_no_checkout_fails_naming_state_init(self):
        self.split()
        page = self.root / "docs/dev/README.md"
        page.write_text(page.read_text().replace("state: .spacedock-state", "state: '.spacedock-state'"))
        self.git("worktree", "remove", "--force", "docs/dev/.spacedock-state")
        code, out = run("audit", str(self.root))
        self.assertEqual(code, 2, out)
        self.assertIn("git clone -b spacedock-state/dev", out)

    def test_a_stale_inline_room_cannot_authenticate_an_old_blob_for_the_state_gate(self):
        self.history(self.root / "docs/dev", lambda slug: f"docs/dev/{slug}.md")
        self.split()
        (self.state / "old.md").write_text(self.attempt("old", HEAD + "## Scope\n\nNo lines.\n"))
        self.commit_state("scope: old", "2026-12-07T10:00:00+08:00")
        code, out = run("audit", str(self.root))
        self.assertEqual(code, 0, out)
        rows = [row for row in self.rows(out) if "docs/dev/old " in row]
        self.assertEqual(len(rows), 1, out)
        self.assertIn("unknown", rows[0])

    def test_a_boot_answer_with_a_real_entity_dir_but_no_known_backend_fails_not_reads_the_old_folder(self):
        page = self.root / "docs/dev/README.md"
        page.write_text(page.read_text().replace("state: $inline", "state: .spacedock-state"))
        self.history(self.root / "docs/dev", lambda slug: f"docs/dev/{slug}.md")
        for answer in ('{"entity_dir":"%s"}' % (self.root / "docs/dev"), '{"entity_dir":"%s","state_backend":"mystery"}' % (self.root / "docs/dev"),
                       '{"entity_dir":"%s","state_backend":7}' % (self.root / "docs/dev")):
            with self.subTest(answer=answer):
                stub = self.root / "stub"
                stub.write_text(f"#!/bin/sh\nprintf '%s\\n' '{answer}'\n")
                stub.chmod(0o755)
                done = subprocess.run([sys.executable, "-B", str(SCRIPT), "audit", str(self.root)], capture_output=True, text=True,
                                      env={**os.environ, "SPACEDOCK_BIN": str(stub)})
                self.assertEqual(done.returncode, 2, done.stdout)
                self.assertEqual(done.stdout, "")
                self.assertIn("state_backend", done.stderr)

    def test_the_guard_reads_the_state_card_not_a_stale_inline_one(self):
        self.split()
        (self.state / "t.md").write_text(TWO)
        (self.root / "docs/dev/t.md").write_text(NONE)
        code, out = run("guard", stdin=json.dumps({"tool_name": "Bash", "cwd": str(self.root), "tool_input": {
            "command": "spacedock gate prepare t --question Q --workflow-dir docs/dev"}}))
        self.assertEqual(code, 2, out)
        self.assertIn("t: Contract: plugin -> Review Web", out)

    def test_the_guard_with_no_state_checkout_names_state_init(self):
        self.split()
        self.git("worktree", "remove", "--force", "docs/dev/.spacedock-state")
        code, out = run("guard", stdin=json.dumps({"tool_name": "Bash", "cwd": str(self.root), "tool_input": {
            "command": "spacedock gate prepare t --question Q --workflow-dir docs/dev"}}))
        self.assertEqual(code, 2, out)
        self.assertIn("git clone -b spacedock-state/dev", out)


if __name__ == "__main__":
    unittest.main()
