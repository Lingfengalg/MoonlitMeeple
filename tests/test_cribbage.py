# SPDX-License-Identifier: GPL-3.0-or-later
"""Six-card cribbage invariants and full independent-seat replays."""
import json
from pathlib import Path
from random import Random
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server.cribbage import Cribbage, DECK, RANK, hand_points, peg_points


def game(seed=7):
    seats = [dict(id=i, name=str(i), bot=False) for i in (1, 2)]
    return Cribbage(seats, 1, {}, seed=seed)


def discard(g):
    pid = g.turn
    g.act(pid, dict(op="discard", cards=g.view(pid)["hand"][:2]))


def play(g, card):
    g.act(g.turn, dict(op="play", card=card))


def peg_game(a, b, dealer=2):
    g = game()
    g.hands = {1: a.copy(), 2: b.copy()}
    g.kept = {1: a.copy(), 2: b.copy()}
    g.dealer, g.turn = dealer, 3-dealer
    g.phase = "peg"
    g.starter, *crib = [c for c in DECK if c not in a+b][:5]
    g.thrown = {1: crib[:2], 2: crib[2:]}
    return g


class ScoreTests(unittest.TestCase):
    def test_perfect_twenty_nine_and_double_run(self):
        self.assertEqual(hand_points(["5D", "5C", "5S", "JH"], "5H"),
                         {"十五": 16, "对子": 12, "同花 J": 1})
        self.assertEqual(hand_points(["AC", "AD", "2H", "3S"], "4S"),
                         {"对子": 2, "顺子": 8})
        self.assertEqual(hand_points(["AC", "AD", "2H", "2S"], "3S")["顺子"], 12)
        self.assertEqual(hand_points(["AC", "AD", "AH", "2S"], "3S")["顺子"], 9)

    def test_flush_in_crib_requires_starter_and_zero_hands_exist(self):
        hand = ["AC", "3C", "6C", "8C"]
        self.assertEqual(hand_points(hand, "KH")["同花"], 4)
        self.assertNotIn("同花", hand_points(hand, "KH", crib=True))
        self.assertEqual(hand_points(hand, "KC", crib=True)["同花"], 5)
        self.assertEqual(hand_points(["KC", "QH", "8S", "7D"], "2C"), {"十五": 2})
        self.assertEqual(hand_points(["KC", "QH", "8S", "9D"], "2C"), {})

    def test_peg_runs_must_be_contiguous_and_only_longest_scores(self):
        self.assertEqual(peg_points(["3C", "4D", "2S", "6C", "5H"]), {"顺子": 5})
        self.assertEqual(peg_points(["3C", "4D", "2S", "2D", "3H"]), {})
        self.assertEqual(peg_points(["KC", "2D", "AS"]), {})
        self.assertEqual(peg_points(["TC", "QD", "JS"]), {"顺子": 3})
        self.assertEqual(peg_points(["4C", "5D", "6S"]), {"十五": 2, "顺子": 3})
        self.assertEqual(peg_points(["TD", "QS"]), {})
        self.assertEqual(peg_points(["5D", "5C"]), {"对子": 2})
        self.assertEqual(peg_points(["5D", "5C", "5H"]), {"十五": 2, "三张同点": 6})
        self.assertEqual(peg_points(["5D", "5C", "5H", "5S"]), {"四张同点": 12})


