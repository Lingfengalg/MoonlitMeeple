# SPDX-License-Identifier: GPL-3.0-or-later
"""Invitation-gated local accounts. Each call owns its SQLite connection."""
from contextlib import closing, contextmanager
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import stat
import time
import unicodedata


ITERATIONS = 600_000
SESSION_LIFETIME = 30 * 24 * 60 * 60
MAX_SESSIONS = 8
LOGIN_ERROR = "账号或密码错误。"
STORE_ERROR = "账号存储不可用，请检查专用目录和文件权限。"
INVITE_ERROR = "邀请码配置缺失或无效，请先配置专用目录中的 invite.json。"
NAME = re.compile(r"[A-Za-z0-9_\-\u3007\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff"
                  r"\U00020000-\U0002ee5f\U00030000-\U000323af]{2,16}")
ROLE_PREFIXES = ("系统", "管理员", "官方", "服务器", "客服", "房管", "机器人", "裁判",
                 "system", "admin", "official", "moderator", "server")
ROLES = {"root", "bot", "robot", "gm", "staff", "support", "房主", "电脑", "游客", "人机", "公告"}
TOKEN = re.compile(r"[0-9a-f]{64}")


def _name(value):
    if type(value) is not str or len(value) > 128:
        raise ValueError("请输入有效的用户名。")
    name = unicodedata.normalize("NFKC", value)
    if not NAME.fullmatch(name) or any(unicodedata.category(c)[0] == "C" for c in name):
        raise ValueError("用户名需为 2 至 16 个汉字、英文字母、数字、下划线或连字符。")
    key = name.casefold()
    role = key.replace("_", "").replace("-", "").strip("0123456789")
    if role in ROLES or role.startswith(ROLE_PREFIXES):
        raise ValueError("此名称为系统保留名称。")
    return name, key


def _password(value):
    if type(value) is not str or not 8 <= len(value) <= 128 or value.isspace():
        raise ValueError("密码需为 8 至 128 个字符，不能全为空白。")
    try:
        return value.encode("utf-8")
    except UnicodeEncodeError:
        raise ValueError("密码含无效字符。") from None


def _derive(secret, salt):
    return hashlib.pbkdf2_hmac("sha256", secret, salt, ITERATIONS)


def _session_hash(token):
    if type(token) is str and TOKEN.fullmatch(token):
        return hashlib.sha256(token.encode("ascii")).digest()
    return None


def _private(path, *, folder=False, tighten=False):
    """Reject redirects and shared files. On Windows the private directory supplies ACLs."""
    meta = path.lstat()
    expected = stat.S_ISDIR if folder else stat.S_ISREG
    if (not expected(meta.st_mode) or getattr(meta, "st_file_attributes", 0) & 0x400
            or (not folder and meta.st_nlink != 1)):
        raise ValueError(STORE_ERROR)
    if os.name == "posix":
        if meta.st_uid != os.geteuid():
            raise ValueError(STORE_ERROR)
        if meta.st_mode & 0o077:
            if not tighten:
                raise ValueError(STORE_ERROR)
            path.chmod(0o700 if folder else 0o600)
    return meta


def _invitation(path):
    """Read only the two precomputed fields. Refuse extra or duplicate keys."""
    try:
        meta = _private(path, tighten=True)
        if not 1 <= meta.st_size <= 1024:
            raise ValueError
        with path.open("rb") as src:
            if not os.path.samestat(meta, os.fstat(src.fileno())):
                raise ValueError
            raw = src.read(1025)
        if len(raw) != meta.st_size:
            raise ValueError
        pairs = json.loads(raw.decode("utf-8"), object_pairs_hook=list)
        if type(pairs) is not list or len(pairs) != 2 or any(type(p) is not tuple for p in pairs):
            raise ValueError
        settings = dict(pairs)
        salt, digest = settings["salt"], settings["digest"]
        if not re.fullmatch(r"[0-9a-f]{32}", salt) or not TOKEN.fullmatch(digest):
            raise ValueError
        return bytes.fromhex(salt), bytes.fromhex(digest)
    except (OSError, ValueError, TypeError, KeyError, RecursionError):
        raise ValueError(INVITE_ERROR) from None


