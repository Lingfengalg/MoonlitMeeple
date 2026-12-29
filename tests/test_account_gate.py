# SPDX-License-Identifier: GPL-3.0-or-later
"""Verify account-bound seat recovery without opening ports or reading operator files."""
import asyncio
import hashlib
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch, AsyncMock

from websockets.datastructures import Headers
from server import account_gate as gate
from server.app import Hub
from server import account_service as api, account_store as store
from test_account_service import _MemoryLoop, provision, ORIGIN, REGISTER

SUBJECT = "1"*64
OTHER = "2"*64
DIGEST = "a"*64


class Socket:
    def __init__(self, subject):
        self.account_subject = subject
        self.messages = []

    async def send(self, data):
        self.messages.append(data)


class GateTests(unittest.TestCase):
    def setUp(self):
        self.gate = gate.AccountGate(Path.cwd()/"verify.sock", "example.invalid:9443")
        self.loop = self.enterContext(asyncio.Runner(loop_factory=_MemoryLoop))

    def test_gateway_identity_and_duplicate_proof(self):
        h = Headers({"X-Moonlit-Subject": SUBJECT, "X-Moonlit-Session": DIGEST})
        with self.assertRaises(ValueError):
            self.gate.identity(h)
        h["X-Moonlit-Gateway"] = "1"
        self.assertEqual(self.gate.identity(h), (SUBJECT, DIGEST))
        h["X-Moonlit-Session"] = DIGEST
        with self.assertRaises(ValueError):
            self.gate.identity(h)

    def test_direct_private_transport_requires_explicit_expiry(self):
        with patch.object(gate.time, "time", return_value=7):
            with self.assertRaises(ValueError):
                self.gate.identity(Headers())
            self.gate.tunnel_until = 8
            self.assertEqual(self.gate.identity(Headers()), ("", ""))
            with self.assertRaises(ValueError):
                self.gate.identity(Headers({"X-Moonlit-Gateway": "1"}))
        with patch.object(gate.time, "time", return_value=8):
            self.assertFalse(self.loop.run(self.gate.active("", "")))

    def test_untrusted_or_ambiguous_reply_fails_closed(self):
        async def exercise():
            for answer in ("HTTP/1.1 204 OK\r\nX-Moonlit-Subject: " + OTHER,
                           "HTTP/1.1 401 Unauthorized\r\nX-Moonlit-Subject: " + SUBJECT,
                           "HTTP/1.1 204 OK\r\nX-Moonlit-Subject: " + SUBJECT +
                           "\r\nX-Moonlit-Subject: " + SUBJECT):
                reader = SimpleNamespace(readuntil=AsyncMock(return_value=(answer+"\r\n\r\n").encode()))
                writer = SimpleNamespace(write=lambda data: self.assertNotIn(b"Cookie", data),
                                         drain=AsyncMock(), close=lambda: None, wait_closed=AsyncMock())
                with patch.object(asyncio, "open_unix_connection", create=True,
                                  new=AsyncMock(return_value=(reader,writer))):
                    self.assertFalse(await self.gate.active(SUBJECT, DIGEST))
                writer.wait_closed.assert_awaited_once()
            with patch.object(asyncio, "open_unix_connection", create=True,
                              new=AsyncMock(side_effect=OSError)):
                self.assertFalse(await self.gate.active(SUBJECT,DIGEST))
        self.loop.run(exercise())

    def test_revoked_socket_is_closed(self):
        async def exercise():
            ws = SimpleNamespace(account_subject=SUBJECT, session_digest=DIGEST, close=AsyncMock())
            with patch.object(gate, "CHECK_PERIOD", 0), patch.object(self.gate, "active", return_value=False):
                await self.gate.watch(ws)
            ws.close.assert_awaited_once_with(4001, "session expired")
        self.loop.run(exercise())

    def test_freekill_and_table_seats_cannot_be_reused_by_different_accounts(self):
        async def exercise(tables):
            hub=Hub()
            service=hub.tables if tables else hub
            user=Socket(SUBJECT)
            wrong=Socket(OTHER)
            second=Socket(SUBJECT)
            creation=dict(type="create",name="甲",size=2)
            if tables: creation["game"]="nim"
            await service.dispatch(user,creation)
            if tables:
                seat=service.seated[user]
                await service.disconnect(user)
                key=seat.key
            else:
                seat=service.members.pop(user)
                seat.ws=None
                key=seat.token
            with self.assertRaises(ValueError):
                await service.dispatch(wrong,dict(type="resume",token=key))
            self.assertEqual(wrong.messages,[])
            self.assertIsNone(seat.ws)
            await service.dispatch(second,dict(type="resume",token=key))
            self.assertIs(seat.ws,second)
            self.assertNotIn(SUBJECT,"".join(user.messages+second.messages))
        for tables in (False, True):
            self.loop.run(exercise(tables))


if os.name == "posix":
    class UnixGateTests(unittest.IsolatedAsyncioTestCase):
        async def test_live_account_socket_after_logout(self):
            temp=self.enterContext(TemporaryDirectory())
            root=Path(temp).resolve()
            self.enterContext(patch.object(store, "ITERATIONS", 2))
            database=provision(root)
            service=api.AccountService(database, ORIGIN)
            self.addCleanup(service.close)
            name,token=database.register(**REGISTER)
            digest=hashlib.sha256(token.encode("ascii")).hexdigest()
            subject=hashlib.sha256(name.casefold().encode()).hexdigest()
            path=root/"watch"/"session.sock"
            monitor=gate.AccountGate(path,ORIGIN.split("//",1)[1])
            ready,stop=asyncio.Event(),asyncio.Event()
            job=asyncio.create_task(api.serve_unix(service,path,stop,project=root,ready=ready,verify_only=True))
            try:
                await asyncio.wait_for(ready.wait(),4)
                self.assertTrue(await monitor.active(subject,digest))
                self.assertFalse(await monitor.active(OTHER,digest))
                reader,writer=await asyncio.open_unix_connection(str(path))
                writer.write(b"GET /_account/status HTTP/1.1\r\n\r\n")
                self.assertTrue((await reader.read()).startswith(b"HTTP/1.1 403 "))
                writer.close()
                await writer.wait_closed()
                database.logout(token)
                self.assertFalse(await monitor.active(subject,digest))
            finally:
                stop.set()
                await asyncio.wait_for(job,5)
