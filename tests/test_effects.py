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
          "hpChange", "recoverBy", "voiceNumber", "opponentCard", "gear"}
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
            if "opponentCard" in c:
                self.assertEqual(c["kind"], "pindian")
                self.assertEqual(set(c["opponentCard"]), FACE)
                self.assertEqual(set(c["card"]), FACE)
                self.assertIn(c["title"], ("赢", "未赢"))
                self.assertEqual(len(c["targets"]), 1)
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

    def test_table_faces_keep_public_actor_and_response(self):
        g = opened(2)
        for kind, value in (("card", 17), ("target", 2), ("ok", None), ("card", 148), ("ok", None)):
            click(g, kind, value)
        g.advance()
        for pid in (1, 2):
            self.assertEqual([(c["playedBy"], c["responded"]) for c in g.snapshot(pid)["table"][-2:]],
                             [(1, False), (2, True)])

    def test_point_fight_reveals_only_after_both_confirm(self):
        # Include a strict win, a loss, and a tie. No client pip comparison.
        cases = [("tenyear", "ty_ex__", 105, 111, "赢"),
                 ("tenyear", "ty_ex__", 97, 111, "未赢"),
                 ("mobile", "m_ex__", 11, 97, "未赢")]
        for pack, prefix, first, second, verdict in cases:
            with self.subTest(pack=pack, verdict=verdict):
                g = opened(1234, prefix+"gaoshun", "liubei", pack)
                actor = next(iter(g.h.pending.keys()))
                other = 3 - actor
                for name, value in (("skill", prefix+"xianzhen"), ("target", other), ("ok", None)):
                    click(g, name, value)
                g.advance()
                before = {i:g.snapshot(i) for i in (1, 2)}
                expected = []
                for who, cid in ((actor, first), (other, second)):
                    state = g.snapshot(who)
                    req = state["request"]
                    self.assertTrue(req["pindian"])
                    self.assertFalse(req["cancel"] or req["ok"])
                    self.assertFalse(g.act(who, req["id"], "cancel"))
                    selected = next(c for c in state["hand"] if c["id"]==cid)
                    expected.append({k:selected[k] for k in FACE})
                    self.assertTrue(g.act(who, req["id"], "card", cid))
                    chosen = g.snapshot(who)["request"]
                    self.assertTrue(chosen["ok"] and chosen["pindian"])
                    self.assertFalse(g.act(who, req["id"], "ok"))
                    for pid in (1, 2):
                        state = g.snapshot(pid)
                        for key in ("table", "cues", "log"):
                            self.assertEqual(before[pid][key], state[key])
                        if pid != who:
                            self.assertFalse(any(c["selected"] for c in state["hand"]))
                    self.assertTrue(g.act(who, chosen["id"], "ok"))
                    g.advance()
                for pid in (1, 2):
                    state = g.snapshot(pid)
                    self.verify_view(state)
                    events = [x for x in state["cues"] if x["kind"]=="pindian"]
                    self.assertEqual(len(events), 1)
                    event = events[0]
                    self.assertEqual([event["card"],event["opponentCard"]], expected)
                    self.assertEqual((event["actor"],event["targets"],event["title"]), (actor,[other],verdict))
                    self.assertEqual(sum("拼点亮出" in l for l in state["log"]), 2)
                    self.assertNotIn("pindian", state.get("request") or {})
                self.assertFalse([e for e in g.records if e[0] in {"log","error","ui"}])

    def test_four_players_keep_grace_slots_during_nullification(self):
        from engine_test import new_game, state
        g = new_game(15, 4)
        for hero in ("liubei", "zhangfei", "guanyu", "machao"):
            click(g, "pick", hero)
            click(g, "ok")
        click(g, "card", 84)
        click(g, "ok")
        picks, replies = [], 0
        for _ in range(12):
            s = state(g)
            req = s["request"]
            if req["command"] == "PlayCard":
                break
            for pid in range(1, 5):
                rows = g.snapshot(pid)["offer"]
                self.assertEqual(len(rows), 4)
                self.assertEqual([r["takenBy"] for r in rows if "takenBy" in r], picks)
                for row in rows:
                    self.assertEqual(set(row["card"]), FACE)
                    if pid != s["me"] or req["command"] != "AskForAG" or "takenBy" in row:
                        self.assertNotIn("choiceKey", row)
            if req["command"] == "AskForAG":
                keys = [row["choiceKey"] for row in s["offer"] if "choiceKey" in row]
                self.assertEqual(keys, [o["key"] for o in req["choices"]])
                self.assertFalse(g.act(s["me"],req["id"],"choice","position_99"))
                click(g, "choice", keys[0])
                self.assertEqual(state(g)["offer"], s["offer"])
                click(g, "ok")
                picks.append(s["me"])
            else:
                self.assertEqual(req["command"], "AskForUseCard")
                self.assertIn("无懈可击", req["prompt"])
                self.assertFalse(g.act(s["me"],req["id"],"choice","position_1"))
                click(g, "cancel")
                replies += 1
        self.assertEqual((len(picks),replies), (3,4))  # last remaining card goes directly to its recipient
        for pid in range(1, 5):
            self.assertNotIn("offer", g.snapshot(pid))

    def test_private_offer_never_materializes_for_another_seat(self):
        g = opened()
        g.lua.execute("""
          local H=...
          H.notify(1,"FillAG",cbor.encode({{2,14}}))
          H.notify(2,"TakeAG",cbor.encode({1,2}))
          H.notify(1,"TakeAG",cbor.encode({1,159}))
        """,g.h)
        self.assertNotIn("offer",g.snapshot(2))
        self.assertEqual(len(g.snapshot(1)["offer"]),2)
        self.assertTrue(all(set(item)=={"card"} for item in g.snapshot(1)["offer"]))
        g.lua.execute('local H=... H.notify(1,"CloseAG","")',g.h)
        self.assertNotIn("offer",g.snapshot(1))
        g.lua.execute('local H=... H.notify(1,"FillAG",cbor.encode({{2,2}}))',g.h)
        self.assertNotIn("offer",g.snapshot(1))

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
