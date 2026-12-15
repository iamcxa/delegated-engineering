"""The past-failures lookup, run against a throwaway repository with closed records."""
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "past_failures.py"
HURT = "verify sent the change back twice because the parser read a quoted command as a real one, " * 3
NUMBERS = "minutes=30 returns=1 gate_attempts=1 findings=1 fixed=1 declined=0"
CARD_LINE = "The first parser attempt let an environment-prefixed close through unseen."
FINDING = "F1 | reviewer | bug | src/a.py:12 | `if text.startswith(prefix)`: a quoted command is read as a real one | fixed"
RULING = "- member one: B, as answered before (Q9001 B, Q9002 A) and never settled in Q9003 C; see src/a.py."
SECTION = "## Past failures\nSearched: src/a.py\nPast failures: none relevant\n"


def git(root, *args, when="2026-01-01T10:00:00+00:00"):
    env = {**os.environ, "GIT_AUTHOR_DATE": when, "GIT_COMMITTER_DATE": when}
    base = ["git", "-C", str(root), "-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false"]
    return subprocess.run([*base, *args], capture_output=True, text=True, env=env, check=True).stdout.strip()


def put(root, rel, text):
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)


def pages(root, names=("dev", "review", "council")):
    for name in names:
        page = (ROOT / "workflows" / name / "workflow" / "README.md").read_text()
        put(root, f"docs/{name}/README.md", page.replace("state: .spacedock-state", "state: $inline"))


def entry(slug, day, merge, hurt):
    return f"## docs/dev/{slug} 2026-01-{day:02d}T10:00+00:00 {NUMBERS} pr={day} merge={merge}\n\nSources: none.\nHurt: {hurt}\nSkipped: nothing\n\n"


def build(root):
    """A repository whose trunk holds two files changed by a plain commit and by a merge commit, and the records about them."""
    pages(root)
    git(root, "init", "-q", "-b", "main", ".")
    put(root, "src/a.py", "one\n")
    put(root, "src/lib/b.py", "one\n")
    put(root, "other.txt", "one\n")
    git(root, "add", "-A")
    git(root, "commit", "-q", "-m", "start")
    put(root, "src/a.py", "two\n")
    git(root, "commit", "-q", "-am", "alpha")
    plain = git(root, "rev-parse", "HEAD")
    git(root, "checkout", "-q", "-b", "side")
    put(root, "src/lib/b.py", "two\n")
    git(root, "commit", "-q", "-am", "beta work")
    git(root, "checkout", "-q", "main")
    git(root, "merge", "-q", "--no-ff", "-m", "beta", "side")
    merged = git(root, "rev-parse", "HEAD")
    put(root, "LEARNING.md", "# Learning\n\n# Entries\n\n" + entry("alpha", 2, plain, HURT) + entry("beta", 4, merged, "the build met the same refusal twice before the fixture was read")
        + entry("gamma", 5, "unknown", "a hurt whose merge commit nobody recorded") + entry("delta", 6, plain, "nothing")
        + entry("epsilon", 7, "0" * 40, "a hurt whose merge commit is not in this repository") + "## docs/dev/zeta not an entry head\n\nHurt: unreadable\n")
    put(root, "docs/dev/_archive/alpha.md", f"---\ntitle: Alpha task\nstatus: done\n---\n\n## Scope\n\n{CARD_LINE}\nFiled on his answer B to question Q9001.\n")
    put(root, "docs/dev/beta.md", "---\ntitle: Beta task\nstatus: done\n---\n\nbody\n")
    put(root, "docs/dev/open.md", "---\ntitle: Open task\nstatus: build\n---\n\nAsked as Q9003 C, not answered.\n")
    put(root, "docs/review/_archive/rv-1.md", "---\ntitle: Review one\nstatus: closed\ncompleted: 2026-01-03T10:00:00Z\n---\n\nApproved:\n    quote: Q9002 A\n\n"
        f"{FINDING}\nF2 | reviewer | bug | src/a.py parse.words | `x` | fixed\nF3 | reviewer | bug | other.txt | `a plain note in another file` | note\n")
    put(root, "docs/review/rv-open.md", f"---\ntitle: Review open\nstatus: review\n---\n\n{FINDING}\n")
    put(root, "docs/council/parse-or-read.md", f"---\ntitle: Parse or read\nstatus: done\nverdict: ruled\nchoice: B\ndecided: 2026-01-05\n---\n\n## Members\n\n{RULING}\n")
    put(root, "docs/council/one-answer.md", "---\ntitle: One answer\nstatus: done\nverdict: his\nchoice: A\ndecided: 2026-01-06\n---\n\nFor src/a.py only Q9001 B applies.\n")
    put(root, "docs/council/elsewhere.md", "---\ntitle: Elsewhere\nstatus: done\nverdict: ruled\nchoice: A\ndecided: 2026-01-07\n---\n\nFor src/a.pyc and lib/src/a.py see Q9001 B and Q9002 A.\n")
    git(root, "add", "-A")
    git(root, "commit", "-q", "-m", "records")
    return plain, merged


