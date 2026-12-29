# SPDX-License-Identifier: GPL-3.0-or-later
"""End-to-end rule tests. All actions use the same Engine interface as the WebSocket hub."""
from pathlib import Path
import sys
import unittest
import json
import gc
import time
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from server.engine import Engine


def new_game(seed=1234,size=2,pack="standard",free=True):
    return Engine([dict(id=i,name=f"访客{i}",ai=False) for i in range(1,size+1)],
                  seed=seed,pack=pack,free=free)


def state(g):
    g.advance()
    p=next(iter(g.h.pending.keys()))
    return g.snapshot(p)


def click(g,kind,value=None):
    s=state(g)
    r=s["request"]
    assert g.act(s["me"],r["id"],kind,value),(s["me"],kind,value,r["command"])


def opened(seed=1234,first="liubei",second="zhangfei",pack="standard"):
    g=new_game(seed,pack=pack)
    for general in (first,second):
        assert state(g)["request"]["free"]
        click(g,"pick",general)
        click(g,"ok")
    g.advance()
    return g


def actor(s,p):
    return next(who for who in s["players"] if who["id"]==p)


def continue_game(g,limit=900,until=None):
    for _ in range(limit):
        g.advance()
        if g.h.over:return g.snapshot(1)
        s=state(g)
        if until and until(s):return s
        assert not s["request"].get("fallback"),s["request"]["command"]
        click(g,"auto")
    raise AssertionError("No requested state within step budget")


