# SPDX-License-Identifier: GPL-3.0-or-later
"""Nginx-only account upstream over a private Unix stream socket. No TCP or access logs."""
import argparse
import asyncio
from collections import OrderedDict, deque
from concurrent.futures import ThreadPoolExecutor
from contextlib import suppress
from dataclasses import dataclass
import hashlib
from http import HTTPStatus
import ipaddress
import json
import os
from pathlib import Path
import re
import signal
import socket
import stat
import sys
import time
import unicodedata
from urllib.parse import urlsplit

from .account_store import AccountStore, LOGIN_ERROR, SESSION_LIFETIME, STORE_ERROR


PROJECT = Path(__file__).resolve().parents[1]
COOKIE = "__Host-jiangyue"
MAX_BODY = 4096
MAX_HEADER = 16384
MAX_CONNECTIONS = 64
MAX_CLIENTS = 1024
WINDOW = 60
LIMITS = {"register": 12, "login": 24, "logout": 36}
FIELDS = {"register": {"name", "password", "code"}, "login": {"name", "password"}, "logout": set()}
METHODS = {"/_account/" + key: "POST" for key in FIELDS}
METHODS.update({"/_account/status": "GET", "/_account/check": "GET", "/_account/active": "GET"})
TOKEN = re.compile(r"[a-f0-9]{64}")
HEADER_NAME = re.compile(r"[!#$%&'*+.^_\x60|~A-Za-z0-9-]+")
DENIED = "请求来源不符。"
BAD_INPUT = "请求格式无效。"
UNAVAILABLE = "账号服务暂不可用，请稍后再试。"


@dataclass(frozen=True, slots=True)
class Reply:
    status: int
    headers: dict
    body: bytes

    def wire(self):
        first = f"HTTP/1.1 {self.status} {HTTPStatus(self.status).phrase}\r\n"
        lines = "".join(f"{key}: {value}\r\n" for key, value in self.headers.items())
        return (first + lines + "\r\n").encode("ascii") + self.body


def reply(status, payload=None, **headers):
    body = b""
    base = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
            "Cross-Origin-Resource-Policy": "same-origin", "Connection": "close"}
    if payload is not None:
        body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        base["Content-Type"] = "application/json; charset=utf-8"
    if status != 204:
        base["Content-Length"] = str(len(body))
    return Reply(status, {**base, **headers}, body)


def failure(status, reason, **headers):
    return reply(status, {"ok": False, "error": reason}, **headers)


def _authority(origin):
    try:
        parts = urlsplit(origin)
        if (not origin.isascii() or not parts.hostname or parts.port == 0
                or origin != "https://" + parts.netloc or not re.fullmatch(
                    r"(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:]+\])(?::[1-9][0-9]{0,4})?", parts.netloc)):
            raise ValueError
        return parts.netloc
    except (AttributeError, TypeError, ValueError):
        raise ValueError("请填写完整 HTTPS 来源，只包含主机和可选端口。") from None


def _headers(pairs):
    result = {}
    for key, value in pairs:
        if not HEADER_NAME.fullmatch(key) or re.search(r"[\x00-\x08\x0a-\x1f\x7f]", value):
            raise ValueError
        key = key.lower()
        if key in result or key in {"transfer-encoding", "upgrade", "expect"}:
            raise ValueError
        result[key] = value.strip(" \t")
    return result


def _body_length(headers):
    length = headers.get("content-length", "0")
    if not re.fullmatch(r"[0-9]{1,10}", length):
        raise ValueError
    size = int(length)
    if size > MAX_BODY:
        raise OverflowError
    return size


def _client(headers):
    # The only permitted source is a header overwritten by Nginx with $remote_addr.
    value = headers.get("x-moonlit-client", "")
    if "%" in value or len(value) > 45:
        return None
    try:
        address = ipaddress.ip_address(value)
    except ValueError:
        return None
    return str(getattr(address, "ipv4_mapped", None) or address)


def _cookie(headers):
    matches = []
    for part in headers.get("cookie", "").split(";"):
        key, _, value = part.strip().partition("=")
        if key == COOKIE:
            matches.append(value)
    return matches[0] if len(matches) == 1 and TOKEN.fullmatch(matches[0]) else None


