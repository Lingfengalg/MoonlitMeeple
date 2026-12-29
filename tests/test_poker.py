# SPDX-License-Identifier: GPL-3.0-or-later
"""Pure rule/replay checks for the local play-point table. Uses no network."""
from collections import Counter
from copy import deepcopy
from itertools import combinations_with_replacement
from math import comb, prod
from pathlib import Path
import json
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server.poker import DECK, RANKS, Poker, START, award, label, score, score5


def game(n=2, seed=27, stacks=None):
    if stacks:
        n = len(stacks)
    roster = [dict(id=p, name=str(p), bot=False) for p in range(1, n + 1)]
    g = Poker(roster, 1, {}, seed)
    if stacks:
        assert sum(stacks) == n * START
        g.stack = dict(enumerate(stacks, 1))
        g.hand = 0
        g._deal()
    return g


def act(g, *moves):
    for move in moves:
        a = {"op": "raise", "to": move} if type(move) is int else {"op": move}
        g.act(g.turn, a)


def runout(g, holes, board):
    """Fix a pure unit-test fixture. The server offers no such operation."""
    g.hole = {p: cards.split() for p, cards in enumerate(holes, 1)}
    board = board.split()
    used = board + sum(g.hole.values(), [])
    assert len(used) == len(set(used))
    rest = [card for card in DECK if card not in used]
    draws = [rest.pop(), *board[:3], rest.pop(), board[3], rest.pop(), board[4]]
    g.deck = rest + draws[::-1]


def finishing(g):
    for _ in range(100):
        if g.phase != "betting":
            return
        act(g, "check" if g.legal(g.turn)["check"] else "call")
    raise AssertionError("No showdown")


class Hands(unittest.TestCase):
    def test_exact_distribution_grouped_by_rank_multiset_and_flush(self):
        # Weight equivalent suit assignments instead of scoring 2.6M hands.
        counts = Counter()
        for ranks in combinations_with_replacement(RANKS, 5):
            multiplicities = Counter(ranks)
            if max(multiplicities.values()) > 4:
                continue
            weight = prod(comb(4, n) for n in multiplicities.values())
            if len(multiplicities) == 5:
                counts[score5([r + "c" for r in ranks])[0]] += 4
                weight -= 4
            mixed = [r + suit for r, suit in zip(ranks, "cdhsc")]
            counts[score5(mixed)[0]] += weight
        self.assertEqual(sum(counts.values()), comb(52, 5))
        self.assertEqual([counts[i] for i in range(9)],
                         [1302540, 1098240, 123552, 54912, 10200, 5108, 3744, 624, 40])

    def test_categories_and_kickers(self):
        samples = ("As Kc Td 8d 5d", "3c 3d As Qh 5h", "2c 2s 3c 3s Ah", "4s 4d 4c Ah 8s",
                   "Ad 2c 3h 4h 5s", "2d 5d 6d 8d 9d", "3s 3d 3c 7s 7h", "4d 4c 4s 4h Jh",
                   "Ts Js Qs Ks As")
        keys = [score(c.split()) for c in samples]
        self.assertEqual([k[0] for k in keys], list(range(9)))
        self.assertEqual(keys[2], (2, 3, 2, 14))
        self.assertEqual(keys[4], (4, 5))
        self.assertEqual(keys[6], (6, 3, 7))
        self.assertEqual(keys[7], (7, 4, 11))
        self.assertEqual(label(keys[8]), "皇家同花顺")
        self.assertGreater(score("3c 3d As Qh 6h".split()), keys[1])
        self.assertGreater(score("6c 2d 3s 4s 5h".split()), keys[4])

    def test_best_five_from_seven(self):
        self.assertEqual(score("Ad Ah Ac Td Th Tc Kh".split()), (6, 14, 10))
        self.assertEqual(score("Jh 5h 2h 3h 4h Ah Ac".split()), (8, 5))
        self.assertEqual(score("Ks Qs Jd Td 9h 8s 7h".split()), (4, 13))
        self.assertEqual(score("3s 3d 5s 5d 7s 7d Ah".split()), (2, 7, 5, 14))
        self.assertEqual(score("2c 4c 6c 8c 9c Tc Ac".split()), (5, 14, 10, 9, 8, 6))
        self.assertEqual(score("2s 4s 6d 8c 9c Tc Ac".split())[0], 0)

    def test_odd_chip_starting_left_of_button_and_dead_money(self):
        pots, refund = award({1: 7, 2: 7, 3: 3, 4: 2}, {1: (4, 6), 2: (4, 6)}, [2, 3, 4, 1])
        self.assertEqual(len(pots), 1)
        self.assertEqual(pots[0]["awards"], {2: 10, 1: 9})
        self.assertEqual(refund, {})

    def test_short_winner_cannot_win_side_pot(self):
        pots, refund = award({1: 5, 2: 14, 3: 15, 4: 26},
                             {1: (7, 5), 2: (2, 9), 4: (2, 9)}, [2, 3, 4, 1])
        self.assertEqual([p["awards"] for p in pots], [{1: 20}, {2: 14, 4: 13}, {4: 2}])
        self.assertEqual(refund, {4: 11})


