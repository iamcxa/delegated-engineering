"""The progress mirror, run against a stub `paseo-progress` that records its arguments and a real `spacedock`."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SYNC = ROOT / "extensions" / "progress" / "sync.py"
PAGE = ("---\nentity-type: task\nid-style: slug\nextensions: [progress]\nstate: {state}\nstages:\n  states:\n"
        "    - name: scope\n    - name: done\n---\n")
CARD = "---\ntitle: {title}\nestimate: {estimate}\nstatus: scope\n---\n"
STUB = """#!/bin/sh
echo "$@" >> "$STUB_LOG"
case "$1" in show) echo "Run going";; ticket) [ "$2" = add ] && echo "Added T1";; esac
exit 0
"""


@unittest.skipUnless(shutil.which("spacedock"), "needs the spacedock command on PATH")
class Sync(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp()).resolve()
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.repo, self.bin = self.tmp / "repo", self.tmp / "bin"
        (self.repo / "docs/dev").mkdir(parents=True)
        self.bin.mkdir()
        (self.bin / "paseo-progress").write_text(STUB)
        (self.bin / "paseo-progress").chmod(0o755)
        self.log = self.tmp / "log"

    def git(self, *args):
        base = ["git", "-C", str(self.repo), "-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false"]
        return subprocess.run([*base, *args], capture_output=True, text=True, check=True).stdout.strip()

    def layout(self, state, split, title="A real title", estimate=45):
        """The page declaring `state`; its card in the state checkout when `split`, else beside the page."""
        (self.repo / "docs/dev/README.md").write_text(PAGE.format(state=state))
        (self.repo / ".gitignore").write_text("docs/dev/.spacedock-state/\n")
        self.git("init", "-q", "-b", "main", ".")
        self.git("add", "-A")
        self.git("commit", "-q", "-m", "page")
        where = self.repo / "docs/dev"
        if split:
            seed = self.git("commit-tree", self.git("hash-object", "-t", "tree", "/dev/null"), "-m", "seed")
            self.git("worktree", "add", "-q", "-b", "spacedock-state/dev", "docs/dev/.spacedock-state", seed)
            where = where / ".spacedock-state"
        (where / "t.md").write_text(CARD.format(title=title, estimate=estimate))

    def mirror(self, resolver_says=None, command="spacedock new t --workflow-dir docs/dev", seeded=None):
        env = {**os.environ, "PATH": f"{self.bin}:{os.environ['PATH']}", "STUB_LOG": str(self.log)}
        if resolver_says is not None:
            resolver = self.bin / "resolver"
            resolver.write_text(f"#!/bin/sh\nprintf '%s\\n' '{resolver_says}'\n")
            resolver.chmod(0o755)
            env["SPACEDOCK_BIN"] = str(resolver)
        if seeded:
            (self.repo / ".git" / "de-progress.json").write_text(json.dumps(seeded))
        call = {"tool_input": {"command": command}, "cwd": str(self.repo)}
        done = subprocess.run([sys.executable, "-B", str(SYNC)], input=json.dumps(call), text=True, env=env,
                              capture_output=True)
        lines = self.log.read_text().splitlines() if self.log.is_file() else []
        return done, next((line for line in lines if line.startswith("ticket add")), None), \
            next((line for line in lines if line.startswith("ticket update")), None)

    def test_a_card_in_the_state_checkout_gives_the_same_ticket_as_an_inline_card(self):
        self.layout("$inline", False)
        inline = self.mirror()[1]
        self.assertIn("Task t: A real title", inline)
        self.assertIn("--estimate 45", inline)
        self.fresh_repo()
        self.layout(".spacedock-state", True)
        self.assertEqual(self.mirror()[1].replace(".spacedock-state/", ""), inline)

    def fresh_repo(self):
        shutil.rmtree(self.repo)
        self.log.unlink()
        (self.repo / "docs/dev").mkdir(parents=True)

    def test_a_quoted_declaration_is_read_as_the_page_means_it(self):
        self.layout("'.spacedock-state'", True)
        self.assertIn("Task t: A real title", self.mirror()[1])

    def test_a_missing_state_checkout_adds_no_ticket_and_names_state_init(self):
        self.layout(".spacedock-state", True)
        self.git("worktree", "remove", "--force", "docs/dev/.spacedock-state")
        done, ticket, _ = self.mirror()
        self.assertEqual(done.returncode, 2)
        self.assertIn("git clone -b spacedock-state/dev", done.stderr)
        self.assertIsNone(ticket)

    def test_a_missing_quoted_state_checkout_is_the_same_failure(self):
        self.layout("'.spacedock-state'", True)
        self.git("worktree", "remove", "--force", "docs/dev/.spacedock-state")
        done, ticket, _ = self.mirror()
        self.assertEqual(done.returncode, 2)
        self.assertIn("git clone -b spacedock-state/dev", done.stderr)
        self.assertIsNone(ticket)

    def test_under_split_root_a_stale_inline_card_of_the_same_name_is_ignored(self):
        self.layout(".spacedock-state", True)
        (self.repo / "docs/dev/t.md").write_text(CARD.format(title="Stale Inline", estimate=4))
        ticket = self.mirror()[1]
        self.assertIn("Task t: A real title", ticket)
        self.assertIn("--estimate 45", ticket)
        self.assertIn("docs/dev/.spacedock-state/t.md", ticket)

    def test_under_inline_state_a_stray_state_folder_is_ignored(self):
        self.layout("$inline", False)
        stray = self.repo / "docs/dev/.spacedock-state"
        stray.mkdir()
        (stray / "t.md").write_text(CARD.format(title="Stray", estimate=4))
        ticket = self.mirror()[1]
        self.assertIn("Task t: A real title", ticket)
        self.assertNotIn(".spacedock-state", ticket)

    def test_a_ticket_made_before_the_card_moved_gets_its_new_source(self):
        self.layout(".spacedock-state", True)
        update = self.mirror(command="spacedock status --set t status=scope --workflow-dir docs/dev",
                             seeded={"docs/dev/t": "T1"})[2]
        self.assertIn("--source docs/dev/.spacedock-state/t.md", update)

    def test_a_resolver_answer_of_the_wrong_shape_exits_2_and_adds_no_ticket(self):
        self.layout(".spacedock-state", False)
        for answer in ("null", "[]", '"text"', "{}", '{"entity_dir":1}', '{"entity_dir":["x"]}', '{"entity_dir":""}'):
            with self.subTest(answer=answer):
                done, ticket, _ = self.mirror(answer)
                self.assertEqual(done.returncode, 2)
                self.assertIn("progress/sync.py:", done.stderr)
                self.assertIsNone(ticket)


if __name__ == "__main__":
    unittest.main()
