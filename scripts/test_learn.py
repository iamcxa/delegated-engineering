"""The learning measure, run against a throwaway repository: what closes a task, what the numbers read, what is reported."""
import importlib.util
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
LEARN = ROOT / "scripts" / "learn.py"
CARD = "---\ntitle: Add item\nstatus: review\nestimate: 40\npr:\ngates:\n    records:\n        - id: gate:add-item:scope\n          attempts:\n            - id: gate-attempt:add-item-scope-1\n---\n\n## Scope\n"
REVIEW = "---\ntitle: r\nstatus: closed\ntask: add-item\n---\n\n## Findings\n\nF1 | reviewer | bug | a.py:3 | x = 1 | fix\nF2 | bot | unclear | none | hm | declined: preference\n"
ROW = "## docs/dev/{slug} 2026-12-06T10:00+08:00 minutes={m} returns=0 gate_attempts=1 findings=0 fixed=0 declined=0 pr=none merge=unknown\n\nHurt: nothing\nSkipped: nothing\n\n"


class Fixture(unittest.TestCase):
    NEEDS_SPACEDOCK = True

    def setUp(self):
        if self.NEEDS_SPACEDOCK and not shutil.which("spacedock"):
            self.skipTest("needs the spacedock command on PATH")
        self.tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.root = Path(self.tmp).resolve()
        for name in ("dev", "review", "plan"):
            page = (ROOT / "workflows" / name / "workflow" / "README.md").read_text()
            (self.root / "docs" / name).mkdir(parents=True)
            (self.root / "docs" / name / "README.md").write_text(page.replace("state: .spacedock-state", "state: $inline"))
        shutil.copy(ROOT / "workflows" / "learn" / "LEARNING.template.md", self.root / "LEARNING.md")
        (self.root / "docs/dev/add-item.md").write_text(CARD)
        (self.root / "docs/review/pr-1.md").write_text(REVIEW)
        self.git("init", "-q", "-b", "main", ".")
        self.git("add", "-A")
        self.commit("seed", "2026-12-06T09:00:00+08:00")

    def git(self, *args, env=None):
        base = ["git", "-C", str(self.root), "-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false"]
        return subprocess.run([*base, *args], capture_output=True, text=True, env={**os.environ, **(env or {})}, check=True)

    def commit(self, subject, when=None, card=None, where=None):
        where = Path(where or self.root)
        if card:
            with (where / card).open("a") as handle:
                handle.write(f"<!-- {subject} -->\n")
            subprocess.run(["git", "-C", str(where), "add", card], check=True)
        dates = {"GIT_AUTHOR_DATE": when, "GIT_COMMITTER_DATE": when} if when else {}
        self.git("-C", str(where), "commit", "-q", "--allow-empty", "-m", subject, env=dates)

    def step(self, subject, when, card="docs/dev/add-item.md"):
        self.commit(subject, when, card)

    def learn(self, *args, stdin=None, cwd=None, env=None):
        done = subprocess.run([sys.executable, "-B", str(LEARN), *args], cwd=cwd or self.root, input=stdin,
                              capture_output=True, text=True, env={**os.environ, **(env or {})})
        return done.returncode, done.stdout + done.stderr

    def guard(self, command=None, **call):
        call = call or {"tool_name": "Bash", "tool_input": {"command": command}}
        return self.learn("guard", stdin=json.dumps({**call, "cwd": str(self.root)}))[0]

    def built(self):
        self.step("dispatch: add-item entering build", "2026-12-06T10:00:00+08:00")
        self.step("dispatch: add-item-two entering build", "2026-12-06T10:05:00+08:00")
        self.step("advance: add-item entering build", "2026-12-06T10:40:00+08:00")

    def learned(self):
        self.step("dispatch: add-item entering learn", "2026-12-06T11:15:00+08:00")

    def book(self, text, save=True):
        with (self.root / "LEARNING.md").open("a") as handle:
            handle.write(text)
        if save:
            self.save()

    def save(self):
        self.commit("learn: entry", card="LEARNING.md")


