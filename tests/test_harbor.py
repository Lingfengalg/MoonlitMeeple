# SPDX-License-Identifier: GPL-3.0-or-later
"""Executable economic examples, hostile input checks and complete-table replays."""
from collections import Counter
from copy import deepcopy
import json
from pathlib import Path
from random import Random
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server.harbor import Harbor, CAPACITY, HUB, ROUNDS, network


def game(n=2, seed=1234):
    players = [dict(id=i, name=f"玩家{i}", bot=i>2) for i in range(1, n+1)]
    return Harbor(players, host=1, options={}, seed=seed)


def order(g, op, ship=0, to=HUB, **kwargs):
    g.act(g.turn, dict(op=op, ship=ship, to=to, **kwargs))


def compare(g):
    return (deepcopy({k:v for k, v in g.__dict__.items() if k != "rng"}), g.rng.getstate())


class HarborTests(unittest.TestCase):
    def rejects(self, g, pid, action):
        before = compare(g)
        with self.assertRaises(ValueError):
            g.act(pid, action)
        self.assertEqual(compare(g), before)

    def test_setup(self):
        for ids in ((1,), (1, 1), (1, 3), (1, True), range(1, 6)):
            with self.assertRaises(ValueError):
                Harbor([dict(id=i) for i in ids], 1, {})
        for host, opts in ((True, {}), (3, {}), (1, {"round": 0}), (1, [])):
            with self.assertRaises(ValueError):
                Harbor([dict(id=i) for i in (1, 2)], host, opts)
        g = game()
        self.assertEqual((g.turn, g.tide, g.round), (1, 1, 1))
        self.assertTrue(g.view(1)["choices"])
        self.assertFalse(g.view(2)["choices"])
        self.assertIsNone(g.view(2)["suggest"])
        with self.assertRaises(ValueError):
            g.view(0)
        v = g.view(1)
        v["orders"][0]["need"].clear()
        v["ports"][0]["stock"] = -1
        v["traders"][0]["boats"][0]["cargo"].clear()
        v["queue"].clear()
        actual = g.view(1)
        self.assertEqual([0], actual["orders"][0]["need"])
        self.assertEqual([0], actual["traders"][0]["boats"][0]["cargo"])
        self.assertEqual(actual["queue"], [1, 2])
        self.assertEqual(actual["ports"][0]["stock"], 3)

    def test_rejects_invalid_payloads_without_effect(self):
        g = game()
        valid = dict(op="buy", ship=0, to=0, qty=1)
        for a in (None, 0, [], {"op":[]}, {"op":"hack"}, {"op":"resign","pid":1},
                  valid | {"ship": True}, valid | {"to": 0.0}, valid | {"to": []},
                  valid | {"qty": True}, valid | {"qty": 0}, valid | {"qty": 3},
                  valid | {"to": 99}, valid | {"qty": -1}, valid | {"fame": 99},
                  valid | {"cash": 100}, valid | {"ship": 2}, valid | {"to": HUB},
                  dict(op="sell", to=0, ship=0, good=0),
                  dict(op="deliver", to=0, ship=0, order=999)):
            self.rejects(g, 1, a)
        for pid in (0, [], None, True, 2, 3):
            self.rejects(g, pid, valid)
        g.act(1, valid)
        self.rejects(g, 1, valid)

    def test_delivery_and_stale_contract(self):
        g = game()
        o = g.orders[0].copy()
        order(g, "deliver", to=o["port"], order=o["id"])
        self.assertEqual(g.traders[1]["cash"], 17)
        self.assertEqual(g.traders[1]["fame"], 3)
        self.assertEqual(g.traders[1]["fulfilled"], 1)
        self.assertEqual(g.traders[1]["sales"], [o["port"]])
        self.assertEqual(g.traders[1]["boats"][0]["cargo"], [])
        self.assertNotEqual(g.orders[0]["id"], o["id"])
        self.assertEqual(len({item["port"] for item in g.orders}), 3)
        self.rejects(g, 2, dict(op="deliver", to=o["port"], ship=0, order=o["id"]))

    def test_supply_scarcity_hold_and_gate(self):
        g = game()
        order(g, "buy", to=1, qty=2)
        self.assertEqual(g.stock[1], 1)
        self.assertEqual(g.traders[1]["cash"], 5)
        self.assertEqual(g.traders[1]["boats"][0]["cargo"], [0,1,1])
        self.rejects(g, 2, dict(op="buy", ship=1, to=1, qty=2))
        order(g, "buy", to=1, qty=1)
        self.assertEqual(g.traders[2]["cash"], 6)
        self.assertEqual(g.stock[1], 1)  # replenished once before round 2
        self.assertEqual((g.round, g.turn), (2, 2))
        order(g, "rest", to=1)
        self.rejects(g, 1, dict(op="buy", ship=0, to=1, qty=1))
        self.rejects(g, 1, dict(op="rest", ship=0, to=4))
        # One port upstream consumes the passenger fare.
        order(g, "rest", to=0)
        self.assertEqual(g.traders[1]["cash"], 5)

    def test_workshop_owner_tolls_and_income(self):
        g = game()
        order(g, "build", to=2)
        self.assertEqual(g.traders[1]["cash"], 3)
        self.assertEqual(g._score(1)["shops"], 3)
        self.rejects(g, 2, dict(op="build", ship=0, to=2))
        order(g, "buy", to=2, qty=2)
        self.assertEqual(g.traders[1]["cash"], 4)
        self.assertEqual(g.traders[2]["cash"], 4)
        self.assertEqual(g.stock[2], 3)
        order(g, "rest", to=2)
        self.assertEqual(g.traders[1]["cash"], 4)
        order(g, "craft", to=2, good=0)
        self.assertEqual(g.traders[1]["boats"][0]["cargo"], [3])
        self.assertEqual(g.traders[1]["fame"], 1)
        self.assertEqual(g.traders[1]["cash"], 4)
        order(g, "rest", to=2)
        order(g, "craft", to=2, good=2)
        self.assertEqual(g.traders[1]["cash"], 8)  # rest +2, visiting customer +1, rent +1
        self.assertEqual(g.round, 4)
        self.assertEqual(g.tide, -1)
        self.assertEqual(g.routes(2), {2:0, 6:0, 1:0, 3:1, 0:1})

    def test_bankruptcy_escape_and_capacity(self):
        g = game()
        g.traders[1]["cash"] = 0
        g.traders[1]["boats"][1]["cargo"] = [1,2]
        g.workshops[0] = 2
        self.rejects(g, 1, dict(op="build", ship=0, to=1))
        self.rejects(g, 1, dict(op="buy", ship=1, to=0, qty=1))
        self.rejects(g, 1, dict(op="craft", ship=0, to=0, good=0))
        order(g, "rest")
        self.assertEqual(g.traders[1]["cash"], 2)

    def test_import_saturation_and_refined_goods(self):
        g = game()
        self.assertEqual((g.price(HUB, 0), g.price(HUB, 3)), (9, 12))
        order(g, "sell", good=0)
        self.assertEqual((g.traders[1]["cash"], g.traders[1]["fame"]), (19, 2))
        self.assertEqual(g.price(HUB, 0), 7)
        order(g, "craft", good=0)
        self.assertEqual(g.traders[2]["cash"], 8)
        order(g, "sell", good=3)
        self.assertEqual((g.traders[2]["cash"], g.traders[2]["fame"]), (18, 3))
        self.assertEqual(g.price(HUB, 0), 5)
        for _ in range(3):
            order(g, "rest")
        self.assertEqual(g.sold[HUB], [0,0,0])
        self.assertEqual((g.price(HUB, 0),g.price(HUB, 1)), (6,9))

    def test_contracts_use_refined_first_and_pay_age_bonus(self):
        g = game()
        self.assertEqual(g._load([1, 4, 4], [1,1]), [4,4])
        self.assertIsNone(g._load([1,4], [1,1,1]))
        self.assertIsNone(g._load([1,4], [0]))
        o = g.orders[0]
        g.round = 9
        g.traders[1]["boats"][0]["cargo"] = [0,3]
        order(g, "deliver", to=o["port"], order=o["id"])
        self.assertEqual(g.traders[1]["boats"][0]["cargo"], [0])
        self.assertEqual((g.traders[1]["cash"],g.traders[1]["fame"]), (20,7))

    def test_value_network_and_tie(self):
        self.assertEqual([network(i) for i in range(8)], [0,0,0,2,2,5,5,9])
        g = game()
        for _ in range(24):
            order(g, "rest")
        self.assertTrue(g.over)
        self.assertEqual(g.winner, 0)
        self.assertEqual(g._score(1), dict(wealth=8, shops=0, network=0, fame=0, total=8))
        self.rejects(g, 2, {"op":"resign"})
        with self.assertRaises(ValueError):
            g.bot_action()

    def test_resignation_and_redistributed_turn(self):
        g = game(4)
        order(g, "build", to=0)
        g.act(1, {"op":"resign"})
        self.assertEqual(g.workshops[0], 0)
        self.assertEqual(g.turn, 2)
        self.rejects(g, 1, {"op":"resign"})
        g.act(2, {"op":"resign"})
        self.assertEqual(g.turn, 3)
        g.act(4, {"op":"resign"})
        self.assertTrue(g.over)
        self.assertEqual(g.winner, 3)
        g = game(3)
        g.act(2, {"op":"resign"})
        while not g.over:
            self.assertNotEqual(g.turn,2)
            g.act(g.turn, g.bot_action())
        self.assertNotEqual(g.winner, 2)
        self.assertEqual(g.round, 12)

    def test_full_multi_seat_games(self):
        rng = Random(888)
        counts = Counter()
        for n in (2,3,4):
            for seed in range(8):
                g, twin = game(n, seed), game(n, seed)
                turns = Counter()
                while not g.over:
                    pid = g.turn
                    turns[pid] += 1
                    self.assertLessEqual(turns[pid], ROUNDS)
                    v = json.loads(json.dumps(g.view(pid), allow_nan=False))
                    action = v["choices"][v["suggest"]]["act"]
                    self.assertEqual(g.bot_action(), action)
                    self.assertEqual(twin.bot_action(), action)
                    if seed % 2:
                        action = rng.choice(v["choices"])["act"]
                    counts[action["op"]] += 1
                    for match in [g,twin]:
                        match.act(pid, action)
                    self.assertEqual(len(set(o["port"] for o in g.orders)), 3)
                    self.assertTrue(all(0 <= k <= 3 for k in g.stock))
                    for i, t in g.traders.items():
                        self.assertGreaterEqual(t["cash"], 0)
                        self.assertLessEqual(g.workshops.count(i), 2)
                        for k, b in enumerate(t["boats"]):
                            self.assertLessEqual(len(b["cargo"]), CAPACITY[k])
                            self.assertTrue(all(0 <= good <= 5 for good in b["cargo"]))
                self.assertEqual(turns, {pid:ROUNDS for pid in g.seats})
                self.assertEqual(g.view(1), twin.view(1))
                top = max(g._score(i)["total"] for i in g.seats)
                best = [i for i in g.seats if g._score(i)["total"]==top]
                self.assertEqual(g.winner, best[0] if len(best)==1 else 0)
        self.assertEqual(set(counts), {"build", "buy", "rest", "sell", "deliver", "craft"})


if __name__ == "__main__":
    unittest.main(verbosity=2)
