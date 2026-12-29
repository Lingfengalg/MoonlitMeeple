# SPDX-License-Identifier: GPL-3.0-or-later
"""Offline replay, accounting, privacy and failure boundaries for 鹭洲."""
from copy import deepcopy
import json
from pathlib import Path
from random import Random
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server.wetland import (
    AXES, INDEX, NEIGHBORS, REFUGES, RINGS, ROUNDS,
    Wetland, _largest, _visits,
)


def game(n=2, seed=1234, host=1):
    players = [dict(id=i, name=f"玩家 {i}", bot=i != 1) for i in range(1, n+1)]
    return Wetland(players, host, {}, seed)


def first(g, lock=False):
    p = g.view(g.turn)
    return dict(op="plant", tile=p["market"][0]["id"], cell=p["legal"][0], lock=lock)


class Board(unittest.TestCase):
    def test_layout(self):
        self.assertEqual(len(AXES), 37)
        self.assertEqual([RINGS.count(i) for i in range(4)], [1, 6, 12, 18])
        for cell, edges in enumerate(NEIGHBORS):
            self.assertNotIn(cell, edges)
            for j in edges:
                self.assertIn(cell, NEIGHBORS[j])
        self.assertEqual(len(REFUGES), 3)
        g = game()
        self.assertEqual({RINGS[i] for i in g._available()}, {1, 2, 3})
        self.assertNotIn(INDEX[0, 0], g._available())
        self.assertTrue(all(g.board[i][0] == 0 for i in REFUGES))

    def test_each_packet_and_calendar(self):
        for seed in range(8):
            g = game(2, seed)
            bag = g.market + g.reserve
            self.assertEqual([t["id"] for t in bag], list(range(1, 37)))
            for i in range(0, 36, 9):
                self.assertEqual(len({(c["kind"], c["shift"]) for c in bag[i:i+9]}), 9)
            for key in ("bird", "tide"):
                seq = [r[key] for r in g.calendar]
                self.assertTrue(all(a != b for a, b in zip(seq, seq[1:])))
                for i in (0, 3):
                    self.assertEqual(len(set(seq[i:i+3])), 3)

    def test_habitat_and_food_count_once(self):
        g = game()
        g.board = [None]*37
        i = INDEX[1, 0]
        g.board[INDEX[0, 0]] = (2, 1)
        g.board[INDEX[1, -1]] = (0, 1)
        self.assertEqual(g._restoration(i, 0), 2)
        g.board[INDEX[2, 0]] = (2, 2)
        self.assertEqual(g._restoration(i, 0), 3)
        self.assertEqual(g._restoration(i, 1), 2)
        g.board[i] = (1, 0)
        self.assertEqual(_visits(g.board, 1, 1, 0), (1, [i], 1))
        self.assertEqual(_visits(g.board, 1, 2, 0), (0, [i], 0))
        self.assertEqual(_visits(g.board, 1, 1, 1), (1, [], 0))
        g.board[INDEX[0, 0]] = g.board[INDEX[1, -1]] = None
        self.assertEqual(_visits(g.board, 1, 1, 0), (1, [], 0))

    def test_tide_stops_at_limits(self):
        g = game()
        for tide, shift, result in [(1,-1,1),(3,1,3),(2,1,3),(2,-1,1),(3,0,3)]:
            g.tide = tide
            self.assertEqual(g._tide_for({"shift": shift}), result)

    def test_domain_maximizes_total_not_area(self):
        b = [None]*37
        for p in [(-3, 0), (-3, 1), (-3, 2), (-3, 3)]:
            b[INDEX[p]] = (1, 0)
        for k, p in enumerate([(2, 0), (2, 1), (3, 0)]):
            b[INDEX[p]] = (1, k)
        b[INDEX[1, 0]] = (0, 1)
        points, cells = _largest(b, 1)
        self.assertEqual(points, 7)
        self.assertEqual(len(cells), 3)
        self.assertEqual(_largest(b, 2), (0, []))