class Closing(Fixture):
    CLOSES = ("spacedock merge guard add-item --verdict passed",
              "${SPACEDOCK_BIN:-spacedock} merge guard add-item --verdict passed",
              "${SPACEDOCK_BIN:-spacedock} status --workflow-dir docs/dev --set add-item completed=x status=done",
              "spacedock status --set add-item 'status=done'",
              "spacedock status --workflow-dir docs/dev --set=add-item status=done",
              "spacedock status --workflow-dir docs/dev --archive add-item",
              "spacedock merge guard add-item --verdict passed --workflow-dir docs/dev",
              "spacedock merge guard --workflow-dir=docs/dev add-item --verdict=passed")
    PASSES = ("spacedock status --workflow-dir docs/dev --set add-item status=learn",
              "spacedock status --workflow-dir docs/review --set pr-1 status=closed",
              "spacedock status --workflow-dir docs/review --archive pr-1",
              "git status", "ls docs/dev", "rm -rf /tmp/elsewhere")

    def test_every_close_is_refused_until_the_task_learned(self):
        for command in self.CLOSES:
            self.assertEqual(self.guard(command), 2, command)

    def test_a_close_with_an_unreadable_card_name_is_refused(self):
        for close in (
            "spacedock merge guard {} --verdict passed --workflow-dir docs/dev",
            "spacedock status --workflow-dir docs/dev --archive {}",
            "spacedock status --workflow-dir docs/dev --set {} status=done",
        ):
            for name, marker in (("$M", "$M"), ("$(printf add-item)", "$("), ("`printf add-item`", "`")):
                command = "M=add-item; " + close.format(name)
                with self.subTest(command=command):
                    call = {"tool_name": "Bash", "cwd": str(self.root), "tool_input": {"command": command}}
                    code, out = self.learn("guard", stdin=json.dumps(call))
                    self.assertEqual(code, 2)
                    self.assertIn(marker, out)
                    self.assertIn("Write out the card name", out)

    def test_a_set_close_refuses_command_substitutions_with_flags_or_pipes(self):
        for name in (
            "$(git branch --show-current)",
            "`git branch --show-current`",
            "$(echo -n slug)",
            "$(echo slug | cat)",
        ):
            command = f"spacedock status --workflow-dir docs/dev --set {name} status=done"
            with self.subTest(command=command):
                call = {"tool_name": "Bash", "cwd": str(self.root), "tool_input": {"command": command}}
                code, out = self.learn("guard", stdin=json.dumps(call))
                self.assertEqual(code, 2)
                self.assertIn(name, out)
                self.assertIn("Write out the card name", out)

    def test_a_status_inside_a_substitution_does_not_make_the_set_a_close(self):
        command = "spacedock status --workflow-dir docs/dev --set $(printf status=done slug) status=learn"
        self.assertEqual(self.guard(command), 0)

    def test_a_literal_close_inside_a_substitution_is_still_checked(self):
        command = f"spacedock status --set $({self.CLOSES[0]}) status=learn"
        self.assertEqual(self.guard(command), 2)

    def test_a_literal_close_without_a_learn_dispatch_is_refused(self):
        call = {"tool_name": "Bash", "cwd": str(self.root), "tool_input": {"command": self.CLOSES[0]}}
        code, out = self.learn("guard", stdin=json.dumps(call))
        self.assertEqual(code, 2)
        self.assertIn("no commit `dispatch: add-item entering learn`", out)

    def test_a_literal_close_with_a_learn_dispatch_and_entry_passes(self):
        self.learned()
        self.book(ROW.format(slug="add-item", m=10))
        call = {"tool_name": "Bash", "cwd": str(self.root), "tool_input": {"command": self.CLOSES[0]}}
        self.assertEqual(self.learn("guard", stdin=json.dumps(call)), (0, ""))

    def test_work_that_closes_no_task_passes(self):
        for command in (*self.PASSES,
                        "spacedock status --workflow-dir docs/dev --set $M status=learn",
                        "spacedock merge guard $M --rework --workflow-dir docs/dev"):
            self.assertEqual(self.guard(command), 0, command)

    def test_an_edit_that_sets_the_last_stage_is_refused(self):
        card = str(self.root / "docs/dev/add-item.md")
        self.assertEqual(self.guard(tool_name="Edit", tool_input={"file_path": card, "new_string": "status: done"}), 2)
        self.assertEqual(self.guard(tool_name="Edit", tool_input={"file_path": card, "new_string": "status: learn"}), 0)
        self.assertEqual(self.guard(tool_name="Write", tool_input={"file_path": str(self.root / "notes.md"), "content": "status: done"}), 0)

    def test_the_states_between_nothing_and_a_filled_entry(self):
        close = self.CLOSES[1]
        self.built()
        self.assertEqual(self.guard(close), 2, "no learn dispatch")
        self.learned()
        self.assertEqual(self.guard(close), 2, "no entry")
        self.book("## docs/dev/add-item x\n")
        self.assertEqual(self.guard(close), 2, "a header alone")
        (self.root / "LEARNING.md").write_text((ROOT / "workflows/learn/LEARNING.template.md").read_text())
        self.book(self.learn("entry", "docs/dev", "add-item")[1])
        self.assertEqual(self.guard(close), 2, "prose lines empty")
        text = (self.root / "LEARNING.md").read_text().replace("Hurt:\n", "Hurt: gate refused an uncommitted card\n").replace("Skipped:\n", "Skipped: nothing\n")
        (self.root / "LEARNING.md").write_text(text)
        self.save()
        self.assertEqual(self.guard(close), 0, "learned")

    def test_an_entry_of_another_workflow_does_not_count(self):
        self.built()
        self.learned()
        self.book(ROW.format(slug="add-item", m=10).replace("docs/dev/", "docs/dev2/"))
        self.assertEqual(self.guard(self.CLOSES[0]), 2)

    def test_a_call_it_cannot_parse_does_not_stop_work(self):
        self.assertEqual(self.learn("guard", stdin="not json")[0], 0)

    def test_a_stray_byte_in_the_book_does_not_turn_the_guard_off(self):
        with (self.root / "LEARNING.md").open("ab") as handle:
            handle.write(b"\xff\xfe stray\n")
        self.save()
        self.assertEqual(self.guard(self.CLOSES[0]), 2)
        self.assertEqual(self.learn("check", ".")[0], 0)

    def test_a_bad_entry_of_a_longer_slug_does_not_refuse_a_shorter_one(self):
        (self.root / "docs/dev/add.md").write_text(CARD.replace("add-item", "add"))
        self.step("dispatch: add entering learn", "2026-12-06T11:00:00+08:00", "docs/dev/add.md")
        self.book(ROW.format(slug="add", m=5))
        self.book(ROW.format(slug="add-item", m=5).replace("Hurt: nothing", "Hurt:"))
        self.assertEqual(self.guard("spacedock merge guard add --verdict passed"), 0)

    def test_an_operator_glued_to_the_status_still_closes(self):
        self.assertEqual(self.guard("spacedock status --workflow-dir docs/dev --set add-item status=done;echo ok"), 2)

    def test_an_entry_not_committed_on_the_trunk_does_not_close(self):
        self.built()
        self.learned()
        self.book(ROW.format(slug="add-item", m=75), save=False)
        self.assertEqual(self.guard(self.CLOSES[0]), 2)
        self.save()
        self.assertEqual(self.guard(self.CLOSES[0]), 0)

    def test_a_reused_worker_entering_learn_is_not_a_fresh_dispatch(self):
        self.built()
        self.step("advance: add-item entering learn", "2026-12-06T11:15:00+08:00")
        self.book(ROW.format(slug="add-item", m=75))
        self.assertEqual(self.guard(self.CLOSES[0]), 2)

    def test_the_close_the_pages_give_names_the_workflow_and_is_read(self):
        pages = [ROOT / "workflows/dev/workflow/README.md", ROOT / "workflows/dev/skills/dev/SKILL.md"]
        shapes = {m for page in pages for m in re.findall(r"`(spacedock merge guard <slug>[^`]*)`", page.read_text())}
        self.assertTrue(shapes)
        for shape in shapes:
            self.assertIn("--workflow-dir docs/dev", shape)
            self.assertEqual(self.guard(shape.replace("<slug>", "add-item")), 2, shape)

    def test_rework_sends_the_task_back_and_passes(self):
        self.assertEqual(self.guard("spacedock merge guard add-item --rework --workflow-dir docs/dev"), 0)
        self.assertEqual(self.guard("spacedock merge guard add-item --rework; spacedock merge guard add-item --verdict passed"), 2)

    def test_a_workflow_dir_binds_only_its_own_command(self):
        query = "spacedock status --workflow-dir docs/review --where status=closed"
        close = "spacedock merge guard add-item --verdict passed --workflow-dir docs/dev"
        self.assertEqual(self.guard(f"{query}; {close}"), 2)
        self.assertEqual(self.guard(f"{query}\n{close}"), 2)
        (self.root / "docs/dev2").mkdir()
        shutil.copy(self.root / "docs/dev/README.md", self.root / "docs/dev2/README.md")
        (self.root / "docs/dev2/add-item.md").write_text(CARD)
        self.step("dispatch: add-item entering learn", "2026-12-06T11:15:00+08:00", "docs/dev2/add-item.md")
        self.book(ROW.format(slug="add-item", m=75).replace("docs/dev/", "docs/dev2/"))
        rework = "spacedock merge guard add-item --rework --workflow-dir docs/dev"
        self.assertEqual(self.guard(f"{rework} && {close.replace('docs/dev', 'docs/dev2')}"), 0)

    def test_moving_a_file_named_like_a_task_passes(self):
        (self.root / "notes").mkdir()
        (self.root / "notes/add-item.md").write_text("x\n")
        self.assertEqual(self.guard("mv notes/add-item.md notes/old-add-item.md"), 0)
        self.assertEqual(self.guard("rm notes/add-item.md"), 0)

    def test_a_learn_line_in_a_commit_body_is_not_a_dispatch(self):
        self.built()
        self.git("commit", "-q", "--allow-empty", "-m", "notes\n\ndispatch: add-item entering learn")
        self.book(ROW.format(slug="add-item", m=5))
        self.assertEqual(self.guard(self.CLOSES[0]), 2)


