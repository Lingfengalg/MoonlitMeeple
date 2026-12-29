# SPDX-License-Identifier: GPL-3.0-or-later
"""Offline transport invariants. See tests/ssh_probe.py for the Linux live test."""
import asyncio
from contextlib import asynccontextmanager
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch
import unittest

from server import private_socket as private
from server.app import Hub


class TransportTests(unittest.TestCase):
    def test_transport_keeps_same_origin_checks(self):
        hub = Hub(18877, light=True)
        with patch("server.app.serve") as tcp, patch("websockets.asyncio.server.unix_serve") as uds:
            hub.listener()
            hub.listener(socket_path="example.sock")
            self.assertEqual(tcp.call_count, 1)
            self.assertEqual(uds.call_count, 1)
            self.assertEqual(tcp.call_args.args[1:], ("127.0.0.1", 18877))
            self.assertEqual(uds.call_args.args[1:], ("example.sock",))
            for kw in ("origins", "process_request", "subprotocols", "max_size", "max_queue"):
                self.assertEqual(uds.call_args.kwargs[kw], tcp.call_args.kwargs[kw])
            self.assertEqual(set(uds.call_args.kwargs["origins"]),
                             {"http://127.0.0.1:18877", "http://localhost:18877"})

    def test_different_transport_cannot_stop_another_instance(self):
        path = Path("sample")
        self.assertEqual(private.stop_marker(path, 18877, True), path/".local"/"stop-ssh-18877")
        self.assertEqual(private.stop_marker(path, 18877, False), path/".local"/"stop-18877")

    def test_unsupported_transport_does_not_bind(self):
        hub = Mock()
        async def go():
            async with private.listening(hub, Path("."), True):
                self.fail("Unexpected fallback")
        with patch.object(private, "supported", return_value=False), self.assertRaises(ValueError):
            asyncio.run(go())
        hub.listener.assert_not_called()

    def test_tcp_sanity_check_does_not_allow_a_wildcard(self):
        @asynccontextmanager
        async def listener():
            yield SimpleNamespace(sockets=[SimpleNamespace(getsockname=lambda: ("0.0.0.0", 18877))])
        async def go():
            async with private.listening(SimpleNamespace(listener=listener), Path("."), False):
                self.fail("Wildcard accepted")
        with self.assertRaises(RuntimeError):
            asyncio.run(go())


if __name__ == "__main__":
    unittest.main()
