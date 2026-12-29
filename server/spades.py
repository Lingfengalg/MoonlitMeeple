# SPDX-License-Identifier: GPL-3.0-or-later
"""Spades. Partnership bidding, trump leads and independent Nil accounting."""
from __future__ import annotations

import random

RANKS = "23456789TJQKA"
SUITS = "SHCD"
DECK = tuple(rank + suit for suit in SUITS for rank in reversed(RANKS))
SEATS = (1, 2, 3, 4)
TEAMS = ((1, 3), (2, 4))


def score_side(bids, won, bags):
    """Settle one side. Failed Nil tricks never help a regular contract."""
    target = sum(bids)
    taken = sum(n for bid, n in zip(bids, won) if bid)
    loose = sum(n for bid, n in zip(bids, won) if not bid)
    nil = sum(100 if n == 0 else -100 for bid, n in zip(bids, won) if not bid)
    extra = max(0, taken - target) + loose
    penalties, carry = divmod(bags + extra, 10)
    value = target * (10 if taken >= target else -10)
    return dict(bid=target, taken=taken, nil=nil, extra=extra, contract=value,
                penalty=penalties * 100, bags=carry, delta=value + extra + nil - penalties * 100)


def strength(card, led):
    suit = card[1]
    return (2 if suit == "S" else 1 if suit == led else 0, RANKS.index(card[0]))


def leading(trick):
    return max(trick, key=lambda entry: strength(entry[1], trick[0][1][1]))[0]


class Spades:
    def __init__(self, players, host, options, *, seed=None):
        if (len(players) != 4 or any(type(p["id"]) is not int for p in players)
                or {p["id"] for p in players} != set(SEATS) or host not in SEATS):
            raise ValueError("黑桃牌需要四席")
        if (type(options) is not dict or set(options) - {"target"}
                or type(options.get("target", 500)) is not int
                or options.get("target", 500) not in (100, 250, 500)):
            raise ValueError("需要有效的目标分")
        self.target = options.get("target", 500)
        self.rng = random.Random(seed)
        self.over = False
        self.scores = [0, 0]
        self.bags = [0, 0]
        self.winners = []
        self.board = self.moves = 0
        self.history = []
        self.deal()

    def deal(self):
        self.board += 1
        self.dealer = (self.board + 2) % 4 + 1
        self.turn = self.dealer % 4 + 1
        self.phase = "bid"
        deck = list(DECK)
        self.rng.shuffle(deck)
        self.hands = {i: sorted(deck[i-1::4], key=DECK.index) for i in SEATS}
        self.bids = [None] * 4
        self.taken = [0] * 4
        self.trick, self.previous = [], []
        self.broken = False
        self.result = []

    def legal(self):
        if self.phase != "play":
            return []
        hand = self.hands[self.turn]
        if self.trick:
            follow = [c for c in hand if c[1] == self.trick[0][1][1]]
            return follow or hand.copy()
        if not self.broken:
            return [c for c in hand if c[1] != "S"] or hand.copy()
        return hand.copy()

    def view(self, player):
        if type(player) is not int or player not in SEATS:
            raise ValueError("座位不存在")
        return dict(phase=self.phase, board=self.board, target=self.target, dealer=self.dealer,
                    moves=self.moves, turn=self.turn, over=self.over, winners=self.winners.copy(),
                    scores=self.scores.copy(), bags=self.bags.copy(), taken=self.taken.copy(),
                    bids=self.bids.copy(), broken=self.broken, hand=self.hands[player].copy(),
                    counts=[len(self.hands[i]) for i in SEATS],
                    legal=self.legal() if player == self.turn else [],
                    trick=[list(t) for t in self.trick], previous=[list(t) for t in self.previous],
                    lastWinner=leading(self.previous) if self.previous else 0,
                    result=[row.copy() for row in self.result],
                    history=[row.copy() for row in self.history])

    def act(self, player, action):
        if self.over:
            raise ValueError("本局已经结束")
        if type(player) is not int or player != self.turn:
            raise ValueError("请等待你的回合")
        if type(action) is not dict:
            raise ValueError("请选择有效操作")
        op = action.get("op")
        if self.phase == "score":
            if action != {"op": "next"}:
                raise ValueError("请开始下一副")
            self.deal()
        elif self.phase == "bid":
            bid = action.get("bid")
            if op != "bid" or set(action) != {"op", "bid"} or type(bid) is not int or not 0 <= bid <= 13:
                raise ValueError("请叫 0 到 13 墩")
            self.bids[player-1] = bid
            self.turn = player % 4 + 1
            if None not in self.bids:
                self.phase = "play"
        else:
            card = action.get("card")
            if (op != "play" or set(action) != {"op", "card"}
                    or type(card) is not str or card not in self.legal()):
                raise ValueError("有同花须跟牌，未破黑桃不可主动领黑桃，除非只余黑桃")
            self.hands[player].remove(card)
            self.trick.append((player, card))
            self.broken |= card[1] == "S"
            self.turn = player % 4 + 1
            if len(self.trick) == 4:
                self.turn = leading(self.trick)
                self.taken[self.turn-1] += 1
                self.previous, self.trick = self.trick, []
                if sum(self.taken) == 13:
                    self.settle()
        self.moves += 1

    def settle(self):
        for i, seats in enumerate(TEAMS):
            row = score_side([self.bids[p-1] for p in seats],
                             [self.taken[p-1] for p in seats], self.bags[i])
            self.scores[i] += row["delta"]
            self.bags[i] = row["bags"]
            self.result.append(row)
        self.history.append([self.board, *self.scores])
        self.history = self.history[-6:]
        self.over = max(self.scores) >= self.target and self.scores[0] != self.scores[1]
        if self.over:
            self.phase = "over"
            self.winners = list(TEAMS[self.scores.index(max(self.scores))])
            self.turn = 0
        else:
            self.phase = "score"
            self.turn = self.dealer % 4 + 1

    def bot_action(self):
        if self.over:
            raise ValueError("本局已经结束")
        if self.phase == "score":
            return {"op": "next"}
        me = self.turn
        partner = (me + 1) % 4 + 1
        hand = self.hands[me]
        if self.phase == "bid":
            sizes = {s: sum(c[1] == s for c in hand) for s in SUITS}
            honors = sum(c[0] == "A" or (c[0] == "K" and sizes[c[1]] >= 2)
                         or (c == "QS" and sizes["S"] >= 3) for c in hand)
            bid = honors + max(0, sizes["S"] - 3)
            if bid or sizes["S"] >= 3 or "KS" in hand:
                bid = max(1, bid)
            return dict(op="bid", bid=min(13, bid))
        options = self.legal()
        lead = self.trick[0][1][1] if self.trick else None
        ordered = sorted(options, key=lambda c: strength(c, lead))
        going_nil = self.bids[me-1] == 0 and self.taken[me-1] == 0
        protecting = self.bids[partner-1] == 0 and self.taken[partner-1] == 0
        if not self.trick:
            card = ordered[0] if going_nil else max(options, key=lambda c: RANKS.index(c[0]))
        else:
            winning = [c for c in ordered if leading(self.trick + [(me, c)]) == me]
            losing = [c for c in ordered if c not in winning]
            if going_nil:
                card = losing[-1] if losing else ordered[0]
            elif (leading(self.trick) == partner and not protecting) or not winning:
                card = ordered[0]
            else:
                card = winning[0] if len(self.trick) == 3 else winning[-1]
        return dict(op="play", card=card)
