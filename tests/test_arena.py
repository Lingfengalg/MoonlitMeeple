# SPDX-License-Identifier: GPL-3.0-or-later
import unittest
from server.tables import Tables


class TestArena(unittest.IsolatedAsyncioTestCase):
    async def test_two_seats(self):
        for game, move_key in [('xiangqi','ucci'), ('shogi','usi'), ('taikyoku','m')]:
            sent = {}
            async def write(ws,msg):
                sent[ws] = msg
            hub = Tables(write, lambda kind,**kw:kw, str, 1001, 1)
            u,v,z = object(),object(),object()
            async def send(w,k,**kw):
                await hub.dispatch(w,dict(type=k,**kw))
            await send(u,'create',game=game,name='A',size=2,options={'arena':True})
            t = hub.seated[u].table
            self.addCleanup(t.cancel)
            async def reject(w,k,**kw):
                rev = t.revision
                with self.assertRaises(ValueError):
                    await send(w,k,**kw)
                self.assertEqual(t.revision,rev)
            await reject(u,'start',revision=t.revision)
            await send(v,'join',name='B',code=t.code)
            for w in (u,v):
                await send(w,'arena_ready',ready=True)
            await send(u,'start',revision=t.revision)
            rev = t.revision
            self.assertEqual(sent[v]['state']['position']['legal'],[])
            for i in (True,1.0,-1,9999,'0',None):
                await reject(u,'arena_move',revision=rev,index=i)
            for w in (v,z):
                await reject(w,'arena_move',revision=rev,index=0)
            await reject(u,'arena_move',revision=rev,index=0,script='x')
            await reject(u,'act',revision=rev,action={'op':'resign'})
            await send(u,'arena_move',revision=rev,index=0)
            await reject(u,'arena_move',revision=rev,index=0)
            await t.arena.expire(t,rev)
            self.assertEqual(t.arena.view()['ready'],[1,2])
            await t.arena.expire(t,t.revision)
            self.assertEqual(t.arena.view()['timedOut'],2)
            await reject(v,'arena_move',revision=t.revision,index=0)
            await send(v,'arena_ready',ready=True)
            key = hub.seated[v].key
            await hub.disconnect(v)
            await send(z,'resume',token=key)
            self.assertEqual(t.arena.view()['ready'],[1])
            await send(z,'arena_ready',ready=True)
            await send(z,'arena_resign',revision=t.revision)
            self.assertEqual(t.engine.winner,1)
            if game=='taikyoku':
                self.assertEqual(t.arena.view()['score'], [0,1,0])
                self.assertEqual(t.arena.view()['record'], [t.engine.last])
            await send(u,'rematch',revision=t.revision)
            if game=='taikyoku':
                self.assertNotIn('record',t.arena.view())
                line=['oana','bpcp','naoa','cpbp']*2
                for token in line:
                    w = (u,z)[t.engine.turn-1]
                    legal = sent[w]['state']['position']['legal']
                    await send(w,'arena_move',revision=t.revision,index=legal.index(token))
                await send(z,'arena_ready',ready=False)
                await send(z,'arena_ready',ready=True)
                self.assertEqual(t.arena.view()['score'], [1,1,0])
                self.assertEqual(t.arena.view()['record'], line)
                self.assertEqual(t.engine.reason, 'repetition')
                await send(z,'leave')
                self.assertFalse(hub.rooms or hub.keys)
                continue
            for _ in range(220):
                if t.engine.over:
                    break
                w = (u,z)[t.engine.turn-1]
                legal = sent[w]['state']['position']['legal']
                move = t.engine.bot_action()[move_key]
                await send(w,'arena_move',revision=t.revision,index=legal.index(move))
            self.assertTrue(t.engine.over)
            await send(z,'leave')
            self.assertFalse(hub.rooms or hub.keys)

    async def test_no_solo_arena(self):
        hub = Tables(None, None, str, 42, 1)
        for extra in (dict(solo=True), dict(clock=True), dict(clock=7)):
            with self.assertRaises(ValueError):
                await hub.dispatch('a',dict(type='create', game='taikyoku',size=2,
                                            name='甲',options=dict(arena=True,**extra)))
            self.assertFalse(hub.rooms or hub.keys)

    async def test_host_handoff(self):
        sent={}
        async def output(w,p):
            sent[w]=p
        q=Tables(output,lambda kind,**fields:fields,str,42,1)
        async def say(w,kind,**kw):
            await q.dispatch(w,dict(type=kind,**kw))
        await say('a','create',name='甲',game='xiangqi',size=2,options={'arena':True,'clock':5})
        t=q.seated['a'].table
        self.addCleanup(t.cancel)
        await say('b','join',name='乙',code=t.code)
        await say('a','leave')
        await say('c','join',name='丙',code=t.code)
        for w in ('b','c'):
            await say(w,'arena_ready',ready=True)
        await say('b','start',revision=t.revision)
        self.assertEqual([sent[w]['state']['me'] for w in ('b','c')],[2,1])
        self.assertEqual(t.host,2)
        self.assertEqual(t.arena.view()['limitMs'],5000)
        await say('c','arena_move',revision=t.revision,index=0)
        self.assertEqual(t.engine.turn,2)