class AccountStore:
    """Use a dedicated directory containing an operator-created invite.json."""

    def __init__(self, folder: Path, *, clock=time.time):
        self.clock = clock
        self.folder = Path(folder).absolute()
        self.path = self.folder / "accounts.sqlite3"
        try:
            if (str(self.folder).startswith(("//", "\\\\")) or self.folder.parent == self.folder
                    or self.folder.resolve(strict=True) != self.folder):
                raise ValueError(STORE_ERROR)
            self._invite_salt, self._invite_digest = _invitation(self.folder / "invite.json")
            self._directory = _private(self.folder, folder=True, tighten=True)
            self._dummy_salt = secrets.token_bytes(16)
            # Precreate with a private mode even under a permissive process umask.
            try:
                fd = os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_RDWR, 0o600)
            except FileExistsError:
                self._database = _private(self.path, tighten=True)
            else:
                try:
                    self._database = os.fstat(fd)
                finally:
                    os.close(fd)
        except (OSError, RuntimeError):
            raise ValueError(STORE_ERROR) from None
        with self._db(write=True) as db:
            db.execute("""CREATE TABLE IF NOT EXISTS accounts (
                id INTEGER PRIMARY KEY,
                name_key TEXT UNIQUE NOT NULL,
                name TEXT NOT NULL,
                salt BLOB NOT NULL CHECK(length(salt) = 16),
                password_hash BLOB NOT NULL CHECK(length(password_hash) = 32)
            )""")
            db.execute("""CREATE TABLE IF NOT EXISTS sessions (
                id INTEGER PRIMARY KEY,
                account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
                token_hash BLOB UNIQUE NOT NULL CHECK(length(token_hash) = 32),
                expires_at REAL NOT NULL
            )""")
            db.execute("CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires_at)")
            db.execute("CREATE INDEX IF NOT EXISTS session_owner ON sessions(account_id, id DESC)")

    @contextmanager
    def _db(self, *, write=False):
        try:
            # A running store must not silently switch to a replacement directory
            # or database between password verification and session issuance.
            if (not os.path.samestat(self._directory, _private(self.folder, folder=True))
                    or not os.path.samestat(self._database, _private(self.path))):
                raise ValueError(STORE_ERROR)
            for suffix in ("-journal", "-wal", "-shm"):
                try:
                    _private(self.path.with_name(self.path.name + suffix))
                except FileNotFoundError:
                    pass
            uri = self.path.as_uri() + ("?mode=rw" if write else "?mode=ro")
            with closing(sqlite3.connect(uri, uri=True, timeout=5, isolation_level=None)) as db:
                db.execute("PRAGMA trusted_schema=OFF")
                db.execute("PRAGMA foreign_keys=ON")
                db.execute("PRAGMA temp_store=MEMORY")
                with db:
                    if write:
                        db.execute("BEGIN IMMEDIATE")
                    yield db
        except (OSError, sqlite3.Error):
            raise ValueError(STORE_ERROR) from None

    def _issue(self, db, account_id):
        now = self.clock()
        token = secrets.token_hex(32)
        db.execute("DELETE FROM sessions WHERE expires_at <= ?", (now,))
        db.execute("INSERT INTO sessions(account_id, token_hash, expires_at) VALUES(?,?,?)",
                   (account_id, _session_hash(token), now + SESSION_LIFETIME))
        # Stable ordering even when multiple devices log in at the exact same time.
        db.execute("""DELETE FROM sessions WHERE id IN (
                         SELECT id FROM sessions WHERE account_id = ?
                         ORDER BY id DESC LIMIT -1 OFFSET ?
                      )""", (account_id, MAX_SESSIONS))
        return token

    def register(self, name, password, code):
        canonical, key = _name(name)
        password_bytes = _password(password)
        if (type(code) is not str or not re.fullmatch(r"[0-9]{8}", code)
                or not hmac.compare_digest(_derive(code.encode("ascii"), self._invite_salt),
                                           self._invite_digest)):
            raise ValueError("邀请码无效，请输入 8 位数字。")
        salt = secrets.token_bytes(16)
        digest = _derive(password_bytes, salt)
        # Derivations run without a database lock. The uniqueness check, account
        # creation and first session are all part of the same transaction.
        with self._db(write=True) as db:
            row = db.execute("""INSERT INTO accounts(name_key, name, salt, password_hash)
                                VALUES(?,?,?,?) ON CONFLICT(name_key) DO NOTHING""",
                             (key, canonical, salt, digest))
            if row.rowcount != 1:
                raise ValueError("该用户名已被使用。")
            token = self._issue(db, row.lastrowid)
        return canonical, token

    def login(self, name, password):
        try:
            _, key = _name(name)
            password_bytes = _password(password)
        except ValueError:
            raise ValueError(LOGIN_ERROR) from None
        with self._db() as db:
            row = db.execute("SELECT id, name, salt, password_hash FROM accounts WHERE name_key = ?",
                             (key,)).fetchone()
        # Unknown but well-formed names incur the same derivation and comparison.
        salt, expected = row[2:] if row else (self._dummy_salt, bytes(32))
        if not hmac.compare_digest(_derive(password_bytes, salt), expected) or row is None:
            raise ValueError(LOGIN_ERROR)
        with self._db(write=True) as db:
            token = self._issue(db, row[0])
        return row[1], token

    def lookup(self, raw_token):
        digest = _session_hash(raw_token)
        if digest is None:
            return None
        with self._db() as db:
            row = db.execute("""SELECT a.name FROM sessions AS s
                                JOIN accounts AS a ON s.account_id = a.id
                                WHERE s.token_hash = ? AND s.expires_at > ?""",
                             (digest, self.clock())).fetchone()
        return row[0] if row else None

    def logout(self, raw_token):
        digest = _session_hash(raw_token)
        if digest is not None:
            with self._db(write=True) as db:
                db.execute("DELETE FROM sessions WHERE token_hash = ?", (digest,))