def _session_cookie(token):
    age = SESSION_LIFETIME if token else 0
    return f"{COOKIE}={token}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age={age}"


def _unique(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError
    return result


def _payload(body, action):
    obj = json.loads(body.decode("utf-8"), object_pairs_hook=_unique)
    if (type(obj) is not dict or set(obj) != FIELDS[action]
            or any(type(value) is not str for value in obj.values())):
        raise ValueError
    return obj


class Attempts:
    """Rolling limits. Bounded even with many different source addresses."""
    def __init__(self, clock):
        self.clock = clock
        self.history = OrderedDict()

    def allow(self, ip, action):
        now = self.clock()
        cutoff = now - WINDOW
        while self.history and next(iter(self.history.values()))[-1][0] <= cutoff:
            self.history.popitem(last=False)
        if ip not in self.history:
            if len(self.history) >= MAX_CLIENTS:
                return False
            self.history[ip] = deque()
        bucket = self.history[ip]
        while bucket and bucket[0][0] <= cutoff:
            bucket.popleft()
        if sum(kind == action for _, kind in bucket) >= LIMITS[action]:
            return False
        bucket.append((now, action))
        self.history.move_to_end(ip)
        return True


class _Busy(Exception):
    pass


class _Worker:
    """Keep costly password derivations out of the independent session check queue."""
    def __init__(self, name, limit):
        self.pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix=name)
        self.limit = limit
        self.pending = 0

    def _finished(self, future):
        self.pending -= 1
        if not future.cancelled():
            future.exception()  # A disconnected request must not cause an unobserved traceback.

    async def call(self, function, *args):
        if self.pending >= self.limit:
            raise _Busy
        future = asyncio.get_running_loop().run_in_executor(self.pool, function, *args)
        self.pending += 1
        future.add_done_callback(self._finished)
        return await asyncio.shield(future)

    def close(self):
        self.pool.shutdown(wait=True)


