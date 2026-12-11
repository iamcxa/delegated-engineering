import runpy
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
pages = runpy.run_path(str(ROOT / "bin" / "de_pages.py"))


class AdoptedPagesAreGenerated(unittest.TestCase):
    def test_adopted_pages_are_generated(self):
        settings = pages["read_settings"](ROOT / pages["SETTINGS"])
        for workflow in pages["WORKFLOWS"]:
            with self.subTest(workflow=workflow):
                template = (ROOT / "workflows" / workflow / "workflow" / "README.md").read_text(encoding="utf-8")
                # The recorded version, not the manifest's: a release bumps the manifest before any page is rewritten.
                expected = pages["generate"](template, settings["state"], settings["extensions"].get(workflow),
                                             settings["version"])
                adopted = (ROOT / "docs" / workflow / "README.md").read_text(encoding="utf-8")
                self.assertEqual(adopted, expected, f"run `bin/de pages write .` for docs/{workflow}/README.md")
                self.assertEqual(pages["digest"](adopted), settings["pages"].get(workflow),
                                 f"{pages['SETTINGS']} records another docs/{workflow}/README.md")