class Boundaries(unittest.TestCase):
    def blocked(self, g, pid, action):
        before = deepcopy(g.__dict__)
        with self.assertRaises(ValueError):
            g.act(pid, action)
        self.assertEqual(before, g.__dict__, "invalid request mutated the match")

    def test_bad_room(self):
        for n in (0, 1, 5):
            with self.assertRaises(ValueError):
                game(n)
        for ids in ([1,1],[1,3],[True,2]):
            with self.assertRaises(ValueError):
                Wetland([dict(id=i) for i in ids], 1, {})
        with self.assertRaises(ValueError):
            game(host=3)

    def test_bad_actions_and_replay(self):
        g = game()
        move = first(g)
        for pid in (2, 3, None, "1", True, 1.0):
            self.blocked(g, pid, move)
        for a in [None, [], False, {}, {"op":[]}, {"op":"win"}, {"op":"plant"},
                  {"op":"resign", "pid":2}, move|{"score":99},
                  move|{"tile":True},move|{"tile":1.0},move|{"tile":999},move|{"tile":[]},
                  move|{"cell":True},move|{"cell":-1},move|{"cell":INDEX[0,0]},
                  move|{"cell":REFUGES[0]},move|{"cell":None},move|{"cell":37},
                  move|{"lock":1},move|{"lock":"true"}]:
            self.blocked(g, 1, a)
        g.act(1, move)
        self.blocked(g, 2, move)
        self.blocked(g, 2, move|{"cell":g._available()[0]})
        self.blocked(g, 2, first(g)|{"cell":move["cell"]})

    def test_view_is_detached_and_reserve_stays_hidden(self):
        g = game()
        p = g.view(1)
        self.assertNotIn("reserve", p)
        self.assertNotIn("seed", p)
        p["board"][0]["owner"] = 1
        p["market"][0].clear()
        p["calendar"][0].clear()
        self.assertNotEqual(p, g.view(1))
        self.assertEqual(g.view(2)["legal"], [])
        self.assertFalse(g.view(2)["canLock"])
        self.assertTrue(all(not t["preview"] for t in g.view(2)["market"]))
        with self.assertRaises(ValueError):
            g.view(0)
        self.assertTrue(json.dumps(g.view(1), allow_nan=False))

    def test_lock_applies_after_shift_and_resets(self):
        g = game(3)
        g.tide = 2
        m = first(g, True)
        g.market[0]["shift"] = 1
        g.act(g.turn, m)
        self.assertEqual(g.locks, [1, 2, 2])
        self.assertEqual((g.tide,g.locked), (3,1))
        g.market[0]["shift"] = -1
        self.blocked(g, g.turn, first(g, True))
        g.act(g.turn, first(g))
        self.assertEqual(g.tide, 3)
        g.act(g.turn, first(g))
        self.assertEqual(g.ledger[0]["tide"], 3)
        self.assertEqual(g.locked, 0)
        self.assertEqual(g.tide, g.calendar[1]["tide"])
        g.locks[g.turn-1] = 0
        self.blocked(g, g.turn, first(g, True))
        g.act(g.turn, first(g))
        g.act(g.turn, first(g))
        self.blocked(g, g.turn, first(g, True))

    def test_out_of_turn_departure(self):
        g = game(4)
        g.act(1, first(g, True))
        g.act(1, {"op":"resign"})
        self.assertEqual(g.locked, 1)  # the gate was already closed
        self.assertEqual(g.board[g.last["cell"]][0], 0)
        self.assertEqual(g.turn, 2)
        g.act(3, {"op":"resign"})
        self.assertEqual(g.order, [2,4])
        self.blocked(g, 3, {"op":"resign"})
        g.act(2, first(g))
        g.act(4, first(g))
        self.assertEqual(g.order, [2,4])
        g.act(2, {"op":"resign"})
        self.assertEqual((g.over, g.winner, g.turn), (True, 4, 0))
        self.blocked(g, 4, {"op":"resign"})

    def test_departure_as_last_player_in_round(self):
        g = game(3)
        for _ in range(2):
            g.act(g.turn, first(g))
        g.act(3, {"op":"resign"})
        self.assertEqual(g.round, 2)
        self.assertEqual(g.order, [2,1])
        while not g.over:
            g.act(g.turn, first(g))
        self.assertNotIn(3, g.winners)
        self.assertEqual(len(g.domains), 2)

    def test_tie(self):
        g = game(3)
        g.scores = [7, 7, 1]
        g._end("验算")
        self.assertEqual(g.winners, [1,2])
        self.assertEqual(g.winner, 0)


class Replays(unittest.TestCase):
    def test_whole_games_and_accounting(self):
        for n in (2, 3, 4):
            for seed in (0, 7, 1234):
                g = game(n, seed, n)
                random = Random(seed)
                played = set()
                while not g.over:
                    self.assertLess(g.ply, n*ROUNDS)
                    self.assertEqual(g.first, (n+g.round-2)%n+1)
                    p = g.view(g.turn)
                    self.assertEqual(p["turn"], p["order"][0])
                    if seed==1234:
                        before = deepcopy(g.__dict__)
                        m = g.bot_action()
                        self.assertEqual(g.__dict__, before)
                        self.assertEqual(g.bot_action(), m)
                    elif seed == 0:
                        m = first(g)
                    else:
                        m = dict(op="plant", tile=random.choice(p["market"])["id"],
                                 cell=random.choice(p["legal"]), lock=p["canLock"] and random.choice([True,False]))
                    self.assertNotIn(m["tile"], played)
                    played.add(m["tile"])
                    tile = next(t for t in p["market"] if t["id"] == m["tile"])
                    predicted = next(row for row in tile["preview"] if row["cell"] == m["cell"])
                    pid = g.turn
                    g.act(pid, m)
                    self.assertEqual(predicted["build"], g.last["points"])
                    self.assertEqual(tile["tide"], g.last["tide"])
                    if len(p["order"]) == 1:
                        row = next(r for r in g.ledger[-1]["rows"] if r["pid"] == pid)
                        self.assertEqual(predicted["total"], row["total"])
                        self.assertEqual(predicted["sites"], row["sites"])
                self.assertEqual(g.ply, n*8)
                self.assertEqual(len(g.ledger), ROUNDS)
                self.assertEqual(len(g.domains), n)
                self.assertEqual(sum(c is not None for c in g.board), n*8+3)
                scores = [0]*n
                for item in g.ledger:
                    for row in item["rows"]:
                        subtotal = row["build"]+row["ring"]+2*len(row["sites"])+row["bonus"]
                        self.assertEqual(subtotal, row["total"])
                        scores[row["pid"]-1] += subtotal
                for entry in g.domains:
                    scores[entry["pid"]-1] += entry["points"]
                self.assertEqual(scores, g.scores)
                self.assertEqual(g.winners, [i+1 for i, v in enumerate(scores) if v==max(scores)])
                self.assertEqual(g.turn, 0)
                with self.assertRaises(ValueError):
                    g.bot_action()


if __name__ == "__main__":
    unittest.main()
