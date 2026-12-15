"""install.sh against fake `claude` and `paseo` commands that record every call."""
import json
import os
import plistlib
import shutil
import subprocess
import tempfile
import textwrap
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent.parent / "install.sh"
FAKE_PASEO = textwrap.dedent("""\
    #!/bin/bash
    echo "paseo $*" >> "$CALLS"
    case "$1 $2" in
      "plugin ls") [ -f "$LS_JSON" ] && cat "$LS_JSON" && exit 0; echo '{"error": {}}'; exit 1 ;;
      "schedule inspect") [ -f "$INSPECT_DIR/$3" ] && cat "$INSPECT_DIR/$3"; exit 0 ;;
      "schedule ls") [ -f "$SCHEDULES" ] && cat "$SCHEDULES" || echo '[]'; exit 0 ;;
      "schedule create") [ -n "${FAIL_SCHEDULE:-}" ] && exit 1 ;;
      "plugin install") case "$3" in git:*) [ -n "${FAIL_GIT:-}" ] && exit 1 ;; *) [ -d "$3" ] || exit 1 ;; esac ;;
    esac
    exit 0
    """)


FAKE_CRONTAB = textwrap.dedent("""\
    #!/bin/bash
    echo "crontab $*" >> "$CALLS"
    case "$1" in
      -l) [ -f "$CRONTAB" ] && cat "$CRONTAB" && exit 0; echo "no crontab for $USER" >&2; exit 1 ;;
      -) cat > "$CRONTAB" ;;
    esac
    """)


def listing(identity, path):
    entry = {"id": "watcher-activity", "path": path, "enabled": True, "installation": {"identity": identity}}
    if identity["kind"] == "git":
        entry.update(source="git", remote=identity["remote"])
    return json.dumps([entry], indent=2)


