# SPDX-License-Identifier: GPL-3.0-or-later
"""Exercise the original mobile requests, including adversarial private input.
Run python -m unittest discover -s tests -p test_mobile.py from the root.
"""
import unittest
import json
from tools.mobile_sweep import additional
from server.engine import Engine
def open_pair(hero,seed=1234):
    g=Engine([dict(id=i,name="test"+str(i),ai=False) for i in (1,2)],pack="mobile",seed=seed,free=True)
    for k in (hero,'liubei'):
        g.advance()
        pid=next(iter(g.h.pending.keys()))
        req=g.snapshot(pid)['request']
        if k==hero:owner=pid
        assert g.act(pid,req["id"],"pick",k),k
        assert g.act(pid,g.snapshot(pid)['request']['id'],'ok')
    return g,owner
def step(g,pid,kind,v=None):
    req=g.snapshot(pid)['request']
    assert g.act(pid,req["id"],kind,v),(req["command"],kind,v)
    g.advance()

from itertools import product
def course(board,success):
    for line in product((0,-1,1),repeat=6):
        h=4;score=0
        for j,m in enumerate(line):
            h+=m
            if h<1 or h>7:break
            if h==board[j]['storm']:
                if not success:return line[:j+1]
                break
            if board[j].get("star")==h:score+=1
        else:
            if success and score==3:return line
    raise ValueError('no route')

direction={-1:'rise',0:'level',1:'dive'}

def flight(seed):
    g,owner=open_pair("nanhualaoxian",seed)
    for _ in range(30):
        g.advance()
        who=next(iter(g.h.pending.keys()))
        if who==owner and g.snapshot(who)['request']['command']=="PlayCard":
            step(g,owner,"skill","mobile__yufeng")
            step(g,owner,"ok")
            return g,owner
        step(g,who,"auto")
    raise AssertionError("Missing skill prompt")

