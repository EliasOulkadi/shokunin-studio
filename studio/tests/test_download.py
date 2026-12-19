"""Test the README pipe and real installer from an unrelated, empty directory."""
import hashlib
import io
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
import get  # noqa: E402
from install import package  # noqa: E402


class Download(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix="Studio download ")
        self.addCleanup(tmp.cleanup)
        home = self.home = Path(tmp.name)
        self.work = home / "empty"
        self.work.mkdir()
        self.env = {**os.environ, "HOME": str(home), "USERPROFILE": str(home),
                    "XDG_DATA_HOME": str(home / "data"), "APPDATA": str(home / "menu"),
                    "LOCALAPPDATA": str(home / "apps")}
        self.installed = home / ("apps/Shokunin Studio/shokunin-studio.pyz" if os.name == "nt"
                                 else ".local/bin/shokunin-studio")
        self.script = (ROOT / "get.py").read_text(encoding="ascii")
        self.release = (ROOT / get.BUNDLE).read_bytes()

    def pipe(self, *args):
        # The network boundary is replaced with a local, read-only fixture. All other code runs as shipped.
        code = self.script.replace(get.BASE, ROOT.as_uri())
        return subprocess.run([sys.executable, "-I", "-", *args], input=code.encode("ascii"),
                              capture_output=True, timeout=12, cwd=self.work, env=self.env)

    def test_installs_by_pipe_without_a_checkout_or_working_directory_files(self):
        result = self.pipe("--install-only")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.installed.read_bytes(), self.release)
        self.assertEqual(list(self.work.iterdir()), [])
        result = self.pipe("--offline", "--no-browser")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn(b"Ya instalado", result.stdout)

    def test_installer_matches_readme_and_checked_in_source(self):
        docs = (ROOT / "README.md").read_text(encoding="utf-8")
        self.assertIn(f"curl -fsSL {get.BASE}/get.py | python3 -I -", docs)
        self.assertIn(f"curl.exe -fsSL {get.BASE}/get.py | py -3 -I -", docs)
        self.assertEqual(hashlib.sha256(self.release).hexdigest(), get.DIGEST)
        with zipfile.ZipFile(io.BytesIO(self.release)) as actual, zipfile.ZipFile(io.BytesIO(package())) as expected:
            self.assertEqual(actual.namelist(), expected.namelist())
            for name in actual.namelist():
                self.assertEqual(actual.read(name), expected.read(name), name)

    def test_private_installer_checks_pinned_package_before_running(self):
        with patch("get.subprocess.check_output", return_value=self.release) as fetch, patch("get.subprocess.call", return_value=0) as run:
            self.assertEqual(get.main(["--private","--install-only"]), 0)
            self.assertIn(get.BUNDLE, fetch.call_args.args[0][-1])
            self.assertNotIn("--private", run.call_args.args[0])
            self.assertEqual(run.call_args.args[0][-1], "--install-only")
        with patch("get.subprocess.check_output", return_value=b"not a bundle"), patch("get.subprocess.call") as run:
            with self.assertRaisesRegex(SystemExit, "no coincide"):
                get.main(["--private"])
            run.assert_not_called()

    def test_corrupt_or_partial_download_never_runs(self):
        with patch("get.urlopen", return_value=io.BytesIO(self.release[:-1])), patch("get.subprocess.call") as run:
            with self.assertRaisesRegex(SystemExit, "no coincide"):
                get.main([])
            run.assert_not_called()

    def test_network_failure_never_starts_an_installation(self):
        with patch("get.urlopen", side_effect=TimeoutError("timeout")), patch("get.subprocess.call") as run:
            with self.assertRaisesRegex(SystemExit, "timeout"):
                get.main([])
            run.assert_not_called()
