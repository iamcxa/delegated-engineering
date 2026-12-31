"""Run the review intake command against a local gh stand-in."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

SCRIPT = Path(__file__).with_name("pr_comments.py")


class Comments(unittest.TestCase):
    def test_null_users_are_listed_as_ghost_with_other_comments(self):
        replies = {
            "pulls/7": [{"head": "abcdef", "author": "ghost"}],
            "issues/7/comments": [
                {"id": 1, "user": None, "created_at": "1", "body": "issue note", "author_association": "MEMBER"},
                {"id": 4, "user": {"login": "alex"}, "created_at": "4", "body": "named note"},
                {"id": 5, "user": {"login": "ghost"}, "created_at": "5", "body": "author's own note"},
            ],
            "pulls/7/reviews": [
                {"id": 2, "user": None, "submitted_at": "2", "body": "review note", "commit_id": "abcdef"},
            ],
            "pulls/7/comments": [
                {"id": 3, "user": None, "created_at": "3", "body": "line note", "path": "app.py",
                 "line": 5, "author_association": "COLLABORATOR"},
            ],
        }
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            gh = root / "gh"
            gh.write_text('#!/bin/sh\nexec /bin/cat "${0%/*}/$3.jsonl"\n')
            gh.chmod(0o755)
            for endpoint, records in replies.items():
                path = root / "repos/o/r" / f"{endpoint}.jsonl"
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text("".join(json.dumps(record) + "\n" for record in records))
            result = subprocess.run([sys.executable, "-B", str(SCRIPT), "o/r", "7"], env=dict(os.environ, PATH=directory),
                                    capture_output=True, text=True, timeout=10)

        self.assertEqual(result.returncode, 0, result.stderr)
        # reader: workflows/review/workflow/README.md
        findings = [line.split(" | ")[1].split() for line in result.stdout.splitlines()[2:]]
        self.assertEqual(findings, [
            ["ghost", "comment:1", "on-head=unknown", "trusted"],
            ["ghost", "review:2", "on-head=yes", "outsider"],
            ["ghost", "line:3", "on-head=no", "trusted"],
            ["alex", "comment:4", "on-head=unknown", "outsider"],
        ])