class Rules(unittest.TestCase):
    def rejected(self, g, p, action):
        snap = deepcopy(g.__dict__)
        with self.assertRaises(ValueError):
            g.act(p, action)
        for rng in ["rng", "bot_rng"]:
            self.assertEqual(getattr(g, rng).getstate(), snap.pop(rng).getstate())
        self.assertEqual(snap, {k: v for k, v in vars(g).items() if k not in ("rng", "bot_rng")})

    def test_bounds(self):
        for n in [1, 7]:
            with self.assertRaises(ValueError):
                game(n)
        with self.assertRaises(ValueError):
            Poker([{"id": 1}, {"id": 1}], 1, {})

    def test_invalid_input_atomic(self):
        g = game()
        for a in [None, [], {}, {"op": []}, {"op": "check"}, {"op": "next"}, {"op": "shuffle"},
                  {"op": "call", "to": 4}, {"op": "raise"}, {"op": "min"}, {"op": "call", "id": 2}]:
            self.rejected(g, 1, a)
        for to in [True, 8.0, 7, -4, 0, [], "9", 10**20, 201]:
            self.rejected(g, 1, dict(op="raise", to=to))
        self.rejected(g, 2, dict(op="call"))
        self.rejected(g, True, dict(op="call"))
        act(g, "call")
        self.rejected(g, 2, dict(op="call"))

    def test_headsup_blinds_option_postflop_and_button(self):
        g = game()
        self.assertEqual((g.dealer, g.sb, g.bb, g.turn, g.target), (1, 1, 2, 1, 4))
        self.assertEqual((g.legal(1)["call"], g.legal(1)["min"]), (2, 8))
        act(g, "call")
        self.assertTrue(g.legal(2)["check"])
        act(g, 11)
        self.assertEqual(g.legal(1)["min"], 18)
        act(g, "call")
        self.assertEqual((g.turn, g.index, len(g.board), g.target), (2, 1, 3, 0))
        self.assertEqual(g.legal(2)["min"], 4)
        act(g, "check", "check", "check", "check", "check", "check")
        self.assertEqual((len(g.board), len(g.deck)), (5, 40))
        self.assertEqual(g.result["total"], 22)
        self.rejected(g, 2, dict(op="next"))
        act(g, "next")
        self.assertEqual((g.dealer, g.sb, g.bb, g.turn), (2, 2, 1, 2))
        self.assertEqual(len(g.history), 1)
        self.assertEqual(g.legal(1), {})

    def test_four_way_raises(self):
        g = game(4)
        self.assertEqual((g.dealer, g.sb, g.bb, g.turn), (1, 2, 3, 4))
        act(g, 15, "call", 28)
        self.assertEqual(g.legal(3)["min"], 41)
        self.rejected(g, 3, dict(op="raise", to=40))
        act(g, "fold", "call", "call")
        self.assertEqual((g.turn, g.index, sum(g.put.values())), (2, 1, 88))
        self.assertEqual(g.bet[2], 0)

    def test_single_short_allin_does_not_reopen(self):
        g = game(stacks=[16, 200, 200, 200, 384])
        act(g, 12, "call", "allin")
        self.assertEqual(g.legal(2)["min"], 24)
        act(g, "call", "call")
        self.assertEqual(g.turn, 4)
        self.assertFalse(g.legal(4)["raise"])
        self.assertFalse(g.legal(4)["allin"])
        self.rejected(g, 4, dict(op="raise", to=24))
        self.rejected(g, 4, dict(op="allin"))
        act(g, "call", "call")
        self.assertEqual((g.turn, g.index), (2, 1))

    def test_two_short_allins_collectively_reopen(self):
        g = game(stacks=[16, 20, 200, 400, 364])
        act(g, 12, "call", "allin", "allin", "call")
        self.assertTrue(g.legal(4)["raise"])
        self.assertEqual(g.legal(4)["min"], 28)
        act(g, 28, "call", "call")
        self.assertEqual((g.turn, g.index), (3, 1))

    def test_dry_side_pot_no_artificial_decision(self):
        g = game(stacks=[398, 2])
        self.assertIn(g.phase, ("show", "over"))
        self.assertTrue(g.result["showdown"])
        self.assertEqual(g.result["total"], 4)
        g = game(stacks=[399, 1])
        self.assertEqual(g.result["refund"], {1: 1})
        self.assertEqual(g.result["total"], 2)
        g = game(stacks=[394, 6])
        act(g, "call", "allin")
        self.assertEqual(g.legal(1)["call"], 2)
        self.assertFalse(g.legal(1)["allin"])
        self.rejected(g, 1, dict(op="raise", to=10))
        act(g, "call")
        self.assertEqual(g.result["total"], 12)

    def test_short_big_blind_and_three_way_nominal_bet(self):
        g = game(stacks=[302, 297, 1])
        self.assertEqual(g.legal(1)["call"], 4)
        act(g, "fold")
        self.assertEqual(g.result["total"], 2)
        self.assertEqual(g.result["refund"], {2: 1})

    def test_nested_side_pots_and_unmatched_refund(self):
        g = game(stacks=[10, 30, 70, 690])
        runout(g, ["As Ah", "Ks Kh", "Qs Qh", "Ts Th"], "2d 3c 7h 9d Js")
        act(g, 100, "allin", "allin", "call")
        self.assertEqual(len(g.board), 5)
        self.assertEqual(g.stack, {1: 40, 2: 60, 3: 80, 4: 620})
        self.assertEqual([p["awards"] for p in g.result["pots"]], [{1: 40}, {2: 60}, {3: 80}])
        self.assertEqual(g.result["refund"], {4: 30})
        self.assertEqual(g.result["total"], 180)

    def test_playing_board_tie_and_hole_card_split(self):
        g = game()
        runout(g, ["2d 3s", "4s 5c"], "Ts Js Qs Ks As")
        act(g, "allin", "call")
        self.assertFalse(g.over)
        self.assertEqual(g.result["delta"], {1: 0, 2: 0})
        self.assertEqual(g.result["pots"][0]["label"], "皇家同花顺")
        self.assertEqual(g.result["pots"][0]["winners"], [2, 1])

    def test_elimination_immediate_stop(self):
        g = game()
        runout(g, ["As Ah", "Ks Kh"], "2d 3c 7h 9d Js")
        act(g, "allin", "allin")
        self.assertEqual((g.over, g.turn, g.winner, g.winners), (True, 0, 1, [1]))
        self.assertEqual(g.stack, {1: 400, 2: 0})
        self.rejected(g, 1, dict(op="next"))
        with self.assertRaises(ValueError):
            g.bot_action()

    def test_privacy_fold_and_history(self):
        g = game(3)
        hidden = g.hole[1].copy()
        act(g, "fold")
        finishing(g)
        v = g.view(2)
        self.assertTrue(v["result"]["showdown"])
        self.assertEqual(v["players"][0]["cards"], [])
        self.assertEqual(v["players"][0]["rank"], "")
        self.assertEqual(v["players"][2]["cards"], g.hole[3])
        self.assertTrue(all(c not in json.dumps(v) for c in hidden))
        self.assertEqual(g.view(1)["players"][0]["cards"], hidden)
        v["players"][2]["cards"].clear()
        v["result"]["pots"].clear()
        self.assertTrue(g.result["pots"])
        self.assertEqual(len(g.hole[3]), 2)
        act(g, "next")
        self.assertEqual(g.view(2)["players"][2]["cards"], [])
        self.assertNotIn("cards", json.dumps(g.view(2)["history"]))

    def test_fold_win_never_shows_opponent(self):
        g = game()
        act(g, 120, "fold")
        for p in g.ids:
            v = g.view(p)
            self.assertFalse(v["result"]["showdown"])
            self.assertEqual(v["players"][2 - p]["cards"], [])
            self.assertFalse(any(row["shown"] for row in v["players"]))
            self.assertEqual(v["result"]["refund"], {1: 116})
            self.assertEqual(v["result"]["delta"], {1: 4, 2: -4})

    def test_button_when_reduced_to_heads_up(self):
        g = game(stacks=[10, 190, 400])
        runout(g, ["Ks Kh", "As Ah", "Qs Qh"], "2d 3c 7h 9d Js")
        act(g, "allin", "call", "call")
        finishing(g)
        self.assertEqual(g.stack[1], 0)
        act(g, "next")
        self.assertEqual((g.dealer, g.bb, g.turn), (3, 2, 3))
        self.assertFalse(g.view(1)["players"][0]["inHand"])
        self.assertEqual(g.hole[1], [])

    def test_six_tied_results(self):
        g = game()
        for i in range(1, 7):
            self.assertEqual(g.hand, i)
            runout(g, ["2d 3s", "4s 5c"], "Ts Js Qs Ks As")
            finishing(g)
            if i < 6:
                act(g, "next")
        self.assertEqual((g.over, g.winners, g.winner), (True, [1, 2], 0))
        self.assertEqual(len(g.view(1)["history"]), 5)

    def test_bots_cannot_consult_other_cards_or_change_shuffle(self):
        g, other = game(4), game(4)
        other.hole[2], other.hole[3] = other.hole[3], other.hole[2]
        other.deck.reverse()
        rng = g.rng.getstate()
        for _ in range(24):
            self.assertEqual(g.bot_action(), other.bot_action())
        self.assertEqual(rng, g.rng.getstate())

    def test_checkdown_each_seat_count_and_full_bot_replays(self):
        for n in range(2, 7):
            g = game(n)
            for i in range(1, 7):
                self.assertEqual(g.hand, i)
                finishing(g)
                self.assertEqual(g.result["total"], n * 4)
                if i < 6:
                    act(g, "next")
            self.assertTrue(g.over)
            for seed in range(8):
                g, shadow = game(n, seed), game(n, seed)
                for _ in range(420):
                    self.assertEqual(sum(g.stack.values()) + sum(g.put.values()), n * 200)
                    self.assertGreaterEqual(min(g.stack.values()), 0)
                    self.assertEqual(len(set(g.board + sum(g.hole.values(), []))),
                                     len(g.board) + 2 * len(g.seated))
                    if g.result:
                        self.assertEqual(sum(g.result["delta"].values()), 0)
                        self.assertEqual(g.result["total"], sum(sum(p["awards"].values())
                                                                for p in g.result["pots"]))
                    if g.over:
                        break
                    self.assertIn(g.turn, g.ids)
                    self.assertEqual(g.turn, shadow.turn)
                    move = g.bot_action()
                    self.assertEqual(move, shadow.bot_action())
                    g.act(g.turn, move)
                    shadow.act(shadow.turn, move)
                self.assertTrue(g.over, (n, seed, g.hand))
                self.assertEqual(g.history, shadow.history)
                self.assertEqual(g.stack, shadow.stack)


if __name__ == "__main__":
    unittest.main(verbosity=2)
