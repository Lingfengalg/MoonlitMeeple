# SPDX-License-Identifier: GPL-3.0-or-later
import json
import unittest

from server.spades import DECK, Spades, leading, score_side


def match(seed=1234, target=500):
    return Spades([dict(id=i) for i in range(1, 5)], 1, {"target": target}, seed=seed)


class Partnership(unittest.TestCase):
    def test_deal_private(self):
        one, two = match(), match()
        cards = []
        for seat in range(1, 5):
            p = one.view(seat)
            self.assertEqual(p, two.view(seat))
            self.assertFalse({"hands", "seed", "rng", "deck"} & set(p))
            self.assertEqual(len(p["hand"]), 13)
            self.assertEqual([], p["legal"])
            cards.extend(p["hand"])
            p["hand"].pop()
            self.assertEqual(len(one.hands[seat]), 13)
        self.assertCountEqual(cards, DECK)
        for bad in [True, 0, 6, []]:
            self.assertRaises(ValueError, one.view, bad)

    def test_decline_invalid_actions(self):
        game = match()
        before = game.view(1)
        for bid in [-1, 14, False, None, 1.0, "0", {}, []]:
            with self.assertRaises(ValueError):
                game.act(1, {"op": "bid", "bid": bid})
        for seat, cmd in [(2, {"op": "bid", "bid": 4}), (1, {"op": "bid", "bid": 3, "turn": 2}),
                          (True, {"op": "bid", "bid": 3}), (1, {"op": "play", "card": "AS"}), (1, [])]:
            with self.assertRaises(ValueError):
                game.act(seat, cmd)
        self.assertEqual(before, game.view(1))
        for bad in [99, 501, False, "250"]:
            self.assertRaises(ValueError, match, target=bad)

    def test_break_trump_and_follow(self):
        game = match()
        for seat in range(1, 5):
            game.act(seat, {"op": "bid", "bid": seat})
        game.hands = {1:["AS","4D"], 2:["6C","QD"], 3:["2S","9H"], 4:["KD","KS"]}
        self.assertEqual(["4D"], game.legal())
        with self.assertRaises(ValueError):
            game.act(1, {"op": "play", "card": "AS"})
        for seat, card in enumerate(["4D","QD","2S","KD"], 1):
            if seat == 2:
                before = game.view(2)
                self.assertEqual(["QD"], before["legal"])
                for bad in ["6C","3D",{},None,2]:
                    self.assertRaises(ValueError, game.act, 2, {"op": "play", "card": bad})
                self.assertEqual(game.view(2), before)
                self.assertEqual(game.view(1)["legal"], [])
            game.act(seat, {"op": "play", "card": card})
        self.assertTrue(game.broken)
        self.assertEqual(game.turn, 3)
        self.assertEqual(game.taken, [0, 0, 1, 0])
        self.assertEqual(game.view(1)["lastWinner"], 3)

    def test_only_trumps(self):
        game = match()
        game.phase, game.hands[1] = "play", ["2S", "KS"]
        self.assertEqual(game.legal(), ["2S", "KS"])
        self.assertEqual(leading([(1,"2S"), (2,"AS"), (3,"AD"), (4,"KS")]), 2)
        self.assertEqual(leading([(4,"4H"), (1,"KD"), (2,"AH"), (3,"AC")]), 2)

    def test_bag_penalty_crossings(self):
        row = score_side([1,2], [4,2], 8)
        self.assertEqual((row["delta"], row["bags"]), (-67,1))
        row = score_side([1,1], [7,6], 9)
        self.assertEqual((row["penalty"], row["bags"], row["delta"]), (200,0,-169))

    def test_nil_never_covers_partner(self):
        self.assertEqual(score_side([0,4], [0,4], 0)["delta"], 140)
        row = score_side([0,4], [2,2], 9)
        self.assertEqual((row["contract"],row["extra"],row["bags"],row["delta"]), (-40,2,1,-238))
        self.assertEqual(score_side([0,0], [0,0], 0)["delta"], 200)

    def test_tie_requires_next_deal(self):
        game = match()
        game.bids = [3,3,3,3]
        game.taken = [4,3,3,3]
        game.scores = [439,440]
        game.settle()
        self.assertEqual(game.scores,[500,500])
        self.assertFalse(game.over)
        self.assertRaises(ValueError,game.act,game.turn,{"op":"next","bid":3})
        game.act(game.turn,{"op":"next"})
        self.assertEqual((game.dealer,game.turn,game.board), (1,2,2))

    def test_over_is_immutable(self):
        one, two = match(), match()
        size = 0
        for _ in range(2000):
            move = one.bot_action()
            self.assertEqual(two.bot_action(), move)
            one.act(one.turn,move)
            two.act(two.turn,move)
            size = max(size,len(json.dumps(one.view(2),ensure_ascii=False).encode()))
            self.assertEqual(one.view(1), two.view(1))
            if one.over:
                break
        self.assertTrue(one.over)
        self.assertLess(size,4096)
        self.assertEqual(2,len(one.winners))
        self.assertGreaterEqual(max(one.scores),500)
        self.assertFalse(any(one.hands.values()))
        self.assertRaises(ValueError,one.act,1,{"op":"next"})
        self.assertRaises(ValueError,one.bot_action)

    def test_bot_uses_visible_information(self):
        left, right = match(),match()
        right.hands[2],right.hands[3] = right.hands[3],right.hands[2]
        self.assertEqual(left.bot_action(),right.bot_action())
        for g in (left,right):
            for seat in range(1,5):
                g.act(seat,dict(op="bid",bid=3))
        self.assertEqual(left.bot_action(),right.bot_action())
