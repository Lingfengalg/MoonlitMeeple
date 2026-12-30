# SPDX-License-Identifier: GPL-3.0-or-later
"""Two human seats, no table edits. Exercise the actual /tables protocol."""
import asyncio
from contextlib import AsyncExitStack
import json
import socket
import unittest
from websockets.asyncio.client import connect
from server import app
from tests.test_three_tables import send, read


async def play(port):
    async with AsyncExitStack() as stack:
        async def state(ws):
            return (await read(ws, 'state'))['state']

        async def client():
            ws = await stack.enter_async_context(connect(
                f'ws://127.0.0.1:{port}/tables', origin=f'http://127.0.0.1:{port}',
                subprotocols=[app.WIRE], proxy=None))
            welcome = await state(ws)
            assert welcome['stage'] == 'hall' and 'taikyoku' in welcome['games']
            return ws

        a,b = await client(),await client()
        await send(a,'create',game='taikyoku',name='山岚',size=2)
        await read(a,'session')
        st=await state(a)
        assert st['stage']=='waiting'
        code = st['code']
        await send(a,'start',revision=st['revision'])
        assert '入座' in (await read(a,'error'))['message']
        await send(b,'join',code=code,name='潮汐')
        bt=(await read(b,'session'))['token']

        async def pair():
            left,right=await asyncio.gather(state(a),state(b))
            for key in ('code','game','stage','match','revision','players','host'):
                assert left[key]==right[key],key
            assert left['code']==code
            assert all(not p['bot'] for p in left['players'])
            if left['position']:
                p,q=left['position'],right['position']
                assert p['board']==q['board'] and p['winner']==q['winner'] and p['history']==q['history']
                for s in (left,right):
                    assert bool(s['position']['legal'])==(s['me']==s['position']['turn'])
            return left,right

        st,_=await pair()
        await send(b,'start',revision=st['revision'])
        assert '房主' in (await read(b,'error'))['message']
        await send(a,'start',revision=st['revision'])
        st,other=await pair()
        assert st['position']['ply']==0 and len(st['position']['legal'])==512
        first=len(json.dumps(st['position'],separators=(',',':'),ensure_ascii=False).encode())
        assert first<=16384
        for peer,rev,move in [(b,st['revision'],'oana'),(a,st['revision']-1,'oana'),(a,st['revision'],'zzzz')]:
            await send(peer,'act',action={'op':'move','m':move},revision=rev)
            await read(peer,'error')
        for i,m in enumerate(['oana','bpcp','naoa','cpbp']*2):
            if i==3:
                await b.close()
                lost=await state(a)
                assert lost['stage']=='play' and not lost['players'][1]['online']
                b=await client()
                await send(b,'resume',token=bt)
                st,other=await pair()
                assert st['position']['ply']==3 and st['players'][1]['online']
            peer,view=(a,st) if i%2==0 else (b,other)
            assert m in view['position']['legal']
            await send(peer,'act',action={'op':'move','m':m},revision=st['revision'])
            st,other=await pair()
            assert st['position']['ply']==i+1
        assert st['stage']=='over' and st['position']['reason']=='repetition' and st['position']['winner']==0
        await send(a,'rematch',revision=st['revision'])
        st,other=await pair()
        assert st['match']==2 and st['position']['ply']==0
        await send(a,'act',action={'op':'move','m':'x5xtr'},revision=st['revision'])
        st,other=await pair()
        assert [x['pieces'] for x in other['position']['counts']]==[378,402]
        await send(b,'act',action={'op':'resign'},revision=st['revision'])
        st,other=await pair()
        assert st['stage']=='over' and st['position']['winner']==1
        await send(a,'rematch',revision=st['revision'])
        st,other=await pair()
        assert st['match']==3 and st['position']['ply']==0
        # Reach a royal win on the unmodified opening board. No resigning or fixtures.
        for i,m in enumerate(('wh1hr','bpcp','1h1jr','cpbp','xh0h','bpcp','0h0i')):
            peer,view=(a,st) if i%2==0 else (b,other)
            assert m in view['position']['legal']
            await send(peer,'act',action={'op':'move','m':m},revision=st['revision'])
            st,other=await pair()
            for side in (st,other):
                p=side['position']
                assert p['ply']==i+1 and p['last']==m
                assert p['counts'][0]['pieces']==sum(c>0 for c in p['board'])
                assert p['counts'][1]['pieces']==sum(c<0 for c in p['board'])
                if i>=4:
                    assert p['counts'][1]==dict(pieces=388 if i==6 else 389,royals=0 if i==6 else 1)
        assert st['stage']=='over' and st['position']['reason']=='royal' and st['position']['winner']==1
        await send(a,'act',action={'op':'move','m':'0i0h'},revision=st['revision'])
        await read(a,'error')
        await send(a,'rematch',revision=st['revision'])
        st,other=await pair()
        # Chat remains scoped to occupants. A replacement must not inherit the log.
        outsider=await client()
        await send(outsider,'chat_sync')
        assert '房间' in (await read(outsider,'chat_error'))['message']
        for ws in (a,b):
            await send(ws,'chat_sync')
            assert (await read(ws,'chat_log'))['messages']==[]
        await send(a,'chat',text='请看右侧棋子')
        for ws in (a,b):
            msg=await read(ws,'chat')
            assert msg['code']==code and msg['message']['text']=='请看右侧棋子'
        await send(a,'leave')
        assert (await state(a))['stage']=='hall'
        await send(a,'chat_sync')
        assert '房间' in (await read(a,'chat_error'))['message']
        remain=await state(b)
        assert remain['stage']=='waiting' and remain['host']==remain['me'] and len(remain['players'])==1
        await read(b,'error')
        a=outsider
        await send(a,'join',code=code,name='明沙')
        await read(a,'session')
        st,other=await pair()
        await send(a,'chat_sync')
        assert (await read(a,'chat_log'))['messages']==[]
        await send(b,'start',revision=st['revision'])
        st,other=await pair()
        assert st['match']==5 and st['me']==2 and other['me']==other['host']==1
        await send(a,'act',action={'op':'resign'},revision=st['revision'])
        st,other=await pair()
        assert other['position']['winner']==1
        await send(b,'leave')
        assert (await state(b))['stage']=='hall'
        assert (await state(a))['stage']=='waiting'
        await send(a,'leave')
        assert (await state(a))['stage']=='hall'
        return dict(repetition=8,resumes=1,friendly_loss=24,invalid_rejected=6,matches=5,royal_win=7,chat_checks=5,first_bytes=first)


