# SPDX-License-Identifier: GPL-3.0-or-later
"""Offline checks for passing secrecy, legal play, scoring and bounded projections."""
from copy import deepcopy
import json
from pathlib import Path
import random
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server.hearts import (DECK, RANKS, SEATS, TARGET, Hearts, allowed, award,
                           clockwise, points, trick_winner)


def game(seed=1234, host=1):
    return Hearts([{"id": i} for i in SEATS], host, {}, seed=seed)


def advance(g):
    g.act(g.turn, g.bot_action())


def finish_board(g):
    for _ in range(56):
        if g.result:
            return
        advance(g)
    assert g.result


class HeartsTest(unittest.TestCase):
    def reject(self, g, pid, data):
        before = [g.view(i) for i in SEATS]
        with self.assertRaises(ValueError):
            g.act(pid, data)
        self.assertEqual(before, [g.view(i) for i in SEATS])

    def test_deal_and_invalid_parameters(self):
        for n in range(6):
            if n != 4:
                with self.assertRaises(ValueError):
                    Hearts([dict(id=i+1) for i in range(n)], 1, {})
        for host in (0, False, 1.0, 5):
            with self.assertRaises(ValueError):
                game(host=host)
        with self.assertRaises(ValueError):
            Hearts([dict(id=i) for i in SEATS], 1, {"target": 5})
        g = game()
        self.assertCountEqual(sum(g.hands.values(), []), DECK)
        self.assertEqual(g.view(1), game().view(1))
        self.assertEqual(g.view(1)["counts"], [13]*4)
        for pid in (None, -1, 0, 5, 1.0, True):
            with self.assertRaises(ValueError):
                g.view(pid)

    def test_illegal_pass_is_atomic(self):
        g = game()
        cards = g.hands[1][:3]
        ok = dict(op="pass", cards=cards)
        for pid in (False, True, 1.0, "1", 2, 3, 4, 5):
            self.reject(g, pid, ok)
        for invalid in (None, [], {"op": "next"}, dict(ok, player=2), dict(ok, op="play"),
                        dict(ok, cards=cards[:2]), dict(ok, cards=g.hands[1][:4]),
                        dict(ok, cards=cards[:2]+[g.hands[2][0]]), dict(ok, cards=[cards[0]]*3),
                        dict(ok, cards="ABC"), dict(ok, cards=[None, [], {}])):
            self.reject(g, 1, invalid)
        g.act(1, ok)
        self.reject(g, 1, ok)
        cards.clear()
        self.assertEqual(len(g.sent[1]), 3)

    def test_simultaneous_exchange_four_directions_and_private_views(self):
        g = game(host=3)
        for n, (direction, step) in enumerate((("left", 1), ("right", -1), ("across", 2),
                                                ("hold", 0), ("left", 1)), 1):
            self.assertEqual((g.board, g.direction), (n, direction))
            original = deepcopy(g.hands)
            for pid in SEATS:
                self.assertEqual(g.view(pid)["sent"], [])
                self.assertEqual(g.view(pid)["received"], [])
            if step:
                choices = {pid: original[pid][:3] for pid in SEATS}
                for pid in SEATS:
                    self.assertEqual(g.turn, pid)
                    self.assertEqual(g.hands, original)
                    self.assertIsNone(g.leader)
                    for seat in SEATS:
                        p = g.view(seat)
                        self.assertEqual(p["ready"], pid-1)
                        self.assertEqual(p["received"], [])
                        self.assertEqual(p["sent"], choices[seat] if seat < pid else [])
                        self.assertEqual(p["legal"], {"count": 3} if seat == pid else {})
                        # Nobody can see a card outside their original hand before the lock.
                        for c in set(DECK) - set(p["hand"]):
                            self.assertNotIn('"'+c+'"', json.dumps(p))
                    g.act(pid, dict(op="pass", cards=choices[pid]))
                for seat in SEATS:
                    p = g.view(seat)
                    incoming = choices[clockwise(seat, -step)]
                    self.assertEqual(p["received"], incoming)
                    self.assertEqual(p["sent"], choices[seat])
                    self.assertCountEqual(p["hand"], original[seat][3:] + incoming)
                    for c in set(DECK) - set(p["hand"] + p["sent"]):
                        self.assertNotIn('"'+c+'"', json.dumps(p))
            else:
                self.assertEqual(g.hands, original)
                self.reject(g, g.turn, dict(op="pass", cards=g.hands[g.turn][:3]))
            self.assertEqual(g.phase, "play")
            self.assertIn("2C", g.hands[g.turn])
            self.assertEqual(g.view(g.turn)["legal"], {"cards": ["2C"]})
            finish_board(g)
            self.assertEqual(g.turn, 3)
            self.reject(g, 1, {"op": "next"})
            self.reject(g, 3, {"op": "next", "target": 10})
            advance(g)

    def test_follow_and_first_trick_point_exception(self):
        self.assertEqual(allowed(["2C", "3C", "QS"], [], True, False), ["2C"])
        self.assertEqual(allowed(["AC", "QS", "2H"], ["2C"], True, False), ["AC"])
        self.assertEqual(allowed(["AS", "QS", "2H"], ["2C"], True, False), ["AS"])
        self.assertEqual(allowed(["QS", "2H"], ["2C"], True, False), ["QS", "2H"])
        self.assertEqual(allowed(["AH", "7C"], ["2H"], False, True), ["AH"])
        self.assertEqual(allowed(["AH", "7C"], ["2S"], False, False), ["AH", "7C"])
        g = game()
        for _ in SEATS:
            advance(g)
        self.reject(g, g.turn, dict(op="play", card=next(c for c in g.hands[g.turn] if c != "2C")))
        advance(g)
        g.hands[g.turn] = ["QS", "7H", "9D"]
        for c in ("QS", "7H", "8D", None, ["9D"]):
            self.reject(g, g.turn, dict(op="play", card=c))
        self.reject(g, g.turn, dict(op="play", card="9D", score=-1))
        self.reject(g, g.turn, dict(op="pass", cards=g.hands[g.turn]))
        self.assertEqual(g.view(g.turn)["legal"], {"cards": ["9D"]})

    def test_queen_is_not_a_heart_and_only_hearts_exception(self):
        g = game()
        g.phase, g.turn, g.leader, g.log = "play", 1, 1, [[1, ["2C","3C","4C","5C"],4,0]]
        g.hands = {1: ["2D"], 2: ["QS"], 3: ["KD"], 4: ["AS"]}
        for c in ("2D", "QS", "KD", "AS"):
            g.act(g.turn, dict(op="play", card=c))
        self.assertFalse(g.broken)
        self.assertEqual((g.turn, g.taken), (3, [0,0,13,0]))
        g.hands[3] = ["AH", "2S"]
        self.reject(g, 3, dict(op="play", card="AH"))
        g.hands[3] = ["AH", "3H"]
        self.assertEqual(g.view(3)["legal"]["cards"], ["AH", "3H"])
        g.act(3, dict(op="play", card="AH"))
        self.assertTrue(g.broken)
        g.hands[4] = ["7H", "2S"]
        self.reject(g, 4, dict(op="play", card="2S"))
        self.assertEqual(allowed(["AH","2S"], [], False, True), ["AH","2S"])

    def test_trick_order_points_and_rotation(self):
        for lead in SEATS:
            self.assertEqual(trick_winner(lead, ["2D","QD","AS","AH"]), clockwise(lead))
            self.assertEqual(trick_winner(lead, ["KC","AC","2H","QC"]), clockwise(lead))
            self.assertEqual(trick_winner(lead, ["AS","2S","QS","KH"]), lead)
            self.assertEqual(trick_winner(lead, ["9C","7C","3C","TC"]), clockwise(lead,3))
        self.assertEqual(sum(map(points, DECK)), 26)
        self.assertEqual(points("QS"), 13)
        self.assertEqual(award([1,2,13,10]), ([1,2,13,10], None))

    def test_complete_shoot_the_moon(self):
        g = game()
        g.direction = "hold"
        g.hands = {i: [r+s for r in RANKS] for i, s in enumerate("CSDH", 1)}
        g._start_play()
        for r in RANKS:
            for suit in "CSDH":
                g.act(g.turn, dict(op="play", card=r+suit))
        self.assertTrue(g.broken)
        self.assertEqual(g.taken, [26,0,0,0])
        self.assertEqual(g.scores, [0,26,26,26])
        self.assertEqual(g.result, dict(delta=g.scores, moon=1, tied=False))
        self.assertEqual(len(g.log), 13)

    def test_tied_low_score_continues_and_over_rejects_moves(self):
        g = game()
        g.scores = [90,35,35,12]
        g.taken = [10,0,0,16]
        g._settle()
        self.assertTrue(g.over)  # A tie away from the minimum does not extend the match.
        self.assertEqual(g.winners, [4])
        self.assertIsNone(g.turn)
        self.reject(g, 1, dict(op="next"))
        with self.assertRaises(ValueError):
            g.bot_action()
        g = game()
        g.scores = [90,30,30,45]
        g.taken = [10,0,0,16]
        g._settle()
        self.assertFalse(g.over)
        self.assertTrue(g.result["tied"])
        self.assertEqual(g.winners, [])
        advance(g)
        self.assertEqual(g.scores, [100,30,30,61])
        g.taken = [13,1,0,12]
        g._settle()
        self.assertEqual(g.winners, [3])

    def test_no_mutable_projection_or_bot_peeking(self):
        g = game()
        for _ in range(58):
            pid = g.turn
            baseline = g.view(pid)
            copy = g.view(pid)
            for key, item in copy.items():
                if type(item) in (dict, list):
                    item.clear()
            self.assertEqual(g.view(pid), baseline)
            bot = g.bot_action()
            a, b = clockwise(pid), clockwise(pid, 2)
            g.hands[a], g.hands[b] = g.hands[b], g.hands[a]
            self.assertEqual(g.bot_action(), bot)
            self.assertEqual(g.view(pid)["hand"], baseline["hand"])
            g.hands[a], g.hands[b] = g.hands[b], g.hands[a]
            g.act(pid, bot)

    def test_seeded_complete_games_and_public_bound(self):
        rng = random.Random(1234)
        for seed in [1234, *range(24)]:
            g = game(seed)
            actions = 0
            while not g.over:
                if g.phase == "play":
                    self.assertEqual(g.turn, clockwise(g.leader, len(g.trick)))
                action = g.bot_action()
                if seed % 2 and g.phase == "play":
                    action["card"] = rng.choice(g.view(g.turn)["legal"]["cards"])
                g.act(g.turn, action)
                actions += 1
                cards = sum(g.hands.values(), []) + g.trick + [c for _, row, _, _ in g.log for c in row]
                self.assertEqual(len(cards), 52)
                self.assertEqual(set(cards), set(DECK))
                self.assertLess(actions, 1700)
                if g.result:
                    self.assertEqual(sum(g.taken), 26)
                    self.assertEqual(len(g.log), 13)
                    self.assertEqual(g.taken, [sum(r[3] for r in g.log if r[2] == i) for i in SEATS])
                    self.assertLessEqual(len(g.history), 16)
                    self.assertLess(len(json.dumps(g.view(1), separators=(",",":"))), 1450)
            self.assertGreaterEqual(max(g.scores), TARGET)
            self.assertEqual([i for i in SEATS if g.scores[i-1] == min(g.scores)], g.winners)
            self.assertEqual(len(g.winners), 1)


if __name__ == "__main__":
    unittest.main()
