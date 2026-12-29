# SPDX-License-Identifier: GPL-3.0-or-later
"""离线验收。穷举小规模局面，用独立的递归搜索复核陪练。"""
from functools import lru_cache
from itertools import product
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server.nim import INITIAL, Nim


def game(misere=False):
    return Nim([{"id": 1}, {"id": 2}], 1, {"misere": misere})


def take(g, pile, count):
    g.act(g.turn, {"op": "take", "pile": pile, "count": count})


@lru_cache(None)
def winning(piles, misere):
    """轮到自己时是否能确保获胜。这里不使用裁判的异或算法。"""
    if not any(piles):
        return misere
    for i, n in enumerate(piles):
        for after in range(n):
            child = piles[:i] + (after,) + piles[i + 1:]
            if not winning(child, misere):
                return True
    return False


class NimTests(unittest.TestCase):
    def test_seats_and_rules(self):
        seats = [{"id": 1}, {"id": 2}]
        self.assertFalse(Nim(seats, 1, {}).misere)
        for options in ({"misere": 1}, {"misere": "false"}, {"extra": True}, [], None):
            with self.assertRaises(ValueError):
                Nim(seats, 1, options)
        for ids in ([1], [1, 1], [1, 3], [1, 2, 3], [True, 2]):
            with self.assertRaises(ValueError):
                Nim([{"id": i} for i in ids], 1, {})

    def test_two_full_matches_and_terminal_guard(self):
        for misere in (False, True):
            g = game(misere)
            self.assertEqual(g.piles, [1, 3, 5, 7])
            for i, n in enumerate(INITIAL):
                self.assertEqual(g.turn, i % 2 + 1)
                take(g, i, n)
            self.assertTrue(g.over)
            self.assertEqual(g.turn, 0)
            self.assertEqual(g.moves, 4)
            self.assertEqual(g.winners, [1 if misere else 2])
            self.assertEqual(g.winner, g.winners[0])
            with self.assertRaises(ValueError):
                take(g, 3, 1)
            with self.assertRaises(ValueError):
                g.bot_action()

    def test_invalid_actions_are_atomic(self):
        g = game()
        action = {"op": "take", "pile": 1, "count": 1}
        for pid, request in [(2, action), (True, action), (1, {}), (1, []), (1, None),
                             (1, dict(action, op="pass")), (1, dict(action, player=2))]:
            with self.assertRaises(ValueError):
                g.act(pid, request)
        for pile, count in [(-1, 1), (4, 1), (False, 1), ("1", 1), ([], 1),
                            (1, 0), (1, -1), (1, 4), (1, 1.0), (1, True), (1, "1")]:
            with self.assertRaises(ValueError):
                take(g, pile, count)
        self.assertEqual(g.view(1), game().view(1))
        take(g, 0, 1)
        before = g.view(2)
        with self.assertRaises(ValueError):
            take(g, 0, 1)
        self.assertEqual(before, g.view(2))

    def test_detached_view(self):
        g = game()
        take(g, 3, 2)
        a = g.view(1)
        self.assertEqual(a, g.view(2))
        a["last"]["count"] = 100
        a["piles"].clear()
        a["winners"].append(2)
        self.assertEqual(g.piles, [1, 3, 5, 5])
        self.assertEqual(g.last, {"player": 1, "pile": 3, "count": 2})
        self.assertEqual(g.winners, [])

    def test_all_positions_optimal_and_small(self):
        largest = checked = 0
        for misere in (False, True):
            for piles in product(*(range(n + 1) for n in INITIAL)):
                g = game(misere)
                for i, n in enumerate(piles):
                    if n < INITIAL[i]:
                        take(g, i, INITIAL[i] - n)
                self.assertEqual(tuple(g.piles), piles)
                size = len(json.dumps(g.view(1), separators=(",", ":")).encode("utf-8"))
                largest = max(largest, size)
                if not any(piles):
                    self.assertTrue(g.over)
                    continue
                before = g.view(1)
                move = g.bot_action()
                self.assertEqual(g.view(1), before)
                g.act(g.turn, move)
                self.assertEqual(winning(piles, misere), not winning(tuple(g.piles), misere))
                checked += 1
        self.assertEqual(checked, 766)
        self.assertLessEqual(largest, 1536)
        print("checked moves:", checked, "largest sampled view (UTF-8 bytes):", largest)

    def test_bot_matches_terminate(self):
        for misere in (False, True):
            g = game(misere)
            while not g.over:
                g.act(g.turn, g.bot_action())
                self.assertLessEqual(g.moves, sum(INITIAL))
            self.assertEqual(g.winner, 2)


if __name__ == "__main__":
    unittest.main(verbosity=2)