class TablePlay(unittest.IsolatedAsyncioTestCase):
    async def test_private_solo_both_sides_reconnect_and_rematch(self):
        with socket.socket() as s:
            s.bind(('127.0.0.1',0))
            port=s.getsockname()[1]
        hub=app.Hub(port,seed=7,pace=.2,light=True)
        async with hub.listener(), AsyncExitStack() as stack:
            async def client():
                ws=await stack.enter_async_context(connect(
                    f'ws://127.0.0.1:{port}/tables',origin=f'http://127.0.0.1:{port}',
                    subprotocols=[app.WIRE],proxy=None))
                await read(ws,'state')
                return ws
            async def state(ws):
                return (await read(ws,'state'))['state']
            a,b=await client(),await client()
            create=dict(game='taikyoku',size=2,name='山岚')
            await send(a,'create',**create,options={'solo':True,'level':'other'})
            await read(a,'error')
            self.assertFalse(hub.tables.rooms)
            for side in (1,2):
                await send(a,'create',**create,options={'solo':True,'side':side,'level':'normal'},listed=True)
                token=(await read(a,'session'))['token']
                st=await state(a)
                self.assertEqual((st['stage'],st['me'],st['host'],st['listed']),('play',side,side,False))
                self.assertTrue(st['players'][2-side]['bot'])
                self.assertFalse(hub.tables.directory())
                await send(b,'join',name='旁人',code=st['code'])
                await read(b,'error')
                if side==2:
                    self.assertFalse(st['position']['legal'])
                    st=await state(a)
                self.assertEqual(st['position']['turn'],side)
                await send(a,'act',revision=st['revision'],action={'op':'move','m':st['position']['legal'][0]})
                moved=await state(a)
                self.assertFalse(moved['position']['legal'])
                await a.close()
                a=await client()
                await send(a,'resume',token=token)
                st=await state(a)
                if st['position']['turn']!=side:
                    st=await state(a)
                self.assertEqual((st['me'],st['position']['ply']),(side,side+1))
                await send(a,'act',revision=st['revision'],action={'op':'resign'})
                st=await state(a)
                self.assertEqual(st['position']['winner'],3-side)
                await send(a,'rematch',revision=st['revision'])
                st=await state(a)
                self.assertEqual((st['me'],st['host'],st['match'],st['position']['ply']),(side,side,2,0))
                await send(a,'leave')
                self.assertEqual((await state(a))['stage'],'hall')
                self.assertFalse(hub.tables.rooms)
                self.assertFalse(hub.tables.keys)

    async def test_complete_rooms(self):
        with socket.socket() as s:
            s.bind(('127.0.0.1',0))
            port=s.getsockname()[1]
        hub=app.Hub(port,seed=2,timeout=60,pace=.1,light=True)
        async with hub.listener():
            await asyncio.wait_for(play(port),40)
            self.assertFalse(hub.tables.rooms)
            self.assertFalse(hub.tables.keys)


if __name__ == '__main__':
    unittest.main()
