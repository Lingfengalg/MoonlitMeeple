# SPDX-License-Identifier: GPL-3.0-or-later
"""Four-board contract bridge. Each side accumulates duplicate-style raw points."""
from collections import Counter
from copy import deepcopy
import random


SEATS = (1, 2, 3, 4)       # North, East, South, West
SIDES = ("NS", "EW")
RANKS = "23456789TJQKA"
SUITS = "CDHS"
DECK = tuple(rank + suit for suit in SUITS for rank in RANKS)
BIDS = tuple(str(level) + suit for level in range(1, 8) for suit in "CDHSN")
VUL = ((), ("NS",), ("EW",), ("NS", "EW"))


def side(pid):
    return "NS" if pid in (1, 3) else "EW"


def clockwise(pid, steps=1):
    return (pid - 1 + steps) % 4 + 1


def strength(card):
    return RANKS.index(card[0])


def sorted_hand(hand):
    return sorted(hand, key=lambda c: ("SHCD".index(c[1]), -strength(c)))


def winner_of(trick, trump):
    """The first suit is led. Non-trump discards cannot win, even with an ace."""
    led = trick[0]["card"][1]
    def key(move):
        card = move["card"]
        return card[1] == trump, card[1] == led, strength(card)
    return max(trick, key=key)["id"]