class Checkouts(Fixture):
    """The cards on a state branch checked out beside the trunk, and a worker's linked checkout elsewhere."""

    def worker(self):
        path = Path(tempfile.mkdtemp()).resolve() / "worker"
        self.addCleanup(shutil.rmtree, path.parent, True)
        self.git("worktree", "add", "-q", "-b", "add-item", str(path), "main")
        return path

    def test_the_key_is_the_same_from_a_worker_checkout(self):
        out = self.learn("entry", "docs/dev", "add-item", cwd=self.worker())[1]
        self.assertTrue(out.startswith("## docs/dev/add-item "), out)

    def test_the_close_from_a_worker_checkout_is_read(self):
        call = {"tool_name": "Bash", "cwd": str(self.worker()),
                "tool_input": {"command": "spacedock merge guard add-item --verdict passed --workflow-dir docs/dev"}}
        self.assertEqual(self.learn("guard", stdin=json.dumps(call))[0], 2)

    def split(self, card=CARD):
        """docs/dev declares split root; its card sits only in the state checkout (a stale copy stays inline when the caller writes one)."""
        page = self.root / "docs/dev/README.md"
        page.write_text(page.read_text().replace("state: $inline", "state: .spacedock-state"))
        empty = subprocess.run(["git", "-C", str(self.root), "mktree"], input="", capture_output=True, text=True,
                               check=True).stdout.strip()
        seed = self.git("commit-tree", empty, "-m", "seed state").stdout.strip()
        self.git("branch", "spacedock-state/dev", seed)
        state = self.root / "docs/dev/.spacedock-state"
        self.git("worktree", "add", "-q", str(state), "spacedock-state/dev")
        (self.root / ".gitignore").write_text("docs/dev/.spacedock-state/\n")
        (state / "add-item.md").write_text(card)
        self.git("rm", "-q", "docs/dev/add-item.md")
        self.commit("the card moves to the state branch", card=".gitignore")
        return state

    def test_a_worker_checkout_finds_a_card_on_the_state_branch(self):
        state = self.split()
        self.commit("dispatch: add-item entering build", "2026-12-06T10:00:00+08:00", "add-item.md", state)
        self.commit("advance: add-item entering build", "2026-12-06T10:40:00+08:00", "add-item.md", state)
        self.commit("dispatch: add-item entering learn", "2026-12-06T11:15:00+08:00", "add-item.md", state)
        code, out = self.learn("entry", "docs/dev", "add-item", cwd=self.worker())
        self.assertEqual(code, 0, out)
        self.assertTrue(out.startswith("## docs/dev/add-item "), out)
        self.assertIn("minutes=75 returns=1", out)

    def test_under_split_root_a_stale_inline_card_of_the_same_name_is_not_read(self):
        two = CARD.replace("add-item-scope-1\n", "add-item-scope-1\n            - id: gate-attempt:add-item-scope-2\n")
        self.split(two)
        (self.root / "docs/dev/add-item.md").write_text(CARD)
        code, out = self.learn("evidence", "docs/dev", "add-item")
        self.assertEqual(code, 0, out)
        self.assertIn("gate_attempts=2", out)

    def test_under_split_root_the_pull_request_is_asked_of_the_code_repository(self):
        state = self.split(CARD.replace("pr:\n", "pr: 17\n"))
        self.commit("dispatch: add-item entering build", "2026-12-06T10:00:00+08:00", "add-item.md", state)
        self.commit("dispatch: add-item entering learn", "2026-12-06T11:15:00+08:00", "add-item.md", state)
        bin_dir = Path(tempfile.mkdtemp()).resolve()
        self.addCleanup(shutil.rmtree, bin_dir, True)
        (bin_dir / "git").write_text(f"#!/bin/sh\nexec {shutil.which('git')} \"$@\"\n")
        (bin_dir / "spacedock").write_text(f"#!/bin/sh\nPATH={os.environ['PATH']} exec {shutil.which('spacedock')} \"$@\"\n")
        (bin_dir / "gh").write_text(f"#!/bin/sh\npwd -P > {bin_dir}/where\n"
                                    "echo '{\"mergedAt\": \"2026-12-06T11:00:00+08:00\", \"mergeCommit\": {\"oid\": \"abc1234\"}}'\n")
        for tool in bin_dir.iterdir():
            tool.chmod(0o755)
        code, out = self.learn("evidence", "docs/dev", "add-item", env={"PATH": str(bin_dir)})
        self.assertEqual(code, 0, out)
        self.assertIn("merge=abc1234", out)
        asked_from = (bin_dir / "where").read_text().strip()
        self.assertEqual(asked_from, str((self.root / "docs/dev").resolve()))
        self.assertNotIn(".spacedock-state", asked_from)

    def test_a_missing_state_checkout_is_never_a_clean_result(self):
        self.split()
        self.git("worktree", "remove", "--force", "docs/dev/.spacedock-state")
        for args in (("check", "."), ("evidence", "docs/dev", "add-item")):
            code, out = self.learn(*args)
            self.assertNotEqual(code, 0, out)
            self.assertIn("git clone -b spacedock-state/dev", out)
        code, out = self.learn("check", ".", "--hook")
        self.assertIn("cannot be read", out)

    def test_a_state_declaration_spelled_with_a_space_is_still_split_root(self):
        self.split()
        page = self.root / "docs/dev/README.md"
        page.write_text(page.read_text().replace("state: .spacedock-state", "state : .spacedock-state"))
        self.git("worktree", "remove", "--force", "docs/dev/.spacedock-state")
        code, out = self.learn("check", ".")
        self.assertNotEqual(code, 0, out)
        self.assertIn("git clone -b spacedock-state/dev", out)