def run(*args, cwd):
    done = subprocess.run([sys.executable, "-B", str(SCRIPT), *args], cwd=cwd, capture_output=True, text=True)
    return done.returncode, done.stdout, done.stderr


class Lookup(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp()).resolve()
        cls.addClassCleanup(shutil.rmtree, cls.root, True)
        build(cls.root)

    def rows(self, *paths):
        code, out, err = run("list", "docs/review", *paths, cwd=self.root)
        self.assertEqual(code, 0, err)
        return [line.split(" | ") for line in out.splitlines()], [int(n) for n in re.findall(r"\d+", err)]

    def refs(self, *paths):
        return [row[0] for row in self.rows(*paths)[0]]

    def test_an_exact_file_lists_rulings_first_then_the_newest_record(self):
        self.assertEqual(self.refs("src/a.py"), ["docs/council/parse-or-read", "docs/council/one-answer", "docs/review/rv-1/F1", "docs/dev/alpha"])

    def test_a_folder_matches_the_files_under_it_and_a_merge_commit_is_read_from_its_first_parent(self):
        self.assertEqual(self.refs("src")[-3:], ["docs/dev/beta", "docs/review/rv-1/F1", "docs/dev/alpha"])
        self.assertEqual(self.refs("src/lib"), ["docs/dev/beta"])
        self.assertEqual(self.refs("src/li"), [])

    def test_a_line_holds_the_files_the_card_and_the_first_200_characters(self):
        rows = {row[0]: row[1:] for row in self.rows("src/a.py", "src/lib/b.py")[0]}
        self.assertEqual(rows["docs/dev/alpha"], ["src/a.py", "Alpha task", "docs/dev/_archive/alpha.md", HURT[:200]])
        self.assertEqual(rows["docs/dev/beta"][:3], ["src/lib/b.py", "Beta task", "docs/dev/beta.md"])
        self.assertEqual(rows["docs/review/rv-1/F1"], ["src/a.py", "Review one", "docs/review/_archive/rv-1.md", FINDING.split(" | ")[4]])

    def test_what_cannot_be_read_is_counted_and_a_hurt_of_nothing_is_left_out(self):
        rows, unread = self.rows("src", "other.txt")
        self.assertEqual(unread, [3, 1])
        self.assertEqual({"docs/dev/gamma", "docs/dev/delta", "docs/dev/epsilon", "docs/dev/zeta"} & {row[0] for row in rows}, set())

    def test_an_open_review_card_is_not_read(self):
        self.assertEqual([ref for ref in self.refs("src/a.py") if "rv-open" in ref], [])

    def test_a_ruling_line_joins_only_the_answers_a_closed_card_records(self):
        rows = {row[0]: row for row in self.rows("src/a.py")[0]}
        cited = rows["docs/council/parse-or-read"][4]
        self.assertEqual(re.findall(r"Q\d+ [A-Z]", cited), ["Q9001 B", "Q9002 A"])
        self.assertEqual(re.findall(r"\(([^)]*)\)", cited), ["alpha", "rv-1"])
        self.assertEqual(rows["docs/council/parse-or-read"][1:4], ["src/a.py", "Parse or read", "docs/council/parse-or-read.md"])

    def test_a_council_card_naming_another_file_is_not_a_ruling_line(self):
        self.assertNotIn("docs/council/elsewhere", self.refs("src/a.py"))
        self.assertEqual(self.refs("src")[0], "docs/council/elsewhere")

    def test_no_candidate_exits_0_with_nothing_printed(self):
        self.assertEqual(self.rows("docs/absent.md")[0], [])

    def test_show_prints_the_whole_entry_the_finding_line_or_the_citing_lines(self):
        code, out, _ = run("show", "docs/dev/alpha", cwd=self.root)
        self.assertEqual((code, out.splitlines()[0], out.splitlines()[-1]), (0, entry("alpha", 2, git(self.root, "rev-parse", "HEAD~2"), HURT).splitlines()[0], "Skipped: nothing"))
        self.assertEqual(run("show", "docs/review/rv-1/F1", cwd=self.root)[:2], (0, FINDING + "\n"))
        self.assertEqual(run("show", "docs/council/parse-or-read", cwd=self.root)[:2], (0, RULING + "\n"))

    def test_show_of_an_unknown_ref_exits_2(self):
        for ref in ("docs/dev/absent", "docs/review/rv-1/F9", "docs/council/absent", "word"):
            self.assertEqual(run("show", ref, cwd=self.root)[:2], (2, ""), ref)

    def test_section_prints_the_section_unchanged_and_a_fenced_example_is_not_one(self):
        card = self.root / "card.md"
        card.write_text(f"## Scope\n\n```\n## Past failures\nSearched: x\n```\n\n{SECTION}\n  kept as written  \n\n## Notes\n\nlater\n")
        self.assertEqual(run("section", str(card), cwd=self.root)[:2], (0, SECTION + "\n  kept as written  \n\n"))
        card.write_text("## Scope\n\n```\n" + SECTION + "```\n")
        self.assertEqual(run("section", str(card), cwd=self.root)[:2], (1, ""))
        self.assertEqual(run("section", str(self.root / "absent.md"), cwd=self.root)[0], 1)

    def test_bad_usage_exits_1(self):
        for args in ((), ("list", "docs/review"), ("show",), ("section",), ("other", "x", "y")):
            self.assertEqual(run(*args, cwd=self.root)[0], 1, args)

    def test_a_missing_review_folder_exits_2(self):
        self.assertEqual(run("list", "docs/absent", "src", cwd=self.root)[:2], (2, ""))


