# SPDX-License-Identifier: GPL-3.0-or-later
"""Socket-free service tests on all systems; Unix adds an end-to-end local socket test."""
import asyncio
from contextlib import redirect_stderr, redirect_stdout
import hashlib
import io
import json
import os
from pathlib import Path
import socket
import stat
from tempfile import TemporaryDirectory
import threading
import unittest
from unittest.mock import patch

from server import account_service as api
from server import account_store as store


ORIGIN = "https://example.test:8443"
HOST = "example.test:8443"
CLIENT = "192.0.2.31"
BASE = {"Host": HOST, "X-Moonlit-Client": CLIENT}
POST = {**BASE, "Origin": ORIGIN, "X-Moonlit-Account": "1", "Content-Type": "application/json"}
REGISTER = {"name": "Ａlice江", "password": "temporary-pass🌙", "code": "00012739"}
LOGIN = {"name": "alice江", "password": REGISTER["password"]}


def provision(root):
    folder = root / "accounts"
    folder.mkdir(mode=0o700)
    salt = bytes(range(16))
    digest = hashlib.pbkdf2_hmac("sha256", REGISTER["code"].encode(), salt, 2)
    (folder / "invite.json").write_text(json.dumps({"salt": salt.hex(), "digest": digest.hex()}), "utf-8")
    return store.AccountStore(folder)


def encoded(obj):
    return json.dumps(obj, separators=(",", ":"), ensure_ascii=False).encode()


class _Poll:
    """Wake on executor completion without even the Windows event loop's TCP socketpair."""
    def __init__(self):
        self.wake = threading.Event()

    def select(self, timeout=None):
        self.wake.wait(timeout)
        self.wake.clear()
        return []

    def close(self):
        self.wake.set()


class _MemoryLoop(asyncio.SelectorEventLoop):
    def __init__(self):
        super().__init__(_Poll())

    def _make_self_pipe(self):
        pass

    def _close_self_pipe(self):
        pass

    def _write_to_self(self):
        self._selector.wake.set()


def request_bytes(method, action, headers, body=b"", version="HTTP/1.1"):
    first = f"{method} /_account/{action} {version}\r\n"
    lines = "".join(f"{name}: {value}\r\n" for name, value in headers.items())
    return (first + lines + "\r\n").encode("ascii") + body


