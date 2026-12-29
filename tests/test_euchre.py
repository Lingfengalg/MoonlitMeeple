# SPDX-License-Identifier: GPL-3.0-or-later
"""Deterministic, offline Euchre rules and projection checks."""
from copy import deepcopy
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server.euchre import (DECK, SEATS, SUITS, SAME_COLOR, Euchre, award, clockwise,
                           effective, side, winner_of)


def game(seed=1234):
    return Euchre([{"id": i, "name": str(i)} for i in SEATS], 1, {}, seed=seed)


def call(g, alone=False, suit=None):
    g.act(g.turn, dict(op="call", suit=suit or g.view(g.turn)["legal"]["suits"][0], alone=alone))


def passes(g, number):
    for _ in range(number):
        g.act(g.turn, {"op": "pass"})


def trick(*cards):
    return [dict(id=i, card=card) for i, card in enumerate(cards, 1)]


class EuchreTest(unittest.TestCase):
    def reject(self, g, player, data):
        before = [g.view(i) for i in SEATS]
        with self.assertRaises(ValueError):
            g.act(player, data)
        self.assertEqual(before, [g.view(i) for i in SEATS])

    def test_validated_seats_deal_and_call(self):
        for n in (0, 2, 3, 5):
            with self.assertRaises(ValueError):
                Euchre([dict(id=i+1) for i in range(n)], 1, {})
        g = game()
        self.assertEqual(g.view(1), game().view(1))
        self.assertEqual((g.phase, g.turn, g.dealer), ("order", 1, 4))
        self.assertEqual(len(DECK), 24)
        self.assertCountEqual([g.up] + g.kitty + sum(g.hands.values(), []), DECK)
        self.assertEqual(g.view(1)["legal"], {"suits": [g.up[1]]})
        for pid in (0, 2, 3, 4, True, 1.0):
            self.reject(g, pid, {"op": "pass"})
        for data in (None, [], {}, {"op": "pass", "id": 1}, {"op": "next"},
                     {"op": "call", "suit": g.up[1], "alone": 1},
                     {"op": "call", "suit": g.up[1], "alone": False, "maker": 2},
                     {"op": "call", "suit": SAME_COLOR[g.up[1]], "alone": False}):
            self.reject(g, 1, data)
        call(g)
        self.assertEqual((g.phase, g.turn), ("discard", 4))
        self.assertIn(g.up, g.view(4)["hand"])
        self.assertEqual(g.view(3)["counts"], [5, 5, 5, 6])
        self.reject(g, 4, dict(op="play", card=g.up))
        self.reject(g, 4, dict(op="discard", card=g.hands[1][0]))
        buried = g.hands[4][0]
        g.act(4, dict(op="discard", card=buried))
        self.assertEqual((g.phase, g.turn), ("play", 1))
        for pid in SEATS:
            self.assertNotIn(buried, str(g.view(pid)))
        self.assertIn(buried, g.kitty)

    def test_second_round_forbids_turned_suit_and_no_pickup(self):
        g = game()
        before = deepcopy(g.hands)
        passes(g, 4)
        self.assertEqual((g.phase, g.turn), ("name", 1))
        self.assertCountEqual(g.view(1)["legal"]["suits"], set(SUITS) - {g.up[1]})
        self.reject(g, 1, dict(op="call", suit=g.up[1], alone=False))
        call(g)
        self.assertEqual((g.phase, g.turn, g.hands), ("play", 1, before))
        self.assertIn(g.up, g.kitty)

    def test_eight_passes_rotate_no_points_bound_history(self):
        g = game()
        for n in range(34):
            dealer = g.dealer
            passes(g, 8)
            self.assertEqual(g.phase, "settled")
            self.assertEqual(g.result["reason"], "passed")
            self.assertEqual(sum(g.scores.values()), 0)
            self.assertEqual(g.view(1)["legal"], {"next": True})
            self.reject(g, 2, {"op": "next"})
            g.act(1, {"op": "next"})
            self.assertEqual(g.dealer, clockwise(dealer))
            self.assertEqual(g.turn, clockwise(g.dealer))
            self.assertEqual(g.board, n+2)
        self.assertEqual(len(g.history), 32)

    def test_bowers_rank_and_effective_suit_all_four_trumps(self):
        for suit in SUITS:
            other = SAME_COLOR[suit]
            off = next(s for s in SUITS if s not in (suit, other))
            right, left = "J" + suit, "J" + other
            self.assertEqual(effective(left, suit), suit)
            self.assertEqual(effective(left, None), other)
            self.assertEqual(winner_of(trick("A"+suit, left, "A"+other, right), suit), 4)
            self.assertEqual(winner_of(trick(left, "A"+suit, "K"+other, "A"+off), suit), 1)
            self.assertEqual(winner_of(trick("9"+off, "A"+other, "T"+off, "9"+suit), suit), 4)
            self.assertEqual(winner_of(trick("9"+off, "A"+other, "T"+off, "J"+off), suit), 4)

    def test_follow_is_enforced_before_removing_cards(self):
        g = game()
        g.phase, g.turn, g.trump, g.maker = "play", 2, "H", 1
        g.hands[2] = ["JD", "AD", "AS"]
        g.trick = trick("9H")
        self.assertEqual(g.view(2)["legal"]["cards"], ["JD"])
        self.reject(g, 2, dict(op="play", card="AD"))
        g.trick = trick("9D")
        self.assertEqual(g.view(2)["legal"]["cards"], ["AD"])
        self.reject(g, 2, dict(op="play", card="JD"))
        g.hands[2] = ["9H", "AD", "AS"]
        g.trick = trick("JD")
        self.assertEqual(g.view(2)["legal"]["cards"], ["9H"])
        g.hands[2] = ["JD", "AS"]
        g.trick = trick("9D")
        self.assertCountEqual(g.view(2)["legal"]["cards"], ["JD", "AS"])
        g.act(2, dict(op="play", card="JD"))
        self.assertEqual(g.turn, 3)
        self.reject(g, 2, dict(op="play", card="AS"))

    def test_loner_all_seat_positions_even_when_partner_deals(self):
        for offset in range(8):
            g = game()
            passes(g, offset)
            maker = g.turn
            call(g, alone=True)
            if offset < 4:
                self.assertEqual(g.turn, 4)
                g.act(4, dict(op="discard", card=g.up))
            self.assertEqual(g.resting, clockwise(maker, 2))
            self.assertEqual(g.turn, 2 if g.resting == 1 else 1)
            while g.phase == "play":
                self.assertNotEqual(g.turn, g.resting)
                self.assertEqual(g.view(g.resting)["legal"], {})
                g.act(g.turn, g.bot_action())
                if not g.trick and g.phase == "play":
                    self.assertEqual(g.turn, g.log[-1]["winner"])
            self.assertEqual(len(g.log), 5)
            self.assertEqual(len(g.hands[g.resting]), 5)
            for t in g.log:
                self.assertEqual({m["id"] for m in t["cards"]}, set(SEATS)-{g.resting})
            self.assertEqual(g.result["maker"], maker)
            self.assertEqual(g.result["alone"], True)

    def test_points(self):
        for maker in SEATS:
            for n in range(6):
                for solo in (True, False):
                    team, points, _ = award(maker, n, solo)
                    self.assertEqual(team, side(maker) if n >= 3 else side(clockwise(maker)))
                    expected = 2 if n < 3 else 1 if n < 5 else 4 if solo else 2
                    self.assertEqual(points, expected)

    def test_no_opponent_cards_or_rng_and_views_are_detached(self):
        g = game()
        for seat in SEATS:
            v = g.view(seat)
            self.assertCountEqual(v["hand"], g.hands[seat])
            if seat != g.turn:
                self.assertFalse(v["legal"])
            for name in ("hands", "deck", "kitty", "seed", "rng", "discard"):
                self.assertNotIn(name, v)
            for other in SEATS:
                if other != seat:
                    for card in g.hands[other]:
                        self.assertNotIn(card, str(v))
            v["scores"]["NS"] = 99
            v["hand"].clear()
            self.assertEqual(g.scores["NS"], 0)
            self.assertEqual(len(g.hands[seat]), 5)

    def test_bots_ignore_hidden_cards(self):
        g = game()
        for _ in range(160):
            if g.over:
                break
            pid = g.turn
            move = g.bot_action()
            shadow = deepcopy(g)
            for other in SEATS:
                if other != pid:
                    shadow.hands[other] = None
            shadow.kitty = None
            self.assertEqual(shadow.bot_action(), move)
            g.act(pid, move)

    def test_seeded_games_reach_ten_and_conserve_cards(self):
        reasons = set()
        # Seed 453 opens with the rare eight-pass auction under this bot policy.
        for seed in (*range(64), 453):
            g = game(seed)
            for _ in range(1200):
                if g.over:
                    break
                played = [m["card"] for t in g.log for m in t["cards"]]
                played.extend(m["card"] for m in g.trick)
                held = sum(g.hands.values(), [])
                self.assertCountEqual(played+held+g.kitty+([g.up] if g.phase == "order" else []), DECK)
                self.assertEqual(sum(g.tricks.values()), len(g.log))
                g.act(g.turn, g.bot_action())
                if g.result:
                    reasons.add(g.result["reason"])
            self.assertTrue(g.over, seed)
            self.assertGreaterEqual(max(g.scores.values()), 10)
            self.assertLess(min(g.scores.values()), 10)
            self.assertEqual(g.winners, [p for p in SEATS if side(p) == g.result["side"]])
            self.assertEqual(g.turn, None)
            self.reject(g, 1, {"op": "next"})
            with self.assertRaises(ValueError):
                g.bot_action()
        self.assertEqual(reasons, {"march", "made", "lone", "passed", "euchred"})


if __name__ == "__main__":
    unittest.main()