class WithoutSpacedock(Fixture):
    """Every script asks Spacedock where cards live; without it each stops with exit 2 naming `spacedock`, an inline workflow included."""
    NEEDS_SPACEDOCK = False

    def bare(self):
        empty = Path(tempfile.mkdtemp()).resolve()
        self.addCleanup(shutil.rmtree, empty, True)
        (empty / "git").symlink_to(shutil.which("git"))
        return {"PATH": str(empty), "SPACEDOCK_BIN": ""}

    def test_an_inline_close_stops_naming_spacedock(self):
        self.built()
        self.learned()
        self.book(ROW.format(slug="add-item", m=10))
        card = str(self.root / "docs/dev/add-item.md")
        call = {"tool_name": "Edit", "cwd": str(self.root), "tool_input": {"file_path": card, "new_string": "status: done"}}
        code, out = self.learn("guard", stdin=json.dumps(call), env=self.bare())
        self.assertEqual(code, 2, out)
        self.assertIn("`spacedock` command", out)
        code, out = self.learn("entry", "docs/dev", "add-item", env=self.bare())
        self.assertEqual(code, 2, out)
        self.assertIn("`spacedock` command", out)

    def test_every_page_spelling_stops_naming_spacedock(self):
        page = self.root / "docs/dev/README.md"
        for line in ("state: $inline # keep", "state: '$inline'", "state: .spacedock-state", '"state": .spacedock-state'):
            page.write_text(re.sub(r"^\"?state\"?:.*$", line, page.read_text(), count=1, flags=re.M))
            code, out = self.learn("check", ".", env=self.bare())
            self.assertNotEqual(code, 0, (line, out))
            self.assertIn("`spacedock` command", out, line)


