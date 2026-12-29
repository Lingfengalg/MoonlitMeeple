# SPDX-License-Identifier: GPL-3.0-or-later
"""Four-seat bridge tests. Local rules only, no browser, network or fixtures."""
from copy import deepcopy
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server.bridge import BIDS, DECK, RANKS, Bridge, clockwise, points, side, winner_of


def game(seed=31):
    return Bridge([dict(id=i, name=str(i), bot=False) for i in range(1, 5)], 1, {}, seed)


def calls(g, *sequence):
    for call in sequence:
        op = {"-": "pass", "X": "double", "XX": "redouble", "+": "next"}.get(call, "bid")
        action = {"op": op}
        if op == "bid":
            action["bid"] = call
        g.act(g.turn, action)


def play(g, *cards):
    for card in cards:
        g.act(g.turn, {"op": "play", "card": card})


def fixed(g, pid, card, offset):
    other = next(p for p in g.hands if card in g.hands[p])
    index = g.hands[other].index(card)
    g.hands[other][index], g.hands[pid][offset] = g.hands[pid][offset], card


def long_suits(g):
    g.hands = {p: [r + s for r in RANKS] for p, s in enumerate("SDHC", 1)}


class Scoring(unittest.TestCase):
    def test_partscore_game_overtricks(self):
        cases = (("1N", False, 7, 90), ("2N", False, 9, 150), ("3N", False, 9, 400),
                 ("3N", True, 10, 630), ("4H", False, 10, 420), ("4S", True, 11, 650),
                 ("5D", False, 11, 400), ("4C", True, 13, 190), ("2S", False, 9, 140))
        for bid, vul, taken, expected in cases:
            self.assertEqual(points(bid, 1, vul, taken)[0], expected, bid)

    def test_slam_and_grand_slam(self):
        cases = (("6C", False, 12, 920), ("6N", True, 12, 1440),
                 ("7N", True, 13, 2220), ("7S", False, 13, 1510))
        for bid, vul, taken, expected in cases:
            value, parts = points(bid, 1, vul, taken)
            self.assertEqual(sum(parts.values()), expected, bid)
            self.assertEqual(value, expected)

    def test_doubled_game_uses_contract_only(self):
        self.assertEqual(points("2H", 2, False, 8)[0], 470)
        self.assertEqual(points("2H", 2, True, 10)[0], 1070)
        self.assertEqual(points("1C", 4, False, 7)[0], 230)
        self.assertEqual(points("1N", 4, True, 8)[0], 1160)
        self.assertEqual(points("1S", 2, False, 10)[0], 460)
        self.assertEqual(points("1N", 2, False, 8)[1]["bonus"], 50)

    def test_undertricks_by_vulnerability(self):
        for down in range(1, 14):
            for vul in [True, False]:
                normal = down * (100 if vul else 50)
                doubled = (200 + 300 * (down - 1)) if vul else (
                    [0, 100, 300, 500][down] if down <= 3 else 500 + 300 * (down - 3))
                for x, penalty in [(1, normal), (2, doubled), (4, 2 * doubled)]:
                    value, parts = points("7D", x, vul, 13 - down)
                    self.assertEqual(value, -penalty)
                    self.assertEqual(parts["penalty"], -penalty)


