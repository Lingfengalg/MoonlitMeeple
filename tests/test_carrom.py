# SPDX-License-Identifier: GPL-3.0-or-later
"""Carrom regression suite. No network, files written or external libraries."""
import json
import math
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server.carrom import BASE, CORNER, HALF, HOLE, QUEEN, R, S, Carrom, simulate

SEATS = [{"id": 1}, {"id": 2}]
SHOT = dict(op="shoot", base=0, angle=0, power=50)


def game(seed=1234):
    return Carrom(SEATS, 1, {}, seed)


def fixture(white=0, black=0, queen=0):
    """Adjudication fixture, with specified pieces already pocketed."""
    g = game()
    g.opening = False
    for i in (*range(1, white + 1), *range(10, 10 + black)):
        del g.board[i]
    if queen:
        g.queen = queen
        del g.board[QUEEN]
    return g


def pocket(g, *ids):
    """Isolate the settlement rules from numerical contact calculations."""
    board = dict(g.board)
    for i in ids:
        if i:
            del board[i]
    with patch("server.carrom.simulate", return_value=(board, list(ids), True, [])):
        g.act(g.turn, SHOT)


class Physics(unittest.TestCase):
    def test_opening_and_seats(self):
        for players, host, options in ((SEATS[:1], 1, {}), (SEATS * 2, 1, {}), (SEATS, 0, {}),
                                       (SEATS, 1, {"angle": 1}), ([{"id": True}, {"id": 2}], 1, {})):
            with self.assertRaises(ValueError):
                Carrom(players, host, options)
        g = game()
        self.assertEqual(g.view(1), game().view(1))
        self.assertNotEqual(g.board, game(4321).board)
        self.assertEqual(g.board[QUEEN], (0, 0))
        self.assertEqual(g.view(1)["ranges"], [[-100, 100]])
        self.assertEqual(g.view(1)["potted"], [0, 0])
        self.assertAlmostEqual(min(math.dist(x, y) for i, x in g.board.items()
                                   for j, y in g.board.items() if i != j), 2 * R)
        self.assertEqual(g.turn, 1)

    def test_direct_pot_and_mirrored_motion(self):
        for sign in (1, -1):
            start = {1: (15 * sign, -15 * sign)}
            angle = math.pi / 4 + (math.pi if sign == -1 else 0)
            final, sunk, hit, trace = simulate(start, (0, 0), angle, 34)
            self.assertTrue(hit)
            self.assertEqual(sunk, [1])
            self.assertEqual(final, {})
            self.assertLessEqual(len(trace), 21)
            self.assertTrue(any(999 in row for row in trace))
            self.assertIn(1, start)
            self.assertEqual(simulate(start, (0, 0), angle, 34, record=False), (final, sunk, hit, []))

    def test_cushion_and_friction(self):
        _, sunk, hit, trace = simulate({}, (0, 0), math.pi / 2, 33)
        self.assertFalse(hit or sunk)
        xs = [row[1] / 10 for row in trace if row]
        self.assertGreater(max(xs), xs[-1])
        self.assertLessEqual(max(xs), HALF - S + .05)
        self.assertGreater(xs[-1], 0)

    def test_opening_retries_and_first_pocket(self):
        g = game()
        for tries in (1, 2, 0):
            g.act(1, dict(SHOT, power=1))
            self.assertEqual(g.tries, tries)
        self.assertEqual(g.turn, 2)
        self.assertTrue(g.opening)
        self.assertEqual(g.board, game().board)
        g.act(2, g.bot_action())
        self.assertFalse(g.opening)
        g = game()
        g.act(1, dict(SHOT, angle=math.degrees(math.atan2(CORNER, BASE - CORNER)), power=35))
        self.assertEqual(g.last["sunk"], [0])
        self.assertTrue(g.opening)
        self.assertEqual((g.turn, g.due), (2, [0, 0]))

    def test_blocked_dispatch_and_fallback_line(self):
        g = fixture()
        g.board[1] = (0, BASE)
        g._bases()
        before = g.view(1)
        with self.assertRaises(ValueError):
            g.act(1, SHOT)
        self.assertEqual(g.view(1), before)
        g.board = {i: ((i - 5) * 5.8, BASE) for i in range(1, 10)}
        g._bases()
        self.assertLess(g.row, BASE)
        self.assertTrue(g.ranges)

    def test_bad_requests_leave_position_intact(self):
        g = game()
        before = g.view(1)
        invalid = [None, [], {}, dict(SHOT, op="resolve"), dict(SHOT, winner=1), dict(SHOT, base=False)]
        for key, bad in (("base", [-101, 101, 1.5, "3"]), ("angle", [181, -181, True, math.nan, math.inf]),
                         ("power", [0, 101, False, None, math.nan, 10 ** 1000])):
            invalid.extend(dict(SHOT, **{key: n}) for n in bad)
        for action in invalid:
            with self.assertRaises(ValueError):
                g.act(1, action)
        for seat in (0, True, 2, "1", None):
            with self.assertRaises(ValueError):
                g.act(seat, SHOT)
        self.assertEqual(g.view(1), before)

    def test_independent_public_views(self):
        g = game()
        self.assertIsNone(g.view(2)["hint"])
        first = g.view(1)
        first["hint"].clear()
        first["ranges"].clear()
        first["discs"].clear()
        self.assertEqual(g.view(1), game().view(1))
        g.act(1, g.bot_action())
        view = g.view(2)
        view["last"]["frames"].clear()
        view["history"][0]["events"].clear()
        self.assertTrue(g.view(2)["last"]["frames"])
        self.assertTrue(g.view(2)["history"][0]["events"])
        self.assertNotIn("seed", view)


