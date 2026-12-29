# SPDX-License-Identifier: GPL-3.0-or-later
"""Linux staging check. Starts exactly one private Unix socket, never TCP."""
import asyncio
import json
import os
from pathlib import Path
import stat
from websockets.asyncio.client import unix_connect
from server.app import Hub, WIRE
from server.private_socket import listening, supported


def check(value, why):
    if not value:
        raise ValueError(why)


async def main():
    check(supported(), "This probe needs Linux.")
    base = Path(__file__).resolve().parents[1]
    hub = Hub(port=18877, light=True)
    async with listening(hub, base, True) as path:
        check(path.is_socket() and path.lstat().st_uid == os.geteuid(), "Wrong socket identity")
        check(stat.S_IMODE(path.stat().st_mode) == 0o600, "Wrong socket mode")
        check(stat.S_IMODE(path.parent.stat().st_mode) == 0o700, "Wrong directory mode")
        for host, code in (("127.0.0.1:18877", 200), ("localhost:18877", 200), ("example.invalid", 403)):
            reader, writer = await asyncio.open_unix_connection(str(path))
            writer.write(f"GET /freekill HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n".encode())
            await writer.drain()
            head = await reader.readline()
            check(head.startswith(f"HTTP/1.1 {code} ".encode()), "Bad HTTP status")
            await reader.read()
            writer.close()
            await writer.wait_closed()
        for route in ("ws", "tables"):
            async with unix_connect(path=str(path), uri="ws://127.0.0.1:18877/" + route,
                                    origin="http://127.0.0.1:18877", subprotocols=[WIRE],
                                    proxy=None, close_timeout=2) as ws:
                packet = json.loads(await ws.recv())
                check(ws.subprotocol == WIRE and isinstance(packet, dict) and packet.get("type"),
                      "No lobby message")
    check(not path.exists() and not path.parent.exists(), "Socket not retired")
    print("PASS private Unix socket: permissions, HTTP host checks, both WebSockets and cleanup")


if __name__ == "__main__":
    asyncio.run(asyncio.wait_for(main(), timeout=25))