PAGES = (("state: $inline", "single-root"), ("state: $inline # keep", "single-root"), ("state: '$inline'", "single-root"),
         (None, "single-root"), ("state: .spacedock-state", "state-checkout-missing"),
         ('"state": .spacedock-state', "state-checkout-missing"),
         ("state: .spacedock-state\nnote: \"a --- b\"", "state-checkout-missing"))


class ResolverAgrees(Fixture):
    """On pages that read differently to a hand-written parser, the resolver says what real Spacedock says."""

    def test_the_resolver_and_spacedock_agree_on_each_page(self):
        sys.path.insert(0, str(ROOT / "scripts"))
        import state_root
        page = self.root / "docs/dev/README.md"
        base = page.read_text()
        for line, want in PAGES:
            page.write_text(base.replace("state: $inline\n", "" if line is None else line + "\n", 1))
            done = subprocess.run(["spacedock", "status", "--boot", "--json", "--workflow-dir", "docs/dev"], cwd=self.root,
                                  capture_output=True, text=True)
            data = json.loads(done.stdout)
            self.assertEqual(data.get("error") or data.get("state_backend"), want, (line, done.stdout))
            if want == "state-checkout-missing":
                with self.assertRaises(SystemExit) as raised:
                    state_root.resolve(self.root, "docs/dev", "test")
                self.assertEqual(raised.exception.code, 2, line)
            else:
                entity, backend = state_root.resolve(self.root, "docs/dev", "test")
                self.assertEqual((str(entity), backend), (data["entity_dir"], want), line)

    def test_a_state_key_a_hand_parser_misses_is_not_inline(self):
        page = self.root / "docs/dev/README.md"
        page.write_text(page.read_text().replace("state: $inline", '"state": .spacedock-state'))
        code, out = self.learn("check", ".")
        self.assertNotEqual(code, 0, out)
        self.assertIn("git clone -b spacedock-state/dev", out)

    def test_a_valid_close_passes_under_a_state_spelled_with_a_comment_or_quotes(self):
        for line in ("state: $inline # keep", "state: '$inline'"):
            page = self.root / "docs/dev/README.md"
            page.write_text(re.sub(r"^state:.*$", line, page.read_text(), count=1, flags=re.M))
            self.built()
            self.learned()
            self.book(ROW.format(slug="add-item", m=10))
            card = str(self.root / "docs/dev/add-item.md")
            call = {"tool_name": "Edit", "cwd": str(self.root), "tool_input": {"file_path": card, "new_string": "status: done"}}
            code, out = self.learn("guard", stdin=json.dumps(call))
            self.assertEqual(code, 0, (line, out))