class AccountService:
    def __init__(self, store, origin, *, clock=time.monotonic):
        self.authority = _authority(origin)
        self.origin = origin
        self.store = store
        self.attempts = Attempts(clock)
        self.auth = _Worker("account-auth", 10)
        self.sessions = _Worker("account-sessions", 48)

    def close(self):
        self.auth.close()
        self.sessions.close()

    def _active(self, digest):
        # Private Unix peer only. Never accept this hash instead of a browser cookie.
        with self.store._db() as db:
            row = db.execute("""SELECT a.name FROM sessions AS s
                                JOIN accounts AS a ON s.account_id = a.id
                                WHERE s.token_hash = ? AND s.expires_at > ?""",
                             (bytes.fromhex(digest), self.store.clock())).fetchone()
        return row[0] if row else None

    async def handle(self, method, path, headers, body=b""):
        """Process one normalized upstream request. No user data in error diagnostics."""
        try:
            h = _headers(headers.items() if isinstance(headers, dict) else headers)
            if len(body) > MAX_BODY:
                raise OverflowError
            if _body_length(h) != len(body):
                raise ValueError
        except OverflowError:
            return failure(413, "请求正文不能超过 4096 字节。")
        except (TypeError, ValueError):
            return failure(400, BAD_INPUT)
        ip = _client(h)
        if (not ip or h.get("host") != self.authority
                or h.get("origin", self.origin) != self.origin):
            return failure(403, DENIED)
        if path not in METHODS:
            return failure(404, "没有此接口。")
        if method != METHODS[path]:
            return failure(405, "请求方法不正确。", Allow=METHODS[path])
        action = path.rsplit("/", 1)[1]
        token = _cookie(h)
        try:
            if method == "GET":
                if body:
                    return failure(400, BAD_INPUT)
                if action == "active":
                    # Nginx must not route this location, even via auth_request.
                    if h.get("x-moonlit-client") != "127.0.0.1" or "cookie" in h or "origin" in h:
                        return failure(403, DENIED)
                    digest = h.get("x-moonlit-session", "")
                    if not TOKEN.fullmatch(digest):
                        return reply(401)
                    name = await self.sessions.call(self._active, digest)
                else:
                    name = await self.sessions.call(self.store.lookup, token) if token else None
                if action in {"check", "active"}:
                    if name is None:
                        return reply(401)
                    # Derive the same unique name key as AccountStore. Nginx must
                    # overwrite any client-supplied subject with this response header.
                    key = unicodedata.normalize("NFKC", name).casefold().encode("utf-8")
                    proof = {"X-Moonlit-Subject": hashlib.sha256(key).hexdigest()}
                    if action == "check":
                        proof["X-Moonlit-Session"] = hashlib.sha256(token.encode("ascii")).hexdigest()
                    return reply(204, **proof)
                return reply(200, {"ok": True, "name": name})
            if h.get("origin") != self.origin or h.get("x-moonlit-account") != "1":
                return failure(403, DENIED)
            if not re.fullmatch(r"application/json(?:\s*;\s*charset=utf-8)?",
                                h.get("content-type", ""), re.I | re.ASCII):
                return failure(415, "请求必须使用 JSON。")
            if not self.attempts.allow(ip, action):
                return failure(429, "请求过于频繁，请稍后再试。", **{"Retry-After": str(WINDOW)})
            try:
                fields = _payload(body, action)
            except (ValueError, RecursionError):
                return failure(400, BAD_INPUT)
            if action == "logout":
                if token:
                    await self.sessions.call(self.store.logout, token)
                name, issued = None, ""
            elif action == "register":
                name, issued = await self.auth.call(
                    self.store.register, fields["name"], fields["password"], fields["code"])
            else:
                name, issued = await self.auth.call(self.store.login, fields["name"], fields["password"])
            return reply(200, {"ok": True, "name": name}, **{"Set-Cookie": _session_cookie(issued)})
        except _Busy:
            return failure(503, UNAVAILABLE, **{"Retry-After": "2"})
        except ValueError as exc:
            if str(exc) == LOGIN_ERROR:
                return failure(401, LOGIN_ERROR)
            if action == "register" and str(exc) != STORE_ERROR:
                return failure(400, "注册失败，请确认邀请码、用户名是否可用和密码长度。")
            return failure(503, UNAVAILABLE)
        except Exception:
            return failure(503, UNAVAILABLE)

    async def _request(self, reader):
        header = await reader.readuntil(b"\r\n\r\n")
        if len(header) > MAX_HEADER:
            raise asyncio.LimitOverrunError("headers", len(header))
        lines = header[:-4].decode("latin-1").split("\r\n")
        method, path, version = lines[0].split(" ")
        if version not in {"HTTP/1.0", "HTTP/1.1"} or len(lines) > 65:
            raise ValueError
        fields = _headers(line.split(":", 1) for line in lines[1:])
        size = _body_length(fields)
        return method, path, fields, await reader.readexactly(size)

    async def connection(self, reader, writer, *, verify_only=False):
        """One request per connection; Nginx handles TLS, client buffering and keepalive."""
        try:
            try:
                request = await asyncio.wait_for(self._request(reader), timeout=5)
                if verify_only and request[:2] != ("GET", "/_account/active"):
                    response = failure(403, DENIED)
                else:
                    response = await self.handle(*request)
            except asyncio.LimitOverrunError:
                response = failure(431, "请求头过大。")
            except OverflowError:
                response = failure(413, "请求正文不能超过 4096 字节。")
            except TimeoutError:
                response = failure(408, "请求超时。")
            except (ValueError, asyncio.IncompleteReadError):
                response = failure(400, BAD_INPUT)
            except Exception:
                response = failure(503, UNAVAILABLE)
            writer.write(response.wire())
            await asyncio.wait_for(writer.drain(), timeout=2)
        except (OSError, TimeoutError, RuntimeError):
            pass
        finally:
            writer.close()
            with suppress(OSError, RuntimeError, TimeoutError):
                await asyncio.wait_for(writer.wait_closed(), timeout=2)


def _location(path, project):
    project = Path(project).resolve(strict=True)
    path = Path(path).absolute()
    if (path == project or not path.is_relative_to(project) or path.is_relative_to(project / "web")
            or path.resolve() != path):
        raise ValueError("请使用项目内的专用私有目录。")
    return path