class Mobile(unittest.TestCase):
    def test_scoped_rosters(self):
        data=additional()
        self.assertEqual(len(data["generals"]),127)
        self.assertEqual(len(data["packs"]),4)
        self.assertFalse(any(g["key"].startswith("changshi__") for g in data["generals"]))

    def test_original_card_pool(self):
        for pack in ("standard","tenyear","mobile","fusion"):
            g=Engine([dict(id=i,name="甲"+str(i),ai=False) for i in (1,2)],pack=pack,free=True,seed=1234)
            for i,k in enumerate(("caocao","liubei")):
                g.advance()
                p=next(iter(g.h.pending.keys()))
                req=g.snapshot(p)["request"]
                allowed={"standard":["mobile__simazhao","ty_ex__guohuai"],"tenyear":["mobile__simazhao"],"mobile":["ty_ex__guohuai"],"fusion":[]}
                for wrong in allowed[pack]+["mobile2__caomao","changshi__zhangrang"]:
                    self.assertFalse(g.act(p,req["id"],"pick",wrong))
                step(g,p,"pick",k)
                step(g,p,"ok")
            state=g.snapshot(1)
            self.assertEqual(state["deck"]+sum(p["handCount"] for p in state["players"])+state["discard"],160)
            self.assertTrue(g.lua.execute("""local H=...
              for _,id in ipairs(H.room.draw_pile) do
                local card=Fk:getCardById(id,true)
                local p=card.package.name
                assert(p=="standard_cards" or p=="maneuvering",p)
              end return true""",g.h))

    def test_visible_subset_and_immediate_concealment(self):
        g,o=open_pair("mobile__simazhao")
        g.advance()
        def visible(viewer):
            p=next(row for row in g.snapshot(viewer)["players"] if row["id"]==o)
            return [c["id"] for pile in p["piles"] for c in pile["cards"]]
        self.assertEqual(visible(3-o),[])
        cid=g.lua.execute("""
          local H,id=...
          H.enter(id)
          local cards=H.room:getPlayerById(id):getCardIds("h")
          local m=require "packages.mobile.mobile_util"
          H.room:setCardMark(Fk:getCardById(cards[1]),m.CardDisplayedMark,{Card.PlayerHand})
          H.room:setCardMark(Fk:getCardById(cards[2]),"@@unrelated-inarea",{Card.PlayerHand})
          H.leave()
          return cards[1]
        """,g.h,o)
        self.assertEqual(visible(o),[cid])
        self.assertEqual(visible(3-o),[cid])
        g.lua.execute("""
          local H,id,cid=...
          H.enter(id)
          H.room:setCardMark(Fk:getCardById(cid),"@@mobile_visible_card-inarea",0)
          H.leave()
        """,g.h,o,cid)
        self.assertEqual(visible(3-o),[])

    def test_attendant(self):
        blocked=False
        for seed in range(1234,1254):
            g,o=open_pair('shichangshi',seed);g.advance()
            req=g.snapshot(o)["request"]
            self.assertEqual(req["command"],"CustomDialog")
            self.assertFalse(req.get("free"))
            self.assertEqual(len(req["choices"]),4)
            self.assertNotIn("attendant:",json.dumps(g.snapshot(3-o)))
            self.assertFalse(g.act(o,req['id'],'pick','liubei'))
            self.assertFalse(g.act(o,req['id'],'choice','attendant:999'))
            self.assertFalse(g.act(o,req['id'],'ok'))
            for item in req['choices']:
                if not item['enabled']:
                    blocked=True
                    self.assertFalse(g.act(o,req["id"],'choice',item['key']))
            valid=next(c for c in req['choices'] if c['enabled'])
            step(g,o,'choice',valid['key'])
            self.assertFalse(g.act(o,req['id'],'ok'))
            step(g,o,'ok')
            main,deputy=g.lua.execute("local H,pid=... local p=H.room:getPlayerById(pid) return p.general,p.deputyGeneral",g.h,o)
            self.assertNotEqual(main,deputy)
            self.assertEqual(deputy,valid["general"]["key"])
            self.assertTrue(main.startswith("changshi__"))
            if blocked:break
        self.assertTrue(blocked)

    def test_kite_no_score_injection(self):
        g,o=flight(1234)
        req=g.snapshot(o)["request"]
        self.assertIsNone(g.snapshot(3-o).get("request"))
        self.assertFalse(g.act(3-o,req["id"],"choice","rise"))
        self.assertFalse(g.act(o,req["id"],"choice","3,false"))
        self.assertFalse(g.act(o,req["id"],"choice","__proto__"))
        self.assertFalse(g.act(o,req["id"],"ok"))
        self.assertEqual(req,g.snapshot(o)["request"])
        step(g,o,'choice','level')
        self.assertFalse(g.act(o,req["id"],"choice","rise"))

    def test_kite_returns_three_to_lua(self):
        g,o=flight(1234)
        route=course(g.snapshot(o)["request"]["flight"]["zones"],True)
        self.assertEqual(len(route),6)
        for move in route:
            step(g,o,"choice",direction[move])
        req=g.snapshot(o)["request"]
        self.assertTrue(req["ok"])
        self.assertEqual(req["flight"]["score"],3)
        self.assertFalse(req["flight"]["failed"])
        self.assertFalse(g.act(o,req["id"],"choice","level"))
        step(g,o,"ok")
        req=g.snapshot(o)["request"]
        self.assertIn("御风",req["prompt"])
        self.assertIn("3",req["prompt"])
        self.assertEqual(req["command"],"AskForUseActiveSkill")
        step(g,o,"target",3-o);step(g,o,"ok")
        self.assertTrue(g.lua.execute('local H,id=... return H.room:getPlayerById(id):getMark("@@mobile__yufeng")~=0',g.h,3-o))

    def test_storm_resolves_to_original_draw(self):
        g,o=flight(1234)
        route=course(g.snapshot(o)["request"]["flight"]["zones"],False)
        hand=len(g.snapshot(o)["hand"])
        for move in route:step(g,o,"choice",direction[move])
        result=g.snapshot(o)["request"]["flight"]
        self.assertTrue(result["failed"] and result["done"])
        step(g,o,'ok')
        self.assertEqual(len(g.snapshot(o)["hand"]),hand+result["score"])
        self.assertEqual(g.snapshot(o)["request"]["command"],"PlayCard")
        self.assertFalse([msg for level,msg in g.records if level!='info'])

if __name__=="__main__":unittest.main()
