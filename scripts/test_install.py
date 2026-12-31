"""install.sh against fake `claude`, `codex` and `paseo` commands that record every call."""
import json
import os
import plistlib
import resource
import shlex
import shutil
import subprocess
import sys
import tempfile
import textwrap
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent.parent / "install.sh"
FAKE_PASEO = textwrap.dedent("""\
    #!/bin/bash
    echo "paseo $*" >> "$CALLS"
    case "$1 $2" in
      "plugin ls") [ -f "$LS_JSON" ] && cat "$LS_JSON" && exit 0; echo '[]'; exit 0 ;;
      "plugin update") [ -n "${FAIL_UPDATE:-}" ] && exit 1 ;;
      "plugin remove") if [ "$3" = watcher-activity ]; then rm -f "$CALLS.enabled"; fi ;;
      "plugin disable") if [ "$3" = watcher-activity ] && [ -f "$CALLS.enabled" ]; then echo false > "$CALLS.enabled"; fi ;;
      "plugin install") case "$3" in git:*:paseo-plugin) echo true > "$CALLS.enabled"; exit 0 ;; git:*) [ -n "${FAIL_GIT:-}" ] && exit 1 ;; *) [ -d "$3" ] || exit 1 ;; esac ;;
    esac
    exit 0
    """)


FAKE_CRONTAB = textwrap.dedent("""\
    #!/bin/bash
    echo "crontab $*" >> "$CALLS"
    case "$1" in
      -l) [ -n "${FAIL_CRONTAB:-}" ] && { echo "crontab: cannot read the table" >&2; exit 1; }
          [ -f "$CRONTAB" ] && cat "$CRONTAB" && exit 0; echo "no crontab for $USER" >&2; exit 1 ;;
      -) cat > "$CRONTAB" ;;
    esac
    """)


# The marketplace file names de-edge on `next` and de-next everywhere else; the Blueprint download is empty.
FAKE_CURL = textwrap.dedent("""\
    #!/bin/bash
    case "$*" in
      */missing/*) exit 22 ;;
      */next/.claude-plugin/*) echo '{"name": "de-edge"}' ;;
      */.claude-plugin/*) echo '{"name": "de-next"}' ;;
      *product-map/install.sh*) [ -n "${FAIL_BLUEPRINT:-}" ] && exit 18 ;;
    esac
    exit 0
    """)


FAKE_CODEX = textwrap.dedent("""\
    #!/bin/bash
    echo "codex $*" >> "$CALLS"
    state="${CODEX_HOME:-$HOME/.codex}/fake-codex"; mkdir -p "$state"
    name=de-next; case "$*" in *"--ref next"*|*de-edge*) name=de-edge ;; esac
    case "$1 $2 $3" in
      "plugin marketplace add")
        [ -n "${FAIL_CODEX:-}" ] && { echo "Error: no network" >&2; exit 1; }
        if [ -f "$state/$name.ref" ] && [ "$(cat "$state/$name.ref")" != "$6" ]; then
          echo "Error: marketplace '$name' is already added from a different source; remove it before adding this source" >&2; exit 1
        fi
        rm -f "$state/$name.local"; echo "$6" > "$state/$name.ref" ;;
      "plugin marketplace remove") rm -f "$state/$4.ref" ;;
      "plugin marketplace list")
        found=; for f in "$state"/*.ref "$state"/*.local; do [ -f "$f" ] || continue
          n=${f##*/}; source=https://github.com/iamcxa/delegated-engineering.git; [ "${f##*.}" = local ] && source=/a/local/folder
          found="$found${found:+,}{\\"name\\": \\"${n%.*}\\", \\"marketplaceSource\\": {\\"source\\": \\"$source\\"}}"; done
        echo "{\\"marketplaces\\": [$found]}" ;;
      "plugin marketplace upgrade")
        echo . >> "$state/upgrades"
        if [ "$(grep -c . "$state/upgrades")" -le "${CLONE_TIMEOUTS:-0}" ]; then
          echo "Failed to upgrade marketplace \\`$name\\`: git clone marketplace source timed out after 30s" >&2; exit 1
        fi
        echo "{\\"errors\\": [${UPGRADE_ERROR:-}]}" ;;
      "plugin list --json")
        entries=; for f in "$state"/*.installed; do [ -f "$f" ] && entries="$entries${entries:+,}{\\"pluginId\\": \\"$(cat "$f")\\", \\"enabled\\": ${ENABLED:-true}}"; done
        echo "{\\"installed\\": [$entries]}" ;;
      "plugin add "*)
        echo "$3" > "$state/$name.installed"
        path="${CODEX_HOME:-$HOME/.codex}/plugins/cache/$name/delegated-engineering/0.17.0"
        mkdir -p "$path/bin"; echo "${CODEX_FILES:-one}" > "$path/content"
        printf '#!/bin/bash\\necho "de@codex $*" >> "$CALLS"\\n' > "$path/bin/de"; chmod +x "$path/bin/de"
        echo "{\\"installedPath\\": \\"$path\\", \\"version\\": \\"0.17.0\\"}" ;;
      "plugin remove "*) rm -f "$state/$name.installed" ;;
    esac
    """)


FAKE_NODE = textwrap.dedent("""\
    #!/bin/bash
    [ "$1" = --version ] && echo "${NODE_VERSION:-v22.13.0}" && exit 0
    [ -z "${NODE_VERSION:-}" ]
    """)


def listing(identity, path):
    entry = {"id": "watch", "path": path, "enabled": True, "installation": {"identity": identity}}
    if identity["kind"] == "git":
        entry.update(source="git", remote=identity["remote"])
    return json.dumps([entry], indent=2)