def _socket_path(path, project):
    path = _location(path, project)
    if path.parent == Path(project).resolve(strict=True) or os.path.lexists(path):
        raise ValueError("套接字需要位于独立目录，且不能已存在。")
    path.parent.mkdir(mode=0o750, exist_ok=True)
    parent = path.parent.lstat()
    if (not stat.S_ISDIR(parent.st_mode) or parent.st_uid != os.geteuid()
            or parent.st_mode & 0o027 or path.parent.resolve(strict=True) != path.parent):
        raise ValueError("套接字目录应归本用户所有，权限限制为 0750 或更严格。")
    return path


async def serve_unix(service, path, stop, *, project=PROJECT, ready=None, verify_only=False):
    """Bind a fresh pathname only. Never unlink a pre-existing or replacement socket."""
    if os.name != "posix" or not hasattr(socket, "AF_UNIX"):
        raise RuntimeError("账号服务需要 Unix 域套接字。")
    path = _socket_path(path, project)
    active = set()

    def finished(task):
        active.discard(task)
        if not task.cancelled():
            task.exception()

    def accept(reader, writer):
        if len(active) >= MAX_CONNECTIONS:
            with suppress(OSError, RuntimeError):
                writer.write(failure(503, UNAVAILABLE).wire())
            writer.close()
            return
        task = asyncio.create_task(service.connection(reader, writer, verify_only=verify_only))
        active.add(task)
        task.add_done_callback(finished)

    listener = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    original = server = None
    try:
        # Supplying our own listener avoids asyncio's automatic stale-socket unlink.
        listener.setblocking(False)
        listener.bind(os.fspath(path))
        original = path.lstat()
        if not stat.S_ISSOCK(original.st_mode):
            raise ValueError("套接字路径异常。")
        path.chmod(0o660)
        options = {"cleanup_socket": False} if sys.version_info >= (3, 13) else {}
        server = await asyncio.start_unix_server(
            accept, sock=listener, limit=MAX_HEADER, backlog=MAX_CONNECTIONS, **options)
        if ready is not None:
            ready.set()
        await stop.wait()
    finally:
        if server is None:
            listener.close()
        else:
            server.close()
            if active:
                await asyncio.gather(*tuple(active), return_exceptions=True)
            await server.wait_closed()
        if original is not None:
            with suppress(FileNotFoundError):
                current = path.lstat()
                if stat.S_ISSOCK(current.st_mode) and os.path.samestat(original, current):
                    path.unlink()


async def _run(folder, path, origin, verify_path=None):
    if os.name != "posix":
        raise RuntimeError("账号服务需要 Unix 域套接字。")
    _authority(origin)
    folder = _location(folder, PROJECT)
    path = _location(path, PROJECT)
    service = AccountService(AccountStore(folder), origin)
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    try:
        for sig in (signal.SIGTERM, signal.SIGINT):
            loop.add_signal_handler(sig, stop.set)
        async with asyncio.TaskGroup() as listeners:
            listeners.create_task(serve_unix(service, path, stop))
            if verify_path:
                listeners.create_task(serve_unix(service, verify_path, stop, verify_only=True))
    finally:
        for sig in (signal.SIGTERM, signal.SIGINT):
            loop.remove_signal_handler(sig)
        service.close()


def main():
    parser = argparse.ArgumentParser(description="仅通过 Unix 域套接字为 Nginx 提供账号接口。")
    parser.add_argument("--folder", required=True, type=Path)
    parser.add_argument("--socket", required=True, type=Path)
    parser.add_argument("--verify-socket", type=Path, help="单独的内部会话复查套接字，仅允许复查")
    parser.add_argument("--origin", required=True)
    args = parser.parse_args()
    try:
        asyncio.run(_run(args.folder, args.socket, args.origin, args.verify_socket))
    except (OSError, ValueError, RuntimeError, ExceptionGroup):
        parser.error("无法启动账号服务。请检查 Linux 环境、专用目录权限、邀请码配置、HTTPS 来源和空闲套接字路径。")


if __name__ == "__main__":
    main()
