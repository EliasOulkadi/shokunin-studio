import base64
import hashlib
import io
import json
import re
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from bridge import Bridge, Failure, post  # noqa: E402
from build import build  # noqa: E402
from serve import Studio, configure  # noqa: E402

ENV = {
    "DEEPSEEK_API_KEY": "sample-ds",
    "OPENAI_API_KEY": "sample-ai",
    "OPENCODE_API_KEY": "sample-oc",
    "OLLAMA_MODEL": "test",
    "STUDIO_SLACK_WEBHOOK": "https://hooks.slack.com/services/example/channel/test",
    "STUDIO_DISCORD_WEBHOOK": "https://discord.com/api/webhooks/123/example",
    "STUDIO_TELEGRAM_TOKEN": "123:example",
    "STUDIO_TELEGRAM_CHAT_ID": "10",
    "STUDIO_TELEGRAM_USER_ID": "21",
}


class TestBridge(unittest.TestCase):
    def setUp(self):
        self.now = 200
        self.post = Mock(return_value={"ok": True, "result": []})
        self.bridge = Bridge(ENV, self.post, lambda: self.now)

    def test_config_omits_secrets(self):
        cfg = self.bridge.config()
        self.assertEqual(len(cfg["models"]), 4)
        self.assertEqual(len(cfg["channels"]), 3)
        self.assertTrue(cfg["bot"])
        for key in ["sample-ds", "sample-ai", "sample-oc", "123:example", "hooks.slack.com", "discord.com"]:
            self.assertNotIn(key, json.dumps(cfg))
        self.assertEqual(Bridge({}).config(), {"models": {}, "channels": [], "bot": False})

    def test_untrusted_webhook_hosts_rejected(self):
        bad = {k: v.replace("com/", "com.example/") for k, v in ENV.items()}
        self.assertEqual(Bridge(bad).config()["channels"], ["Telegram"])

    def test_model_contracts(self):
        for provider in self.bridge.config()["models"]:
            with self.subTest(provider=provider):
                self.post.return_value = {"choices": [{"message": {"content": "answer"}}],
                                          "output": [{"type": "message", "content": [{"type": "output_text", "text": "answer"}]}],
                                          "message": {"content": "answer"}}
                result = self.bridge.ask({"role": "planner", "provider": provider, "question": "hello", "context": {}})
                self.assertEqual(result["answer"], "answer")
                url, payload, _ = self.post.call_args.args
                self.assertNotIn("tools", payload)
                self.assertNotIn("sample-", str(payload))
                if provider == "codex":
                    self.assertTrue(url.endswith("/responses"))
                    self.assertFalse(payload["store"])
                elif provider == "ollama":
                    self.assertEqual(url, "http://127.0.0.1:11434/api/chat")
                    self.assertFalse(payload["stream"])
                else:
                    self.assertTrue(url.endswith("/chat/completions"))

    def test_unknown_profile_and_role_rejected(self):
        for data in ({"provider": "unknown"}, {"provider": "codex", "role": "system"},
                     {"provider": "codex", "role": "main", "context": {}, "history": [{"role": "system"}]}):
            with self.assertRaises(ValueError):
                self.bridge.ask(data)
        self.post.assert_not_called()

    def test_error_responses_hide_secrets(self):
        with patch("bridge.request.build_opener") as client:
            client.return_value.open.side_effect = OSError("private-token")
            with self.assertRaises(Failure) as raised:
                post("https://example.test", {})
            self.assertNotIn("private-token", str(raised.exception))
        with self.assertRaises(Failure):
            self.bridge.ask({"provider": "codex", "role": "T-1", "question": "Hello", "context": {}})

    def test_aggregate_alerts_do_not_leak_input(self):
        for channel in self.bridge.config()["channels"]:
            self.bridge.notify({"channel": channel, "kind": "Critical", "count": 2, "text": "private evidence"})
            url, payload = self.post.call_args.args
            self.assertIn("Critical", str(payload))
            self.assertNotIn("private evidence", str(payload))
            if channel == "Discord":
                self.assertEqual(payload["allowed_mentions"]["parse"], [])
            if channel == "Slack":
                self.assertTrue(url.startswith("https://hooks.slack.com/"))
        with self.assertRaises(ValueError):
            self.bridge.notify({"channel": "Telegram", "kind": "custom"})

    def test_inbox_only_accepts_current_chat_sender_and_fresh_messages(self):
        session = {"session": "tab1"}
        self.bridge.poll(session)
        self.now += 3
        valid = {"date": 202, "chat": {"id": 10}, "from": {"id": 21}, "text": "/tasks"}
        batch = [valid, {**valid, "date": 199}, {**valid, "chat": {"id": 11}},
                 {**valid, "from": {"id": 20}}, {**valid, "from": {"id": 21, "is_bot": True}}]
        self.post.return_value = {"ok": True, "result": [{"update_id": i, "message": m} for i, m in enumerate(batch)]}
        messages = self.bridge.poll(session)["messages"]
        self.assertEqual(len(messages), 1)
        self.assertEqual(self.bridge.offset, 5)
        with self.assertRaises(Failure):
            self.bridge.poll({"session": "different"})
        answer = {**session, "ticket": messages[0]["ticket"], "text": "task list"}
        self.bridge.reply(answer)
        with self.assertRaises(ValueError):
            self.bridge.reply(answer)
        self.bridge.poll({**session, "disconnect": True})
        self.assertFalse(self.bridge.pending)