class Install(unittest.TestCase):
    def run_script(self, ls=None, paseo=True, fail_git=False, extra=None, schedules=None, inspect=None, plugins=None,
                   markets=None, home=None):
        work = Path(tempfile.mkdtemp())
        self.addCleanup(subprocess.run, ["rm", "-rf", str(work)])
        bin_dir = work / "bin"
        bin_dir.mkdir()
        self.bin_dir = bin_dir
        (bin_dir / "launchctl").write_text('#!/bin/bash\necho "launchctl $*" >> "$CALLS"\n')
        (bin_dir / "crontab").write_text(FAKE_CRONTAB)
        (bin_dir / "uname").write_text('#!/bin/bash\necho "${FAKE_UNAME:-Darwin}"\n')
        (bin_dir / "claude").write_text('#!/bin/bash\necho "claude $*" >> "$CALLS"\n'
                                        '[ "$1 $2" = "plugin list" ] && cat "$PLUGINS"\n'
                                        '[ "$1 $2 $3" = "plugin marketplace list" ] && cat "$MARKETS"\n'
                                        'if [ "$1 $2 $3" = "plugin marketplace add" ] && [ -z "$NO_DECLARATION" ]; then\n'
                                        '  name=de-next\n'
                                        '  case "$4" in *#next) name=de-edge ;; esac\n'
                                        '  mkdir -p "${CLAUDE_CONFIG_DIR:-$HOME/.claude}"\n'
                                        '  printf \'{"extraKnownMarketplaces": {"%s": {}}}\\n\' "$name" > "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/settings.json"\n'
                                        'fi\n'
                                        'exit 0\n')
        (bin_dir / "curl").write_text("#!/bin/bash\nexit 0\n")
        if plugins is None and (extra or {}).get("DE_NIGHTLY_PROJECT"):
            plugins = [self.user_plugin(SCRIPT.parent)]
        (work / "plugins.json").write_text(json.dumps(plugins or []))
        (work / "markets.json").write_text(json.dumps(markets or []))
        if paseo:
            (bin_dir / "paseo").write_text(FAKE_PASEO)
        for tool in bin_dir.iterdir():
            tool.chmod(0o755)
        home = Path(home) if home else work / "home"
        home.mkdir(exist_ok=True)
        self.home = home
        env = {"PATH": f"{bin_dir}:/usr/bin:/bin", "CALLS": str(work / "calls"), "LS_JSON": str(work / "ls.json"), "HOME": str(home),
               "CRONTAB": str(home / "crontab"),
               "PLUGINS": str(work / "plugins.json"), "MARKETS": str(work / "markets.json")}
        self.env = env
        if ls is not None:
            (work / "ls.json").write_text(ls + "\n")
        env.update(extra or {})
        (work / "inspect").mkdir()
        env["INSPECT_DIR"] = str(work / "inspect")
        for key, text in (inspect or {}).items():
            (work / "inspect" / key).write_text(text)
        if schedules is not None:
            (work / "schedules.json").write_text(schedules)
            env["SCHEDULES"] = str(work / "schedules.json")
        if fail_git:
            env["FAIL_GIT"] = "1"
        run = subprocess.run(["/bin/bash", str(SCRIPT)], env=env, capture_output=True, text=True)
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

    def test_no_panel_installs_from_github(self):
        run, calls = self.run_script()
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(calls, ["paseo plugin install git:iamcxa/delegated-engineering:paseo-plugin"])

    def test_a_local_folder_named_like_the_repository_is_replaced(self):
        folder = Path(tempfile.mkdtemp()) / "src/github.com/iamcxa/delegated-engineering/paseo-plugin"
        folder.mkdir(parents=True)
        self.addCleanup(subprocess.run, ["rm", "-rf", str(folder.parents[3])])
        folder = str(folder)
        run, calls = self.run_script(listing({"kind": "directory", "path": folder}, folder))
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(calls, ["paseo plugin remove watcher-activity",
                                 "paseo plugin install git:iamcxa/delegated-engineering:paseo-plugin"])

    def test_a_github_install_is_updated(self):
        identity = {"kind": "git", "remote": "https://github.com/iamcxa/delegated-engineering.git", "pluginPath": "paseo-plugin"}
        run, calls = self.run_script(listing(identity, "/home/.paseo/plugins/watcher-activity/x/checkout/paseo-plugin"))
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(calls, ["paseo plugin update watcher-activity --yes"])

    def test_a_failed_github_install_puts_the_local_panel_back(self):
        folder = tempfile.mkdtemp()
        self.addCleanup(subprocess.run, ["rm", "-rf", folder])
        run, calls = self.run_script(listing({"kind": "directory", "path": folder}, folder), fail_git=True)
        self.assertEqual(run.returncode, 1)
        self.assertEqual(calls, ["paseo plugin remove watcher-activity",
                                 "paseo plugin install git:iamcxa/delegated-engineering:paseo-plugin",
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

    def project(self):
        folder = Path(tempfile.mkdtemp()).resolve()
        self.addCleanup(subprocess.run, ["rm", "-rf", str(folder)])
        (folder / "docs/learn").mkdir(parents=True)
        (folder / "docs/learn/README.md").write_text("---\n---\n")
        return folder

    def test_the_nightly_pass_is_scheduled_when_a_project_asks_for_it(self):
        folder = self.project()
        run, calls = self.run_script(extra={"DE_NIGHTLY_PROJECT": str(folder), "DE_TIMEZONE": "Asia/Taipei"})
        self.assertEqual(run.returncode, 0, run.stderr)
        creates = [c for c in calls if c.startswith("paseo schedule create")]
        self.assertEqual(len(creates), 1, calls)
        self.assertIn('--cron 0 1 * * * --timezone Asia/Taipei', creates[0])
        self.assertIn(f"--name de-nightly-pass-{folder.name} --cwd {folder} --provider", creates[0])
        self.assertIn("paseo plugin install git:iamcxa/delegated-engineering:paseo-plugin", calls)
        args = creates[0].split()
        self.assertEqual(args[args.index("--mode") + 1], "auto")

    @staticmethod
    def user_plugin(path):
        return {"id": "delegated-engineering@de-next", "scope": "user", "installPath": str(path)}

    def test_nightly_uses_the_installed_table_and_refuses_unlisted_overrides(self):
        folder = self.project()
        plugin = folder / "installed plugin"
        shutil.copytree(SCRIPT.parent / "bin", plugin / "bin")
        table = (SCRIPT.parent / "MODELS.md").read_text()
        (plugin / "MODELS.md").write_text(table.replace("claude-sonnet-5-5 at medium", "new-sonnet at high"))
        for override, expected in [
            (None, ("claude/new-sonnet", "high")),
            ("codex/gpt-6.3-astra", ("codex/gpt-6.3-astra", "high")),
            ("antigravity/gemini-4-neon", ("antigravity/gemini-4-neon", "medium")),
            ("codex/unknown", None), ("claude/gpt-6.2-sol", None),
            ("codex/gpt-6.1-terra", ("codex/gpt-6.1-terra", "medium")), ("claude/claude-opus-5-5", None),
            ("claude/claude-sonnet-5-5", None),
        ]:
            with self.subTest(override=override):
                env = {"DE_NIGHTLY_PROJECT": str(folder), "DE_TIMEZONE": "UTC"}
                if override is not None:
                    env["DE_NIGHTLY_PROVIDER"] = override
                run, calls = self.run_script(extra=env, plugins=[self.user_plugin(plugin)])
                creates = [c.split() for c in calls if c.startswith("paseo schedule create")]
                self.assertEqual((run.returncode, len(creates)), (0, 1) if expected else (2, 0), run.stderr)
                if expected:
                    args = creates[0]
                    self.assertEqual((args[args.index("--provider")+1], args[args.index("--thinking")+1]), expected)

    def test_nightly_mode_and_refused_selection_continues_panel(self):
        folder = self.project()
        run, calls = self.run_script(extra={"DE_NIGHTLY_PROJECT": str(folder), "DE_TIMEZONE": "UTC"})
        self.assertEqual(run.returncode, 0)
        args = next(c.split() for c in calls if c.startswith("paseo schedule create"))
        self.assertEqual(args[args.index("--mode") + 1], "auto")
    def test_refused_nightly_selection_continues_panel(self):
        folder = self.project()
        old = folder / "old"
        (old / "bin").mkdir(parents=True)
        (old / "bin/de").write_text("#!/bin/sh\nexit 2\n")
        (old / "bin/de").chmod(0o755)
        for extra, plugins in [({"DE_NIGHTLY_PROVIDER": "codex/unknown"}, None), ({}, [self.user_plugin(old)])]:
            with self.subTest(extra=extra):
                run, calls = self.run_script(extra={"DE_NIGHTLY_PROJECT": str(folder), "DE_TIMEZONE": "UTC", **extra}, plugins=plugins)
                self.assertEqual(run.returncode, 2)
                self.assertFalse([c for c in calls if c.startswith("paseo schedule create")])
                self.assertTrue(any(c.split()[:3] == ["paseo", "plugin", "install"] for c in calls))
                self.assertTrue(run.stderr)

    @staticmethod
    def inspected(cwd, status="active", archive=None):
        config = {"cwd": str(cwd), **({} if archive is None else {"archiveOnFinish": archive})}
        return json.dumps({"id": "x", "status": status, "target": {"type": "new-agent", "config": config}}, indent=2)

    def listed(self, folder):
        return json.dumps([{"id": "x", "name": f"de-nightly-pass-{folder.name}", "status": "active"}], indent=2)

    def test_a_schedule_already_made_for_this_project_is_not_made_twice(self):
        folder = self.project()
        run, calls = self.run_script(extra={"DE_NIGHTLY_PROJECT": str(folder), "DE_TIMEZONE": "UTC"},
                                     schedules=self.listed(folder), inspect={"x": self.inspected(folder)})
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertFalse([c for c in calls if "schedule create" in c], calls)
        self.assertIn("already scheduled", run.stdout)

    def test_an_active_schedule_that_keeps_its_workspaces_open_is_reported_not_replaced(self):
        folder = self.project()
        run, calls = self.run_script(extra={"DE_NIGHTLY_PROJECT": str(folder), "DE_TIMEZONE": "UTC"},
                                     schedules=self.listed(folder), inspect={"x": self.inspected(folder, archive=False)})
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertFalse([c for c in calls if "schedule create" in c or "schedule delete" in c], calls)
        self.assertNotIn("already scheduled", run.stdout)
        self.assertIn("keeps its runs' workspaces open", run.stderr)
        self.assertIn("paseo schedule delete", run.stderr)
        self.assertIn("paseo plugin install git:iamcxa/delegated-engineering:paseo-plugin", calls)

    def test_an_active_schedule_that_archives_its_runs_is_already_scheduled(self):
        folder = self.project()
        run, calls = self.run_script(extra={"DE_NIGHTLY_PROJECT": str(folder), "DE_TIMEZONE": "UTC"},
                                     schedules=self.listed(folder), inspect={"x": self.inspected(folder, archive=True)})
        self.assertIn("already scheduled", run.stdout)

    def test_a_schedule_of_the_same_name_for_another_project_does_not_stand_in(self):
        folder = self.project()
        other = Path(tempfile.mkdtemp()).resolve() / folder.name
        run, calls = self.run_script(extra={"DE_NIGHTLY_PROJECT": str(folder), "DE_TIMEZONE": "UTC"},
                                     schedules=self.listed(folder), inspect={"x": self.inspected(other)})
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(len([c for c in calls if "schedule create" in c]), 1, calls)

    def test_a_paused_schedule_for_this_project_does_not_stand_in(self):
        folder = self.project()
        run, calls = self.run_script(extra={"DE_NIGHTLY_PROJECT": str(folder), "DE_TIMEZONE": "UTC"},
                                     schedules=self.listed(folder), inspect={"x": self.inspected(folder, "paused")})
        self.assertEqual(len([c for c in calls if "schedule create" in c]), 1, calls)

    def test_a_failed_schedule_does_not_fail_the_install(self):
        folder = self.project()
        run, calls = self.run_script(extra={"DE_NIGHTLY_PROJECT": str(folder), "DE_TIMEZONE": "UTC", "FAIL_SCHEDULE": "1"})
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertIn("was not scheduled", run.stderr)
        self.assertIn("paseo plugin install git:iamcxa/delegated-engineering:paseo-plugin", calls)

    def test_without_a_project_nothing_is_scheduled(self):
        run, calls = self.run_script()
        self.assertFalse([c for c in calls if "schedule" in c], calls)

    def test_without_paseo_the_nightly_pass_says_so_and_the_install_succeeds(self):
        folder = self.project()
        run, calls = self.run_script(paseo=False, extra={"DE_NIGHTLY_PROJECT": str(folder)})
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertIn("the nightly pass was not scheduled", run.stdout)
        self.assertEqual(calls, [])


if __name__ == "__main__":
    unittest.main()
