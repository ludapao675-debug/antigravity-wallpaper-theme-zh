import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
import zipfile


ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which("node")
PWSH = shutil.which("pwsh")
SIDECAR = "antigravity-custom-theme-plugin/theme-engine"
ANTIGRAVITY = Path(os.environ.get("LOCALAPPDATA", ".")) / "Programs/antigravity/Antigravity.exe"


def run(*args):
    result = subprocess.run([str(arg) for arg in args], capture_output=True, text=True, encoding="utf-8")
    if result.returncode:
        raise AssertionError(f"{args[0]} exited with {result.returncode}\n{result.stdout}\n{result.stderr}")
    return result.stdout


class ReleaseTests(unittest.TestCase):
    def make_release(self, directory):
        archive = directory / "theme.zip"
        run(sys.executable, ROOT / "scripts/package_release.py", "--out", archive)
        return archive

    def test_effort_slider_requires_explicit_opt_in(self):
        with tempfile.TemporaryDirectory(prefix="agy-build-test-") as temporary:
            out = Path(temporary) / "payload.js"
            command = [sys.executable, ROOT / "scripts/build_payload.py", "--out", out]
            run(*command)
            self.assertTrue(b"agy_effort_slider_v1" not in out.read_bytes(), "default includes the optional slider")
            if (ROOT / "engine/addons/effort_slider_boot.js").exists():
                run(*command, "--with-effort-slider")
                self.assertTrue(b"agy_effort_slider_v1" in out.read_bytes(), "opt-in did not include the slider")

    def test_source_build_moves_the_wallpaper_out_of_the_script(self):
        with tempfile.TemporaryDirectory(prefix="agy-asset-test-") as temporary:
            out = Path(temporary) / "payload.js"
            run(sys.executable, ROOT / "scripts/build_payload.py", "--out", out)
            assets = list((out.parent / "assets").glob("wallpaper-*.*"))
            self.assertTrue(assets)
            payload = out.read_bytes()
            for asset in assets:
                self.assertIn(("agy-asset:" + asset.name).encode(), payload)
            self.assertTrue(b"data:image/webp;base64," not in payload, "the wallpaper was duplicated in JS")

    def test_public_package_contains_the_workshop_without_local_state_or_third_party_wallpaper(self):
        with tempfile.TemporaryDirectory(prefix="agy-release-test-") as temporary:
            archive = self.make_release(Path(temporary))
            with zipfile.ZipFile(archive) as release:
                names = set(release.namelist())
                self.assertLessEqual(
                    {"LICENSE", "README.md", "CHANGELOG.md", "scripts/install-win.ps1",
                     "scripts/uninstall.js", "engine/workshop.js", "dist/theme_payload.js"},
                    names,
                )
                self.assertFalse(any("effort_slider" in name or "wlop_cosmic" in name
                                     or name.endswith("activate_we_scene.py") for name in names))
                self.assertFalse(any(Path(name).name in {"theme_config.json", ".agy_slot_state.json", "daemon.pid"}
                                     for name in names))
                bundle = release.read("dist/theme_payload.js")
                self.assertTrue(b"__AGY_WORKSHOP__" in bundle, "workshop module is missing")
                self.assertTrue(b"agy_effort_slider_v1" not in bundle, "release includes the optional slider")
                self.assertLess(len(bundle), 512 * 1024)

    @unittest.skipUnless(sys.platform == "win32" and PWSH and NODE, "requires Windows, PowerShell 7 and Node")
    def test_install_upgrade_uninstall_only_touches_its_own_registration(self):
        with tempfile.TemporaryDirectory(prefix="agy-install-test-") as temporary:
            directory = Path(temporary)
            profile = directory / "test-profile"
            release_dir = directory / "theme"
            with zipfile.ZipFile(self.make_release(directory)) as archive:
                archive.extractall(release_dir)
            cfgdir = profile / ".gemini/config"
            plugin_dir = cfgdir / "plugins/antigravity-custom-theme-plugin"
            sidecar_path = plugin_dir / "sidecars/theme-engine/sidecar.json"
            sidecar_path.parent.mkdir(parents=True)
            sentinel = plugin_dir / "user-note.txt"
            sentinel.write_text("retain", encoding="utf-8")
            old_root = directory / "old theme"
            old_daemon = old_root / "daemon/theme_daemon.js"
            old_daemon.parent.mkdir(parents=True)
            old_daemon.write_text("", encoding="utf-8")
            (old_root / "theme_config.json").write_text('{"dimming": 47}', encoding="utf-8")
            sidecar_path.write_text(json.dumps({"args": [str(old_daemon)]}), encoding="utf-8")
            config = cfgdir / "config.json"
            config.write_text('{"preferences":{"custom":true},"sidecars":{"other":{"enabled":true}}}', encoding="utf-8")

            programs = profile / "AppData/Roaming/Microsoft/Windows/Start Menu/Programs"
            programs.mkdir(parents=True)
            original_link = programs / "Antigravity.lnk"
            original_link.write_bytes(b"original-shortcut")
            workshop_link = programs / "Theme Workshop - Antigravity.lnk"
            install = [PWSH, "-NoProfile", "-NonInteractive", "-File", release_dir / "scripts/install-win.ps1",
                       "-Target", "antigravity", "-ProfileDirectory", profile]
            install.extend(["-AntigravityPath", ANTIGRAVITY] if ANTIGRAVITY.is_file() else ["-NoShortcut"])
            run(*install, "-WhatIf")
            self.assertFalse(workshop_link.exists())
            self.assertEqual(json.loads(sidecar_path.read_text(encoding="utf-8"))["args"], [str(old_daemon)])
            run(*install)
            self.assertEqual(workshop_link.is_file(), ANTIGRAVITY.is_file())
            registration = json.loads(sidecar_path.read_text(encoding="utf-8"))
            self.assertEqual(Path(registration["args"][0]), release_dir / "daemon/theme_daemon.js")
            marker = Path(registration["env"]["AGY_ENABLE_MARKER"])
            preferences = Path(registration["env"]["AGY_CONFIG_PATH"])
            self.assertEqual(json.loads(preferences.read_text(encoding="utf-8")), {"dimming": 47})
            self.assertTrue(marker.is_file())
            self.assertTrue(json.loads(config.read_text(encoding="utf-8"))["sidecars"][SIDECAR]["enabled"])
            self.assertEqual(original_link.read_bytes(), b"original-shortcut")
            preferences.write_text('{"dimming":51}', encoding="utf-8")
            run(*install)
            self.assertEqual(json.loads(preferences.read_text(encoding="utf-8")), {"dimming": 51})

            # A missing descriptor must not strand the registered plugin or its launcher.
            sidecar_path.unlink()
            run(NODE, release_dir / "scripts/uninstall.js", "--profile-directory", profile)
            run(NODE, release_dir / "scripts/uninstall.js", "--profile-directory", profile)
            self.assertFalse(marker.exists())
            self.assertFalse(sidecar_path.exists())
            self.assertFalse((plugin_dir / "plugin.json").exists())
            self.assertFalse(workshop_link.exists())
            self.assertEqual(original_link.read_bytes(), b"original-shortcut")
            self.assertEqual(sentinel.read_text(encoding="utf-8"), "retain")
            values = json.loads(config.read_text(encoding="utf-8"))
            self.assertEqual(values["sidecars"], {"other": {"enabled": True}})
            self.assertEqual(values["preferences"], {"custom": True})
            self.assertEqual(json.loads(preferences.read_text(encoding="utf-8")), {"dimming": 51})

    @unittest.skipUnless(sys.platform == "win32" and PWSH and ANTIGRAVITY.is_file(), "requires Windows Antigravity")
    def test_legacy_shortcut_repair_preserves_the_remaining_arguments(self):
        with tempfile.TemporaryDirectory(prefix="agy-shortcut-test-") as temporary:
            directory = Path(temporary)
            profile = directory / "test-profile"
            release_dir = directory / "theme"
            with zipfile.ZipFile(self.make_release(directory)) as archive:
                archive.extractall(release_dir)
            sidecar = profile / ".gemini/config/plugins/antigravity-custom-theme-plugin/sidecars/theme-engine/sidecar.json"
            sidecar.parent.mkdir(parents=True)
            sidecar.write_text(json.dumps({"args": [str(directory / "old/daemon/theme_daemon.js")]}),
                               encoding="utf-8")
            link = profile / "Desktop/Antigravity.lnk"
            link.parent.mkdir()
            helper = directory / "shortcut.ps1"
            helper.write_text(
                "param($Link, $App)\n"
                "$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($Link)\n"
                "if ($App) {\n"
                "    $shortcut.TargetPath = $App\n"
                "    $shortcut.Arguments = '--remote-debugging-port=0 --existing-option'\n"
                "    $shortcut.Save()\n"
                "}\n"
                "$shortcut.Arguments\n",
                encoding="utf-8",
            )
            command = [PWSH, "-NoProfile", "-NonInteractive", "-File"]
            run(*command, helper, link, ANTIGRAVITY)
            run(*command, release_dir / "scripts/install-win.ps1", "-ProfileDirectory", profile,
                "-AntigravityPath", ANTIGRAVITY, "-RestoreLegacyShortcuts", "-NoShortcut")
            self.assertEqual(run(*command, helper, link).strip(), "--existing-option")

    @unittest.skipUnless(sys.platform == "win32" and PWSH and NODE, "requires Windows, PowerShell 7 and Node")
    def test_failed_install_restores_prior_registration(self):
        with tempfile.TemporaryDirectory(prefix="agy-rollback-test-") as temporary:
            directory = Path(temporary)
            profile = directory / "test-profile"
            release_dir = directory / "theme"
            with zipfile.ZipFile(self.make_release(directory)) as archive:
                archive.extractall(release_dir)
            cfgdir = profile / ".gemini/config"
            plugin_dir = cfgdir / "plugins/antigravity-custom-theme-plugin"
            obstruction = plugin_dir / ".workshop-enabled.json"
            obstruction.mkdir(parents=True)
            config = cfgdir / "config.json"
            original = b'{"sidecars":{"other":{"enabled":true}}}\n'
            config.write_bytes(original)

            result = subprocess.run([PWSH, "-NoProfile", "-NonInteractive", "-File",
                str(release_dir / "scripts/install-win.ps1"), "-ProfileDirectory", str(profile),
                "-NoShortcut"], capture_output=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(config.read_bytes(), original)
            self.assertFalse((plugin_dir / "plugin.json").exists())
            self.assertFalse((plugin_dir / "sidecars/theme-engine/sidecar.json").exists())
            self.assertTrue(obstruction.is_dir())


if __name__ == "__main__":
    unittest.main()