class Rules(unittest.TestCase):
    def test_unqualified_queen_and_debt(self):
        for due in (0, 1):
            g = fixture()
            g.due[0] = due
            pocket(g, QUEEN)
            self.assertIn(QUEEN, g.board)
            self.assertEqual((g.turn, g.queen, g.cover), (2, 0, 0))

    def test_first_coin_exception_and_multiple_pots(self):
        for count in (1, 2):
            g = game()
            pocket(g, QUEEN, *range(1, count + 1))
            self.assertEqual((g.queen, g.cover), (0, 1) if count == 1 else (1, 0))
            self.assertEqual(g.turn, 1)
        g = fixture(white=1)
        pocket(g, QUEEN, 3)
        self.assertEqual(g.queen, 1)

    def test_cover_success_or_failure(self):
        for success in (True, False):
            g = fixture(white=1)
            pocket(g, QUEEN)
            self.assertEqual((g.cover, g.turn), (1, 1))
            pocket(g, 2 if success else 10)
            self.assertEqual(g.cover, 0)
            self.assertEqual(g.queen, int(success))
            self.assertEqual(g.turn, 1 if success else 2)
            self.assertEqual(QUEEN in g.board, not success)

    def test_striker_due_and_recovery(self):
        g = fixture()
        pocket(g, 0)
        self.assertEqual((g.turn, g.due), (2, [1, 0]))
        pocket(g, 2)
        self.assertEqual(g.view(1)["potted"], [0, 0])
        self.assertEqual(g.due, [0, 0])
        self.assertIn(2, g.last["returned"])
        pocket(g, QUEEN)
        self.assertEqual(g.cover, 1)

    def test_striker_with_own_and_opponent(self):
        g = fixture(white=2)
        pocket(g, 0, 3, 4, 11)
        self.assertEqual((g.turn, g.due), (1, [0, 0]))
        self.assertEqual(g.view(1)["potted"], [1, 1])
        self.assertEqual(len(g.last["returned"]), 3)
        pocket(g, 0, 12)
        self.assertEqual((g.turn, g.view(1)["potted"]), (2, [0, 2]))
        for i, x in g.board.items():
            for j, y in g.board.items():
                if i != j:
                    self.assertGreaterEqual(math.dist(x, y), 2 * R - 1e-8)

    def test_striker_and_queen(self):
        for previously in (0, 2):
            g = fixture(white=previously)
            pocket(g, 0, QUEEN)
            self.assertIn(QUEEN, g.board)
            self.assertEqual(g.turn, 1 if previously else 2)
            self.assertEqual(g.due[0], 0 if previously else 1)
        g = fixture(white=2)
        pocket(g, QUEEN, 0, 3)
        self.assertEqual((g.turn, g.cover, g.view(1)["potted"]), (1, 0, [1, 0]))

    def test_striker_during_cover(self):
        g = fixture(white=2)
        pocket(g, QUEEN)
        pocket(g, 3, 0)
        self.assertEqual((g.turn, g.cover, g.view(1)["potted"]), (1, 1, [1, 0]))
        pocket(g, 0)
        self.assertEqual((g.turn, g.cover), (2, 0))
        self.assertIn(QUEEN, g.board)

    def test_queen_points_only_to_winner(self):
        for owner in (1, 2):
            g = fixture(white=8, queen=owner)
            pocket(g, 9)
            self.assertTrue(g.over)
            self.assertEqual((g.winner, g.winners), (1, [1]))
            self.assertEqual(g.result["points"], 12 if owner == 1 else 9)
            with self.assertRaises(ValueError):
                g.act(1, SHOT)
            with self.assertRaises(ValueError):
                g.bot_action()

    def test_last_piece_and_unclaimed_queen(self):
        for ids, winner, value in [([9], 2, 3), ([0, 9], 2, 3), ([9, 18], 2, 3),
                                   ([18], 2, 4), ([18, 0], 2, 4), ([9, 18, QUEEN], 1, 3),
                                   ([9, 18, QUEEN, 0], 2, 3), ([9, QUEEN], 1, 4)]:
            g = fixture(white=8, black=8)
            pocket(g, *ids)
            self.assertEqual((g.winner, g.result["points"]), (winner, value), ids)
            self.assertEqual((g.turn, g.cover, g.due), (0, 0, [0, 0]))

    def test_last_piece_while_covering(self):
        for ids, winner, value in [([9, 18], 1, 3), ([18], 2, 4), ([9], 1, 4)]:
            g = fixture(white=8, black=8)
            pocket(g, QUEEN)
            pocket(g, *ids)
            self.assertEqual((g.winner, g.result["points"]), (winner, value))

    def test_both_last_pieces_with_striker(self):
        for queen, points in [(1, 1), (2, 3)]:
            g = fixture(white=8, black=8, queen=queen)
            pocket(g, 9, 18, 0)
            self.assertEqual((g.winner, g.result["points"]), (2, points))