class ServiceTest(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.enterContext(patch.object(store, "ITERATIONS", 2))
        blocked = self.enterContext(patch.object(socket, "socket", side_effect=AssertionError("No network")))
        self.addCleanup(blocked.assert_not_called)
        self.runner = self.enterContext(asyncio.Runner(loop_factory=_MemoryLoop))
        self.clock = 500.0
        self.db = provision(self.root)
        self.api = api.AccountService(self.db, ORIGIN, clock=lambda: self.clock)
        self.addCleanup(self.api.close)

    def dispatch(self, method, action, headers, body=b""):
        result = self.runner.run(self.api.handle(method, "/_account/" + action, headers, body))
        self.assertEqual(result.headers["Cache-Control"], "no-store")
        if result.status != 204:
            self.assertNotIn("X-Moonlit-Subject", result.headers)
            self.assertNotIn("X-Moonlit-Session", result.headers)
        return result

    def get(self, action, cookie="", **change):
        headers = {**BASE, **change}
        if cookie:
            headers["Cookie"] = cookie
        return self.dispatch("GET", action, headers)

    def post(self, action, obj, **change):
        body = obj if isinstance(obj, bytes) else encoded(obj)
        headers = {**POST, "Content-Length": str(len(body)), **change}
        return self.dispatch("POST", action, {k: v for k, v in headers.items() if v is not None}, body)

    def cookie(self, reply):
        self.assertEqual(reply.status, 200)
        header = reply.headers["Set-Cookie"]
        self.assertRegex(header, r"^__Host-jiangyue=[a-f0-9]{64}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=2592000$")
        pair = header.partition(";")[0]
        self.assertNotIn(pair.split("=")[1].encode(), reply.body)
        return pair

    def test_registration_status_check_login_and_logout(self):
        self.assertEqual(json.loads(self.get("status").body), {"ok": True, "name": None})
        self.assertEqual(self.get("check").status, 401)
        signup = self.post("register", REGISTER)
        self.assertEqual(json.loads(signup.body), {"ok": True, "name": "Alice江"})
        first = self.cookie(signup)
        state = self.get("status", "pref=x; " + first)
        self.assertEqual(state.body, signup.body)
        self.assertNotIn("Set-Cookie", state.headers)
        check = self.get("check", first, **{"X-Moonlit-Subject": "forged"})
        self.assertEqual((check.status, check.body), (204, b""))
        self.assertNotIn("Content-Length", check.headers)
        self.assertEqual(check.headers["X-Moonlit-Subject"], hashlib.sha256("alice江".encode()).hexdigest())
        second = self.cookie(self.post("login", LOGIN))
        self.assertNotEqual(first, second)
        result = self.post("logout", {}, Cookie=first)
        self.assertEqual(json.loads(result.body), {"ok": True, "name": None})
        self.assertEqual(result.headers["Set-Cookie"],
                         "__Host-jiangyue=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0")
        self.assertEqual(self.get("check", first).status, 401)
        self.assertEqual(self.get("check", second).status, 204)
        self.assertEqual(self.post("logout", {}).status, 200)

    def test_no_trust_in_client_identity_or_ambiguous_credentials(self):
        good = self.cookie(self.post("register", REGISTER))
        for cookie in ("", good + "; " + good, "other=" + good, "X" + good, good + "=more",
                       good.replace("__Host-", ""), good.replace("=", '="') + '"'):
            result = self.get("check", cookie, **{"X-Moonlit-Subject": "a" * 64, "X-User": "admin"})
            self.assertEqual(result.status, 401)
        self.assertEqual(self.post("login", {**LOGIN, "subject": "fake"}).status, 400)
        self.assertEqual(self.post("logout", {"name": "alice"}, Cookie=good).status, 400)
        self.assertEqual(self.get("check", good).status, 204)

    def test_exact_origin_host_proxy_address_and_custom_header(self):
        for key, value in [("Origin", None), ("Origin", "https://example.test"), ("Origin", ORIGIN + "/"),
                           ("Host", "example.test:7443"), ("Host", None), ("X-Moonlit-Client", None),
                           ("X-Moonlit-Client", "127.0.0.1:80"), ("X-Moonlit-Client", "10.0.0.1, 10.0.0.2"),
                           ("X-Moonlit-Client", "fe80::1%eth0"), ("X-Moonlit-Account", None),
                           ("X-Moonlit-Account", "true")]:
            with self.subTest(key=key, value=value):
                result = self.post("register", REGISTER, **{key: value, "X-Forwarded-For": CLIENT})
                self.assertEqual(result.status, 403)
        self.assertEqual(self.get("status", Origin="null").status, 403)
        for name in ("Host", "Origin", "Cookie", "Content-Length", "X-Moonlit-Account"):
            fields = [*BASE.items(), (name, "1"), (name.lower(), "1")]
            self.assertEqual(self.dispatch("GET", "status", fields).status, 400)
        self.assertEqual(self.post("register", REGISTER, **{"X-Moonlit-Client": "2001:db8::7"}).status, 200)

    def test_only_json_with_exact_fields_and_byte_boundaries(self):
        for ctype in (None, "text/plain", "application/x-www-form-urlencoded", "application/jsonp"):
            self.assertEqual(self.post("logout", {}, **{"Content-Type": ctype}).status, 415)
        for bad in [b"", b"\xff", b"null", b"[]", b"{", b'{"name":"x","name":"y","password":"p"}',
                    {"name": "x"}, {**LOGIN, "password": []}, {**LOGIN, "code": "not allowed"}]:
            result = self.post("login", bad)
            self.assertEqual(result.status, 400)
            self.assertFalse(json.loads(result.body)["ok"])
        self.assertEqual(self.post("logout", b"{}" + b" " * 4094).status, 200)
        self.assertEqual(self.post("logout", b"{}" + b" " * 4095).status, 413)
        self.assertEqual(self.post("logout", {}, **{"Content-Length": "1"}).status, 400)
        self.assertEqual(self.post("logout", {}, **{"Content-Length": None}).status, 400)
        self.assertEqual(self.get("login").status, 405)
        self.assertEqual(self.post("check", {}).status, 405)
        self.assertEqual(self.get("status?x=1").status, 404)
        self.assertEqual(self.dispatch("GET", "check", {**BASE, "Content-Length": "2"}, b"{}").status, 400)

    def test_forged_forwarding_chain_cannot_bypass_rolling_limits(self):
        bad = {**REGISTER, "code": "12345678"}
        for i in range(12):
            result = self.post("register", bad, **{"X-Forwarded-For": f"198.51.100.{i}"})
            self.assertEqual(result.status, 400)
        blocked = self.post("register", bad, **{"X-Moonlit-Client": "::ffff:" + CLIENT})
        self.assertEqual(blocked.status, 429)
        self.assertIn("Retry-After", blocked.headers)
        self.assertEqual(self.post("register", bad, **{"X-Moonlit-Client": "192.0.2.32"}).status, 400)
        for _ in range(24):
            self.assertEqual(self.post("login", LOGIN).status, 401)
        self.assertEqual(self.post("login", LOGIN).status, 429)
        self.assertEqual(self.get("status").status, 200)
        self.clock += 60
        self.assertEqual(self.post("register", REGISTER).status, 200)

    def test_client_tracking_is_bounded(self):
        attempts = api.Attempts(lambda: self.clock)
        with patch.object(api, "MAX_CLIENTS", 2):
            self.assertTrue(attempts.allow("192.0.2.1", "login"))
            self.assertTrue(attempts.allow("192.0.2.2", "register"))
            self.assertFalse(attempts.allow("192.0.2.3", "logout"))
            self.assertEqual(len(attempts.history), 2)
            self.clock += 60
            self.assertTrue(attempts.allow("192.0.2.3", "logout"))

    def test_session_check_works_while_password_worker_is_occupied(self):
        cookie = self.cookie(self.post("register", REGISTER))
        self.api.auth.limit = 1
        async def exercise():
            loop = asyncio.get_running_loop()
            started = asyncio.Event()
            release = threading.Event()
            original = self.db.login
            def waiting(*args):
                loop.call_soon_threadsafe(started.set)
                if not release.wait(4):
                    raise TimeoutError
                return original(*args)
            body = encoded(LOGIN)
            headers = {**POST, "Content-Length": str(len(body))}
            args = ("POST", "/_account/login", headers, body)
            with patch.object(self.db, "login", side_effect=waiting):
                job = asyncio.create_task(self.api.handle(*args))
                try:
                    await asyncio.wait_for(started.wait(), 2)
                    busy = await asyncio.wait_for(self.api.handle(*args), 1)
                    self.assertEqual(busy.status, 503)
                    check = self.api.handle("GET", "/_account/check", {**BASE, "Cookie": cookie})
                    self.assertEqual((await asyncio.wait_for(check, 1)).status, 204)
                finally:
                    release.set()
                self.assertEqual((await job).status, 200)
        self.runner.run(exercise())

    def test_no_secrets_in_logs_and_failures(self):
        out, err = io.StringIO(), io.StringIO()
        secret = "synthetic-sensitive-diagnostic"
        with redirect_stdout(out), redirect_stderr(err), \
                patch.object(self.db, "login", side_effect=RuntimeError(secret)):
            response = self.post("login", LOGIN)
            self.assertEqual(response.status, 503)
        self.assertEqual((out.getvalue(), err.getvalue()), ("", ""))
        for private in (secret, LOGIN["name"], LOGIN["password"], REGISTER["code"]):
            self.assertNotIn(private.encode(), response.wire())
        self.assertNotIn("Set-Cookie", response.headers)
        self.assertFalse(json.loads(response.body)["ok"])

    def test_internal_digest_check_and_revocation_without_raw_cookie(self):
        cookie = self.cookie(self.post("register", REGISTER))
        token = cookie.partition("=")[2]
        digest = hashlib.sha256(token.encode("ascii")).hexdigest()
        check = self.get("check", cookie, **{"X-Moonlit-Session": "0" * 64})
        self.assertEqual(check.headers["X-Moonlit-Session"], digest)
        internal = {"X-Moonlit-Client": "127.0.0.1", "X-Moonlit-Session": digest}
        active = self.get("active", **internal)
        self.assertEqual((active.status, active.body), (204, b""))
        self.assertEqual(check.headers["X-Moonlit-Subject"], active.headers["X-Moonlit-Subject"])
        self.assertNotIn("X-Moonlit-Session", active.headers)
        self.assertEqual(self.get("check", api.COOKIE + "=" + digest).status, 401)
        self.assertEqual(self.get("check", **internal).status, 401)
        self.assertEqual(self.get("active", **{"X-Moonlit-Session": digest}).status, 403)
        self.assertEqual(self.get("active", cookie, **internal).status, 403)
        self.assertEqual(self.get("active", Origin=ORIGIN, **internal).status, 403)
        for wrong in ("", "0" * 64, "A" * 64, token, "1' OR 1=1", digest + "a"):
            headers = {**internal, "X-Moonlit-Session": wrong}
            self.assertEqual(self.get("active", **headers).status, 401)
        self.assertEqual(self.post("logout", {}, Cookie=cookie).status, 200)
        self.assertEqual(self.get("active", **internal).status, 401)
        replacement = self.cookie(self.post("login", LOGIN))
        new_digest = self.get("check", replacement).headers["X-Moonlit-Session"]
        with patch.object(self.db, "clock", return_value=10**11):
            self.assertEqual(self.get("active", **{**internal, "X-Moonlit-Session": new_digest}).status, 401)
            self.assertEqual(self.get("check", replacement).status, 401)

    def wire(self, data):
        class Sink:
            def __init__(self):
                self.data = bytearray()
                self.closed = False
            def write(self, value):
                self.data.extend(value)
            async def drain(self):
                pass
            def close(self):
                self.closed = True
            async def wait_closed(self):
                pass
        async def exchange():
            reader = asyncio.StreamReader(limit=api.MAX_HEADER)
            reader.feed_data(data)
            reader.feed_eof()
            writer = Sink()
            await self.api.connection(reader, writer)
            self.assertTrue(writer.closed)
            self.assertIn(b"Cache-Control: no-store\r\n", writer.data)
            return bytes(writer.data)
        return self.runner.run(exchange())

    def test_http10_and_11_are_one_request_per_connection(self):
        body = encoded(REGISTER)
        headers = {**POST, "Content-Length": len(body)}
        request = request_bytes("POST", "register", headers, body, "HTTP/1.0")
        response = self.wire(request + request_bytes("GET", "status", BASE))
        self.assertTrue(response.startswith(b"HTTP/1.1 200 OK\r\n"))
        self.assertEqual(response.count(b"HTTP/1.1"), 1)
        self.assertEqual(json.loads(response.split(b"\r\n\r\n", 1)[1])["name"], "Alice江")
        cookie = response.split(b"Set-Cookie: ", 1)[1].split(b";", 1)[0].decode()
        check = self.wire(request_bytes("GET", "check", {**BASE, "Cookie": cookie}))
        self.assertTrue(check.startswith(b"HTTP/1.1 204 No Content\r\n"))
        self.assertTrue(check.endswith(b"\r\n\r\n"))
        self.assertNotIn(cookie.encode(), check)

    def test_request_framing_rejects_oversized_malformed_and_ambiguous_data(self):
        good = request_bytes("GET", "status", BASE)
        for line in (b"Host: other", b"Content-Length: 1\r\nContent-Length: 1",
                     b"Content-Length: -1", b"Transfer-Encoding: chunked", b"Upgrade: websocket",
                     b"Expect: 100-continue", b"MissingSeparator", b" Broken: header", b"x-bad: \0"):
            data = good[:-2] + line + b"\r\n\r\n"
            self.assertTrue(self.wire(data).startswith(b"HTTP/1.1 400 "), line)
        self.assertTrue(self.wire(good[:-4]).startswith(b"HTTP/1.1 400 "))
        short = request_bytes("POST", "logout", {**POST, "Content-Length": 3}, b"{}")
        self.assertTrue(self.wire(short).startswith(b"HTTP/1.1 400 "))
        too_big = request_bytes("POST", "login", {**POST, "Content-Length": 4097})
        self.assertTrue(self.wire(too_big).startswith(b"HTTP/1.1 413 "))
        headers = request_bytes("GET", "status", {**BASE, "X-Large": "a" * api.MAX_HEADER})
        self.assertTrue(self.wire(headers).startswith(b"HTTP/1.1 431 "))

    def test_configuration_rejects_wrong_origin_and_locations(self):
        for bad in ("", "http://example.test:80", ORIGIN + "/", ORIGIN + "#", ORIGIN + "?x",
                    ORIGIN + "/path", "https://user@example.test", "https://example.test:70000"):
            with self.subTest(origin=bad), self.assertRaises(ValueError):
                api._authority(bad)
        self.assertEqual(api._authority("https://[::1]:8443"), "[::1]:8443")
        project = self.root / "project"
        project.mkdir(mode=0o700)
        for other in (self.root / "outside", project, project / "web" / "exposed.sock"):
            with self.assertRaises(ValueError):
                api._location(other, project)
        existing = project / "socket"
        existing.write_bytes(b"do not replace")
        with self.assertRaises(ValueError):
            api._socket_path(existing, project)
        self.assertEqual(existing.read_bytes(), b"do not replace")
        if os.name != "posix":
            with self.assertRaises(RuntimeError):
                self.runner.run(api.serve_unix(self.api, project / "run/sock", asyncio.Event(), project=project))


# On Linux the same test command also exercises the actual Unix stream transport.
if os.name == "posix" and hasattr(socket, "AF_UNIX"):
    class UnixTransportTest(unittest.IsolatedAsyncioTestCase):
        async def asyncSetUp(self):
            tmp = TemporaryDirectory()
            self.addCleanup(tmp.cleanup)
            self.root = Path(tmp.name).resolve()
            self.enterContext(patch.object(store, "ITERATIONS", 2))
            self.service = api.AccountService(provision(self.root), ORIGIN)
            self.addCleanup(self.service.close)
            self.path = self.root / "run" / "account.sock"

        async def exchange(self, raw):
            reader, writer = await asyncio.open_unix_connection(os.fspath(self.path))
            try:
                writer.write(raw)
                await writer.drain()
                return await asyncio.wait_for(reader.read(), 3)
            finally:
                writer.close()
                await writer.wait_closed()

        async def test_real_unix_permissions_http_and_graceful_cleanup(self):
            stop, ready = asyncio.Event(), asyncio.Event()
            task = asyncio.create_task(api.serve_unix(
                self.service, self.path, stop, project=self.root, ready=ready))
            try:
                await asyncio.wait_for(ready.wait(), 3)
                self.assertTrue(self.path.is_socket())
                self.assertEqual(stat.S_IMODE(self.path.stat().st_mode), 0o660)
                body = encoded(REGISTER)
                result = await self.exchange(request_bytes("POST", "register",
                                             {**POST, "Content-Length": len(body)}, body))
                self.assertTrue(result.startswith(b"HTTP/1.1 200 "))
                cookie = result.split(b"Set-Cookie: ", 1)[1].split(b";", 1)[0].decode()
                check = await self.exchange(request_bytes("GET", "check", {**BASE, "Cookie": cookie}))
                self.assertTrue(check.startswith(b"HTTP/1.1 204 "))
                self.assertIn(b"X-Moonlit-Subject: ", check)
                with self.assertRaises(ValueError):
                    await api.serve_unix(self.service, self.path, asyncio.Event(), project=self.root)
            finally:
                stop.set()
                await asyncio.wait_for(task, 5)
            self.assertFalse(self.path.exists())

        async def test_unsafe_permissions_and_replacement_file_are_not_touched(self):
            self.path.parent.mkdir(mode=0o700)
            self.path.parent.chmod(0o777)
            with self.assertRaises(ValueError):
                api._socket_path(self.path, self.root)
            self.path.parent.chmod(0o750)
            stop, ready = asyncio.Event(), asyncio.Event()
            task = asyncio.create_task(api.serve_unix(
                self.service, self.path, stop, project=self.root, ready=ready))
            try:
                await asyncio.wait_for(ready.wait(), 3)
                self.path.unlink()
                self.path.write_bytes(b"replacement file")
            finally:
                stop.set()
                await asyncio.wait_for(task, 5)
            self.assertEqual(self.path.read_bytes(), b"replacement file")


if __name__ == "__main__":
    unittest.main()