class Rules(unittest.TestCase):
    def reject(self, g, pid, action):
        snap = deepcopy(vars(g))
        with self.assertRaises(ValueError):
            g.act(pid, action)
        self.assertEqual(g.rng.getstate(), snap.pop("rng").getstate())
        self.assertEqual(snap, {k: v for k, v in vars(g).items() if k != "rng"})

    def test_required_four_seats(self):
        for ids in [(1, 2), (1, 2, 3, 3), (1, 2, 3, 5), (True, 2, 3, 4)]:
            with self.assertRaises(ValueError):
                Bridge([{"id": i} for i in ids], 1, {})

    def test_distribution_and_private_views(self):
        g = game()
        self.assertEqual(set(sum(g.hands.values(), [])), set(DECK))
        for p in range(1, 5):
            v = g.view(p)
            self.assertNotIn("hands", v)
            self.assertNotIn("deck", v)
            self.assertEqual([len(r["cards"]) for r in v["players"]], [13 if i == p else 0 for i in g.hands])
            if p != g.turn:
                self.assertEqual(v["legal"], {})
            v["players"][p - 1]["cards"].clear()
            self.assertEqual(len(g.hands[p]), 13)
        self.assertEqual(g.legal(1)["bids"], list(BIDS))
        self.assertEqual(len(BIDS), 35)
        self.assertEqual(BIDS[0:6], ("1C", "1D", "1H", "1S", "1N", "2C"))

    def test_four_passed_out_boards_and_tie(self):
        g = game()
        for n, vulnerable in enumerate([[], ["NS"], ["EW"], ["NS", "EW"]], 1):
            self.assertEqual(g.board, n)
            self.assertEqual(g.dealer, n)
            self.assertEqual(g.turn, n)
            self.assertEqual([s for s in g.vulnerable if g.vulnerable[s]], vulnerable)
            calls(g, "-", "-", "-")
            self.assertEqual(g.phase, "auction")
            calls(g, "-")
            self.assertTrue(g.result["passed"])
            self.assertFalse(g.exposed)
            self.assertEqual(g.view(3)["players"][0]["cards"], [])
            if n < 4:
                self.assertEqual(g.legal(1), {"next": True})
                self.reject(g, 2, {"op": "next"})
                calls(g, "+")
        self.assertEqual((g.over, g.turn, g.winner, g.winners), (True, 0, 0, [1, 2, 3, 4]))
        self.reject(g, 1, {"op": "next"})
        with self.assertRaises(ValueError):
            g.bot_action()

    def test_illegal_actions_are_atomic(self):
        g = game()
        for a in [None, [], {}, {"op": []}, {"op": "play", "card": "AS"}, {"op": "next"},
                  {"op": "bids"}, {"op": "double"}, {"op": "redouble"}, {"op": "pass", "id": 1}]:
            self.reject(g, 1, a)
        for bad in [None, True, "1NT", 7, [], "0C", "8H", "4s", "JH"]:
            self.reject(g, 1, {"op": "bid", "bid": bad})
        self.reject(g, 2, {"op": "pass"})
        self.reject(g, True, {"op": "pass"})
        calls(g, "1S")
        self.reject(g, 2, {"op": "bid", "bid": "1D"})
        self.reject(g, 2, {"op": "bid", "bid": "1S"})
        self.reject(g, 2, {"op": "redouble"})
        calls(g, "-")
        self.reject(g, 3, {"op": "double"})

    def test_declarer_first_of_partnership_in_final_strain(self):
        g = game()
        calls(g, "1H", "1S", "2H", "X", "XX", "-", "-", "-")
        self.assertEqual((g.declarer, g.dummy, g.turn, g.next_seat), (1, 3, 2, 2))
        self.assertEqual((g.contract["bidder"], g.contract["multiplier"]), (3, 4))
        g = game()
        calls(g, "1H", "2H", "3C", "3H", "-", "-", "-")
        self.assertEqual((g.declarer, g.dummy, g.turn), (2, 4, 3))

    def test_pass_double_redouble_and_reset(self):
        g = game()
        calls(g, "1C", "-", "-")
        self.assertTrue(g.legal(4)["double"])
        calls(g, "X", "-", "-")
        self.assertTrue(g.legal(3)["redouble"])
        calls(g, "XX")
        self.assertFalse(g.legal(4)["double"])
        calls(g, "7N")
        self.assertEqual(g.contract["multiplier"], 1)
        self.assertEqual(g.legal(1)["bids"], [])
        self.assertTrue(g.legal(1)["double"])
        calls(g, "-", "-", "-")
        self.assertEqual(g.phase, "play")

    def test_dummy_is_concealed_before_lead_and_controller_must_follow(self):
        g = game()
        fixed(g, 2, "AS", 0)
        fixed(g, 3, "2S", 0)
        fixed(g, 3, "AH", 1)
        calls(g, "1N", "X", "XX", "-", "-", "-")
        self.assertEqual(g.view(1)["players"][2]["cards"], [])
        self.assertFalse(g.exposed)
        self.reject(g, 2, {"op": "play", "card": "AH"})
        play(g, "AS")
        self.assertTrue(g.exposed)
        for p in g.hands:
            v = g.view(p)
            self.assertEqual(v["players"][2]["cards"], g.hands[3])
            self.assertEqual(sum(len(q["cards"]) for q in v["players"]),
                             len(g.hands[p]) + (0 if p == 3 else 13))
        self.assertEqual((g.turn, g.next_seat), (1, 3))
        self.assertEqual(g.legal(3), {})
        self.assertTrue(all(card.endswith("S") for card in g.legal(1)["cards"]))
        self.reject(g, 3, {"op": "play", "card": "2S"})
        self.reject(g, 1, {"op": "play", "card": "AH"})
        self.reject(g, 1, {"op": "play", "card": "2S", "id": 3})
        play(g, "2S")
        self.assertEqual(g.turn, 4)
        self.assertEqual(g.trick[-1], {"id": 3, "card": "2S"})

    def test_trump_ranking_vs_no_trump_and_undertrump(self):
        trick = [dict(id=p, card=c) for p, c in enumerate(("AC", "2H", "AS", "TH"), 1)]
        self.assertEqual(winner_of(trick, "N"), 1)
        self.assertEqual(winner_of(trick, "H"), 4)
        self.assertEqual(winner_of(trick, "S"), 3)
        self.assertEqual(winner_of(trick, "D"), 1)

    def test_thirteen_trump_wins_by_dummy(self):
        g = game()
        long_suits(g)
        calls(g, "7H", "-", "-", "-")
        for n in range(13):
            if n:
                self.assertEqual((g.turn, g.next_seat), (1, 3))
            for _ in range(4):
                play(g, g.legal(g.turn)["cards"][0])
            self.assertEqual(g.log[-1]["winner"], 3)
        self.assertEqual(g.phase, "show")
        self.assertEqual(g.tricks, {"NS": 13, "EW": 0})
        self.assertEqual(g.scores, {"NS": 1510, "EW": 0})
        self.assertEqual(len(g.log), 13)
        self.assertFalse(any(g.hands.values()))

    def test_no_trump_defense_sweep(self):
        g = game()
        long_suits(g)
        calls(g, "1N", "X", "XX", "-", "-", "-")
        for _ in range(52):
            play(g, g.legal(g.turn)["cards"][0])
        self.assertEqual(g.tricks, {"NS": 0, "EW": 13})
        self.assertEqual(g.result["delta"], -7)
        self.assertEqual(g.scores, {"NS": 0, "EW": 3400})
        calls(g, "+")
        self.assertEqual((g.board, g.dealer, g.exposed, len(g.log)), (2, 2, False, 0))
        self.assertEqual(len(g.view(2)["history"]), 1)
        self.assertNotIn("cards", str(g.history))

    def test_bot_independent_of_hidden_hands(self):
        g, other = game(), game()
        other.hands[2], other.hands[4] = other.hands[4], other.hands[2]
        self.assertEqual(g.bot_action(), other.bot_action())
        for i in (g, other):
            calls(i, "1N", "-", "-", "-")
        other.hands[2], other.hands[4] = other.hands[4], other.hands[2]
        other.hands[1], other.hands[3] = other.hands[3], other.hands[1]
        self.assertEqual(g.bot_action(), other.bot_action())
        self.assertEqual(g.rng.getstate(), other.rng.getstate())

    def test_complete_four_board_replays(self):
        for seed in range(24):
            g, same = game(seed), game(seed)
            for _ in range(350):
                if g.over:
                    break
                if g.phase == "play":
                    self.assertEqual(g.turn, g.declarer if g.next_seat == g.dummy else g.next_seat)
                    self.assertEqual(side(g.declarer), side(g.dummy))
                    self.assertEqual(g.dummy, clockwise(g.declarer, 2))
                    played = [m["card"] for t in g.log for m in t["cards"]] + [m["card"] for m in g.trick]
                    self.assertEqual(len(played), sum(g.tricks.values()) * 4 + len(g.trick))
                    self.assertEqual(sorted(played + sum(g.hands.values(), [])), sorted(DECK))
                    self.assertTrue(g.legal(g.turn)["cards"])
                a = g.bot_action()
                self.assertEqual(a, same.bot_action())
                g.act(g.turn, a)
                same.act(same.turn, a)
            self.assertTrue(g.over)
            self.assertEqual(len(g.history), 4)
            self.assertEqual(g.history, same.history)
            self.assertEqual(g.scores, same.scores)
            self.assertEqual(sum(g.scores.values()), sum(r["points"] for r in g.history))
            self.assertEqual(g.winners, [p for p in g.hands if g.scores[side(p)] == max(g.scores.values())])
            for r in g.history:
                self.assertEqual(sum(r["tricks"].values()), 0 if r["passed"] else 13)


if __name__ == "__main__":
    unittest.main(verbosity=2)