class Settled(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp()).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        build(self.root)

    def rows(self, path="src/a.py"):
        code, out, err = run("list", "docs/review", path, cwd=self.root)
        self.assertEqual(code, 0, err)
        return {row.split(" | ")[0]: row for row in out.splitlines()}

    def test_an_unsettled_council_card_is_not_a_ruling(self):
        for name, head in (("deliberating", "status: deliberate\nverdict: ruled\nchoice: B"), ("unavailable", "status: done\nverdict: unavailable\nchoice: B"),
                           ("unchosen", "status: done\nverdict: ruled\nchoice:")):
            put(self.root, f"docs/council/{name}.md", f"---\n{head}\n---\n\nFor src/a.py consider Q9001 B.\n")
            self.assertNotIn(f"docs/council/{name}", self.rows(), name)
            self.assertEqual(run("show", f"docs/council/{name}", cwd=self.root)[0], 2, name)

    def test_only_a_line_recording_an_answer_is_joined(self):
        put(self.root, "docs/dev/later.md", "---\nstatus: done\n---\n\nQ9003 C was proposed.\nHis answer C to Q9003 was withdrawn.\n"
            "    quote: Q9003 C, no answer\nSee Q9003 C.\n")
        self.assertNotIn("Q9003 C", self.rows()["docs/council/parse-or-read"])
        put(self.root, "docs/dev/later.md", "---\nstatus: done\n---\n\nThe Captain did not answer C to question Q9003.\n")
        self.assertNotIn("Q9003 C", self.rows()["docs/council/parse-or-read"])
        put(self.root, "docs/dev/later.md", "---\nstatus: done\n---\n\nHis answer C to Progress question Q9003 stands.\n")
        self.assertIn("Q9003 C", self.rows()["docs/council/parse-or-read"])
        put(self.root, "docs/dev/later.md", "---\nstatus: done\n---\n\n    quote: Q9003 C\n")
        self.assertIn("Q9003 C", self.rows()["docs/council/parse-or-read"])

    def test_an_answer_phrase_does_not_run_past_a_second_answer(self):
        put(self.root, "docs/council/span.md", "---\ntitle: Span\nstatus: done\nverdict: ruled\nchoice: B\ndecided: 2026-01-08\n---\n\n"
            "For src/a.py consider Q9003 B and Q9003 C.\n")
        put(self.root, "docs/dev/span.md", "---\nstatus: done\n---\n\nHis answer C to the earlier question differs from his answer B to Q9003.\n"
            "His answer B to Q9003 stands.\n")
        rows = self.rows()
        self.assertIn("Q9003 B", rows["docs/council/span"])
        self.assertNotIn("Q9003 C", rows["docs/council/span"])

    def test_a_path_with_a_space_is_one_path(self):
        put(self.root, "docs/review/_archive/rv-space.md", "---\nstatus: closed\n---\n\nF1 | r | bug | src/a file.py:3 | `q` | fixed\n")
        self.assertIn("docs/review/rv-space/F1", self.rows("src/a file.py"))

    def test_a_learning_path_that_is_not_a_file_exits_2(self):
        (self.root / "LEARNING.md").unlink()
        put(self.root, "LEARNING.md/file", "x")
        git(self.root, "add", "-A")
        git(self.root, "commit", "-q", "-m", "folder")
        self.assertEqual(run("list", "docs/review", "src", cwd=self.root)[:2], (2, ""))

    def test_a_non_ascii_path_keeps_its_entry(self):
        put(self.root, "src/規格.md", "one\n")
        git(self.root, "add", "-A")
        git(self.root, "commit", "-q", "-m", "spec")
        sha = git(self.root, "rev-parse", "HEAD")
        put(self.root, "LEARNING.md", "# Learning\n\n# Entries\n\n" + entry("spec", 8, sha, HURT))
        git(self.root, "commit", "-q", "-am", "record")
        self.assertIn("docs/dev/spec", self.rows("src/規格.md"))

    def test_a_last_section_keeps_its_final_blank_line(self):
        card = self.root / "card.md"
        card.write_bytes((SECTION + "\n").encode())
        got = subprocess.check_output([sys.executable, "-B", str(SCRIPT), "section", str(card)], cwd=self.root)
        self.assertEqual(got, (SECTION + "\n").encode())

    def test_section_keeps_crlf(self):
        card = self.root / "card.md"
        body = SECTION.replace("\n", "\r\n").encode()
        card.write_bytes(b"## Scope\r\n" + body + b"## Notes\r\n")
        got = subprocess.check_output([sys.executable, "-B", str(SCRIPT), "section", str(card)], cwd=self.root)
        self.assertEqual(got, body)