class TableTests(unittest.TestCase):
    def reject(self, g, pid, action):
        views = [g.view(seat) for seat in (1, 2)]
        expected = None if g.over else g.bot_action()
        with self.assertRaises(ValueError):
            g.act(pid, action)
        self.assertEqual([g.view(seat) for seat in (1, 2)], views)
        if not g.over:
            self.assertEqual(g.bot_action(), expected)

    def test_card_visibility_and_deal(self):
        g = game()
        self.assertEqual(set(g.hands[1]+g.hands[2]+g.stock), set(DECK))
        self.assertEqual(len(g.stock), 40)
        for pid in (1, 2):
            view = g.view(pid)
            self.assertEqual(len(view["hand"]), 6)
            self.assertFalse(view["starter"])
            self.assertEqual(view["counts"], [6, 6])
            self.assertFalse(any(card in json.dumps(view) for card in g.hands[3-pid]))
            self.assertFalse(any(card in json.dumps(view) for card in g.stock))
        self.assertFalse(g.view(True)["hand"])
        first = g.turn
        discard(g)
        discard(g)
        self.assertEqual(g.phase, "cut")
        self.assertEqual(g.turn, first)
        for pid in (1, 2):
            view = g.view(pid)
            self.assertEqual(len(view["discarded"]), 2)
            self.assertEqual(view["cribCount"], 4)
            self.assertFalse(any(card in json.dumps(view) for card in g.thrown[3-pid]))
            view["hand"].clear()
            self.assertEqual(len(g.hands[pid]), 4)
        candidate = g.stock[4]
        g.act(first, dict(op="cut", at=4))
        self.assertEqual(g.starter, candidate)
        self.assertEqual(g.view(first)["legal"], g.hands[first])
        self.assertEqual(g.view(3-first)["legal"], [])

    def test_discard_and_cut_boundaries(self):
        g = game()
        first = g.turn
        a, b = g.hands[first][:2]
        z = g.hands[3-first][0]
        for cards in ([a, a], [a], [a, b, z], [z, a], [a, None], [], "AS", [{}, {}]):
            self.reject(g, first, dict(op="discard", cards=cards))
        self.reject(g, 3-first, dict(op="discard", cards=[a, b]))
        self.reject(g, first, dict(op="cut"))
        self.reject(g, True, dict(op="resign"))
        self.reject(g, first, None)
        discard(g)
        self.reject(g, first, dict(op="discard", cards=g.hands[first][:2]))
        discard(g)
        for at in (-1, 0, 3, 37, True, "20", 10.5, None):
            self.reject(g, first, dict(op="cut", at=at))
        self.reject(g, 3-first, dict(op="cut", at=10))
        g.act(first, dict(op="cut", at=36))
        self.assertEqual(g.phase, "peg")
        self.reject(g, first, dict(op="play", card=a))
        self.reject(g, first, dict(op="play", card=z))
        self.reject(g, first, dict(op="play", card=g.starter))
        self.reject(g, first, dict(op="cut"))
        self.reject(g, first, dict(op="go"))

    def test_jack_starter_immediately_wins_for_dealer(self):
        g = game()
        discard(g)
        discard(g)
        index = next(i for i in range(4, 37) if RANK[g.stock[i]] == 11)
        g.scores[g.dealer-1] = 120
        g.act(g.turn, dict(op="cut", at=index))
        self.assertTrue(g.over)
        self.assertEqual(g.winner, g.dealer)
        self.assertEqual(g.scores[g.dealer-1], 121)
        self.assertFalse(g.summary)
        self.assertFalse(g.view(g.turn)["legal"])

    def test_thirty_one_for_two_no_extra_and_next_lead(self):
        g = peg_game(["KC", "QH", "5S", "7S"], ["TH", "AS", "2C", "3D"])
        for c in ["KC", "TH", "QH"]:
            play(g, c)
        self.assertEqual(g.count, 30)
        self.assertEqual(g.view(2)["legal"], ["AS"])
        self.reject(g, 2, dict(op="play", card="2C"))
        self.reject(g, 1, dict(op="play", card="5S"))
        play(g, "AS")
        self.assertEqual(g.count, 0)
        self.assertEqual(g.scores, [0, 2])
        self.assertEqual(g.turn, 1)
        self.assertEqual(len(g.last_pile), 4)
        self.reject(g, 1, dict(op="play", card="KC"))

    def test_forced_go_continues_and_last_card_is_one(self):
        # 10, 6, 10 then two 2s on a forced go. Pair plus last = 3.
        g = peg_game(["KC", "KS", "2C", "2D"], ["6S", "8S", "7D", "9H"])
        for c in ["KC", "6S", "KS"]:
            play(g, c)
        self.assertEqual(g.turn, 1)
        play(g, "2C")
        self.assertEqual(g.turn, 1)
        play(g, "2D")
        self.assertEqual(g.scores, [3, 0])
        self.assertEqual(g.turn, 2)
        for c in ["8S", "7D", "9H"]:
            play(g, c)
        self.assertEqual(g.phase, "show")
        self.assertEqual([s["pid"] for s in g.summary], [1, 2, 2])
        self.assertEqual([s["crib"] for s in g.summary], [False, False, True])
        self.assertEqual(g.scores[0], 3+g.summary[0]["points"])
        self.assertEqual(g.scores[1], 6+sum(s["points"] for s in g.summary[1:]))
        self.reject(g, 2, dict(op="next"))
        g.act(1, dict(op="next"))
        self.reject(g, 1, dict(op="next"))
        g.act(2, dict(op="next"))
        self.assertEqual((g.hand_no, g.dealer, g.phase), (2, 1, "discard"))
        self.assertFalse(g.summary)
        self.assertFalse(g.starter)

    def test_immediate_win_during_pegging_and_show_order(self):
        g = peg_game(["KC", "7S", "2C", "2D"], ["5S", "8S", "7D", "9H"])
        g.scores[1] = 119
        play(g, "KC")
        play(g, "5S")
        self.assertTrue(g.over)
        self.assertEqual(g.winner, 2)
        self.assertFalse(g.summary)
        g = peg_game(["KC", "5S", "2C", "2D"], ["5C", "8S", "7D", "9H"])
        g.scores[:] = [120, 120]
        g._show()
        self.assertEqual(g.scores, [121, 120])
        self.assertEqual(g.winner, 1)
        self.assertEqual(len(g.summary), 1)
        self.assertFalse(g.summary[0]["crib"])

    def test_resign_and_secret_independent_bot(self):
        g = game()
        pid = g.turn
        action = g.bot_action()
        g.hands[3-pid], g.stock[:6] = g.stock[:6], g.hands[3-pid]
        self.assertEqual(action, g.bot_action())
        g.act(3-pid, dict(op="resign"))
        self.assertEqual(g.winner, pid)
        self.assertTrue(g.over)
        self.reject(g, pid, action)
        self.reject(g, 3-pid, dict(op="resign"))
        with self.assertRaises(ValueError):
            g.bot_action()

    def test_complete_121_game_and_replay(self):
        for seed in (0, 1, 2):
            g, replay = game(seed), game(seed)
            seen = set()
            for step in range(300):
                seen.add(g.phase)
                if g.over:
                    break
                pid = g.turn
                a = g.bot_action()
                self.assertEqual(a, replay.bot_action())
                g.act(pid, a)
                replay.act(pid, a)
                for seat in (1, 2):
                    v = g.view(seat)
                    self.assertEqual(v, replay.view(seat))
                    self.assertEqual(v["hand"], g.hands[seat])
                    if not v["summary"]:
                        unseen = g.thrown[3-seat]+g.hands[3-seat]
                        self.assertFalse(any(c in json.dumps(v) for c in unseen))
                    self.assertLessEqual(v["count"], 31)
                    self.assertLessEqual(max(v["scores"]), 121)
            self.assertEqual(seen, {"discard", "cut", "peg", "show", "end"})
            self.assertTrue(g.over)
            self.assertEqual(g.scores[g.winner-1], 121)
            self.assertGreater(g.hand_no, 1)

    def test_randomized_seats_complete_25_games(self):
        rng = Random(3344)
        for seed in range(25):
            g = game(seed)
            for _ in range(300):
                if g.over:
                    break
                pid = g.turn
                view = g.view(pid)
                if view["phase"] == "discard":
                    action = dict(op="discard", cards=rng.sample(view["hand"], 2))
                elif view["phase"] == "cut":
                    action = dict(op="cut", at=rng.randint(4, 36))
                elif view["phase"] == "peg":
                    action = dict(op="play", card=rng.choice(view["legal"]))
                else:
                    action = dict(op="next")
                g.act(pid, action)
                if g.phase == "show" and not g.ready:
                    self.assertEqual(len(g.summary), 3)
                    self.assertEqual(len({c for row in g.summary for c in row["cards"]}), 12)
                self.assertLessEqual(g.count, 31)
                self.assertLessEqual(max(g.scores), 121)
                self.assertTrue(set(g.stock).isdisjoint(g.hands[1]+g.hands[2]+g.thrown[1]+g.thrown[2]))
            self.assertTrue(g.over)
            self.assertEqual(g.scores[g.winner-1], 121)


if __name__ == "__main__":
    unittest.main()
