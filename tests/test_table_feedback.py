# SPDX-License-Identifier: GPL-3.0-or-later
"""Use the shipped Lua rules to check disclosure, chronology and actual consequences."""
import json
import unittest
from engine_test import Engine, click, continue_game, new_game, opened, state


def triseed(seed):
 g=new_game(seed,3)
 for hero in ('liubei','zhangfei','guanyu'):
  click(g,'pick',hero);click(g,'ok')
 s=state(g)
 return g,s
def trick(g,cid,who,choice='hidden'):
 for k,v in [('card',cid),('target',who),('ok',None)]:click(g,k,v)
 for i in range(20):
  s=state(g)
  r=s['request']
  if r['command']=='AskForCardChosen':
   if not choice:return s
   click(g,'choice',choice)
   if state(g)['request']['command']=='AskForCardChosen':click(g,'ok')
   return state(g)
  if r['command']=='PlayCard':return s
  click(g,'cancel')
 raise AssertionError('trick not resolved')
def judge_game(seed):
 g=opened(seed,'simayi','liubei')
 s=state(g)
 for c in s['hand']:
  if c['key']=='supply_shortage' and c['enabled']:return g,s,c
 return None,None,None
def to_guicai(seed=11):
 g,s,c=judge_game(seed)
 a=s['me']
 for k,v in [('card',c['id']),('target',3-a),('ok',None)]:click(g,k,v)
 for _ in range(22):
  s=state(g);r=s['request']
  if '鬼才' in str(r) and s["phase"]=='判定':return g,s
  if r['command']=='PlayCard':click(g,'end')
  elif r.get('cancel'):click(g,'cancel')
  else:click(g,'auto')
 raise AssertionError('missing judgment')

class TableFeedback(unittest.TestCase):
    def test_two_tricks(self):
        g,_=triseed(4)
        trick(g,58,2)
        for pid in range(1,4):
            s=g.snapshot(pid)
            self.assertEqual(s["cues"][-1]["kind"],"dismantlement")
            self.assertIn("杀♦7",s["log"][-1])
            cards=json.loads(g.h.discards(pid))
            self.assertEqual(cards["revision"],s["discardRevision"])
            self.assertEqual([c["key"] for c in cards["cards"]],["slash","dismantlement"])
            self.assertFalse(any("id" in c for c in cards["cards"]))
        g,_=triseed(9)
        trick(g,63,3)
        for pid in range(1,4):
            entry=g.snapshot(pid)
            last=entry["cues"][-1]
            self.assertEqual(last["kind"],"snatch")
            if pid==2:
                self.assertNotIn("大宛",entry["log"][-1])
                self.assertNotIn("card",last)
            else:
                self.assertEqual(last["card"]["name"],"大宛")
                self.assertIn("大宛♠K",entry["log"][-1])

    def test_supply_retrial(self):
        for cid,good,count in [(48,False,4),(15,True,6)]:
            g,s=to_guicai()
            j=s["judgment"]
            self.assertEqual((j["title"],j["actor"],j["initial"]["suit"]),("兵粮寸断",2,"♥"))
            self.assertIn("梅花",j["rule"])
            click(g,"card",cid)
            click(g,"ok")
            s=state(g)
            j=s["judgment"]
            self.assertEqual((j["skill"],j["changedBy"],j["good"],j["final"]),("鬼才",1,good,True))
            self.assertEqual(len(g.snapshot(2)["hand"]),count)
            self.assertIn("不跳过摸牌" if good else "跳过摸牌阶段",j["result"])

    def test_swap_and_skill(self):
        g=opened(2)
        for cid in (92,98):
            click(g,"card",cid)
            click(g,"ok")
        s=state(g)
        self.assertEqual([c["kind"] for c in s["cues"][-3:]],["play","unequip","wear"])
        self.assertEqual(json.loads(g.h.discards(1))["cards"][0]["name"],"青釭剑")
        g=opened(2)
        for op,arg in (("card",92),("ok",None),("card",17),("target",2),("ok",None)):
            click(g,op,arg)
        self.assertTrue(any(e.get("gear")=="qinggang_sword" for e in state(g)["cues"]))

    def test_practice_and_normal(self):
        for easy in (True, False):
            g=Engine([dict(id=i,name="P"+str(i),ai=i>1) for i in (1,2)],seed=26,practice=easy)
            self.assertEqual(continue_game(g)["stage"],"over")
            self.assertEqual(bool(g.h.practiceEnds),easy)
