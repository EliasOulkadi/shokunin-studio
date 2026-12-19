import base64
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock, patch

import test_studio
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from bridge import Failure
from cloud import Cloud, exchange

USER = 'a4d76102-39ff-456b-9aa3-d45cb3b3789c'
VERSION = 'adf1e8ab-4151-42b7-837d-f6c486364201'
LOGIN = {'action': 'login', 'email': 'studio@example.invalid', 'password': 'synthetic-only',
         'url': 'https://abcdefghijklmnopqrst.supabase.co', 'key': 'sb_publishable_synthetic_only'}
DATA = base64.b64encode(b'SKV1' + bytes(60)).decode()
ROW = {'id': VERSION, 'created_at': '2026-12-19T13:13:59Z', 'tag': 'aabbccddeeff', 'bytes': len(DATA)}


class TestCloud(unittest.TestCase):
    def setUp(self):
        self.now = 12
        self.auth = {'user': {'id': USER}, 'access_token': 'session.jwt.test', 'refresh_token': 'unused', 'expires_in': 80}
        self.transport = Mock(side_effect=[self.auth, []])
        self.cloud = Cloud(self.transport, lambda: self.now)

    def test_auth_is_not_exported_and_session_expires(self):
        response = self.cloud.handle(LOGIN)
        self.assertNotIn('session.jwt.test', json.dumps(response))
        self.assertNotIn('synthetic-only', str(self.cloud.sessions))
        self.assertNotIn('unused', str(self.cloud.sessions))
        self.assertTrue(self.transport.call_args_list[0].args[0].endswith('/auth/v1/token?grant_type=password'))
        self.now += 81
        with self.assertRaises(Failure):
            self.cloud.handle({'action': 'list', 'session': response['session']})
        self.assertFalse(self.cloud.sessions)

    def test_fixed_endpoint_and_publishable_key_only(self):
        for url in ('http://abcdefghijklmnopqrst.supabase.co', 'https://localhost',
                    LOGIN['url'] + '.invalid', LOGIN['url'] + '/path', LOGIN['url'] + '@example.invalid'):
            with self.assertRaises(Failure):
                self.cloud.handle({**LOGIN, 'url': url})
        for key in ('sb_secret_not_allowed', 'service_role', 'JWT'):
            with self.assertRaises(Failure):
                self.cloud.handle({**LOGIN, 'key': key})
        self.transport.assert_not_called()

    def test_only_opaque_payload_and_tag_are_sent(self):
        session = self.cloud.handle(LOGIN)['session']
        self.transport.side_effect = [[ROW], [ROW]*51, [{'payload': DATA}], None]
        def call(action, **kw):
            return self.cloud.handle(dict(kw, session=session, action=action))
        with self.assertRaises(Failure):
            call('save', data=base64.b64encode(b'plain text').decode(), tag=ROW['tag'])
        with self.assertRaises(ValueError):
            call('read', id='not-a-uuid')
        receipt = call('save', data=DATA, tag=ROW['tag'], title='private', owner_id='untrusted')
        self.assertEqual(receipt['id'], VERSION)
        self.assertEqual(self.transport.call_args.args[3], {'tag': ROW['tag'], 'payload': DATA})
        result = call('list', offset=50)
        self.assertTrue(result['more'])
        self.assertEqual(len(result['versions']), 50)
        self.assertNotIn('payload', self.transport.call_args.args[0])
        self.assertIn('owner_id=eq.' + USER, self.transport.call_args.args[0])
        self.assertEqual(call('read', id=VERSION)['data'], DATA)
        self.assertIn('id=eq.' + VERSION, self.transport.call_args.args[0])
        call('logout')
        self.assertTrue(self.transport.call_args.args[0].endswith('logout?scope=local'))
        with self.assertRaises(Failure):
            call('list')

    def test_headers_and_transport_error_redaction(self):
        with patch('cloud.request.build_opener') as opener:
            opener.return_value.open.return_value.__enter__.return_value.read.return_value = b'[]'
            exchange(LOGIN['url'] + '/rest/v1/shokunin_snapshots', LOGIN['key'], 'jwt', {'tag': ROW['tag']})
            req = opener.return_value.open.call_args.args[0]
            self.assertEqual(req.get_header('Apikey'), LOGIN['key'])
            self.assertEqual(req.get_header('Authorization'), 'Bearer jwt')
            self.assertEqual(req.get_header('Prefer'), 'return=representation')
            opener.return_value.open.side_effect = OSError('secret')
            with self.assertRaises(Failure) as err:
                exchange(LOGIN['url'], LOGIN['key'])
            self.assertNotIn('secret', str(err.exception))

    def test_local_service_origin_and_bad_credentials(self):
        client = test_studio.TestServer()
        client.setUp()
        client.server.cloud = self.cloud
        self.assertEqual(client.call('/api/v1/cloud', LOGIN, origin='https://outside.invalid')[0], 403)
        self.assertEqual(client.call('/api/v1/cloud', LOGIN, token='bad')[0], 403)
        self.transport.assert_not_called()
        status, response = client.call('/api/v1/cloud', LOGIN)
        self.assertEqual(status, 200)
        self.assertNotIn(b'session.jwt.test', response)
        self.assertNotIn(json.loads(response)['session'].encode(), client.call('/api/v1/config')[1])

if __name__ == '__main__':
    unittest.main()
