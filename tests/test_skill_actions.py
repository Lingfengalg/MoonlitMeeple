# SPDX-License-Identifier: GPL-3.0-or-later
"""Real, seeded FreeKill role games. Use only the same click API as the hub."""
import gc
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server.engine import Engine


def ids(cards):
    return [c["id"] for c in cards]


def order(state):
    return {p["id"]: p["targetOrder"] for p in state["players"] if "targetOrder" in p}


class SkillActions(unittest.TestCase):
    def tearDown(self):
        self.game = None
        gc.collect()

    def current(self):
        self.game.advance()
        pid = next(iter(self.game.h.pending.keys()))
        state = self.game.snapshot(pid)
        self.assertFalse(state["request"].get("fallback"))
        return state

    def click(self, kind, value=None):
        s = self.current()
        self.assertTrue(self.game.act(s["me"], s["request"]["id"], kind, value),
                        (s["request"]["command"], kind, value))
        return self.current()

    def start(self, *generals, pack="standard", seed=1234):
        seats = [dict(id=n+1, name=f"p{n+1}", ai=False) for n in range(len(generals))]
        self.game = Engine(seats, pack=pack, seed=seed, free=True)
        for general in generals:
            self.click("pick", general)
            self.click("ok")
        self.assertEqual(self.current()["request"]["command"], "PlayCard")

    def test_runwei_revealed_only_in_pending_request(self):
        self.start("m_shi__luyusheng", "liubei", pack="mobile")
        choice = self.click("skill", "mobile__runwei")["request"]
        self.assertFalse(any(item.get("directSend") for item in choice["inline"]))
        self.assertNotIn("preview", choice)
        self.click("choice", "in:5")
        s = self.click("ok")
        req = s["request"]
        self.assertEqual(req["command"], "AskForUseActiveSkill")
        self.assertFalse(req["cancel"] or req["ok"])
        self.assertEqual(req["preview"]["kind"], "show")
        cards = req["preview"]["cards"]
        self.assertEqual(ids(cards), [70, 32, 30, 69, 29])
        self.assertFalse(any(c["enabled"] or c["selected"] for c in cards))
        self.assertFalse(set(ids(cards)) & set(ids(s["extraCards"])))
        self.assertEqual([c["name"] for c in req["inline"]], ["红色", "黑色"])
        self.assertTrue(all(c["directSend"] and not c["enabled"] for c in req["inline"]))
        peer = self.game.snapshot(1)
        self.assertNotIn("preview", peer.get("request") or {})
        self.assertFalse(set(ids(cards)) & set(ids(peer["extraCards"])))
        for kind, value in (("card", 70), ("choice", "in:1"), ("ok", None), ("cancel", None)):
            self.assertFalse(self.game.act(s["me"], req["id"], kind, value))
        self.assertEqual(self.current()["request"], req)
        after = self.click("target", 1)
        self.assertEqual(order(after), {1: 1})
        self.assertTrue(all(c["directSend"] and c["enabled"] for c in after["request"]["inline"]))
        self.assertFalse(self.game.act(s["me"], req["id"], "choice", "in:1"))
        deselected = self.click("target", 1)
        self.assertTrue(all(not c["enabled"] for c in deselected["request"]["inline"]))
        self.click("target", 1)
        given = self.click("choice", "in:1")
        self.assertEqual(given["request"]["command"], "PlayCard")
        self.assertNotIn("preview", given["request"])
        self.assertEqual(ids(self.game.snapshot(1)["hand"]), ids(peer["hand"]) + [70, 32, 30, 29])

    def test_zhouxi_preview_is_private_and_matches_actual_cost(self):
        self.start("tymou__dengai", "liubei", pack="tenyear")
        previous = self.current()
        s = self.click("skill", "ty__zhouxi")
        reveal = s["request"]["preview"]
        self.assertEqual(reveal["kind"], "discard")
        affected = [c["id"] for c in s["hand"] if c.get("willDiscard")]
        self.assertEqual(affected, [97, 105, 150, 146])
        self.assertEqual(ids(reveal["cards"]), affected)
        self.assertFalse(any(c["enabled"] or c["selected"] for c in reveal["cards"]))
        peer = self.game.snapshot(2)
        self.assertNotIn("preview", peer.get("request") or {})
        self.assertFalse(any(c.get("willDiscard") for c in peer["hand"]))
        self.assertEqual(self.current()["request"], s["request"])
        self.assertEqual(s["request"]["cancelLabel"], "退出技能")
        reset = self.click("cancel")
        self.assertEqual(reset["hand"], previous["hand"])
        self.assertNotIn("preview", reset["request"])
        self.click("skill", "ty__zhouxi")
        spent = self.click("ok")
        self.assertEqual(ids(spent["hand"]), [2, 17])
        self.assertEqual(spent["request"]["command"], "AskForChoices")
        self.assertNotIn("preview", spent["request"])

    def test_lijian_target_order_tracks_native_reselection_and_duel(self):
        self.start("diaochan", "liubei", "zhangfei")
        self.click("skill", "lijian")
        self.click("card", 125)
        self.click("target", 2)
        s = self.click("target", 1)
        self.assertEqual(order(s), {2: 1, 1: 2})
        self.assertEqual(order(self.game.snapshot(3)), {2: 1, 1: 2})
        self.assertEqual(order(self.game.snapshot(1)), {})
        self.assertEqual(order(self.click("target", 2)), {1: 1})
        self.assertEqual(order(self.click("target", 2)), {1: 1, 2: 2})
        duel = self.click("ok")
        self.assertEqual(duel["me"], 1)
        self.assertEqual(order(duel), {})
        self.assertEqual(duel["request"]["command"], "AskForResponseCard")
        self.assertEqual(duel["request"]["cancelLabel"], "放弃响应")

    def test_cancel_conversion_then_decline_jink(self):
        self.start("liubei", "zhaoyun", seed=2)
        base = self.current()
        self.assertEqual(self.click("card", 17)["request"]["cancelLabel"], "撤销选择")
        self.click("target", 2)
        reset = self.click("cancel")
        self.assertEqual(reset["hand"], base["hand"])
        self.assertEqual(order(reset), {})
        self.click("card", 17)
        self.click("target", 2)
        response = self.click("ok")
        self.assertEqual(response["request"]["cancelLabel"], "放弃响应")
        self.click("skill", "longdan")
        self.assertEqual(self.click("card", 9)["request"]["cancelLabel"], "退出技能")
        again = self.click("cancel")
        self.assertEqual(again["me"], 2)
        self.assertEqual(again["request"]["command"], "AskForUseCard")
        self.assertEqual(again["hand"], response["hand"])
        self.assertEqual(self.click("card", 148)["request"]["cancelLabel"], "放弃响应")
        result = self.click("cancel")
        target = next(p for p in result["players"] if p["id"] == 2)
        self.assertEqual(target["hp"], 3)
        self.assertEqual(target["handCount"], 4)

    def test_yiji_cancel_distribution_keeps_cards(self):
        self.start("liubei", "guojia", seed=2)
        self.click("card", 17)
        self.click("target", 2)
        self.click("ok")
        invoke = self.click("cancel")["request"]
        self.assertEqual(invoke["command"], "AskForSkillInvoke")
        self.assertEqual(invoke["cancelLabel"], "放弃发动")
        split = self.click("ok")["request"]
        self.assertEqual(split["command"], "AskForUseActiveSkill")
        self.assertEqual(split["cancelLabel"], "取消")
        self.assertNotIn("preview", split)
        self.click("cancel")
        self.assertEqual(ids(self.game.snapshot(2)["hand"])[-2:], [81, 36])


if __name__ == "__main__":
    unittest.main()
