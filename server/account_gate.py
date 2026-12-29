# SPDX-License-Identifier: GPL-3.0-or-later
"""Bind seats to accounts on a trusted UDS gateway, including session revocation."""
import asyncio
from contextlib import suppress
import re
import time

HEX = re.compile(r"[0-9a-f]{64}")
CHECK_PERIOD = 12


class AccountGate:
    """Only enabled for the private Unix listener. Never accepts TCP identity headers."""

    def __init__(self, path, authority, *, tunnel_until=0):
        if not path.is_absolute() or not re.fullmatch(r"[A-Za-z0-9.-]+(?::[0-9]{1,5})?", authority):
            raise ValueError("Invalid private socket or HTTPS authority")
        self.path = path
        self.authority = authority
        self.tunnel_until = tunnel_until

    def identity(self, headers):
        """The HTTPS gateway sets the marker even when upstream verification fails."""
        marker, subject, digest = (headers.get_all("X-Moonlit-" + key)
                                   for key in ("Gateway", "Subject", "Session"))
        if not marker and not subject and not digest and time.time() < self.tunnel_until:
            # Optional, time-limited local SSH relay with an independent login.
            return "", ""
        if (marker != ["1"] or len(subject) != 1 or len(digest) != 1
                or not HEX.fullmatch(subject[0]) or not HEX.fullmatch(digest[0])):
            raise ValueError("Session required")
        return subject[0], digest[0]

    async def active(self, subject, digest):
        if not subject and not digest:
            return time.time() < self.tunnel_until
        if not HEX.fullmatch(subject) or not HEX.fullmatch(digest):
            return False
        request = ("GET /_account/active HTTP/1.1\r\n"
                   f"Host: {self.authority}\r\n"
                   f"X-Moonlit-Session: {digest}\r\n"
                   "X-Moonlit-Client: 127.0.0.1\r\nConnection: close\r\n\r\n")
        try:
            async with asyncio.timeout(3):
                reader, writer = await asyncio.open_unix_connection(str(self.path), limit=4096)
                try:
                    writer.write(request.encode("ascii"))
                    await writer.drain()
                    headers = await reader.readuntil(b"\r\n\r\n")
                finally:
                    writer.close()
                    await writer.wait_closed()
            rows = headers.decode("ascii").split("\r\n")
            proof = [v.strip() for line in rows[1:] for k, _, v in [line.partition(":")]
                     if k.lower() == "x-moonlit-subject"]
            return rows[0].startswith("HTTP/1.1 204 ") and proof == [subject]
        except (OSError, UnicodeError, asyncio.IncompleteReadError, asyncio.LimitOverrunError):
            return False

    async def verify(self, ws, request):
        try:
            subject, digest = self.identity(request.headers)
        except ValueError:
            return False
        if not await self.active(subject, digest):
            return False
        ws.account_subject = subject
        ws.session_digest = digest
        return True

    async def watch(self, ws):
        # No active-session polling on loopback deployments. The monitor never
        # receives a cookie, a password, an IP address or a player name.
        while True:
            delay = CHECK_PERIOD if ws.account_subject else min(CHECK_PERIOD, max(0, self.tunnel_until-time.time()))
            await asyncio.sleep(delay)
            if not await self.active(ws.account_subject, ws.session_digest):
                with suppress(OSError, TimeoutError):
                    await ws.close(4001, "session expired")
                return
