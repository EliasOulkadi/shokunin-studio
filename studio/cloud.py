"""Supabase Auth and PostgREST for explicit, encrypted Studio snapshots only."""
import base64
from datetime import datetime
import json
import re
import secrets
import threading
import time
from urllib import error, request
from uuid import UUID

from bridge import Failure, NoRedirect, field

TABLE = '/rest/v1/shokunin_snapshots'
META = 'id,created_at,tag,bytes'
MAX_BYTES = 4 * 1024 * 1024


def exchange(url, key, token=None, body=None):
    headers = {'apikey': key, 'Content-Type': 'application/json', 'Accept': 'application/json'}
    if token:
        headers['Authorization'] = 'Bearer ' + token
    if body is not None and '/rest/v1/' in url:
        headers['Prefer'] = 'return=representation'
    req = request.Request(url, data=None if body is None else json.dumps(body).encode(), headers=headers)
    try:
        with request.build_opener(NoRedirect).open(req, timeout=40) as res:
            content = res.read(6 * 1024 * 1024 + 1)
            if len(content) > 6 * 1024 * 1024:
                raise Failure('Supabase response too large.')
            return json.loads(content) if content else None
    except error.HTTPError as exc:
        if '/auth/v1/token' in url:
            raise Failure(f'Supabase sign-in failed ({exc.code}). Check project, publishable key and app user.') from None
        if exc.code == 401:
            raise Failure('Supabase session expired. Disconnect and sign in again.') from None
        if exc.code in (403, 404):
            raise Failure('Check the Studio migration, Data API and account permissions in Supabase.') from None
        raise Failure(f'Supabase HTTP {exc.code}. Check the version list before retrying.') from None
    except (OSError, ValueError, RecursionError):
        raise Failure('Supabase unavailable. Check your connection and version list before retrying.') from None


def checked_payload(value):
    if not isinstance(value, str):
        raise ValueError()
    blob = base64.b64decode(value, validate=True)
    if not 49 <= len(blob) <= MAX_BYTES or not blob.startswith(b'SKV1'):
        raise Failure('Expected an encrypted snapshot up to 4 MiB.')
    return value


def metadata(row):
    tag = field(row, 'tag', 12)
    if not re.fullmatch('[a-f0-9]{12}', tag) or type(row['bytes']) is not int:
        raise ValueError()
    return {'id': str(UUID(field(row, 'id', 36))), 'tag': tag, 'size': row['bytes'],
            'time': datetime.fromisoformat(field(row, 'created_at', 64)).timestamp()}


class Cloud:
    def __init__(self, transport=exchange, clock=time.monotonic):
        self.transport, self.clock = transport, clock
        self.lock = threading.Lock()
        self.sessions = {}

    def handle(self, body):
        action = body.get('action')
        with self.lock:
            self.sessions = {k: v for k, v in self.sessions.items() if v[0] > self.clock()}
        if action == 'login':
            url = field(body, 'url', 128).strip().rstrip('/')
            key = field(body, 'key', 256).strip()
            if not re.fullmatch(r'https://[a-z0-9]{20}\.supabase\.co', url):
                raise Failure('Use the hosted Project URL https://<project-ref>.supabase.co.')
            if not re.fullmatch(r'sb_publishable_[A-Za-z0-9_-]{12,220}', key):
                raise Failure('Use an sb_publishable_ key. Admin and service keys are not supported.')
            credentials = {'email': field(body, 'email', 320).strip(), 'password': field(body, 'password', 1024)}
            result = self.transport(url + '/auth/v1/token?grant_type=password', key, body=credentials)
            token = field(result, 'access_token', 16384)
            owner = str(UUID(field(result['user'], 'id', 36)))
            if result['user'].get('is_anonymous') or not re.fullmatch(r'[A-Za-z0-9._-]+', token):
                raise Failure('An authenticated account is required.')
            ttl = min(int(result['expires_in']), 3600)
            if ttl < 1:
                raise Failure('Supabase returned an expired session.')
            # Verify the schema and user read access before reporting a connection.
            rows = self.transport(url + TABLE + '?select=' + META + '&owner_id=eq.' + owner + '&limit=1', key, token)
            if not isinstance(rows, list):
                raise Failure('Unexpected Supabase response.')
            handle = secrets.token_urlsafe(32)
            with self.lock:
                self.sessions[handle] = (self.clock() + ttl, url, key, token, owner)
            return {'session': handle, 'expires': ttl, 'ref': url.split('/')[2].split('.')[0]}
        handle = field(body, 'session', 64)
        with self.lock:
            session = self.sessions.pop(handle, None) if action == 'logout' else self.sessions.get(handle)
        if not session:
            if action == 'logout':
                return {'disconnected': True}
            raise Failure('Supabase session expired. Disconnect and sign in again.')
        _, url, key, token, owner = session
        if action == 'logout':
            self.transport(url + '/auth/v1/logout?scope=local', key, token, {})
            return {'disconnected': True}
        endpoint = url + TABLE
        owner_filter = '&owner_id=eq.' + owner
        if action == 'save':
            tag = field(body, 'tag', 12)
            if not re.fullmatch('[a-f0-9]{12}', tag):
                raise ValueError()
            values = {'tag': tag, 'payload': checked_payload(body['data'])}
            rows = self.transport(endpoint + '?select=' + META, key, token, values)
            if not isinstance(rows, list) or len(rows) != 1:
                raise Failure('No save receipt. Check the version list before retrying.')
            return metadata(rows[0])
        if action == 'list':
            offset = body.get('offset', 0)
            if type(offset) is not int or not 0 <= offset <= 1000000:
                raise ValueError()
            query = '?select=' + META + owner_filter + '&order=created_at.desc,id.desc&limit=51&offset=' + str(offset)
            rows = self.transport(endpoint + query, key, token)
            if not isinstance(rows, list):
                raise Failure('Invalid version list.')
            return {'versions': [metadata(row) for row in rows[:50]], 'more': len(rows) > 50}
        if action == 'read':
            version = str(UUID(field(body, 'id', 36)))
            query = '?select=payload' + owner_filter + '&id=eq.' + version + '&limit=1'
            rows = self.transport(endpoint + query, key, token)
            if not isinstance(rows, list) or len(rows) != 1:
                raise Failure('Version unavailable for this account.')
            return {'data': checked_payload(rows[0]['payload'])}
        raise ValueError()
