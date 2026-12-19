"""Append-only versions of browser-encrypted project backups. The service never receives the password."""
import base64
import os
from pathlib import Path
import re
import sqlite3
import time
from contextlib import closing

MAX_BYTES = 24 * 1024 * 1024


def location():
    if os.name == 'nt':
        root = Path(os.environ.get('LOCALAPPDATA') or Path.home() / 'AppData' / 'Local')
        return root / 'Shokunin Studio' / 'versions.sqlite3'
    root = Path(os.environ.get('XDG_DATA_HOME') or Path.home() / '.local/share')
    if not root.is_absolute():
        root = Path.home() / '.local/share'
    return root / 'shokunin-studio' / 'versions.sqlite3'


def archive(body, path=None):
    action = body.get('action')
    if action not in ('save', 'list', 'read'):
        raise ValueError()
    path = path or location()
    if action == 'list' and not path.exists():
        return {'versions': []}
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    if path.is_symlink():
        raise ValueError()
    if not path.exists():
        path.touch(mode=0o600, exist_ok=True)
    with closing(sqlite3.connect(path, timeout=5)) as db, db:
        db.execute("""CREATE TABLE IF NOT EXISTS versions (
                       id INTEGER PRIMARY KEY, created INTEGER NOT NULL,
                       tag TEXT NOT NULL, payload BLOB NOT NULL)""")
        if action == 'save':
            tag = body.get('tag', '')
            if not isinstance(tag, str) or not re.fullmatch('[a-f0-9]{12}', tag):
                raise ValueError()
            blob = base64.b64decode(body.get('data', ''), validate=True)
            if not 49 <= len(blob) <= MAX_BYTES or not blob.startswith(b'SKV1'):
                raise ValueError()
            cursor = db.execute('INSERT INTO versions(created,tag,payload) VALUES(?,?,?)',
                                (int(time.time()), tag, blob))
            return {'id': cursor.lastrowid}
        if action == 'read':
            version = body.get('id')
            if type(version) is not int or version < 1:
                raise ValueError()
            match = db.execute('SELECT payload FROM versions WHERE id=?', (version,)).fetchone()
            if not match:
                raise ValueError()
            return {'data': base64.b64encode(match[0]).decode('ascii')}
        before = body.get('before', 2**63-1)
        if type(before) is not int or before < 1:
            raise ValueError()
        rows = db.execute('SELECT id, created, tag, length(payload) FROM versions WHERE id<? ORDER BY id DESC LIMIT 50',
                          (before,))
        return {'versions': [dict(zip(('id','time','tag','size'), row)) for row in rows]}