class Matches(unittest.TestCase):
    def test_seeded_games_complete_by_legal_actions(self):
        for seed in (1234, *range(12)):
            g = game(seed)
            while not g.over and g.shot < 80:
                actor = g.turn
                action = g.bot_action()
                self.assertEqual(action, g.view(actor)["hint"])
                g.act(actor, action)
                view = g.view(actor)
                self.assertLess(len(json.dumps(view, ensure_ascii=False, separators=(",", ":")).encode()), 16384)
                self.assertLessEqual(len(view["last"]["frames"]), 21)
                self.assertEqual(int(g.queen != 0) + int(g.cover != 0) + int(QUEEN in g.board), 1)
                for i, (x, y) in g.board.items():
                    self.assertLessEqual(max(abs(x), abs(y)), HALF - R + 1e-5)
                    self.assertGreater(math.hypot(abs(x) - CORNER, abs(y) - CORNER), HOLE)
                    for j, coord in g.board.items():
                        if i < j:
                            self.assertGreaterEqual(math.dist((x, y), coord), 2 * R - 1e-5)
                if seed == 1234 and g.shot == 18:
                    self.assertEqual(g.cover, 2)
                if seed == 1234 and g.shot == 19:
                    self.assertEqual(g.queen, 2)
            self.assertTrue(g.over, seed)
            self.assertIn(g.result["points"], range(1, 13))
            if seed == 1234:
                self.assertEqual((g.shot, g.winner, g.result["points"]), (21, 2, 4))
                self.assertEqual(g.view(1)["potted"], [8, 9])


if __name__ == "__main__":
    unittest.main()