class InMemoryHTTP:
    def __init__(self, request):
        self.input = io.BytesIO(request)
        self.output = bytearray()

    def makefile(self, *args):
        return self.input

    def sendall(self, value):
        self.output.extend(value)

    def settimeout(self, seconds):
        pass


class TestServer(unittest.TestCase):
    def setUp(self):
        self.transport = Mock(return_value={"ok": True})
        self.server = SimpleNamespace(server_port=8765)
        configure(self.server, Bridge(ENV, self.transport))

    def call(self, path, body=None, host=None, origin=None, token=None):
        host = host or self.server.host
        origin = origin or "http://" + host
        token = token or (self.server.token if body is not None else "local")
        method = "POST" if body is not None else "GET"
        content = json.dumps(body).encode() if body is not None else b""
        headers = (f"{method} {path} HTTP/1.1\r\nHost: {host}\r\nOrigin: {origin}\r\n"
                   f"Content-Length: {len(content)}\r\nContent-Type: application/json\r\nX-Studio: {token}\r\n\r\n")
        req = InMemoryHTTP(headers.encode() + content)
        Studio(req, ("127.0.0.1", 1), self.server)
        header, data = bytes(req.output).split(b"\r\n\r\n")
        self.assertIn(b"X-Content-Type-Options: nosniff", header)
        return int(header.split()[1]), data

    def test_local_app_and_no_filesystem_routes(self):
        status, content = self.call("/")
        self.assertEqual(status, 200)
        self.assertIn(b"Shokunin Studio", content)
        for url in ("/bridge.py", "/.env", "/../index.html"):
            self.assertEqual(self.call(url)[0], 404)

    def test_status_omits_session_data(self):
        status, content = self.call("/api/v1/status")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(content), {"app": "shokunin-studio"})
        self.assertEqual(self.call("/api/v1/status", host="other.test")[0], 403)

    def test_origin_host_and_token(self):
        status, cfg = self.call("/api/v1/config")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(cfg)["token"], self.server.token)
        self.assertEqual(self.call("/", host="external.test")[0], 403)
        body = {"channel": "Slack", "kind": "test"}
        self.assertEqual(self.call("/api/v1/alerts", body, origin="https://outside.test")[0], 403)
        self.assertEqual(self.call("/api/v1/alerts", body, token="wrong")[0], 403)
        self.transport.assert_not_called()
        self.assertEqual(self.call("/api/v1/alerts", body)[0], 200)
        self.transport.assert_called_once()

    def test_validation(self):
        self.assertEqual(self.call("/api/v1/chat", [1])[0], 400)
        self.assertEqual(self.call("/api/v1/chat", {})[0], 400)
        self.assertEqual(self.call("/api/v1/chat", {"message": "a" * 550000})[0], 413)
        self.transport.assert_not_called()

    def test_reproducible_standalone_build_and_csp(self):
        for preview, filename in ((False, "Shokunin-Studio.html"), (True, "site/studio-security.html")):
            contents = (ROOT / filename).read_text(encoding="utf-8")
            self.assertEqual(contents, build(preview))
            script = re.search(r"<script>(.*?)</script>", contents, re.S)[1]
            digest = base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()
            self.assertIn("sha256-" + digest, contents)
            self.assertIn("connect-src 'none'" if preview else "connect-src 'self'", contents)
            self.assertNotIn("url(fonts/", contents)
            self.assertNotIn("APP_JS", contents)


if __name__ == "__main__":
    unittest.main()

