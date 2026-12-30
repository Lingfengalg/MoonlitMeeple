# SPDX-License-Identifier: GPL-3.0-or-later
"""Exercise both native packs in separate full games using two loopback sockets."""
import asyncio, json, socket, collections, unittest
from contextlib import AsyncExitStack
from websockets.asyncio.client import connect
from tests.test_three_tables import read as waitfor, send
from server import app

async def duel(port,pack,first):
    async with AsyncExitStack() as stack:
        async def client():
            peer=await stack.enter_async_context(connect(f'ws://127.0.0.1:{port}/ws',
                origin=f'http://127.0.0.1:{port}',subprotocols=[app.WIRE],proxy=None,max_size=3*1024*1024))
            await waitfor(peer,'state',lambda p:p['state']['stage']=='lobby')
            return peer
        a,b=await client(),await client()
        await send(a,'create',name='行舟',size=2,free=True,pack=pack)
        await waitfor(a,'session')
        code=(await waitfor(a,'state'))['state']['code']
        await send(b,'join',name='芦汀',code=code)
        await waitfor(b,'session')
        await waitfor(b,'state')
        await waitfor(a,'state')
        for peer in (a,b):
            await send(peer,'chat_sync')
            assert (await waitfor(peer,'chat_log'))['messages']==[]
        await send(a,'chat',text='两席已入座')
        assert (await waitfor(b,'chat'))['message']['text']=='两席已入座'
        await send(a,'start')
        track={}
        async def play(peer,hero):
            previous=set()
            chosen=False
            sight=set()
            frames=collections.Counter()
            for _ in range(2500):
                p=json.loads(await asyncio.wait_for(peer.recv(),12))
                if p.get('type')=='error':
                    if '等待你的行动' in p['message'] or '操作已过期' in p['message']:
                        continue
                    raise AssertionError(p['message'])
                if p.get('type')!='state':continue
                s=p['state']
                assert s.get('code')==code and s['pack']==pack,s['stage']
                if s['stage']=='room':raise AssertionError('room reset')
                for row in s.get('players') or []:
                    g=row.get('general')
                    if g and g.get('key'):sight.add(g['key'])
                for cue in s.get('cues') or []:
                    if cue['seq'] not in previous:
                        previous.add(cue['seq'])
                        frames[cue['kind']]+=1
                if s['stage']=='over':
                    assert s['winners'] and hero in sight
                    return (s['winners'],s['round'],frames)
                r=s.get('request')
                if not r:continue
                key=(s['me'],r['id'])
                if key in track:continue
                track[key]=r['command']
                if r['command']=='AskForGeneral':
                    if not chosen:
                        kind,val='pick',hero;chosen=True
                    else:
                        assert r['ok'],hero
                        kind,val='ok',None
                else:kind,val='auto',None
                await asyncio.sleep(.043)
                await send(peer,'act',kind=kind,value=val,requestId=r['id'])
            raise AssertionError("duel did not finish")
        try:
            f,g=await asyncio.wait_for(asyncio.gather(play(a,first),play(b,'zhangfei')),140)
            assert f[:2]==g[:2]
            assert f[2]['turn'] and f[2]['draw'] and f[2]['play']
            await send(a,'discards')
            pile=await waitfor(a,'discards')
            assert all('id' not in c for c in pile['cards'])
            return dict(pack=pack,hero=first,winners=f[0],rounds=f[1],moves=len(track),discard=len(pile['cards']),cues=dict(f[2]))
        finally:
            for p in (b,a):
                await send(p,'leave')
                await waitfor(p,'state',lambda x:x['state']['stage']=='lobby')

async def smoke():
    with socket.socket() as s:
        s.bind(('127.0.0.1',0));port=s.getsockname()[1]
    h=app.Hub(port,seed=2,timeout=90,pace=.03,light=True)
    async with h.listener():
        for group,hero in (('mobile','m_ex__guohuai'),('tenyear','ty_ex__guohuai')):
            result = await duel(port,group,hero)
            assert result['discard']>0
            assert not h.rooms


class NativeDuel(unittest.IsolatedAsyncioTestCase):
    async def test_two_seats_both_packs(self):
        await smoke()


if __name__ == '__main__':
    unittest.main()

