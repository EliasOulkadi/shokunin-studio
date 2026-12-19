"""Check the real portable installer in a disposable user profile."""
import errno
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "studio"))
sys.path.insert(0, str(ROOT))
from install import package  # noqa: E402
from serve import run  # noqa: E402


class Installation(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix="Studio Test ")
        self.addCleanup(tmp.cleanup)
        home = self.home = Path(tmp.name)
        self.env = {**os.environ, "HOME": str(home), "USERPROFILE": str(home),
                    "XDG_DATA_HOME": str(home / "data"), "APPDATA": str(home / "menu"),
                    "LOCALAPPDATA": str(home / "apps")}
        self.installer = home / "Shokunin-Studio.pyz"
        self.installer.write_bytes(package())
        if os.name == "nt":
            self.command = home / "apps/Shokunin Studio/shokunin-studio.pyz"
            self.html = self.command.parent / "Shokunin-Studio.html"
        else:
            self.command = home / ".local/bin/shokunin-studio"
            self.html = home / "data/shokunin-studio/Shokunin-Studio.html"

    def invoke(self, script, *args, check=True):
        return subprocess.run([sys.executable, str(script), *args], env=self.env, cwd=self.home, check=check,
                              capture_output=True, timeout=10)

    def test_installs_once_and_does_not_need_the_original_file(self):
        self.invoke(self.installer, "--install-only")
        self.assertFalse(self.html.exists())
        self.assertEqual(self.command.read_bytes(), self.installer.read_bytes())
        stamp = self.command.stat().st_mtime_ns
        self.invoke(self.installer, "--install-only")
        self.assertEqual(self.command.stat().st_mtime_ns, stamp)
        self.installer.unlink()
        self.invoke(self.command, "--offline", "--no-browser")
        self.assertEqual(self.html.read_bytes(), (ROOT / "studio/Shokunin-Studio.html").read_bytes())
        if os.name != "nt":
            subprocess.run([str(self.command), "--version"], env=self.env, cwd=self.home,
                           check=True, capture_output=True, timeout=10)

    def test_source_command_and_download_produce_identical_installations(self):
        self.invoke(ROOT / "install.py", "--offline", "--no-browser")
        self.assertEqual(self.command.read_bytes(), self.installer.read_bytes())
        self.assertTrue(self.html.is_file())

    def test_foreign_file_is_not_overwritten(self):
        self.command.parent.mkdir(parents=True)
        self.command.write_bytes(b"another program")
        result = self.invoke(self.installer, "--install-only", check=False)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.command.read_bytes(), b"another program")

    def test_invalid_port_or_help_does_not_install(self):
        self.assertEqual(self.invoke(self.installer, "--port", "0", check=False).returncode, 2)
        self.invoke(self.installer, "--help")
        self.assertFalse(self.command.exists())

    def test_existing_service_reused_only_when_recognized(self):
        with patch("serve.ThreadingHTTPServer", side_effect=OSError(errno.EADDRINUSE, "busy")), \
                patch("serve.http.client.HTTPConnection") as http, patch("serve.webbrowser.open") as browser:
            response = http.return_value.getresponse.return_value
            response.status = 200
            response.read.return_value = b'{"app":"unrelated"}'
            with self.assertRaises(OSError):
                run(8765)
            browser.assert_not_called()
            response.read.return_value = b'{"app":"shokunin-studio"}'
            run(8765)
            browser.assert_called_once_with("http://127.0.0.1:8765/")
            http.return_value.request.assert_called_with("GET", "/api/v1/status")

    def test_service_uses_embedded_html_and_opens_browser(self):
        with patch("serve.ThreadingHTTPServer") as server, patch("serve.threading.Timer") as timer:
            instance = server.return_value.__enter__.return_value
            instance.server_port = 8877
            run(8877, app=b"standalone")
            server.assert_called_once_with(("127.0.0.1", 8877), unittest.mock.ANY)
            self.assertEqual(instance.app, b"standalone")
            self.assertEqual(timer.call_args.kwargs["args"], ("http://127.0.0.1:8877/",))
            timer.return_value.start.assert_called_once()
            instance.serve_forever.assert_called_once()