class TestEngine(unittest.TestCase):
    def tearDown(self):
        gc.collect()

    def test_seeded_opening(self):
        hands=[]
        for _ in range(2):
            g=opened()
            s=state(g)
            hands.append([c["id"] for c in s["hand"]])
            self.assertEqual((s["me"],s["round"],s["phase"]),(2,1,"出牌"))
            self.assertEqual((len(s["hand"]),len(g.snapshot(1)["hand"])),(6,4))
            self.assertEqual(g.h.metrics["draw"],10)
        self.assertEqual(hands[0],hands[1])
        self.assertEqual(hands[0],[125,14,94,147,44,34])

    def test_hidden_information_five_players(self):
        g=new_game(size=5,free=False)
        while state(g)["request"]["command"]=="AskForGeneral":
            c=state(g)["request"]["choices"][0]
            click(g,"choice",c["key"])
            click(g,"ok")
        roles={r[0]:r[3] for r in g.describe()["players"]}
        hands=[]
        for pid in range(1,6):
            s=g.snapshot(pid)
            hands.append(set(c["id"] for c in s["hand"]))
            self.assertEqual(len(s["players"]),5)
            for p in s["players"]:
                self.assertNotIn("hand",p)
                self.assertEqual(p["role"]!="未知",p["id"]==pid or roles[p["id"]]=="lord")
            self.assertFalse({"draw_pile","discard_pile","seed","answer","data"}&set(s))
        self.assertEqual(sum(map(len,hands)),len(set.union(*hands)))

    def test_general_restrictions(self):
        for free in (False,True):
            g=new_game(free=free)
            s=state(g)
            rid=s["request"]["id"]
            for unknown in ("", "nonexistent","ty_ex__guohuai","xushi","ggbond"):
                self.assertFalse(g.act(s["me"],rid,"pick",unknown))
            self.assertEqual(bool(g.act(s["me"],rid,"pick","liubei")),free)
        g=new_game(free=True,pack="tenyear")
        s=state(g)
        rid=s["request"]["id"]
        for key in ("ggbond","tengjiananhai","ice_sword_girl","khan","princess_phoebe",
                    "taoshen","wuming","zhutiexiong","xushi"):
            self.assertFalse(g.act(s["me"],rid,"pick",key),key)
        self.assertTrue(g.act(s["me"],rid,"pick","ty_ex__guohuai"))

    def test_rejected_and_stale_clicks(self):
        g=opened()
        s=state(g)
        p,r=s["me"],s["request"]["id"]
        self.assertFalse(g.act(3-p,r,"auto"))
        for kind,value in (("ok",None),("target",p),("card",147),("card",999999),("skill","unknown")):
            self.assertFalse(g.act(p,r,kind,value))
        self.assertEqual(state(g)["request"]["id"],r)
        click(g,"card",14)
        self.assertFalse(g.act(p,r,"end"))
        self.assertFalse(actor(state(g),p)["enabled"])
        self.assertTrue(actor(state(g),3-p)["enabled"])
        click(g,"cancel")
        self.assertFalse(any(c["selected"] for c in state(g)["hand"]))
        self.assertFalse(state(g)["request"]["ok"])

    def test_slash_pass_discard(self):
        g=opened()
        click(g,"card",14)
        click(g,"target",1)
        click(g,"ok")
        s=state(g)
        self.assertEqual((s["me"],s["request"]["command"]),(1,"AskForUseCard"))
        self.assertIn("闪",s["request"]["prompt"])
        click(g,"cancel")
        self.assertEqual(actor(state(g),1)["hp"],3)
        click(g,"end")
        s=state(g)
        self.assertEqual(s["phase"],"弃牌")
        self.assertFalse(s["request"]["ok"])
        click(g,"card",147)
        click(g,"ok")
        s=state(g)
        self.assertEqual(s["turn"],1)
        self.assertEqual(actor(s,2)["handCount"],4)
        self.assertGreaterEqual(s["discard"],2)

    def test_successful_jink(self):
        g=opened(2)
        for kind,v in (("card",17),("target",2),("ok",None)):click(g,kind,v)
        self.assertEqual(state(g)["me"],2)
        self.assertIn("闪",state(g)["request"]["prompt"])
        click(g,"card",148)
        click(g,"ok")
        s=state(g)
        self.assertEqual((actor(s,2)["hp"],actor(s,2)["handCount"]),(4,3))
        self.assertEqual(s["me"],1)
        self.assertFalse(next(c for c in s["hand"] if c["id"]==117)["enabled"])

    def test_rende_transfers_cards(self):
        g=opened()
        for kind,v in (("skill","rende"),("card",125),("card",14),("target",1),("ok",None)):
            click(g,kind,v)
        self.assertEqual(len(state(g)["hand"]),4)
        receiver=g.snapshot(1)
        self.assertEqual(len(receiver["hand"]),6)
        self.assertTrue({14,125}<={c["id"] for c in receiver["hand"]})
        self.assertFalse(receiver.get("request"))

    def test_stargazing_order_and_privacy(self):
        g=opened(first="zhugeliang")
        self.assertIn("观星",state(g)["request"]["prompt"])
        click(g,"ok")
        s=state(g)
        r=s["request"]
        self.assertEqual(r["command"],"AskForArrangeCards")
        self.assertFalse(g.snapshot(3-s["me"]).get("request"))
        self.assertEqual(len(r["arrange"]),2)
        cards=r["choices"]
        self.assertEqual(len(cards),2)
        self.assertFalse(g.act(s["me"],r["id"],"choice","move_99"))
        click(g,"choice","row_2")
        click(g,"choice",cards[0]["key"])
        self.assertEqual([c["zone"] for c in state(g)["request"]["choices"]],[1,2])
        click(g,"choice","row_1")
        click(g,"choice",cards[0]["key"])
        expected=[c["card"]["id"] for c in reversed(cards)]
        self.assertEqual([c["card"]["id"] for c in state(g)["request"]["choices"]],expected)
        click(g,"ok")
        self.assertEqual([c["id"] for c in state(g)["hand"]][-2:],expected)

    def test_rescue_with_peach(self):
        def can_rescue(s):
            return any(p["dying"] and p["hp"]==0 for p in s["players"]) and any(
                c["key"]=="peach" and c["enabled"] for c in s["hand"])
        for seed in (2,6,9,29,101):
            g=opened(seed)
            s=continue_game(g,until=can_rescue)
            if s["stage"]=="over":continue
            who=next(p["id"] for p in s["players"] if p["dying"])
            card=next(c for c in s["hand"] if c["key"]=="peach" and c["enabled"])
            click(g,"card",card["id"])
            click(g,"ok")
            s=state(g)
            self.assertEqual(actor(s,who)["hp"],1)
            self.assertFalse(actor(s,who)["dead"] or actor(s,who)["dying"])
            return
        self.fail("A rescue was never offered")

    def test_initial_kingdom_selection(self):
        g=new_game(pack="tenyear")
        p=state(g)["me"]
        click(g,"pick","ty__godcaopi")
        r=state(g)["request"]
        self.assertEqual([k["name"] for k in r["kingdoms"]],["随机","魏","蜀","吴","群"])
        self.assertFalse(g.act(p,r["id"],"choice","kingdom:bogus"))
        click(g,"choice","kingdom:wu")
        self.assertTrue(next(k for k in state(g)["request"]["kingdoms"] if k["name"]=="吴")["selected"])
        click(g,"pick","caocao")
        self.assertNotIn("kingdoms",state(g)["request"])
        click(g,"pick","ty__godcaopi")
        self.assertTrue(state(g)["request"]["kingdoms"][0]["selected"])
        click(g,"choice","kingdom:wu")
        click(g,"ok")
        click(g,"pick","zhangfei")
        click(g,"ok")
        g.advance()
        for pid in (1,2):
            self.assertEqual(actor(g.snapshot(pid),p)["general"]["kingdom"],"吴")

    def test_switch_skill_changes_legality(self):
        from tools.long_games import use_switch_once
        from tools.roster_sweep import check
        result=check(75,["luyi","liangxing"],800,manual=use_switch_once)
        self.assertFalse(result.get("issues"),result.get("issues"))
        self.assertTrue(result["finished"] and result["winners"])
        self.assertFalse(result["input"]["slashBefore"])
        self.assertTrue(result["input"]["slashAfter"])

    def test_visible_mark_boundary(self):
        g=opened()
        # A fixture for the serializer only. Game tests above and below use native events.
        g.lua.execute("""
          local H=...
          H.enter(1)
          Fk:loadTranslationTable{["@courtesy"]="公开数字",["@@notice"]="仅公开名称"}
          Self:setMark("@courtesy",4)
          Self:setMark("@@notice",{999,"private_data"})
          Self:setMark("private_note","secret")
          H.leave()
        """,g.h,mode="t")
        for pid in (1,2):
            s=g.snapshot(pid)
            marks=actor(s,1)["marks"]
            self.assertIn({"name":"公开数字","value":"4"},marks)
            self.assertIn({"name":"仅公开名称","value":""},marks)
            self.assertNotIn("private_data",str(s))
            self.assertNotIn("secret",str(s))
            self.assertFalse(actor(s,3-pid)["piles"])

    def test_death_and_results(self):
        g=opened()
        s=continue_game(g)
        self.assertEqual(s["stage"],"over")
        self.assertEqual(len(s["winners"]),1)
        self.assertGreater(g.h.metrics["dying"],0)
        self.assertGreater(g.h.metrics["death"],0)
        self.assertTrue(all(p["role"]!="未知" and "damage" in p["stats"] for p in s["players"]))
        self.assertEqual(g.snapshot(2)["winners"],s["winners"])
        self.assertFalse(g.act(1,1,"auto"))
        self.assertFalse([e for e in g.records if e[0] not in ("info","debug")])


if __name__=="__main__":
    unittest.main(verbosity=2)
