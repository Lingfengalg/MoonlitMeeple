# SPDX-License-Identifier: GPL-3.0-or-later
"""Single-process FreeKill event regression. This uses the game's own Lua scheduler."""
from collections import Counter
import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tests"))
from engine_test import opened, click

FIELDS = {"seq", "kind", "actor", "targets", "amount", "title", "nature", "card", "animation",
          "hpChange", "recoverBy", "voiceNumber"}
FACE = {"key", "name", "suit", "number", "type"}


class Effects(unittest.TestCase):
    def verify_view(self, s):
        self.assertLessEqual(len(s["cues"]), 16)
        self.assertLessEqual(len(s["log"]), 60)
        self.assertLessEqual(len(s["table"]), 4)
        seqs = [c["seq"] for c in s["cues"]]
        self.assertEqual(seqs, list(range(seqs[0], seqs[-1] + 1)))
        for c in s["cues"]:
            self.assertLessEqual(set(c), FIELDS)
            if "hpChange" in c:
                self.assertEqual(c["kind"], "damage")
                self.assertIs(type(c["hpChange"]), int)
                self.assertLessEqual(-2147483647, c["hpChange"])
                self.assertLessEqual(c["hpChange"], 0)
            if "recoverBy" in c:
                self.assertEqual(c["kind"], "recover")
                self.assertIs(type(c["recoverBy"]), int)
                self.assertIn(c["recoverBy"], {0} | {p["id"] for p in s["players"]})
            if "voiceNumber" in c:
                self.assertEqual(c["kind"], "skill")
                self.assertTrue(c.get("title"))
                self.assertIs(type(c["voiceNumber"]), int)
                self.assertIn(c["voiceNumber"], range(1, 100))
            if "animation" in c:
                self.assertEqual(c["kind"],"skill")
                self.assertIn(c["animation"],{"big","control","defensive","drawcard","masochism",
                                                 "negative","offensive","special","support","switch"})
            if "card" in c:
                self.assertEqual(set(c["card"]), FACE)
            if c["kind"] == "draw":
                self.assertEqual(set(c), {"seq", "kind", "actor", "amount"})
        self.assertFalse(any("<" in line or ">" in line for line in s["log"]))

    def test_actual_game_to_result(self):
        g = opened(seed=1234, first="liubei", second="zhangfei")
        seen, counts = {}, Counter()
        for step in range(360):
            g.advance()
            a, b = g.snapshot(1), g.snapshot(2)
            self.verify_view(a)
            self.verify_view(b)
            # In this matchup these two viewers receive identical public logs.
            self.assertEqual(a["cues"], b["cues"])
            self.assertEqual(a["cues"], g.snapshot(1)["cues"])
            for c in a["cues"]:
                if c["seq"] in seen:
                    self.assertEqual(seen[c["seq"]], c)
                else:
                    seen[c["seq"]] = c
                    counts[c["kind"]] += 1
            if g.h.over:
                break
            click(g, "auto")
        self.assertTrue(g.h.over)
        self.assertEqual(a["stage"], "over")
        self.assertTrue(a["winners"])
        self.assertEqual(a["winners"], b["winners"])
        self.assertEqual(a["winners"], list(dict.fromkeys(a["winners"])))
        self.assertLessEqual({"start", "round", "turn", "draw", "play", "skill", "response",
                              "judgeStart", "judgeDraw", "judge", "verdict", "recover",
                              "damage", "dying", "death"}, set(counts))
        self.assertTrue(any(c.get("hpChange") == -1 for c in seen.values()))
        self.assertTrue(any(c.get("recoverBy") == c["actor"] for c in seen.values() if c["kind"] == "recover"))
        self.assertTrue(any(c.get("title") == "咆哮" for c in seen.values()))
        self.assertTrue(any(c.get("card", {}).get("key") == "jink" and c["kind"] == "response"
                            for c in seen.values()))
        self.assertTrue(any(c["kind"] == "verdict" and c["title"] in {"有利", "不利"}
                            for c in seen.values()))
        self.assertFalse([e for e in g.records if e[0] in {"log", "error", "ui"}])
        print(json.dumps(dict(steps=step, rounds=a["round"], kinds=counts, winners=a["winners"]),
                         ensure_ascii=False))

    def test_active_skill_requires_confirmation(self):
        g = opened()
        initial = g.snapshot(1)["cues"]
        stale = g.snapshot(2)["request"]["id"]
        for kind, value in (("skill", "rende"), ("card", 125), ("card", 14), ("target", 1)):
            click(g, kind, value)
            self.assertEqual(g.snapshot(1)["cues"], initial)
            self.assertEqual(g.snapshot(2)["cues"], initial)
        self.assertFalse(g.act(2, stale, "ok"))
        self.assertEqual(g.snapshot(1)["cues"], initial)
        click(g, "ok")
        g.advance()
        event = g.snapshot(1)["cues"][-1]
        self.assertEqual(event, {"kind": "skill", "actor": 2, "targets": [1], "title": "仁德", "animation": "support",
                                 "seq": initial[-1]["seq"] + 1})
        self.assertEqual(event, g.snapshot(2)["cues"][-1])
        self.assertNotIn("card", event)
        self.assertFalse(g.snapshot(1)["table"])

    def test_target_and_response_use_committed_actions(self):
        g = opened(2)
        for kind, value in (("card", 17), ("target", 2), ("ok", None)):
            click(g, kind, value)
        g.advance()
        used = g.snapshot(2)["cues"][-1]
        self.assertEqual((used["kind"], used["actor"], used["targets"], used["card"]["key"]),
                         ("play", 1, [2], "slash"))
        click(g, "card", 148)
        self.assertEqual(g.snapshot(1)["cues"][-1], used)
        click(g, "ok")
        g.advance()
        response = g.snapshot(1)["cues"][-1]
        self.assertEqual((response["kind"], response["actor"], response["card"]["key"]),
                         ("response", 2, "jink"))
        self.assertEqual(response["seq"], used["seq"]+1)
        self.assertEqual(response, g.snapshot(2)["cues"][-1])

    def test_private_delivery_and_card_redaction(self):
        g = opened()
        other = g.snapshot(2)
        prior = g.snapshot(1)
        g.lua.execute("""
            local H=...
            H.enter(1)
            local who=H.room:getPlayerById(1)
            H.room:doBroadcastNotify("GameLog",{
              type="#InvokeSkill",arg="rende",from=who.id,
              extra_data={secret="do not expose"}
            },{who})
            who:doNotify("Animate",{type="InvokeSkill",name="rende",player=who.id,skill_type="../../do not expose"})
            who:doNotify("Animate",{type="InvokeSkill",name="rende",player=2,skill_type="negative"})
            local c=Fk:cloneCard("slash")
            c:addSubcard(who:getCardIds("h")[1])
            c.skillName="do not expose"
            who:doNotify("GameLog",{type="#UseCardToTargets",from=who.id,to={2},card={c}})
            -- Unknown and hidden announcements, custom media paths and unrelated
            -- card animations must not create a public face or a draw event.
            who:doNotify("GameLog",{type="#UseCardToSecret",from=who.id,card={1}})
            who:doNotify("GameLog",{type="#UseCard",from=who.id,card={-1}})
            who:doNotify("Animate",{type="Emotion",emotion="judgebad",player=1,is_card=true})
            who:doNotify("Animate",{type="SuperLightBox",data={path="do not expose"}})
            who:doNotify("LogEvent",{type="PlaySound",name="do not expose"})
            H.leave()
        """, g.h)
        mine, theirs = g.snapshot(1), g.snapshot(2)
        self.verify_view(mine)
        self.verify_view(theirs)
        for key in ("cues", "log", "table"):
            self.assertEqual(theirs[key], other[key])
            self.assertNotIn("do not expose", json.dumps(mine[key]))
        self.assertEqual(mine["cues"][-1]["seq"], prior["cues"][-1]["seq"] + 2)
        self.assertEqual(mine["cues"][-2]["title"], "仁德")
        self.assertNotIn("animation",mine["cues"][-2])
        self.assertEqual(mine["cues"][-1]["card"]["key"], "slash")
        self.assertEqual(mine["cues"][-1]["targets"], [2])
        self.assertEqual(len(mine["table"]), 1)
        self.assertFalse([e for e in g.records if e[0] == "log"])

    def test_retrial_loss_damage_and_hidden_general(self):
        g = opened()
        g.lua.execute("""
            local H=...
            H.enter(1)
            local p=H.room:getPlayerById(2)
            H.room:setPlayerGeneral(p,"zhaoyun",true,true)
            H.room:sendLog{type="#ChangedJudge",from=1,to={2},arg="guicai",arg2=Fk:cloneCard("jink")}
            H.room:sendLog{type="#LoseHP",from=2,arg=1}
            H.room:sendLog{type="#DamageWithNoFrom",from=2,arg=3,arg2="fire_damage"}
            H.room:sendLog{type="#UseCardNullified",from=2,arg=Fk:cloneCard("slash")}
            H.leave()
        """, g.h)
        a, b = g.snapshot(1), g.snapshot(2)
        self.verify_view(a)
        self.assertFalse(any("赵云" in line for line in a["log"]))
        self.assertTrue(any("赵云" in line for line in b["log"]))
        changed, lost, damage, invalid = a["cues"][-4:]
        self.assertEqual((changed["kind"], changed["targets"], changed["card"]["key"]),
                         ("retrial", [2], "jink"))
        self.assertEqual((lost["kind"], lost["amount"]), ("loss", 1))
        self.assertEqual((damage["actor"], damage["amount"], damage["nature"]), (2, 3, "火"))
        self.assertNotIn("targets", damage)
        self.assertEqual(invalid["kind"], "nullified")
        self.assertFalse(a["table"])
        self.assertEqual(g.h.metrics["played"], 0)
        self.assertEqual(g.h.metrics["damage"], 1)

    def test_sound_number_requires_a_matching_visible_skill(self):
        g = opened()
        before = g.snapshot(2)["cues"]
        g.lua.execute("""
            local H=...
            H.enter(1)
            local player=H.room:getPlayerById(1)
            local function announce(skill,number,general)
              player:doNotify("LogEvent",{type="PlaySkillSound",name=skill,
                i=number,general=general,path="private-asset"})
              player:doNotify("GameLog",{type="#InvokeSkill",arg="rende",from=1})
            end
            announce("rende",2,player.general)
            announce("rende",100,player.general)
            announce("rende",1.5,player.general)
            announce("not-the-skill",2,player.general)
            announce("rende",2,"not-the-general")
            player:doNotify("GameLog",{type="#InvokeSkill",arg="rende",from=1})
            local target=H.room:getPlayerById(2)
            H.room:setPlayerGeneral(target,"zhaoyun",true,true)
            player:doNotify("LogEvent",{type="PlaySkillSound",name="longdan",i=3,general=target.general})
            player:doNotify("GameLog",{type="#InvokeSkill",arg="longdan",from=2})
            H.leave()
        """, g.h)
        self.assertEqual(g.snapshot(2)["cues"], before)
        mine = g.snapshot(1)
        self.verify_view(mine)
        cues = mine["cues"][-7:]
        self.assertEqual(cues[0]["voiceNumber"], 2)
        self.assertFalse(any("voiceNumber" in c for c in cues[1:]))
        self.assertNotIn("private-asset", json.dumps(cues))

    def test_retired_first_controller(self):
        g = opened()
        g.h.retire(1)
        start = g.snapshot(2)["cues"][-1]["seq"]
        for _ in range(350):
            g.advance()
            if g.h.over:
                break
            click(g, "auto")
        guest = g.snapshot(2)
        self.assertEqual(guest["stage"], "over")
        self.assertTrue(guest["winners"])
        self.assertGreater(guest["cues"][-1]["seq"], start)
        self.assertEqual(guest["cues"][-1]["kind"], "death")


if __name__ == "__main__":
    unittest.main(verbosity=2)
