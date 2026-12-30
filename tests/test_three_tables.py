# SPDX-License-Identifier: GPL-3.0-or-later
"""Three simultaneous real Lua games over loopback, including slot recovery."""
import asyncio, json, socket, unittest
from contextlib import AsyncExitStack
from websockets.asyncio.client import connect
from server import app


async def send(ws, message_type, **fields):
    await ws.send(json.dumps(dict(type=message_type, **fields)))


async def read(ws, want, check=lambda p: True):
    async with asyncio.timeout(15):
        while True:
            p = json.loads(await ws.recv())
            if p['type'] == want and check(p):
                return p
            if p['type'] == 'error':
                raise AssertionError(p['message'])


class ThreeTables(unittest.IsolatedAsyncioTestCase):
    async def test_three(self):
        with socket.socket() as s:
            s.bind(('127.0.0.1', 0))
            port = s.getsockname()[1]
        h = app.Hub(port, seed=2, timeout=180, pace=.01, light=True)
        async with h.listener(), AsyncExitStack() as stack:
            async def client():
                ws = await stack.enter_async_context(connect(
                    f'ws://127.0.0.1:{port}/ws', origin=f'http://127.0.0.1:{port}',
                    subprotocols=[app.WIRE], proxy=None))
                self.assertEqual((await read(ws, 'state'))['state']['stage'], 'lobby')
                return ws

            async def create():
                ws = await client()
                await send(ws, 'create', name='A', size=2, free=True)
                token = (await read(ws, 'session'))['token']
                code = (await read(ws, 'state'))['state']['code']
                return [ws, token, code]

            rooms = await asyncio.gather(*(create() for _ in range(3)))
            self.assertEqual(len({r[2] for r in rooms}), 3)
            extra = await client()
            await send(extra, 'create', name='C', size=5)
            self.assertIn('3 桌', (await read(extra, 'error'))['message'])
            for r in rooms:
                host, key, code = r
                guest = await client()
                await send(guest, 'join', code=code, name='B')
                await read(guest, 'session')
                for peer in (host, guest):
                    await send(peer, 'chat_sync')
                    self.assertEqual((await read(peer, 'chat_log'))['messages'], [])
                await send(host, 'chat', text=code)
                self.assertEqual((await read(guest, 'chat'))['message']['text'], code)
                await send(host, 'start')
                r.append(guest)

            async def play(host, key, code, guest):
                for rid, (peer, kind, value) in enumerate([
                    (host, 'pick', 'liubei'), (host, 'ok', None),
                    (guest, 'pick', 'zhangfei'), (guest, 'ok', None),
                    (host, 'card', 17), (host, 'target', 2), (host, 'ok', None),
                    (guest, 'card', 148), (guest, 'ok', None),
                    (host, None, None)], 1):
                    p = await read(peer, 'state', lambda packet:
                        (packet['state'].get('request') or {}).get('id') == rid)
                    self.assertEqual(p['state']['code'], code)
                    if rid == 8:
                        self.assertEqual(p['state']['request']['command'], 'AskForUseCard')
                    if kind:
                        await send(peer, 'act', requestId=rid, kind=kind, value=value)

            await asyncio.gather(*(play(*room) for room in rooms))
            self.assertEqual(len({id(room.engine) for room in h.rooms.values()}), 3)
            for room in h.rooms.values():
                self.assertEqual([m['text'] for m in room.chat.recent], [room.code])
            host, key, code, guest = rooms[0]
            await host.close()
            await read(guest, 'state', lambda p: any(
                q['id']==1 and not q['online'] for q in p['state']['players']))
            await send(extra, 'create', name='C', size=5)
            await read(extra, 'error')
            await send(extra, 'resume', token=key)
            self.assertEqual((await read(extra, 'state'))['state']['request']['id'], 10)
            await send(extra, 'leave')
            await read(extra, 'state', lambda p: p['state']['stage']=='lobby')
            self.assertEqual(len(h.rooms), 3)
            await send(guest, 'leave')
            await read(guest, 'state', lambda p: p['state']['stage']=='lobby')
            self.assertEqual(len(h.rooms), 2)
            await send(extra, 'create', name='C', size=5)
            await read(extra, 'session')
            self.assertEqual(len(h.rooms), 3)
            for room in h.rooms.values():
                room.stop_timer()


if __name__ == '__main__':
    unittest.main()