class Unreadable(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp()).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)

    def test_a_trunk_with_no_commit_to_read_exits_2(self):
        pages(self.root)
        git(self.root, "init", "-q", "-b", "main", ".")
        self.assertEqual(run("list", "docs/review", "src", cwd=self.root)[:2], (2, ""))
        self.assertEqual(run("show", "docs/dev/alpha", cwd=self.root)[:2], (2, ""))

    def test_a_trunk_without_the_file_has_no_entries(self):
        pages(self.root)
        git(self.root, "init", "-q", "-b", "main", ".")
        git(self.root, "add", "-A")
        git(self.root, "commit", "-q", "-m", "pages")
        self.assertEqual(run("list", "docs/review", "src", cwd=self.root)[:2], (0, ""))

    def test_a_state_checkout_that_is_not_checked_out_exits_3(self):
        build(self.root)
        page = self.root / "docs/review/README.md"
        page.write_text(page.read_text().replace("state: $inline", "state: .spacedock-state"))
        self.assertEqual(run("list", "docs/review", "src", cwd=self.root)[:2], (3, ""))
        self.assertEqual(run("show", "docs/review/rv-1/F1", cwd=self.root)[:2], (3, ""))


NOTES = "## What solved what\n- a fixture\n\n## Learned\n- nothing\n\n## Next time\n- read the fixture first\n"