class Trial(unittest.TestCase):
    def test_a_trial_waits_for_enough_tasks_to_be_read(self):
        spec = importlib.util.spec_from_file_location("learn", LEARN)
        learn = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(learn)
        page = (ROOT / "workflows/learn/workflow/README.md").read_text()
        after = re.findall(r"^after:[ \t]*(\d+)[ \t]*$", page, re.M)
        self.assertEqual(len(after), 1, after)
        self.assertGreaterEqual(int(after[0]), learn.MIN_N)


class Numbers(Fixture):
    def test_evidence_reads_commits_gates_and_the_review_card(self):
        self.built()
        self.learned()
        out = self.learn("evidence", "docs/dev", "add-item")[1]
        for want in ("minutes=75", "returns=1", "gate_attempts=1", "findings=2", "fixed=1", "declined=1"):
            self.assertIn(want, out)

    def test_a_task_of_another_workflow_with_the_same_slug_is_not_counted(self):
        (self.root / "docs/dev2").mkdir()
        shutil.copy(self.root / "docs/dev/README.md", self.root / "docs/dev2/README.md")
        (self.root / "docs/dev2/add-item.md").write_text(CARD)
        self.step("dispatch: add-item entering build", "2026-12-06T08:00:00+08:00", "docs/dev2/add-item.md")
        self.built()
        self.step("dispatch: add-item entering build", "2026-12-06T10:50:00+08:00", "docs/dev2/add-item.md")
        self.learned()
        out = self.learn("evidence", "docs/dev", "add-item")[1]
        self.assertIn("minutes=75", out)
        self.assertIn("returns=1", out)

    def fake_gh(self, card_pr, gh=True):
        (self.root / "docs/dev/add-item.md").write_text(CARD.replace("pr:\n", f"pr: {card_pr}\n"))
        self.built()
        self.learned()
        bin_dir = Path(tempfile.mkdtemp()).resolve()
        self.addCleanup(shutil.rmtree, bin_dir, True)
        (bin_dir / "git").write_text(f"#!/bin/sh\nexec {shutil.which('git')} \"$@\"\n")
        if shutil.which("spacedock"):
            (bin_dir / "spacedock").write_text(f"#!/bin/sh\nPATH={os.environ['PATH']} exec {shutil.which('spacedock')} \"$@\"\n")
        if gh:
            (bin_dir / "gh").write_text(f"#!/bin/sh\necho \"$@\" >> {bin_dir}/calls\n"
                                        "echo '{\"mergedAt\": \"2026-12-06T11:00:00+08:00\", \"mergeCommit\": {\"oid\": \"abc1234\"}}'\n")
        for tool in bin_dir.iterdir():
            tool.chmod(0o755)
        code, out = self.learn("evidence", "docs/dev", "add-item", env={"PATH": str(bin_dir)})
        calls = (bin_dir / "calls").read_text() if (bin_dir / "calls").is_file() else ""
        return code, out, calls

    def test_a_pull_request_of_another_repository_is_asked_of_it(self):
        code, out, calls = self.fake_gh("example/service-v2#17")
        self.assertEqual(code, 0, out)
        self.assertEqual(calls.split(), ["pr", "view", "17", "--json", "mergedAt,mergeCommit", "--repo", "example/service-v2"])
        self.assertIn("minutes=60", out)
        self.assertIn("pr=example/service-v2#17 merge=abc1234", out)

    def test_a_local_merge_names_no_pull_request(self):
        code, out, calls = self.fake_gh("local-merge:abc1234")
        self.assertEqual((code, calls), (0, ""), out)
        self.assertIn("pr=none", out)

    def test_without_gh_the_minutes_come_from_the_learn_dispatch(self):
        code, out, _ = self.fake_gh("17", gh=False)
        self.assertEqual(code, 0, out)
        self.assertIn("minutes=75", out)
        self.assertIn("pr=17 merge=unknown", out)

    def test_a_review_that_found_nothing_counts_zero(self):
        (self.root / "docs/review/pr-1.md").write_text(REVIEW.split("## Findings")[0].replace("status: closed", "status: closed\nverdict: PASSED\nfindings: 0"))
        out = self.learn("evidence", "docs/dev", "add-item")[1]
        for want in ("findings=0", "fixed=0", "declined=0"):
            self.assertIn(want, out)

    def test_a_review_that_cannot_vouch_for_its_count_is_unknown(self):
        head = REVIEW.split("## Findings")[0]
        for card, why in ((head.replace("status: closed", "status: intake"), "is not closed"),
                          (head.replace("status: closed", "status: closed\nverdict: PASSED\nfindings: 2"), "declares findings: 2"),
                          (head, "does not declare")):
            (self.root / "docs/review/pr-1.md").write_text(card)
            out = self.learn("evidence", "docs/dev", "add-item")[1]
            for want in ("findings=unknown", "fixed=unknown", "declined=unknown", why):
                self.assertIn(want, out, card)

    def test_what_cannot_be_read_is_unknown(self):
        out = self.learn("evidence", "docs/dev", "add-item")[1]
        self.assertIn("minutes=unknown", out)
        self.assertIn("returns=unknown", out)

    def test_a_trial_reads_only_what_came_after_its_baseline(self):
        for n in range(5):
            self.book(ROW.format(slug=f"base-{n}", m=100))
        for n, m in enumerate((40, 40, 500)):
            self.book(ROW.format(slug=f"trial-{n}", m=m))
        code, out = self.learn("numbers", "LEARNING.md", "--since", "docs/dev/base-4")
        self.assertEqual(code, 0, out)
        self.assertIn("entries read: 3", out)
        self.assertIn("minutes: median 40 over 3; inconclusive", out)

    def test_a_bad_entry_before_the_baseline_does_not_fail_the_trial(self):
        self.book(ROW.format(slug="old", m="about an hour"))
        self.book(ROW.format(slug="base", m=100))
        self.book(ROW.format(slug="trial", m=40))
        code, out = self.learn("numbers", "LEARNING.md", "--since", "docs/dev/base")
        self.assertEqual(code, 0, out)
        self.assertIn("entries read: 1", out)
        self.book(ROW.format(slug="late", m="soon"))
        self.assertEqual(self.learn("numbers", "LEARNING.md", "--since", "docs/dev/base")[0], 1)
        self.assertEqual(self.learn("numbers", "LEARNING.md", "--since", "docs/dev/none")[0], 1)

    def test_an_older_format_baseline_is_found_by_its_header(self):
        self.book("## old-task 2026-12-05T09:00:00Z minutes=999 estimate=240 asked=4 returns=0 findings=5\n\nHurt: x\nSkipped: x\n\n")
        self.book(ROW.format(slug="before", m=999))
        self.book("## add-todo 2026-12-06T09:07:51Z minutes=67 estimate=240 asked=4 returns=0 findings=5\n\nHurt: x\nSkipped: x\n\n")
        self.book(ROW.format(slug="after", m=20))
        code, out = self.learn("numbers", "LEARNING.md", "--since", "add-todo")
        self.assertEqual(code, 0, out)
        self.assertIn("entries read: 1 (after add-todo)", out)
        self.assertIn("minutes: median 20 over 1", out)

    def test_an_absent_baseline_reads_nothing(self):
        self.book(ROW.format(slug="before", m=999))
        code, out = self.learn("numbers", "LEARNING.md", "--since", "add-todo")
        self.assertEqual(code, 1, out)
        self.assertNotIn("median", out)
        self.assertIn("PROBLEM --since add-todo", out)

    def test_a_row_that_cannot_be_read_is_reported(self):
        self.book(ROW.format(slug="ok", m=10))
        self.book(ROW.format(slug="bad", m="about an hour"))
        self.book(ROW.format(slug="ok", m=10))
        self.book("```\n" + ROW.format(slug="example", m=1) + "```\n")
        code, out = self.learn("numbers", "LEARNING.md")
        self.assertEqual(code, 1)
        self.assertIn("PROBLEM cannot read entry: ## docs/dev/bad", out)
        self.assertIn("PROBLEM entered twice: docs/dev/ok", out)
        self.assertIn("entries read: 1", out)

    def test_a_reverted_merge_came_back(self):
        self.git("commit", "-q", "--allow-empty", "-m", "the merge")
        sha = self.git("rev-parse", "HEAD").stdout.strip()
        self.book(ROW.format(slug="shipped", m=10).replace("merge=unknown", f"merge={sha}"))
        self.assertIn("came back: 0 of 1", self.learn("numbers", "LEARNING.md")[1])
        self.git("commit", "-q", "--allow-empty", "-m", f'Revert "the merge"\n\nThis reverts commit {sha}.')
        self.assertIn("came back: 1 of 1 with a known merge commit: docs/dev/shipped", self.learn("numbers", "LEARNING.md")[1])

    def test_a_revert_on_an_unmerged_branch_does_not_come_back(self):
        self.git("commit", "-q", "--allow-empty", "-m", "the merge")
        sha = self.git("rev-parse", "HEAD").stdout.strip()
        self.book(ROW.format(slug="shipped", m=10).replace("merge=unknown", f"merge={sha}"))
        self.git("checkout", "-q", "-b", "try-revert")
        self.git("commit", "-q", "--allow-empty", "-m", f'Revert "the merge"\n\nThis reverts commit {sha}.')
        self.git("checkout", "-q", "main")
        self.assertIn("came back: 0 of 1", self.learn("numbers", "LEARNING.md")[1])


class Check(Fixture):
    def test_a_task_closed_any_way_without_learning_is_listed(self):
        (self.root / "docs/dev/by-hand.md").write_text("---\ntitle: z\nstatus: done\n---\n")
        (self.root / "docs/dev/_archive").mkdir()
        (self.root / "docs/dev/_archive/moved.md").write_text("---\ntitle: z\nstatus: review\n---\n")
        code, out = self.learn("check", ".")
        self.assertEqual(code, 1)
        self.assertIn("by-hand", out)
        self.assertIn("moved", out)
        self.assertNotIn("add-item", out)
        self.assertEqual(self.learn("check", "--hook", ".")[0], 0)

    def test_a_learned_task_is_not_listed(self):
        (self.root / "docs/dev/add-item.md").write_text(CARD.replace("status: review", "status: done"))
        self.built()
        self.learned()
        self.book(ROW.format(slug="add-item", m=75))
        self.assertEqual(self.learn("check", ".")[0], 0)


if __name__ == "__main__":
    unittest.main()
