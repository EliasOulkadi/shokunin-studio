import base64
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

import test_studio
from bridge import Bridge, Failure, PROVIDERS, post
from vault import archive


class Connections(unittest.TestCase):
    def test_six_adapters(self):
        self.assertEqual(len(PROVIDERS), 6)
        for profile in PROVIDERS:
            with self.subTest(provider=profile):
                answer = {
                    "choices": [{"message": {"content": "result"}}],
                    "output": [{"type": "message", "content": [{"type": "output_text", "text": "result"}]}],
                    "message": {"content": "result"},
                    "content": [{"type": "text", "text": "result"}],
                    "usage": {"prompt_tokens": 112, "completion_tokens": 5},
                    "prompt_eval_count": 112, "eval_count": 5,
                }
                if profile == "anthropic":
                    answer["usage"] = {"input_tokens": 90, "cache_read_input_tokens": 22, "output_tokens": 5}
                if profile == "codex":
                    answer["usage"] = {"input_tokens": 112, "input_tokens_details": {"cached_tokens": 12}, "output_tokens": 5}
                mock = Mock(return_value=answer)
                bridge = Bridge({}, mock)
                cfg = bridge.profile({"provider": profile, "model": "org/test:latest", "key": "TEST_SECRET"})
                self.assertNotIn("TEST_SECRET", json.dumps(cfg))
                query = {"role": "reviewer", "provider": profile, "limit": 768, "context": {}, "question": "QA"}
                response = bridge.ask(query)
                url, payload, token = mock.call_args.args
                self.assertEqual(url, PROVIDERS[profile][-1])
                self.assertNotIn('tools', payload)
                self.assertEqual(token, None if profile == 'ollama' else 'TEST_SECRET')
                self.assertEqual(response['answer'], 'result')
                self.assertEqual(response['usage']['input'], 112)
                self.assertEqual(response['usage']['output'], 5)
                if profile == "ollama":
                    self.assertEqual(payload["options"]["num_predict"], 768)
                elif profile == "codex":
                    self.assertEqual(payload["max_output_tokens"], 768)
                else:
                    self.assertEqual(payload["max_tokens"], 768)
                with self.assertRaises(ValueError):
                    bridge.ask({**query, 'limit': 999999})
                with self.assertRaises(Failure):
                    bridge.ask({**query, 'profile': 'another model'})
                bridge.profile({"provider": profile, "remove": True})
                with self.assertRaises(ValueError):
                    bridge.ask(query)

    def test_transport_headers(self):
        with patch('bridge.request.build_opener') as opener:
            opener.return_value.open.return_value.__enter__.return_value.read.return_value = b'{}'
            post(PROVIDERS["anthropic"][-1], {}, "TEST_SECRET")
            headers = dict(opener.return_value.open.call_args.args[0].header_items())
            self.assertEqual(headers["X-api-key"], "TEST_SECRET")
            self.assertNotIn('Authorization', headers)
            self.assertEqual(headers['Anthropic-version'], '2023-06-01')

    def test_profile_is_process_local_and_origin_bound(self):
        client = test_studio.TestServer()
        client.setUp()
        data = {"provider": "openrouter", "key": "TEST_SECRET", "model": "org/example"}
        self.assertEqual(client.call('/api/v1/profile', data, token='bad')[0], 403)
        status, response = client.call('/api/v1/profile', data)
        self.assertEqual(status, 200)
        self.assertNotIn(b"TEST_SECRET", response)
        self.assertNotIn(b"TEST_SECRET", client.call('/api/v1/config')[1])
        self.assertNotIn('openrouter', Bridge({}).config()['models'])
        for bad in [{"provider": "invalid"}, {"key": "line\nbreak"}, {"model": "a\tb"}]:
            self.assertEqual(client.call('/api/v1/profile', {**data, **bad})[0], 400)
        client.transport.assert_not_called()


class Versions(unittest.TestCase):
    def test_versions_and_pagination(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp, 'db.sqlite3')
            def call(**kw):
                return archive(kw, path)
            self.assertEqual(call(action="list")['versions'], [])
            self.assertFalse(path.exists())
            for i in range(52):
                blob = base64.b64encode(b'SKV1' + bytes([i])*65).decode()
                self.assertEqual(call(action='save', tag='aaaabbbbcccc', data=blob)['id'], i+1)
            rows = call(action='list')['versions']
            self.assertEqual(len(rows), 50)
            self.assertEqual(len(call(action='list', before=rows[-1]['id'])['versions']), 2)
            self.assertNotIn('data', rows[0])
            self.assertEqual(call(action='read', id=52)['data'], blob)
            with self.assertRaises(ValueError):
                call(action='save', tag='aaaabbbbcccc', data='plain')
            with self.assertRaises(ValueError):
                call(action='read', id=999)

    def test_vault_rejects_foreign_origin(self):
        client = test_studio.TestServer()
        client.setUp()
        with patch('serve.archive', return_value={'versions': []}) as store:
            self.assertEqual(client.call('/api/v1/vault', {'action': 'list'}, origin='https://other.invalid')[0], 403)
            store.assert_not_called()
            self.assertEqual(client.call('/api/v1/vault', {'action': 'list'})[0], 200)

if __name__ == '__main__':
    unittest.main()
