# SPDX-License-Identifier: GPL-3.0-or-later
"""Local backgammon fixtures. No sockets, browser or external assets."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server.backgammon import (BAR, OFF, START, Backgammon, Layout, Move, apply_move,
                               legal_moves, moves_for_die, outcome, pips)

ROSTER = [{"id": 1}, {"id": 2}]


def game(seed=1234):
    return Backgammon(ROSTER, 1, {}, seed=seed)


def layout(light, dark, bar=(0, 0)):
    """All unlisted pieces are off the board."""
    assert not set(light).intersection(dark)
    board = tuple(light.get(i, 0) - dark.get(i, 0) for i in range(1, 25))
    off = (15 - sum(light.values()) - bar[0], 15 - sum(dark.values()) - bar[1])
    assert min(off) >= 0
    return Layout(board, bar, off)


def fixture(pos, pair, pid=1):
    g = game()
    g.pos, g.turn = pos, pid
    g.history = []
    g._roll(pair)
    return g


def play(g, src, die):
    g.act(g.turn, {"op": "move", "src": src, "die": die})


def mirror(pos):
    return Layout(tuple(-n for n in pos.board[::-1]), pos.bar[::-1], pos.off[::-1])


def flipped(move):
    src, die, dst, hit = move
    return Move(25 - src if src else BAR, die, 25 - dst if dst != OFF else OFF, hit)


class Rules(unittest.TestCase):
    def assert_unchanged(self, g, pid, action):
        before = g.view(1), g.view(2), g.rng.getstate()
        with self.assertRaises(ValueError):
            g.act(pid, action)
        self.assertEqual((g.view(1), g.view(2), g.rng.getstate()), before)

    def conservation(self, pos):
        self.assertEqual(len(pos.board), 24)
        for i, sign in enumerate((1, -1)):
            self.assertGreaterEqual(pos.bar[i], 0)
            self.assertGreaterEqual(pos.off[i], 0)
            self.assertEqual(sum(max(0, n * sign) for n in pos.board) + pos.bar[i] + pos.off[i], 15)

    def test_setup_and_seats(self):
        g = game()
        self.assertEqual(g.pos, START)
        self.assertEqual(g.view(1)["pips"], [167, 167])
        self.assertEqual((g.phase, g.round, g.moves), ("move", 1, 0))
        self.assertNotEqual(*g.opening)
        self.assertEqual(g.turn, 1 if g.opening[0] > g.opening[1] else 2)
        self.assertEqual(g.dice, g.opening)
        self.assertEqual(mirror(START), START)
        self.conservation(START)
        for ids in [[1], [1, 1], [1, 2, 3], [True, 2]]:
            with self.assertRaises(ValueError):
                Backgammon([dict(id=i) for i in ids], 1, {})
        with self.assertRaises(ValueError):
            Backgammon(ROSTER, 1, {"cube": True})

    def test_opening_ties_reroll_no_free_extra_turn(self):
        with patch.object(Backgammon, "_pair", side_effect=[(4, 4), (1, 1), (2, 5)]) as roll:
            g = game()
            self.assertEqual(roll.call_count, 3)
            self.assertEqual((g.turn, g.dice), (2, (2, 5)))
            self.assert_unchanged(g, 2, dict(op="roll"))
            g.act(2, g.bot_action())
            g.act(2, g.bot_action())
            self.assertEqual((g.turn, g.phase), (1, "roll"))
            self.assertEqual(roll.call_count, 3)

    def test_bar_priority_entry_hit_and_block(self):
        pos = layout({8: 14}, {24: 2, 23: 1, 9: 12}, (1, 0))
        g = fixture(pos, (1, 2))
        self.assertEqual(g.legal, (Move(BAR, 2, 23, True),))
        self.assert_unchanged(g, 1, {"op": "move", "src": 8, "die": 2})
        play(g, BAR, 2)
        self.assertEqual(g.pos.bar, (0, 1))
        self.assertEqual(g.pos.board[22], 1)
        self.assertTrue(g.last["hit"])
        self.assertEqual(g.turn, 1)
        self.conservation(g.pos)

    def test_all_bar_entries_before_other_piece_and_mirror(self):
        pos = layout({6: 13}, {9: 15}, (2, 0))
        for pid, state in [(1, pos), (2, mirror(pos))]:
            g = fixture(state, (3, 4), pid)
            self.assertEqual({m.src for m in g.legal}, {BAR})
            play(g, BAR, 3)
            self.assertEqual([m.src for m in g.legal], [BAR])
            play(g, BAR, 4)
            self.assertEqual(g.pos.bar, (0, 0))
            self.assertEqual((g.turn, g.phase), (3 - pid, "roll"))
            self.conservation(g.pos)

    def test_blocked_roll_and_partial_pass(self):
        g = fixture(layout({7: 14}, {24: 2, 22: 13}, (1, 0)), (3, 1))
        self.assertEqual((g.phase, g.turn, g.dice), ("roll", 2, ()))
        self.assertEqual(g.last["skipped"], [3, 1])
        self.assertEqual(g.moves, 0)
        g = fixture(layout({7: 13}, {24: 2, 22: 13}, (2, 0)), (1, 2))
        play(g, BAR, 2)
        self.assertEqual((g.turn, g.pos.bar[0], g.last["skipped"]), (2, 1, [1]))

    def test_uses_both_even_when_high_die_could_finish_immediately(self):
        g = fixture(layout({5: 1}, {18: 15}), (5, 2))
        self.assertEqual(g.legal, (Move(5, 2, 3, False),))
        self.assert_unchanged(g, 1, dict(op="move", src=5, die=5))
        play(g, 5, 2)
        play(g, 3, 5)
        self.assertTrue(g.over)
        self.assertEqual(g.result, {"winner": 1, "kind": "gammon", "points": 2})

    def test_smaller_die_first_to_unlock_and_high_only_when_one_usable(self):
        pos = layout({8: 1}, {2: 2, 9: 13})
        self.assertEqual(legal_moves(pos, 1, (3, 6)), (Move(8, 3, 5, False),))
        pos = layout({5: 1}, {12: 15})
        for pair in [(5, 6), (6, 5)]:
            self.assertEqual(legal_moves(pos, 1, pair), (Move(5, 6, OFF, False),))
        # Both entries are open, but a second step to point 22 is blocked.
        pos = layout({}, {22: 2}, (1, 0))
        self.assertEqual(legal_moves(pos, 1, (1, 2)), (Move(BAR, 2, 23, False),))

    def test_double_four_steps_and_partial_double(self):
        g = fixture(layout({22: 1}, {12: 15}), (6, 6))
        self.assertEqual(g.dice, (6, 6, 6, 6))
        for src in [22, 16, 10, 4]:
            play(g, src, 6)
        self.assertEqual((g.moves, g.winner), (4, 1))
        g = fixture(layout({22: 1}, {4: 3}), (6, 6))
        play(g, 22, 6)
        play(g, 16, 6)
        self.assertEqual((g.turn, g.phase, g.last["skipped"]), (2, "roll", [6, 6]))

    def test_home_exact_and_oversize_bear_off(self):
        pos = layout({3: 1, 6: 2}, {16: 2})
        self.assertIn(Move(3, 3, OFF, False), tuple(moves_for_die(pos, 1, 3)))
        self.assertNotIn(Move(3, 4, OFF, False), tuple(moves_for_die(pos, 1, 4)))
        pos = layout({2: 1, 4: 2}, {16: 2})
        self.assertEqual(list(moves_for_die(pos, 1, 6)), [Move(4, 6, OFF, False)])
        self.assertEqual(list(moves_for_die(mirror(pos), 2, 6)), [Move(21, 6, OFF, False)])
        pos = layout({2: 1, 7: 1}, {16: 2})
        self.assertFalse(any(m.dst == OFF for m in moves_for_die(pos, 1, 2)))
        pos = layout({2: 1}, {16: 2}, (1, 0))
        self.assertEqual(list(moves_for_die(pos, 1, 2)), [Move(0, 2, 23, False)])

    def test_hit_home_requires_reentry_before_bearing_off(self):
        pos = layout({4: 1, 2: 1}, {1: 1, 20: 14})
        move = next(m for m in moves_for_die(pos, 2, 3) if m.src == 1)
        self.assertTrue(move.hit)
        updated = apply_move(pos, 2, move)
        self.assertTrue(all(m.src == BAR for m in legal_moves(updated, 1, (5, 6))))
        self.assertEqual(pips(updated, 1), 27)
        self.assertEqual(pips(updated, 2), pips(pos, 2) - 3)

    def test_scoring_priority_both_sides(self):
        for pos, expected in [
                (layout({}, {6: 13}, (0, 1)), ("single", 1)),
                (layout({}, {7: 15}), ("gammon", 2)),
                (layout({}, {6: 1, 7: 14}), ("backgammon", 3)),
                (layout({}, {7: 14}, (0, 1)), ("backgammon", 3))]:
            for pid, state in [(1, pos), (2, mirror(pos))]:
                r = outcome(state, pid)
                self.assertEqual((r["kind"], r["points"]), expected)

    def test_invalid_actions_and_snapshot_isolation(self):
        g = game()
        pid = g.turn
        good = g.bot_action()
        self.assert_unchanged(g, 3 - pid, good)
        self.assert_unchanged(g, True, good)
        for bad in (None, [], {}, {"op": "roll"}, {"op": "pass"}, {"op": "resign"},
                    dict(good, dst=2), dict(good, die=True), dict(good, src=False),
                    dict(good, die=0), dict(good, die=7), dict(good, die=1.0),
                    dict(good, src=[]), dict(good, src=25), dict(good, src=-1)):
            self.assert_unchanged(g, pid, bad)
        v = g.view(pid)
        self.assertEqual(g.view(3 - pid)["legal"], [])
        self.assertTrue(v["legal"])
        v["board"].clear()
        v["legal"][0]["die"] = 66
        v["history"][0]["pair"].clear()
        self.assertEqual(g.pos, START)
        self.assertEqual(g.bot_action(), good)
        self.assertEqual(g.last["pair"], list(g.opening))
        while g.phase == "move":
            g.act(g.turn, g.bot_action())
        self.assert_unchanged(g, g.turn, {"op": "roll", "dice": [6, 6]})
        self.assert_unchanged(g, g.turn, good)

    def test_starting_roll_order_symmetry(self):
        for a in range(1, 7):
            for b in range(1, 7):
                dice = (a, b) * (2 if a == b else 1)
                light = set(legal_moves(START, 1, dice))
                self.assertTrue(light)
                self.assertEqual(light, set(legal_moves(START, 1, dice[::-1])))
                self.assertEqual({flipped(m) for m in light}, set(legal_moves(START, 2, dice)))

    def test_complete_bot_matches_with_separate_randomness(self):
        for seed in range(10):
            g, shadow = game(seed), game(seed)
            for _ in range(1200):
                self.conservation(g.pos)
                if g.over:
                    break
                pid = g.turn
                before = g.rng.getstate()
                move = g.bot_action()
                self.assertEqual(g.rng.getstate(), before)
                self.assertEqual(move, shadow.bot_action())
                if g.phase == "move":
                    self.assertTrue(g.legal)
                    self.assertEqual({flipped(m) for m in g.legal},
                                     set(legal_moves(mirror(g.pos), 3 - pid, g.dice)))
                    for m in g.legal:
                        after = apply_move(g.pos, pid, m)
                        self.conservation(after)
                        paid = pips(g.pos, pid) - pips(after, pid)
                        self.assertTrue(0 < paid <= m.die)
                else:
                    self.assertEqual(g.dice, ())
                    self.assertEqual(g.legal, ())
                g.act(pid, move)
                shadow.act(pid, move)
            self.assertTrue(g.over, seed)
            self.assertEqual(g.pos.off[g.winner - 1], 15)
            self.assertEqual(g.winners, [g.winner])
            self.assertEqual(g.turn, 0)
            self.assertEqual(g.view(1), shadow.view(2))
            self.assert_unchanged(g, g.winner, {"op": "roll"})
            with self.assertRaises(ValueError):
                g.bot_action()


if __name__ == "__main__":
    unittest.main(verbosity=2)