def anchor(slug, day, merge, friction, mistakes):
    return (f"## docs/dev/{slug} 2026-01-{day:02d}T10:00+00:00 {NUMBERS} pr={day} merge={merge}\n\n"
            f"## Friction\n{friction}\n\n## Mistakes\n{mistakes}\n\n" + NOTES)


class Anchors(unittest.TestCase):
    """A task's anchor is read for the files its merge commit changed, beside the entries of the book."""

    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp()).resolve()
        cls.addClassCleanup(shutil.rmtree, cls.root, True)
        plain, merged = build(cls.root)
        fault = "- Builder: trusted a stale base and built on it, so three tests failed before the base was merged in. "
        put(cls.root, "docs/dev/_archive/eta/learning.md", anchor("eta", 8, plain, "- nothing", fault * 3))
        put(cls.root, "docs/dev/_archive/eta.md", "---\ntitle: Eta task\nstatus: done\n---\n")
        put(cls.root, "docs/dev/theta/learning.md", anchor("theta", 9, merged, "- the walk was given one file only", "- nothing"))
        put(cls.root, "docs/dev/iota/learning.md", anchor("iota", 10, plain, "- nothing", "nothing"))
        put(cls.root, "docs/dev/kappa/learning.md", anchor("kappa", 11, "unknown", "- a friction with no merge commit", "- nothing"))
        put(cls.root, "docs/dev/alpha/learning.md", anchor("alpha", 12, plain, "- an anchor of a task the book already holds", "- nothing"))
        put(cls.root, "docs/dev/lambda/learning.md", "## Friction\n- an anchor with no numbers line\n")
        git(cls.root, "add", "-A")
        git(cls.root, "commit", "-q", "-m", "anchors")
        put(cls.root, "docs/dev/mu/learning.md", anchor("mu", 13, plain, "- an anchor nobody committed", "- nothing"))

    def rows(self, *paths):
        code, out, err = run("list", "docs/review", *paths, cwd=self.root)
        self.assertEqual(code, 0, err)
        return {line.split(" | ")[0]: line.split(" | ") for line in out.splitlines()}, [int(n) for n in re.findall(r"\d+", err)]

    def test_an_anchor_is_listed_for_a_file_its_merge_commit_changed_and_not_for_another(self):
        rows, _ = self.rows("src/a.py")
        self.assertEqual(rows["docs/dev/eta"][1:4], ["src/a.py", "Eta task", "docs/dev/_archive/eta.md"])
        self.assertNotIn("docs/dev/theta", rows)
        self.assertEqual(self.rows("src/lib")[0]["docs/dev/theta"][1], "src/lib/b.py")

    def test_the_line_holds_200_characters_of_each_section_that_says_something(self):
        name, text = self.rows("src/a.py")[0]["docs/dev/eta"][4].split(": ", 1)
        self.assertEqual((name, len(text)), ("Mistakes", 200))

    def test_what_says_nothing_or_cannot_be_read_is_left_out_and_counted(self):
        rows, unread = self.rows("src/a.py")
        self.assertEqual({"docs/dev/iota", "docs/dev/kappa", "docs/dev/lambda", "docs/dev/mu"} & set(rows), set())
        self.assertEqual(rows["docs/dev/alpha"][4], HURT[:200])
        self.assertEqual(unread[0], 5)

    def test_show_prints_the_anchor(self):
        code, out, _ = run("show", "docs/dev/eta", cwd=self.root)
        heads = [line for line in out.splitlines() if line.startswith("## ")]
        self.assertEqual((code, heads[0].split()[1], heads[1:3]), (0, "docs/dev/eta", ["## Friction", "## Mistakes"]))


if __name__ == "__main__":
    unittest.main()