class Install(unittest.TestCase):
    def run_script(self, ls=None, paseo=True, fail_git=False, extra=None, plugins=None,
                   markets=None, home=None, claude=True, codex=False, cwd=None, max_file=None, lacks=(), path=None):
        work = Path(tempfile.mkdtemp())
        self.addCleanup(subprocess.run, ["rm", "-rf", str(work)])
        bin_dir = work / "bin"
        bin_dir.mkdir()
        self.bin_dir = bin_dir
        (bin_dir / "launchctl").write_text('#!/bin/bash\necho "launchctl $*" >> "$CALLS"\n')
        (bin_dir / "crontab").write_text(FAKE_CRONTAB)
        (bin_dir / "uname").write_text('#!/bin/bash\necho "${FAKE_UNAME:-Darwin}"\n')
        if codex:
            (bin_dir / "codex").write_text(FAKE_CODEX)
        (bin_dir / "claude").write_text('#!/bin/bash\necho "claude $*" >> "$CALLS"\n'
                                        '[ -n "${FAIL_CLAUDE:-}" ] && [ "$1 $2" = "plugin install" ] && exit 1\n'
                                        '[ "$1 $2" = "plugin list" ] && cat "$PLUGINS"\n'
                                        '[ "$1 $2 $3" = "plugin marketplace list" ] && cat "$MARKETS"\n'
                                        'if [ "$1 $2 $3" = "plugin marketplace add" ] && [ -z "$NO_DECLARATION" ]; then\n'
                                        '  name=de-next\n'
                                        '  case "$4" in *#next) name=de-edge ;; esac\n'
                                        '  mkdir -p "${CLAUDE_CONFIG_DIR:-$HOME/.claude}"\n'
                                        '  printf \'{"extraKnownMarketplaces": {"%s": {}}}\\n\' "$name" > "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/settings.json"\n'
                                        'fi\n'
                                        'exit 0\n')
        (bin_dir / "curl").write_text(FAKE_CURL)
        (bin_dir / "node").write_text(FAKE_NODE)
        (bin_dir / "npm").write_text("#!/bin/bash\n")
        (work / "plugins.json").write_text(json.dumps(plugins or []))
        (work / "markets.json").write_text(json.dumps(markets or []))
        if not claude:
            (bin_dir / "claude").unlink()
        if paseo:
            (bin_dir / "paseo").write_text(FAKE_PASEO)
        if lacks:
            # Nothing but this folder is searched, so a tool the machine has can be missing.
            for name in ("git", "python3"):
                (bin_dir / name).write_text("#!/bin/bash\n")
            for name in lacks:
                (bin_dir / name).unlink()
        for tool in bin_dir.iterdir():
            tool.chmod(0o755)
        home = Path(home) if home else work / "home"
        home.mkdir(exist_ok=True)
        self.home = home
        env = {"PATH": str(bin_dir) if lacks else f"{bin_dir}:/usr/bin:/bin", "CALLS": str(work / "calls"), "LS_JSON": str(work / "ls.json"), "HOME": str(home),
               "CRONTAB": str(home / "crontab"),
               "PLUGINS": str(work / "plugins.json"), "MARKETS": str(work / "markets.json")}
        if path:
            env["PATH"] = f"{path}:{env['PATH']}"
        self.env = env
        if ls is not None:
            (work / "ls.json").write_text(ls + "\n")
        env.update(extra or {})
        if fail_git:
            env["FAIL_GIT"] = "1"
        limit = None
        if max_file:
            limit = lambda: resource.setrlimit(resource.RLIMIT_FSIZE, (max_file, max_file))
        run = subprocess.run(["/bin/bash", str(SCRIPT)], env=env, cwd=cwd, capture_output=True, text=True,
                             preexec_fn=limit)
        calls = (work / "calls").read_text().splitlines() if (work / "calls").exists() else []
        self.calls = calls
        return run, [c for c in calls if c.startswith("paseo") and " ls " not in c and " logs " not in c]

    def installed(self, scope, project=None):
        """A plugin install whose `bin/de` records the arguments it is run with."""
        path = Path(tempfile.mkdtemp())
        self.addCleanup(subprocess.run, ["rm", "-rf", str(path)])
        (path / "bin").mkdir()
        (path / "bin/de").write_text(f'#!/bin/bash\necho "de@{scope} $*" >> "$CALLS"\nexit "${{DE_EXIT:-0}}"\n')
        (path / "bin/de").chmod(0o755)
        entry = {"id": "delegated-engineering@de-next", "scope": scope, "installPath": str(path)}
        return entry if project is None else {**entry, "projectPath": str(project)}

    def de_calls(self):
        return [c for c in self.calls if c.startswith("de@")]

    def test_the_user_install_writes_the_pages_of_the_project(self):
        folder = self.project()
        link = folder.parent / f"{folder.name}-link"
        link.symlink_to(folder)
        self.addCleanup(link.unlink)
        elsewhere = self.installed("project", self.project())
        run, _ = self.run_script(extra={"DE_PROJECT": str(link)}, plugins=[elsewhere, self.installed("user")])
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertIn(["claude", "plugin", "update", "--scope", "user", "delegated-engineering@de-next"],
                      [call.split() for call in self.calls])
        self.assertEqual(self.de_calls(), [f"de@user pages write {folder}"])

    def test_a_project_install_in_that_project_stops_before_any_page(self):
        folder = self.project()
        run, calls = self.run_script(extra={"DE_PROJECT": str(folder)},
                                     plugins=[self.installed("user"), self.installed("project", folder)])
        self.assertEqual(run.returncode, 1)
        command = run.stderr.strip().split(": ")[-1].split()
        self.assertEqual(command, ["cd", str(folder), "&&", "claude", "plugin", "uninstall",
                                   "delegated-engineering@de-next", "--scope", "project"])
        self.assertEqual((self.de_calls(), calls), ([], []))

    def test_a_refused_page_fails_the_install(self):
        run, _ = self.run_script(extra={"DE_PROJECT": str(self.project()), "DE_EXIT": "2"},
                                 plugins=[self.installed("user")])
        self.assertEqual(run.returncode, 2)

    def test_without_a_user_install_no_page_is_written(self):
        run, _ = self.run_script(extra={"DE_PROJECT": str(self.project())})
        self.assertEqual(run.returncode, 1)
        self.assertIn("user-scope", run.stderr)

    def test_without_de_project_no_page_is_written(self):
        run, _ = self.run_script(plugins=[self.installed("user")])
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(self.de_calls(), [])

    def marketplace_calls(self):
        return [c for c in self.calls if c.startswith("claude plugin marketplace") and " list" not in c]

    def test_a_ref_registered_at_another_source_is_removed_and_added_at_the_ref(self):
        run, _ = self.run_script(extra={"DE_REF": "v0.6.0"}, markets=[
            {"name": "de-next", "source": "github", "repo": "iamcxa/delegated-engineering", "ref": "v0.5.0"}])
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(self.marketplace_calls(), [
            "claude plugin marketplace remove de-next",
            "claude plugin marketplace add iamcxa/delegated-engineering#v0.6.0",
            "claude plugin marketplace update de-next"])

    def test_an_unpinned_registration_is_replaced_by_the_ref(self):
        run, _ = self.run_script(extra={"DE_REF": "v0.6.0"}, markets=[
            {"name": "de-next", "source": "github", "repo": "iamcxa/delegated-engineering"}])
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(self.marketplace_calls()[:2], [
            "claude plugin marketplace remove de-next",
            "claude plugin marketplace add iamcxa/delegated-engineering#v0.6.0"])

    def test_the_same_source_removes_nothing(self):
        run, _ = self.run_script(extra={"DE_REF": "v0.6.0"}, markets=[
            {"name": "de-next", "source": "github", "repo": "iamcxa/delegated-engineering", "ref": "v0.6.0"}])
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(self.marketplace_calls(), [
            "claude plugin marketplace add iamcxa/delegated-engineering#v0.6.0",
            "claude plugin marketplace update de-next"])

    def test_a_ref_with_nothing_registered_adds_it_pinned(self):
        run, _ = self.run_script(extra={"DE_REF": "v0.6.0"})
        self.assertEqual(run.returncode, 0, run.stderr)
        verb, source = "add", "iamcxa/delegated-engineering#v0.6.0"
        self.assertEqual(self.marketplace_calls()[0], f"claude plugin marketplace {verb} {source}")
        self.assertFalse([c for c in self.calls if c.split()[:3] == ["claude", "plugin", "marketplace"] and "remove" in c.split()])

    def test_default_channel_moves_the_default_branch_registration_to_stable(self):
        run, _ = self.run_script(markets=[
            {"name": "de-next", "source": "github", "repo": "iamcxa/delegated-engineering"}])
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(self.marketplace_calls(), [
            "claude plugin marketplace remove de-next",
            "claude plugin marketplace add iamcxa/delegated-engineering#stable",
            "claude plugin marketplace update de-next"])

    def test_edge_turns_auto_update_on_for_de_edge_in_user_settings(self):
        config = Path(tempfile.mkdtemp())
        self.addCleanup(subprocess.run, ["rm", "-rf", str(config)])
        run, _ = self.run_script(extra={"DE_CHANNEL": "edge", "CLAUDE_CONFIG_DIR": str(config)})
        self.assertEqual(run.returncode, 0, run.stderr)
        settings = json.loads((config / "settings.json").read_text())
        self.assertEqual(settings["extraKnownMarketplaces"]["de-edge"], {"autoUpdate": True})

    def test_edge_fails_when_de_edge_is_not_declared_in_user_settings(self):
        config = Path(tempfile.mkdtemp())
        self.addCleanup(subprocess.run, ["rm", "-rf", str(config)])
        run, _ = self.run_script(extra={"DE_CHANNEL": "edge", "CLAUDE_CONFIG_DIR": str(config), "NO_DECLARATION": "1"})
        self.assertNotEqual(run.returncode, 0)
        self.assertFalse((config / "settings.json").exists())

    def test_stable_leaves_auto_update_off(self):
        config = Path(tempfile.mkdtemp())
        self.addCleanup(subprocess.run, ["rm", "-rf", str(config)])
        run, _ = self.run_script(extra={"CLAUDE_CONFIG_DIR": str(config)})
        self.assertEqual(run.returncode, 0, run.stderr)
        settings = json.loads((config / "settings.json").read_text())
        self.assertIn("de-next", settings["extraKnownMarketplaces"])
        self.assertNotIn("autoUpdate", settings["extraKnownMarketplaces"]["de-next"])

    def test_edge_installs_the_edge_plugin_and_uses_its_pages(self):
        folder = self.project()
        edge = self.installed("user")
        edge["id"] = "delegated-engineering@de-edge"
        run, _ = self.run_script(extra={"DE_CHANNEL": "edge", "DE_PROJECT": str(folder)}, plugins=[edge])
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(self.marketplace_calls(), [
            "claude plugin marketplace add iamcxa/delegated-engineering#next",
            "claude plugin marketplace update de-edge"])
        self.assertIn(["claude", "plugin", "install", "delegated-engineering@de-edge"],
                      [c.split() for c in self.calls])
        self.assertEqual(self.de_calls(), [f"de@user pages write {folder.resolve()}"])

    def test_with_both_channels_installed_only_the_other_user_install_is_removed(self):
        stable = "delegated-engineering@de-next"
        edge = "delegated-engineering@de-edge"
        plugins = [{"id": plugin, "scope": scope} for plugin in (stable, edge) for scope in ("user", "project")]
        for channel, selected, other in (("stable", stable, edge), ("edge", edge, stable)):
            with self.subTest(channel=channel):
                run, _ = self.run_script(extra={"DE_CHANNEL": channel}, plugins=plugins)
                self.assertEqual(run.returncode, 0, run.stderr)
                actions = [call.split()[2:] for call in self.calls if call.startswith("claude plugin ")]
                installs = [args for args in actions if args[0] in ("install", "uninstall")]
                self.assertEqual(installs, [["install", selected], ["uninstall", other, "--scope", "user"]])

    def test_a_project_only_install_of_the_other_channel_is_left_in_place(self):
        run, _ = self.run_script(plugins=[{"id": "delegated-engineering@de-edge", "scope": "project"}])
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertFalse([call for call in self.calls if call.split()[:3] == ["claude", "plugin", "uninstall"]])

    def former_panel(self, remote="https://github.com/iamcxa/delegated-engineering.git", revision="a" * 40):
        identity = {"kind": "git", "remote": remote, "pluginPath": "paseo-plugin"}
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        client = Path(folder.name) / "client"
        client.mkdir()
        (client / "panel.tsx").touch()
        old = json.loads(listing(identity, folder.name))[0]
        old["id"] = "watcher-activity"
        old["installation"]["currentRevision"] = revision
        return old

    def test_editor_only_survives_install_update_and_failed_update(self):
        for source in ("git", "directory"):
            editor = self.former_panel()
            client = Path(editor["path"]) / "client"
            (client / "panel.tsx").unlink()
            (client / "flow.tsx").touch()
            if source == "directory":
                editor = json.loads(listing({"kind": source, "path": editor["path"]}, editor["path"]))[0]
                editor["id"] = "watcher-activity"
            watch = json.loads(listing({"kind": "git", "remote": "https://github.com/iamcxa/delegated-engineering.git",
                                        "pluginPath": "watch-plugin"}, "/demo/watch"))[0]
            for action in ("install", "update", "failed update"):
                with self.subTest(source=source, action=action):
                    first = action == "install"
                    fail = action == "failed update"
                    rows = [editor] if first else [editor, watch]
                    run, calls = self.run_script(json.dumps(rows), extra={"FAIL_UPDATE": "1"} if fail else {})
                    expected = ["install", "git:iamcxa/delegated-engineering:watch-plugin"] if first else ["update", "watch", "--yes"]
                    self.assertEqual([shlex.split(call) for call in calls], [["paseo", "plugin", *expected]])
                    self.assertEqual(run.returncode, int(fail), run.stderr)

    def test_unreadable_plugin_path_keeps_the_old_source_checks(self):
        old = self.former_panel()
        old["path"] = str(Path(old["path"]) / "missing")
        run, calls = self.run_script(json.dumps([old]))
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(shlex.split(calls[0]), ["paseo", "plugin", "remove", old["id"]])
        old["installation"]["identity"]["kind"] = "directory"
        run, calls = self.run_script(json.dumps([old]))
        self.assertNotEqual(run.returncode, 0)
        self.assertEqual(calls, [])

    def test_old_panel_is_removed_before_watch_is_installed(self):
        run, calls = self.run_script(json.dumps([self.former_panel()]), extra={"DE_REF": "trial"})
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(calls, ["paseo plugin remove watcher-activity",
                                 "paseo plugin install git:iamcxa/delegated-engineering:watch-plugin --ref trial"])

    def test_failed_watch_move_restores_the_recorded_commit_and_prints_it(self):
        old = self.former_panel(revision=None)
        old.update(commit="b" * 40, ref="moving")
        run, calls = self.run_script(json.dumps([old]), fail_git=True)
        restore = "paseo plugin install git:iamcxa/delegated-engineering:paseo-plugin --ref " + old["commit"]
        self.assertNotEqual(run.returncode, 0)
        self.assertIn(restore, run.stderr.splitlines())
        self.assertEqual(calls[-1], restore)

    def test_failed_watch_install_restores_both_previous_plugins(self):
        with tempfile.TemporaryDirectory() as folder:
            local = json.loads(listing({"kind": "directory", "path": folder}, folder))[0]
            old = self.former_panel()
            run, calls = self.run_script(json.dumps([old, local]), fail_git=True)
            self.assertNotEqual(run.returncode, 0)
            self.assertCountEqual(calls[-2:], [
                "paseo plugin install git:iamcxa/delegated-engineering:paseo-plugin --ref " + "a" * 40,
                f"paseo plugin install {folder}"])

    def test_missing_watch_folder_leaves_both_plugins_alone(self):
        local = {"id": "watch", "source": "directory"}
        run, calls = self.run_script(json.dumps([self.former_panel(), local]))
        self.assertNotEqual(run.returncode, 0)
        self.assertEqual(calls, [])
        words = run.stderr.split()
        start = words.index("paseo")
        self.assertEqual(words[start:start + 4], ["paseo", "plugin", "remove", local["id"]])

    def test_failed_watch_install_disables_the_restored_disabled_plugin(self):
        old = dict(self.former_panel(), enabled=False)
        run, calls = self.run_script(json.dumps([old]), fail_git=True)
        self.assertNotEqual(run.returncode, 0)
        self.assertEqual(shlex.split(calls[-2]), ["paseo", "plugin", "install",
                                                 "git:iamcxa/delegated-engineering:paseo-plugin",
                                                 "--ref", old["installation"]["currentRevision"]])
        self.assertEqual(shlex.split(calls[-1]), ["paseo", "plugin", "disable", old["id"]])
        self.assertIn(calls[-1], run.stderr.splitlines())
        self.assertIs(json.loads(Path(self.env["CALLS"] + ".enabled").read_text()), False)

    def test_non_json_plugin_list_stops_in_one_line(self):
        # Use the test interpreter directly. The system launcher can add sandbox warnings to stderr.
        with tempfile.TemporaryDirectory() as tools:
            (Path(tools) / "python3").symlink_to(sys.executable)
            run, calls = self.run_script("unavailable", path=tools)
        self.assertNotEqual(run.returncode, 0)
        self.assertEqual(calls, [])
        self.assertEqual(len(run.stderr.strip().splitlines()), 1)

    def test_foreign_panel_is_left_alone_without_installing_a_second_pane(self):
        for old in [self.former_panel("https://example.org/another.git"), {"id": "watcher-activity", "path": "/demo"}]:
            run, calls = self.run_script(json.dumps([old]))
            self.assertEqual(calls, [])
            self.assertNotEqual(run.returncode, 0)
            words = run.stderr.split()
            start = words.index("paseo")
            self.assertEqual(words[start:start + 4], ["paseo", "plugin", "remove", old["id"]])

    def test_without_a_restore_revision_or_a_readable_list_nothing_is_removed_or_installed(self):
        for data in [json.dumps([self.former_panel(revision=None)]), "null"]:
            run, calls = self.run_script(data)
            self.assertNotEqual(run.returncode, 0)
            self.assertEqual(calls, [])

    def test_no_panel_installs_from_github(self):
        run, calls = self.run_script()
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(calls, ["paseo plugin install git:iamcxa/delegated-engineering:watch-plugin"])

    def test_a_local_folder_named_like_the_repository_is_replaced(self):
        folder = Path(tempfile.mkdtemp()) / "src/github.com/iamcxa/delegated-engineering/watch-plugin"
        folder.mkdir(parents=True)
        self.addCleanup(subprocess.run, ["rm", "-rf", str(folder.parents[3])])
        folder = str(folder)
        run, calls = self.run_script(listing({"kind": "directory", "path": folder}, folder))
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(calls, ["paseo plugin remove watch",
                                 "paseo plugin install git:iamcxa/delegated-engineering:watch-plugin"])

    def test_a_github_install_is_updated(self):
        identity = {"kind": "git", "remote": "https://github.com/iamcxa/delegated-engineering.git", "pluginPath": "watch-plugin"}
        run, calls = self.run_script(listing(identity, "/home/.paseo/plugins/watch/x/checkout/watch-plugin"))
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(calls, ["paseo plugin update watch --yes"])

    def test_a_failed_github_install_puts_the_local_panel_back(self):
        folder = tempfile.mkdtemp()
        self.addCleanup(subprocess.run, ["rm", "-rf", folder])
        run, calls = self.run_script(listing({"kind": "directory", "path": folder}, folder), fail_git=True)
        self.assertEqual(run.returncode, 1)
        self.assertEqual(calls, ["paseo plugin remove watch",
                                 "paseo plugin install git:iamcxa/delegated-engineering:watch-plugin",
                                 f"paseo plugin install {folder}"])

    def test_a_failed_github_install_puts_back_a_folder_whose_name_has_quotes(self):
        folder = Path(tempfile.mkdtemp()) / 'local "panel"'
        folder.mkdir()
        self.addCleanup(subprocess.run, ["rm", "-rf", str(folder.parent)])
        run, calls = self.run_script(listing({"kind": "directory", "path": str(folder)}, str(folder)), fail_git=True)
        self.assertEqual(run.returncode, 1)
        self.assertEqual(calls[-1], f"paseo plugin install {folder}")

    def test_a_folder_name_it_cannot_read_back_is_left_in_place(self):
        folder = Path(tempfile.mkdtemp()) / "local\tpanel"
        folder.mkdir()
        self.addCleanup(subprocess.run, ["rm", "-rf", str(folder.parent)])
        run, calls = self.run_script(listing({"kind": "directory", "path": str(folder)}, str(folder)), fail_git=True)
        self.assertEqual(run.returncode, 1)
        self.assertEqual(calls, [])

    def test_a_tab_name_is_not_read_as_a_folder_spelled_with_backslash_t(self):
        parent = Path(tempfile.mkdtemp())
        self.addCleanup(subprocess.run, ["rm", "-rf", str(parent)])
        (parent / "a\tb").mkdir()
        (parent / "a\\tb").mkdir()
        folder = str(parent / "a\tb")
        run, calls = self.run_script(listing({"kind": "directory", "path": folder}, folder), fail_git=True)
        self.assertEqual(run.returncode, 1)
        self.assertEqual(calls, [])

    def test_a_folder_named_with_a_literal_backslash_t_is_replaced(self):
        folder = Path(tempfile.mkdtemp()) / "a\\tb"
        folder.mkdir()
        self.addCleanup(subprocess.run, ["rm", "-rf", str(folder.parent)])
        run, calls = self.run_script(listing({"kind": "directory", "path": str(folder)}, str(folder)), fail_git=True)
        self.assertEqual(run.returncode, 1)
        self.assertEqual(calls[-1], f"paseo plugin install {folder}")

    def test_without_paseo_only_the_claude_plugin_is_installed(self):
        run, calls = self.run_script(paseo=False)
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertIn("Paseo is not on PATH", run.stdout)
        self.assertEqual(calls, [])

    LABEL = "com.iamcxa.delegated-engineering.edge-update"
    TAG = "de-edge-update-timer"

    def shared_home(self):
        home = Path(tempfile.mkdtemp())
        self.addCleanup(subprocess.run, ["rm", "-rf", str(home)])
        return home

    @staticmethod
    def launch_agents(home):
        return sorted((home / "Library/LaunchAgents").glob("*.plist"))

    def timer_plist(self, home):
        files = self.launch_agents(home)
        self.assertEqual(len(files), 1, files)
        return files[0], plistlib.loads(files[0].read_bytes())

    def launchctl_calls(self):
        return [c for c in self.calls if c.startswith("launchctl ")]

    def test_edge_installs_one_hourly_launch_agent_that_runs_both_updates(self):
        run, _ = self.run_script(extra={"DE_CHANNEL": "edge"})
        self.assertEqual(run.returncode, 0, run.stderr)
        path, plist = self.timer_plist(self.home)
        self.assertEqual(plist["Label"], self.LABEL)
        self.assertEqual(plist["StartInterval"], 3600)
        self.assertEqual(plist["ProgramArguments"][:2], ["/bin/sh", "-c"])
        job = plist["ProgramArguments"][2]
        claude = self.bin_dir / "claude"
        self.assertIn(f"{claude} plugin marketplace update de-edge 2>&1", job)
        self.assertIn(f"{claude} plugin update delegated-engineering@de-edge --scope user 2>&1", job)
        self.assertEqual(self.launchctl_calls(), [f"launchctl bootout gui/{os.getuid()}/{self.LABEL}",
                                                  f"launchctl bootstrap gui/{os.getuid()} {path}"])
        self.assertIn(f"Edge update timer: hourly, log {self.home}/Library/Logs/delegated-engineering-edge-update.log", run.stdout)

    @unittest.skipUnless(shutil.which("plutil"), "plutil is macOS only")
    def test_the_timer_plist_passes_plutil_lint(self):
        self.run_script(extra={"DE_CHANNEL": "edge"})
        path, _ = self.timer_plist(self.home)
        lint = subprocess.run(["plutil", "-lint", str(path)], capture_output=True, text=True)
        self.assertEqual(lint.returncode, 0, lint.stdout + lint.stderr)

    def test_a_second_edge_install_replaces_the_timer_and_keeps_one(self):
        home = self.shared_home()
        self.run_script(extra={"DE_CHANNEL": "edge"}, home=home)
        run, _ = self.run_script(extra={"DE_CHANNEL": "edge"}, home=home)
        self.assertEqual(run.returncode, 0, run.stderr)
        self.timer_plist(home)
        self.assertEqual([c.split()[1] for c in self.launchctl_calls()], ["bootout", "bootstrap"])

    def test_a_stable_install_removes_the_timer(self):
        home = self.shared_home()
        self.run_script(extra={"DE_CHANNEL": "edge"}, home=home)
        run, _ = self.run_script(home=home)
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(self.launch_agents(home), [])
        self.assertEqual([c.split()[1] for c in self.launchctl_calls()], ["bootout"])

    def test_a_stable_install_with_no_timer_touches_no_launchctl(self):
        run, _ = self.run_script()
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(self.launchctl_calls(), [])

    def test_the_printed_removal_command_removes_the_launch_agent(self):
        home = self.shared_home()
        run, _ = self.run_script(extra={"DE_CHANNEL": "edge"}, home=home)
        line = next(l for l in run.stdout.splitlines() if l.startswith("To remove the timer by hand: "))
        command = line[len("To remove the timer by hand: "):]
        self.assertEqual(len(self.launch_agents(home)), 1)
        removal = subprocess.run(["/bin/bash", "-c", command], env=self.env, capture_output=True, text=True)
        self.assertEqual(removal.returncode, 0, removal.stderr)
        self.assertEqual(self.launch_agents(home), [])

    def test_the_timer_job_runs_both_updates_in_order_from_a_bare_environment(self):
        home = self.shared_home()
        self.run_script(extra={"DE_CHANNEL": "edge"}, home=home)
        _, plist = self.timer_plist(home)
        calls = home / "job-calls"
        job = subprocess.run(["/bin/sh", "-c", plist["ProgramArguments"][2]],
                             env={"PATH": "/usr/bin:/bin", "HOME": str(home), "CALLS": str(calls)},
                             capture_output=True, text=True)
        self.assertEqual(job.returncode, 0, job.stderr)
        self.assertEqual(calls.read_text().splitlines(), [
            "claude plugin marketplace update de-edge",
            "claude plugin update delegated-engineering@de-edge --scope user"])

    def test_linux_edge_installs_one_tagged_crontab_line_and_a_rerun_keeps_one(self):
        home = self.shared_home()
        linux = {"DE_CHANNEL": "edge", "FAKE_UNAME": "Linux"}
        self.run_script(extra=linux, home=home)
        run, _ = self.run_script(extra=linux, home=home)
        self.assertEqual(run.returncode, 0, run.stderr)
        lines = [line for line in (home / "crontab").read_text().splitlines() if line.strip()]
        self.assertEqual(len(lines), 1, lines)
        self.assertTrue(lines[0].startswith("0 * * * * /bin/sh -c "), lines[0])
        self.assertIn(f" {self.TAG} >> ", lines[0])
        self.assertEqual(self.launchctl_calls(), [])

    def test_linux_stable_removes_the_tagged_line_and_keeps_other_entries(self):
        home = self.shared_home()
        (home / "crontab").write_text("MAILTO=me@example.invalid\n")
        linux = {"FAKE_UNAME": "Linux"}
        self.run_script(extra={**linux, "DE_CHANNEL": "edge"}, home=home)
        self.assertIn(self.TAG, (home / "crontab").read_text())
        run, _ = self.run_script(extra=linux, home=home)
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual((home / "crontab").read_text(), "MAILTO=me@example.invalid\n")

    def test_the_printed_linux_removal_command_removes_the_tagged_line(self):
        home = self.shared_home()
        run, _ = self.run_script(extra={"DE_CHANNEL": "edge", "FAKE_UNAME": "Linux"}, home=home)
        line = next(l for l in run.stdout.splitlines() if l.startswith("To remove the timer by hand: "))
        removal = subprocess.run(["/bin/bash", "-c", line[len("To remove the timer by hand: "):]],
                                 env=self.env, capture_output=True, text=True)
        self.assertEqual(removal.returncode, 0, removal.stderr)
        self.assertNotIn(self.TAG, (home / "crontab").read_text())

    def said(self, run, side):
        """The words of every report line one side printed."""
        return [word.strip(".,;") for line in run.stdout.splitlines() if line.startswith(f"{side}:")
                for word in line.split()]

    @staticmethod
    def failed(run):
        """The sides the closing line names."""
        (line,) = [l for l in run.stderr.splitlines() if l.startswith("Failed:")]
        return line.removeprefix("Failed:").split(".")[0].strip().split(" and ")

    def argv(self):
        return [call.split() for call in self.calls]

    def codex_calls(self):
        return [c for c in self.calls if c.startswith("codex ") and " list " not in c]

    ADD = "codex plugin marketplace add iamcxa/delegated-engineering --ref stable --json"

    def test_with_only_codex_it_installs_for_codex_and_skips_claude(self):
        run, _ = self.run_script(claude=False, codex=True)
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(self.codex_calls(), [
            self.ADD,
            "codex plugin marketplace upgrade de-next --json",
            "codex plugin add delegated-engineering@de-next --json"])
        self.assertIn("skipped", self.said(run, "Claude Code"))
        self.assertIn("installed", self.said(run, "Codex"))

    def test_with_only_claude_it_says_codex_was_skipped(self):
        run, _ = self.run_script()
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertIn("installed", self.said(run, "Claude Code"))
        self.assertIn("skipped", self.said(run, "Codex"))

    def test_with_both_it_installs_for_both(self):
        run, _ = self.run_script(codex=True)
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertIn("claude plugin install delegated-engineering@de-next".split(), self.argv())
        self.assertIn("codex plugin add delegated-engineering@de-next --json".split(), self.argv())
        self.assertIn("installed", self.said(run, "Claude Code"))
        self.assertIn("installed", self.said(run, "Codex"))

    def test_with_neither_one_line_names_both_and_nothing_runs(self):
        run, _ = self.run_script(claude=False)
        self.assertEqual(run.returncode, 1)
        (line,) = run.stderr.splitlines()
        self.assertIn("(claude)", line)
        self.assertIn("(codex)", line)
        self.assertEqual(self.calls, [])

    def test_a_failed_claude_side_still_installs_codex_and_fails_by_name(self):
        run, calls = self.run_script(codex=True, extra={"FAIL_CLAUDE": "1"})
        self.assertEqual(run.returncode, 1)
        self.assertIn("codex plugin add delegated-engineering@de-next --json".split(), self.argv())
        self.assertEqual(calls, ["paseo plugin install git:iamcxa/delegated-engineering:watch-plugin"])
        self.assertEqual(self.failed(run), ["Claude Code"])

    def test_a_failed_codex_side_keeps_claude_and_fails_by_name(self):
        for extra in ({"FAIL_CODEX": "1"}, {"UPGRADE_ERROR": '"no network"'}):
            with self.subTest(extra=extra):
                run, calls = self.run_script(codex=True, extra=extra)
                self.assertEqual(run.returncode, 1)
                self.assertIn("claude plugin update --scope user delegated-engineering@de-next".split(), self.argv())
                self.assertNotIn("codex plugin add delegated-engineering@de-next --json".split(), self.argv())
                self.assertEqual(len(calls), 1)
                self.assertEqual(self.failed(run), ["Codex"])

    def test_a_missing_tool_is_named_and_nothing_runs(self):
        for tool in ("git", "node", "npm", "python3", "curl"):
            run, _ = self.run_script(codex=True, lacks=(tool,))
            self.assertEqual(run.returncode, 1)
            self.assertIn(tool, run.stderr.replace(".", " ").split())
            self.assertEqual(self.calls, [])

    def test_an_old_node_is_refused_before_anything_runs(self):
        run, _ = self.run_script(codex=True, extra={"NODE_VERSION": "v20.1.0"})
        self.assertEqual(run.returncode, 1)
        self.assertIn("v20.1.0", run.stderr)
        self.assertEqual(self.calls, [])

    def upgrades(self):
        return sum(c.split()[:4] == ["codex", "plugin", "marketplace", "upgrade"] for c in self.calls)

    def test_one_codex_clone_timeout_is_retried_and_the_install_completes(self):
        run, _ = self.run_script(claude=False, codex=True, extra={"CLONE_TIMEOUTS": "1"})
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(self.upgrades(), 2)
        self.assertIn("30", run.stderr.split())

    def test_a_second_codex_clone_timeout_fails_the_run(self):
        run, _ = self.run_script(claude=False, codex=True, extra={"CLONE_TIMEOUTS": "2"})
        self.assertEqual(run.returncode, 1)
        self.assertEqual(self.upgrades(), 2)

    def test_another_codex_upgrade_failure_is_not_retried(self):
        run, _ = self.run_script(claude=False, codex=True, extra={"UPGRADE_ERROR": '"no network"'})
        self.assertEqual(run.returncode, 1)
        self.assertEqual(self.upgrades(), 1)

    def suggested(self, run):
        """The command inside the brackets of the closing request."""
        (line,) = [l for l in run.stdout.splitlines() if l.startswith("Ask")]
        return line.split("(")[1].split(")")[0]

    def launcher(self, folder):
        (folder / "blueprint").write_text("#!/bin/bash\n")
        (folder / "blueprint").chmod(0o755)

    def test_the_closing_request_names_blueprint_when_it_is_on_path(self):
        folder = self.project()
        self.launcher(folder)
        run, _ = self.run_script(extra={"BLUEPRINT_BIN": str(folder)}, path=folder)
        self.assertEqual(self.suggested(run).split(), ["blueprint", "--help"])

    def test_off_path_the_closing_command_runs_as_printed(self):
        folder = self.project() / "my bin"
        folder.mkdir()
        self.launcher(folder)
        run, _ = self.run_script(extra={"BLUEPRINT_BIN": str(folder)})
        command = self.suggested(run)
        again = subprocess.run(["/bin/bash", "-c", command], env={"PATH": "/usr/bin:/bin"}, cwd="/",
                               capture_output=True, text=True)
        self.assertEqual(again.returncode, 0, again.stderr)

    def test_a_second_run_says_nothing_changed(self):
        home = self.shared_home()
        plugins = [{**self.installed("user"), "version": "0.17.0"}]
        self.run_script(codex=True, plugins=plugins, home=home)
        run, _ = self.run_script(codex=True, plugins=plugins, home=home)
        self.assertEqual(run.returncode, 0, run.stderr)
        for side in ("Claude Code", "Codex"):
            self.assertIn("nothing", self.said(run, side))

    def test_codex_files_that_change_under_one_version_are_an_update(self):
        home = self.shared_home()
        self.run_script(claude=False, codex=True, home=home)
        run, _ = self.run_script(claude=False, codex=True, home=home, extra={"CODEX_FILES": "two"})
        self.assertIn("updated", self.said(run, "Codex"))
        self.assertNotIn("nothing", self.said(run, "Codex"))

    def test_codex_follows_the_channel_and_says_it_has_no_automatic_update(self):
        home = self.shared_home()
        self.run_script(claude=False, codex=True, home=home)
        run, _ = self.run_script(claude=False, codex=True, home=home, extra={"DE_CHANNEL": "edge"})
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(self.codex_calls()[0].split(),
                         "codex plugin marketplace add iamcxa/delegated-engineering --ref next --json".split())
        self.assertIn("codex plugin remove delegated-engineering@de-next".split(), self.argv())
        self.assertIn("automatic", self.said(run, "Codex"))
        self.assertEqual(self.launch_agents(home), [])

    def test_codex_at_another_ref_is_left_alone_and_the_printed_lines_replace_it(self):
        home = self.shared_home()
        self.run_script(claude=False, codex=True, home=home)
        run, _ = self.run_script(claude=False, codex=True, home=home, extra={"DE_REF": "v0.6.0"})
        self.assertEqual(run.returncode, 1)
        self.assertEqual(self.failed(run), ["Codex"])
        self.assertEqual(self.codex_calls(), [self.ADD.replace("stable", "v0.6.0")])
        printed = [line.strip() for line in run.stderr.splitlines() if line.startswith("  ")]
        self.assertEqual(printed[0].split(), "codex plugin marketplace remove de-next".split())
        env = {name: value for name, value in self.env.items() if name != "DE_REF"}
        for line in printed:
            again = subprocess.run(["/bin/bash", "-c", line], env=env, cwd=home, capture_output=True, text=True)
            self.assertEqual(again.returncode, 0, again.stderr)
        self.assertEqual((home / ".codex/fake-codex/de-next.ref").read_text().split(), ["v0.6.0"])

    def test_codex_registered_from_a_local_folder_is_read_and_never_written(self):
        home = self.shared_home()
        record = home / ".codex/fake-codex/de-next.local"
        record.parent.mkdir(parents=True)
        record.write_text("note = keep me\n")
        before = record.read_bytes()
        run, _ = self.run_script(claude=False, codex=True, home=home)
        self.assertEqual(run.returncode, 1)
        self.assertEqual(self.codex_calls(), [])
        self.assertEqual(record.read_bytes(), before)

    def test_printed_lines_act_on_the_profiles_the_run_used(self):
        home = self.shared_home()
        first, second = home / "first profile", home / "second profile"
        for profile in (first, second):
            self.run_script(claude=False, codex=True, home=home, extra={"CODEX_HOME": str(profile)})
        config = home / "claude profile"
        run, _ = self.run_script(codex=True, home=home,
                                 extra={"CODEX_HOME": str(second), "CLAUDE_CONFIG_DIR": str(config), "DE_REF": "v0.6.0"},
                                 markets=[{"name": "de-next", "repo": "iamcxa/delegated-engineering", "ref": "stable"}],
                                 plugins=[{"id": "add-on@de-next", "scope": "user"}])
        printed = [line.strip() for line in run.stderr.splitlines() if line.startswith("  ")]
        claude, remove, again = printed
        subprocess.run(["/bin/bash", "-c", remove], env={**self.env, "CODEX_HOME": str(first)},
                       check=True, capture_output=True)
        self.assertTrue((first / "fake-codex/de-next.ref").exists())
        self.assertFalse((second / "fake-codex/de-next.ref").exists())
        for line in (claude, again):
            self.assertIn(f"CLAUDE_CONFIG_DIR={config}", shlex.split(line))

    def test_a_piped_script_never_prints_a_local_file_to_run(self):
        home = self.shared_home()
        (home / "main").write_text("")
        self.run_script(claude=False, codex=True, home=home)
        env = {**self.env, "DE_REF": "v0.6.0"}
        for bash in sorted({"/bin/bash", shutil.which("bash")}):
            with self.subTest(bash=bash):
                run = subprocess.run([bash], input=SCRIPT.read_text(), env=env, cwd=home, capture_output=True, text=True)
                printed = [line.split() for line in run.stderr.splitlines() if line.startswith("  ")]
                self.assertEqual([words[0] for words in printed], ["codex", "curl"], run.stderr)

    def test_with_only_codex_the_pages_are_written_from_the_codex_install(self):
        folder = self.project()
        run, _ = self.run_script(claude=False, codex=True, extra={"DE_PROJECT": str(folder)})
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(self.de_calls(), [f"de@codex pages write {folder}"])

    def test_a_module_planted_in_the_current_folder_is_never_imported(self):
        folder = self.shared_home()
        (folder / "json.py").write_text(f"open({str(folder / 'ran')!r}, 'w').close()\n")
        run, _ = self.run_script(codex=True, cwd=folder)
        self.assertFalse((folder / "ran").exists())
        self.assertEqual(run.returncode, 0, run.stderr)

    def changes(self):
        """The calls that add, remove or update something."""
        return [c for c in self.calls if c.startswith(("claude ", "codex ")) and " list " not in c]

    def test_a_ref_that_is_missing_or_names_the_other_channel_changes_nothing(self):
        for extra in ({"DE_REF": "missing"}, {"DE_REF": "stable", "DE_CHANNEL": "edge"}):
            with self.subTest(extra=extra):
                run, calls = self.run_script(codex=True, extra=extra)
                self.assertEqual(run.returncode, 1)
                self.assertEqual((self.changes(), calls, len(run.stderr.splitlines())), ([], [], 1))

    def test_a_project_install_stops_the_claude_replacement_before_the_removal(self):
        folder = self.project()
        run, _ = self.run_script(codex=True, extra={"DE_REF": "v0.6.0"},
                                 plugins=[self.installed("user"), self.installed("project", folder)],
                                 markets=[{"name": "de-next", "repo": "iamcxa/delegated-engineering", "ref": "stable"}])
        self.assertEqual(run.returncode, 1)
        self.assertEqual(self.marketplace_calls(), [])
        self.assertIn(str(folder), run.stderr.split())
        self.assertIn("codex plugin add delegated-engineering@de-next --json".split(), self.argv())

    def test_any_other_install_the_removal_would_take_stops_the_claude_replacement(self):
        folder = self.project()
        markets = [{"name": "de-next", "repo": "iamcxa/delegated-engineering", "ref": "stable"}]
        for scope in ("project", "local", "user"):
            with self.subTest(scope=scope):
                other = {"id": "add-on@de-next", "scope": scope, **({} if scope == "user" else {"projectPath": str(folder)})}
                run, _ = self.run_script(extra={"DE_REF": "v0.6.0"}, markets=markets,
                                         plugins=[self.installed("user"), other])
                self.assertEqual((run.returncode, self.marketplace_calls()), (1, []))
                self.assertIn(f"claude plugin uninstall add-on@de-next --scope {scope}".split(),
                              [line.split()[-6:] for line in run.stderr.splitlines()])

    def test_a_plugin_of_another_marketplace_does_not_stop_the_replacement(self):
        run, _ = self.run_script(extra={"DE_REF": "v0.6.0"},
                                 plugins=[{"id": "add-on@elsewhere", "scope": "project", "projectPath": "/x"}],
                                 markets=[{"name": "de-next", "repo": "iamcxa/delegated-engineering", "ref": "stable"}])
        self.assertEqual(run.returncode, 0, run.stderr)

    def test_a_cut_off_script_does_nothing(self):
        text = SCRIPT.read_text()
        last = text.rstrip("\n").rindex("\n") + 1
        cuts = [text.index("\nuser_install() {"), text.index("\nif ! command -v paseo"),
                *range(last, len(text.rstrip("\n")))]
        self.run_script(codex=True)
        calls = Path(self.env["CALLS"])
        for cut in cuts:
            with self.subTest(tail=text[:cut][-20:]):
                calls.unlink(missing_ok=True)
                run = subprocess.run(["/bin/bash"], input=text[:cut], env=self.env, capture_output=True, text=True)
                self.assertFalse(calls.exists(), run.stderr)

    def test_a_failed_blueprint_install_fails_the_run_after_the_rest(self):
        run, calls = self.run_script(extra={"FAIL_BLUEPRINT": "1"})
        self.assertEqual(run.returncode, 1)
        self.assertEqual(len(calls), 1)
        self.assertEqual(self.failed(run), ["Blueprint"])

    def test_a_crontab_that_cannot_be_read_is_not_written(self):
        for channel in ("edge", "stable"):
            with self.subTest(channel=channel):
                home = self.shared_home()
                (home / "crontab").write_text("0 1 * * * theirs\n")
                before = (home / "crontab").read_text()
                run, _ = self.run_script(home=home, extra={"DE_CHANNEL": channel, "FAKE_UNAME": "Linux",
                                                           "FAIL_CRONTAB": "1"})
                self.assertEqual(run.returncode, 1)
                self.assertEqual((home / "crontab").read_text(), before)

    def edge_settings(self, padding=""):
        config = self.shared_home()
        real = config / "real.json"
        real.write_text(json.dumps({"extraKnownMarketplaces": {"de-edge": {}}, "permissions": padding}))
        real.chmod(0o640)
        (config / "settings.json").symlink_to(real)
        return config, real, {"DE_CHANNEL": "edge", "CLAUDE_CONFIG_DIR": str(config), "NO_DECLARATION": "1"}

    def test_a_settings_write_that_fails_part_way_leaves_the_settings_whole(self):
        config, real, extra = self.edge_settings("x" * 6_000_000)
        before = real.read_text()
        run, _ = self.run_script(extra=extra, max_file=4_000_000)
        self.assertEqual(run.returncode, 1)
        self.assertEqual(real.read_text(), before)
        self.assertEqual(sorted(p.name for p in config.iterdir()), ["real.json", "settings.json"])

    def test_the_settings_write_keeps_the_link_and_the_mode(self):
        config, real, extra = self.edge_settings()
        run, _ = self.run_script(extra=extra)
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertTrue((config / "settings.json").is_symlink())
        self.assertEqual(real.stat().st_mode & 0o777, 0o640)
        self.assertEqual(json.loads(real.read_text())["extraKnownMarketplaces"]["de-edge"], {"autoUpdate": True})

    def test_the_timer_job_updates_the_profile_it_was_installed_for(self):
        config = self.shared_home() / "other profile"
        home = self.shared_home()
        self.run_script(extra={"DE_CHANNEL": "edge", "CLAUDE_CONFIG_DIR": str(config)}, home=home)
        _, plist = self.timer_plist(home)
        (self.bin_dir / "claude").write_text('#!/bin/bash\necho "$CLAUDE_CONFIG_DIR" >> "$HOME/seen"\n')
        subprocess.run(["/bin/sh", "-c", plist["ProgramArguments"][2]], check=True, capture_output=True,
                       env={"PATH": "/usr/bin:/bin", "HOME": str(home)})
        self.assertEqual(set((home / "seen").read_text().splitlines()), {str(config)})

    def test_a_disabled_codex_plugin_is_never_reported_as_unchanged(self):
        home = self.shared_home()
        self.run_script(claude=False, codex=True, home=home)
        run, _ = self.run_script(claude=False, codex=True, home=home, extra={"ENABLED": "false"})
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertIn("disabled", self.said(run, "Codex"))
        self.assertNotIn("nothing", self.said(run, "Codex"))

    def project(self):
        folder = Path(tempfile.mkdtemp()).resolve()
        self.addCleanup(shutil.rmtree, folder)
        (folder / "docs/learn").mkdir(parents=True)
        (folder / "docs/learn/README.md").write_text("---\n---\n")
        return folder

    def test_upgrade_does_not_manage_existing_learning_schedules(self):
        run, _ = self.run_script(extra={"DE_NIGHTLY_PROJECT": "/example/project"})
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertFalse(any(call.startswith("paseo schedule ") for call in self.calls))



if __name__ == "__main__":
    unittest.main()
