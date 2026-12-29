# SPDX-License-Identifier: GPL-3.0-or-later
"""Tests for the same server adapter used by Jiangyue rooms."""
import json
from math import hypot
from pathlib import Path
from random import Random
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server.crokinole import Crokinole, Disc, PEG, POSTS, R


def table(seed=6):
    players = [dict(id=i, name=f"玩家{i}", bot=False) for i in (1, 2)]
    return Crokinole(players, 1, {}, seed=seed)


def shoot(power=50, offset=0, x=0, y=0):
    return dict(op="shoot", offset=offset, x=x, y=y, power=power)


def position(*discs):
    g = table()
    g.discs = list(discs)
    g.shot = 4
    g.remaining = [6, 6]
    return g


class CrokinoleTests(unittest.TestCase):
    def rejected(self, g, pid, action):
        before = g.view(1)
        with self.assertRaises(ValueError):
            g.act(pid, action)
        self.assertEqual(before, g.view(1))

    def test_invalid_actions_are_atomic(self):
        g = table()
        for pid in (0, 2, 3, True, 1.0, "1", None):
            self.rejected(g, pid, shoot())
        for action in (None, [], {}, {"op": "win"}, {"op": "shoot"}, shoot(y=12)):
            self.rejected(g, 1, action)
        for field, value in (("offset", -46), ("offset", 45.01), ("power", 101), ("power", 0),
                             ("x", -20.01), ("y", 20.01), ("power", True), ("x", float("nan")),
                             ("offset", float("inf")), ("x", 10**500), ("y", []), ("x", "1")):
            self.rejected(g, 1, shoot() | {field: value})
        g.act(1, shoot() | {"points": [8, 0], "winner": 1, "discs": []})
        self.assertEqual(g.points, [0, 0])
        self.assertFalse(g.over)
        self.rejected(g, 1, shoot())

    def test_seats_and_resignation(self):
        with self.assertRaises(ValueError):
            Crokinole([{"id": 1}], 1, {})
        g = table()
        self.rejected(g, 3, {"op": "resign"})
        g.act(2, {"op": "resign"})
        self.assertTrue(g.over)
        self.assertEqual(g.winner, 1)
        self.rejected(g, 1, shoot())
        self.rejected(g, 1, {"op": "resign"})
        with self.assertRaises(ValueError):
            g.bot_action()

    def test_opening_centre_and_private_copy_of_trace(self):
        g = table()
        g.act(1, shoot())
        state = g.view(2)
        self.assertTrue(state["last"]["valid"])
        self.assertEqual(state["score"], [20, 0])
        self.assertEqual(state["holes"], [1, 0])
        self.assertEqual(state["remaining"], [7, 8])
        self.assertEqual(state["discs"], [])
        frames = state["last"]["frames"]
        self.assertGreater(len(frames), 8)
        self.assertEqual(frames[0], [[1, 1, 0., 12.]])
        self.assertEqual(frames[-1], [])
        frames[0].clear()
        state["holes"][0] = 50
        self.assertEqual(g.view(1)["last"]["frames"][0], [[1, 1, 0., 12.]])
        self.assertEqual(g.holes, [1, 0])
        g.act(2, shoot(power=46))
        self.assertEqual(g.last["frames"][0], [[2, 2, 0., -12.]])
        self.assertEqual(g.scores(), [20, 15])

    def test_lines_score_low_and_opening_contact_is_enough(self):
        for r, expected in ((4-R-.001, 15), (4-R, 10), (8-R, 5), (12-R, 0)):
            self.assertEqual(Disc(1, 1, r, 0).value(), expected)
        g = table()
        g.act(1, shoot(42))
        self.assertTrue(g.last["valid"])
        self.assertEqual(g.scores(), [10, 0])
        self.assertLessEqual(g.discs[0].y-R, 4)

    def test_no_hiding_removes_only_touched_discs(self):
        g = position(Disc(1, 1, 0, 8), Disc(2, 1, 0, 3))
        g.act(1, shoot(28))
        self.assertFalse(g.last["valid"])
        self.assertEqual([d.id for d in g.discs], [2])
        self.assertEqual(g.remaining, [5, 6])
        self.assertEqual(g.turn, 2)

    def test_missing_enemy_voids_an_apparent_twenty(self):
        g = position(Disc(1, 2, 6, 0))
        g.act(1, shoot())
        self.assertFalse(g.last["valid"])
        self.assertEqual(g.holes, [0, 0])
        self.assertEqual(g.scores(), [0, 10])

    def test_indirect_contact_and_credit_for_opponents_hole(self):
        g = position(Disc(1, 1, 0, 8), Disc(2, 2, 0, 4.9))
        g.act(1, shoot())
        self.assertTrue(g.last["valid"])
        self.assertEqual(g.holes, [0, 1])
        self.assertEqual([d.id for d in g.discs], [1, 5])
        self.assertEqual(g.scores(), [15, 20])

    def test_high_speed_crossing_and_knockout(self):
        g = position(Disc(1, 2, 0, 5))
        g.act(1, shoot(80))
        self.assertTrue(g.last["valid"])
        self.assertEqual(g.holes, [0, 0])
        self.assertEqual([d.id for d in g.discs], [5])

    def test_peg_blocks_radial_approach(self):
        g = table()
        g.act(1, shoot(offset=22.5))
        self.assertFalse(g.last["valid"])
        frames = g.last["frames"]
        radii = [hypot(f[0][2], f[0][3]) for f in frames if f]
        self.assertGreaterEqual(min(radii), 4+R+PEG-.001)
        self.assertGreater(radii[-1], min(radii)+1)

    def test_occupied_launch_and_extreme_offsets(self):
        g = position(Disc(1, 2, 0, 11.3))
        self.rejected(g, 1, shoot())
        g.act(1, shoot(offset=-45))
        self.assertEqual(g.turn, 2)
        g.act(2, shoot(offset=45))
        self.assertEqual(g.turn, 1)

    def test_full_four_round_draw_and_finished_guard(self):
        g = table()
        for nth in range(4):
            first = 1+nth%2
            for k in range(16):
                expected = first if k%2 == 0 else 3-first
                self.assertEqual(g.turn, expected)
                g.act(expected, shoot())
                self.assertEqual(g.last["roundEnd"], k == 15)
                self.assertEqual(g.last["id"], nth*16+k+1)
            self.assertEqual(g.history[-1], dict(round=nth+1, score=[160, 160], points=[1, 1]))
            if nth < 3:
                self.assertEqual(g.remaining, [8, 8])
                self.assertEqual(g.holes, [0, 0])
        self.assertTrue(g.over)
        self.assertEqual(g.winner, 0)
        self.assertEqual(g.points, [4, 4])
        self.assertEqual(g.remaining, [0, 0])
        self.rejected(g, 1, shoot())

    def test_complete_match_with_forfeited_shots(self):
        g = table()
        for _ in range(64):
            g.act(g.turn, shoot(50 if g.turn == 2 else 1))
        self.assertTrue(g.over)
        self.assertEqual(g.winner, 2)
        self.assertEqual(g.points, [0, 8])
        self.assertEqual([row["score"] for row in g.history], [[0, 160]]*4)

    def test_seeded_bot_replay_and_independent_clients(self):
        first, replay = table(), table()
        for i in range(64):
            pid = first.turn
            action = first.bot_action()
            self.assertEqual(action, first.bot_action())
            self.assertEqual(action, replay.bot_action())
            first.act(pid, action)
            replay.act(pid, action)
            state = first.view(1)
            self.assertEqual(state, first.view(2))
            self.assertEqual(state, replay.view(pid))
            self.assertEqual(state["last"]["id"], i+1)
            self.assertLessEqual(len(state["last"]["frames"]), 72)
            json.dumps(state, allow_nan=False)
            for k, d in enumerate(first.discs):
                self.assertLess(hypot(d.x, d.y), 12-R)
                for b in first.discs[:k]:
                    self.assertGreaterEqual(hypot(d.x-b.x, d.y-b.y), 2*R-1e-4)
                for x, y in POSTS:
                    self.assertGreaterEqual(hypot(d.x-x, d.y-y), R+PEG-1e-4)
        self.assertTrue(first.over)
        self.assertEqual(sum(first.points), 8)
        self.assertEqual(len(first.history), 4)

    def test_multiple_seeds_and_arbitrary_launches(self):
        rng = Random(3322)
        for seed in range(12):
            g = table(seed)
            for _ in range(64):
                pid = g.turn
                if seed < 8:
                    a = g.bot_action()
                else:
                    x, y = rng.uniform(-7, 7), rng.uniform(-7, 7)
                    angle, speed = rng.uniform(-45, 45), rng.uniform(37, 96)
                    a = shoot(speed, angle, x, y)
                try:
                    g.act(pid, a)
                except ValueError as exc:
                    self.assertGreaterEqual(seed, 8)
                    self.assertIn("起点已有", str(exc))
                    g.act(pid, g.bot_action())
                self.assertEqual(len({d.id for d in g.discs}), len(g.discs))
                self.assertTrue(all(d.value() > 0 for d in g.discs))
                for j, d in enumerate(g.discs):
                    self.assertTrue(all(hypot(d.x-x, d.y-y) >= R+PEG-1e-6 for x, y in POSTS))
                    self.assertTrue(all(hypot(d.x-b.x, d.y-b.y) >= 2*R-1e-6 for b in g.discs[:j]))
                for seat in (1, 2):
                    in_play = sum(d.owner == seat for d in g.discs)
                    self.assertLessEqual(g.remaining[seat-1]+g.holes[seat-1]+in_play, 8)
            self.assertTrue(g.over)
            self.assertEqual(sum(g.points), 8)


if __name__ == "__main__":
    unittest.main()