def points(bid, multiplier, vulnerable, taken):
    """Positive to declarer's side, negative to defense. Bonuses are itemized."""
    level, strain = int(bid[0]), bid[1]
    delta = taken - (6 + level)
    parts = dict(contract=0, bonus=0, slam=0, double=0, over=0, penalty=0)
    if delta < 0:
        down = -delta
        if multiplier == 1:
            penalty = down * (100 if vulnerable else 50)
        else:
            if vulnerable:
                penalty = 200 + 300 * (down - 1)
            else:
                penalty = 100 + 200 * min(2, down - 1) + 300 * max(0, down - 3)
            penalty *= multiplier // 2
        parts["penalty"] = -penalty
    else:
        unit = 20 if strain in "CD" else 30
        parts["contract"] = (unit * level + (10 if strain == "N" else 0)) * multiplier
        parts["bonus"] = (500 if vulnerable else 300) if parts["contract"] >= 100 else 50
        if level == 6:
            parts["slam"] = 750 if vulnerable else 500
        if level == 7:
            parts["slam"] = 1500 if vulnerable else 1000
        if multiplier > 1:
            parts["double"] = 50 * (multiplier // 2)
            parts["over"] = delta * (200 if vulnerable else 100) * (multiplier // 2)
        else:
            parts["over"] = unit * delta
    return sum(parts.values()), parts


def require(ok, message="操作格式有误"):
    if not ok:
        raise ValueError(message)


class Bridge:
    def __init__(self, players, host, options, seed=None):
        ids = [p["id"] for p in players]
        require(len(ids) == 4 and all(type(p) is int for p in ids) and set(ids) == set(SEATS),
                "桥牌需要北、东、南、西四个座位")
        require(host in SEATS and not options)
        self.host = host
        self.rng = random.SystemRandom() if seed is None else random.Random(seed)
        self.board = self.winner = 0
        self.over = False
        self.winners, self.history = [], []
        self.scores = dict.fromkeys(SIDES, 0)
        self._deal()

    def _deal(self):
        self.board += 1
        self.dealer = self.board
        deck = list(DECK)
        self.rng.shuffle(deck)
        self.hands = {p: sorted_hand(deck[(p - self.dealer - 1) % 4::4]) for p in SEATS}
        self.vulnerable = {s: s in VUL[self.board - 1] for s in SIDES}
        self.turn = self.next_seat = self.dealer
        self.phase = "auction"
        self.auction = []
        self.passes = self.declarer = self.dummy = 0
        self.exposed = False
        self.contract = self.result = None
        self.trick, self.log = [], []
        self.tricks = dict.fromkeys(SIDES, 0)

    def legal(self, pid):
        if self.over or self.turn != pid:
            return {}
        if self.phase == "show":
            return {"next": True}
        if self.phase == "auction":
            last = self.contract
            low = BIDS.index(last["bid"]) + 1 if last else 0
            return {"pass": True, "bids": list(BIDS[low:]),
                    "double": bool(last and last["multiplier"] == 1 and side(pid) != last["side"]),
                    "redouble": bool(last and last["multiplier"] == 2 and side(pid) == last["side"])}
        cards = self.hands[self.next_seat]
        if self.trick:
            suited = [card for card in cards if card[1] == self.trick[0]["card"][1]]
            if suited:
                cards = suited
        return {"cards": cards.copy()}

    def act(self, pid, action):
        require(not self.over, "比赛已经结束")
        require(type(pid) is int and pid == self.turn, "请等待本人行动，明手由庄家出牌")
        require(type(action) is dict and type(action.get("op")) is str)
        legal = self.legal(pid)
        op = action["op"]
        if op == "bid":
            require(set(action) == {"op", "bid"} and type(action["bid"]) is str
                    and action["bid"] in legal.get("bids", ()), "叫品必须高于当前定约")
        elif op == "play":
            require(set(action) == {"op", "card"} and type(action["card"]) is str
                    and action["card"] in legal.get("cards", ()), "请从当前牌手选择合法牌并跟随首引花色")
            self._play(action["card"])
            return
        else:
            require(set(action) == {"op"} and op in ("pass", "double", "redouble", "next")
                    and legal.get(op), "当前不能这样行动")
            if op == "next":
                self._deal()
                return
        self.auction.append(dict(id=pid, **action))
        self.passes = self.passes + 1 if op == "pass" else 0
        if op == "bid":
            bid = action["bid"]
            self.contract = dict(bid=bid, bidder=pid, strain=bid[1], level=int(bid[0]),
                                 target=6 + int(bid[0]), multiplier=1, side=side(pid),
                                 vulnerable=self.vulnerable[side(pid)])
        elif op in ("double", "redouble"):
            self.contract["multiplier"] = 2 if op == "double" else 4
        if not self.contract and self.passes == 4:
            return self._settle()
        if self.contract and self.passes == 3:
            contract = self.contract
            self.declarer = next(m["id"] for m in self.auction if m["op"] == "bid"
                                 and m["bid"][1] == contract["strain"]
                                 and side(m["id"]) == contract["side"])
            self.dummy = clockwise(self.declarer, 2)
            self.phase = "play"
            self.next_seat = self.turn = clockwise(self.declarer)
            return
        self.turn = self.next_seat = clockwise(pid)

    def _play(self, card):
        seat = self.next_seat
        self.hands[seat].remove(card)
        self.trick.append({"id": seat, "card": card})
        self.exposed = True
        if len(self.trick) == 4:
            winner = winner_of(self.trick, self.contract["strain"])
            self.tricks[side(winner)] += 1
            self.log.append(dict(number=len(self.log) + 1, winner=winner,
                                 leader=self.trick[0]["id"], cards=self.trick))
            self.trick = []
            if len(self.log) == 13:
                return self._settle()
            self.next_seat = winner
        else:
            self.next_seat = clockwise(seat)
        self.turn = self.declarer if self.next_seat == self.dummy else self.next_seat

    def _settle(self):
        award_to, value, breakdown, diff = None, 0, {}, 0
        if self.contract:
            c = self.contract
            taken = self.tricks[c["side"]]
            diff = taken - c["target"]
            value, breakdown = points(c["bid"], c["multiplier"], c["vulnerable"], taken)
            award_to = c["side"] if value > 0 else side(clockwise(self.declarer))
            self.scores[award_to] += abs(value)
        self.result = dict(board=self.board, passed=not self.contract, dealer=self.dealer,
                           declarer=self.declarer, contract=self.contract, tricks=self.tricks,
                           delta=diff, side=award_to, points=abs(value), breakdown=breakdown)
        self.history.append(self.result)
        self.over = self.board == 4
        self.next_seat = 0
        self.turn = 0 if self.over else self.host
        self.phase = "over" if self.over else "show"
        if self.over:
            best = max(self.scores.values())
            self.winners = [p for p in SEATS if self.scores[side(p)] == best]
            self.winner = self.winners[0] if len(self.winners) == 2 else 0

    def view(self, pid):
        require(type(pid) is int and pid in SEATS, "座位不存在")
        rows = [dict(id=p, count=len(self.hands[p]), cards=self.hands[p]
                     if p == pid or (self.exposed and p == self.dummy) else []) for p in SEATS]
        return deepcopy(dict(board=self.board, dealer=self.dealer, vulnerable=self.vulnerable,
                             phase=self.phase, turn=self.turn, nextSeat=self.next_seat, players=rows,
                             contract=self.contract, auction=self.auction, declarer=self.declarer,
                             dummy=self.dummy, exposed=self.exposed, trick=self.trick,
                             lastTrick=self.log[-1] if self.log else None, log=self.log,
                             tricks=self.tricks, legal=self.legal(pid), scores=self.scores,
                             result=self.result, history=self.history[:-1] if self.result else self.history,
                             over=self.over, winner=self.winner, winners=self.winners))

    def _bot_bid(self, legal):
        """Small natural bidding heuristic. No partner's or opponents' cards."""
        pid = self.turn
        hand = self.hands[pid]
        hcp = sum({"A": 4, "K": 3, "Q": 2, "J": 1}.get(c[0], 0) for c in hand)
        lengths = Counter(c[1] for c in hand)
        balanced = sorted(lengths.values()) in ([3, 3, 3, 4], [2, 3, 4, 4], [2, 3, 3, 5])
        long = max("SHDC", key=lambda s: lengths[s])
        opening = long if lengths[long] >= 5 else ("D" if lengths["D"] > lengths["C"] else "C")
        already = any(m["id"] == pid and m["op"] != "pass" for m in self.auction)
        candidate = None
        c = self.contract
        if not c:
            if hcp >= 20 and balanced:
                candidate = "2N"
            elif 15 <= hcp <= 17 and balanced:
                candidate = "1N"
            elif hcp >= 12 or (hcp >= 10 and lengths[long] >= 6):
                candidate = "1" + opening
        elif not already:
            if c["side"] == side(pid):
                if legal["redouble"] and hcp >= 14:
                    return {"op": "redouble"}
                if c["strain"] == "N" and hcp >= (6 if c["level"] == 2 else 10):
                    candidate = "3N"
                elif c["strain"] in "SH" and lengths[c["strain"]] >= 3 and hcp >= 7:
                    candidate = ("4" if hcp >= 12 else "2") + c["strain"]
                elif hcp >= 13 and balanced:
                    candidate = "3N"
                elif hcp >= 7 and c["level"] == 1:
                    candidate = "1" + long if long in "SH" and lengths[long] >= 4 else "1N"
                    if candidate not in legal["bids"]:
                        candidate = "1N"
            elif legal["double"] and hcp >= 17 and c["level"] <= 2:
                return {"op": "double"}
            elif hcp >= 12 and lengths[long] >= 5:
                candidate = next((b for b in legal["bids"] if b[1] == long and b[0] in "12"), None)
        return {"op": "bid", "bid": candidate} if candidate in legal["bids"] else {"op": "pass"}

    def bot_action(self):
        require(not self.over, "比赛已经结束")
        legal = self.legal(self.turn)
        if self.phase == "show":
            return {"op": "next"}
        if self.phase == "auction":
            return self._bot_bid(legal)
        seat, cards = self.next_seat, legal["cards"]
        trump = self.contract["strain"]
        if not self.trick:
            lengths = Counter(c[1] for c in cards)
            longest = max("SHDC", key=lambda s: lengths[s])
            card = max((c for c in cards if c[1] == longest), key=strength)
        else:
            partner_wins = side(winner_of(self.trick, trump)) == side(seat)
            possible = [] if partner_wins else [
                c for c in cards if winner_of(self.trick + [dict(id=seat, card=c)], trump) == seat]
            card = min(possible or cards, key=lambda c: (c[1] == trump, strength(c)))
        return {"op": "play", "card": card}
