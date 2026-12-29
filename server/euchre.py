# SPDX-License-Identifier: GPL-3.0-or-later
"""Four-player, two-round North American Euchre. Only the caller can play alone."""
from copy import deepcopy
import random

SEATS = (1, 2, 3, 4)  # North, East, South, West
SUITS = "SHCD"
RANKS = "9TJQKA"
DECK = tuple(rank + suit for suit in SUITS for rank in RANKS)
SAME_COLOR = {"S": "C", "C": "S", "H": "D", "D": "H"}
TARGET = 10


def side(pid):
    return "NS" if pid % 2 else "EW"


def clockwise(pid, n=1):
    return (pid + n - 1) % 4 + 1


def effective(card, trump):
    """The left bower changes suit for *all* purposes, including following."""
    if trump and card == "J" + SAME_COLOR[trump]:
        return trump
    return card[1]


def strength(card, trump):
    if trump and card == "J" + trump:
        return 7
    if trump and card == "J" + SAME_COLOR[trump]:
        return 6
    return RANKS.index(card[0])


def winner_of(trick, trump):
    led = effective(trick[0]["card"], trump)

    def key(move):
        card = move["card"]
        suit = effective(card, trump)
        return suit == trump, suit == led, strength(card, trump)

    return max(trick, key=key)["id"]


def award(maker, taken, alone):
    """Winner, points, and reason for a finished five-trick hand."""
    if taken < 3:
        return side(clockwise(maker)), 2, "euchred"
    if taken == 5:
        return (side(maker), 4, "lone") if alone else (side(maker), 2, "march")
    return side(maker), 1, "made"


def require(test, message="此时不能这样操作"):
    if not test:
        raise ValueError(message)


class Euchre:
    def __init__(self, players, host, options, seed=None):
        require([p["id"] for p in players] == list(SEATS), "尤克牌需要四席")
        require(host in SEATS and options == {}, "请使用标准四人规则")
        self.rng = random.Random(seed)
        self.host = host
        self.scores = dict(NS=0, EW=0)
        self.over = False
        self.winners = []
        self.history = []
        self.board = 0
        self.dealer = 3  # The first rotation deals from West, North calls first.
        self._deal()

    def _deal(self):
        self.board += 1
        self.dealer = clockwise(self.dealer)
        self.turn = clockwise(self.dealer)
        deck = list(DECK)
        self.rng.shuffle(deck)
        self.hands = {pid: [] for pid in SEATS}
        for sizes in ((3, 2, 3, 2), (2, 3, 2, 3)):
            for offset, count in enumerate(sizes, 1):
                self.hands[clockwise(self.dealer, offset)].extend(deck.pop() for _ in range(count))
        self.up = deck.pop()
        self.kitty = deck  # Never projected. The fourth card joins after the call.
        self.phase = "order"
        self.trump = self.maker = self.resting = self.result = None
        self.alone = False
        self.calls, self.trick, self.log = [], [], []
        self.tricks = dict(NS=0, EW=0)

    def _next(self, pid):
        nxt = clockwise(pid)
        return clockwise(nxt) if nxt == self.resting else nxt

    def _ordered(self, pid):
        def key(card):
            suit = effective(card, self.trump)
            return suit != self.trump, SUITS.index(suit), -strength(card, self.trump)
        return sorted(self.hands[pid], key=key)

    def _legal(self, pid):
        if self.over or pid != self.turn:
            return {}
        if self.phase in ("order", "name"):
            up = self.up[1]
            return dict(suits=[up] if self.phase == "order" else [s for s in SUITS if s != up])
        if self.phase == "settled":
            return dict(next=True)
        cards = self._ordered(pid)
        if self.phase == "play" and self.trick:
            led = effective(self.trick[0]["card"], self.trump)
            cards = [c for c in cards if effective(c, self.trump) == led] or cards
        return dict(cards=cards)

    def act(self, player, action):
        require(not self.over and type(player) is int and player == self.turn, "请等到自己的回合")
        require(type(action) is dict and type(action.get("op")) is str)
        op = action["op"]
        legal = self._legal(player)
        if self.phase == "settled":
            require(action == {"op": "next"})
            self._deal()
        elif self.phase in ("order", "name"):
            if op == "pass":
                require(set(action) == {"op"})
                self.calls.append(dict(id=player, op="pass"))
                self.turn = clockwise(player)
                if len(self.calls) == 4:
                    self.phase = "name"
                    self.kitty.append(self.up)
                elif len(self.calls) == 8:
                    self._finish()
                return
            require(op == "call" and set(action) == {"op", "suit", "alone"})
            require(type(action["alone"]) is bool and action["suit"] in legal["suits"], "请选择可叫的主花色")
            self.maker, self.alone, self.trump = player, action["alone"], action["suit"]
            self.calls.append(dict(id=player, **action))
            self.resting = clockwise(player, 2) if self.alone else None
            if self.phase == "order":
                # Pickup and discard always happen, even if dealer's partner goes alone.
                self.hands[self.dealer].append(self.up)
                self.phase, self.turn = "discard", self.dealer
            else:
                self._lead()
        else:
            require(set(action) == {"op", "card"} and op == self.phase)
            card = action["card"]
            require(card in legal["cards"], "请选择自己的可用牌，有首引花色必须跟牌")
            self.hands[player].remove(card)
            if op == "discard":
                self.kitty.append(card)
                self._lead()
            else:
                self.trick.append(dict(id=player, card=card))
                self.turn = self._next(player)
                if self.turn == self.trick[0]["id"]:
                    self.turn = winner_of(self.trick, self.trump)
                    self.tricks[side(self.turn)] += 1
                    self.log.append(dict(cards=self.trick, winner=self.turn))
                    self.trick = []
                    if len(self.log) == 5:
                        self._finish()

    def _lead(self):
        self.phase, self.turn = "play", self._next(self.dealer)

    def _finish(self):
        if self.maker:
            team, points, reason = award(self.maker, self.tricks[side(self.maker)], self.alone)
            self.scores[team] += points
        else:
            team, points, reason = None, 0, "passed"
        self.result = dict(board=self.board, maker=self.maker, trump=self.trump, alone=self.alone,
                           tricks=self.tricks.copy(), side=team, points=points, reason=reason)
        self.history.append(self.result)
        self.history = self.history[-32:]  # Bound even a repeated unanimous pass.
        self.over = max(self.scores.values()) >= TARGET
        if self.over:
            self.winners = [pid for pid in SEATS if side(pid) == team]
        self.phase = "over" if self.over else "settled"
        self.turn = None if self.over else self.host

    def view(self, player):
        require(type(player) is int and player in SEATS, "无效座位")
        return deepcopy(dict(
            board=self.board, phase=self.phase, dealer=self.dealer, turn=self.turn, up=self.up,
            maker=self.maker, trump=self.trump, alone=self.alone, resting=self.resting,
            hand=self._ordered(player), counts=[len(self.hands[i]) for i in SEATS],
            legal=self._legal(player), calls=self.calls, trick=self.trick, tricks=self.tricks,
            log=self.log, scores=self.scores, target=TARGET, history=self.history,
            result=self.result, over=self.over, winners=self.winners,
        ))

    def bot_action(self):
        """Decide from the acting hand, public calls, upcard and current trick only."""
        require(not self.over)
        legal = self._legal(self.turn)
        if self.phase == "settled":
            return dict(op="next")
        if self.phase in ("order", "name"):
            own = self.hands[self.turn]
            hand = own + [self.up] if self.phase == "order" and self.turn == self.dealer else own

            def value(suit):
                return sum((1.0 + strength(c, suit) * .18) if effective(c, suit) == suit
                           else .86 if c[0] == "A" else 0 for c in hand)

            suit = max(legal["suits"], key=value)
            score = value(suit)
            limit = 4.3 if self.phase == "order" else 3.9
            if score < limit:
                return dict(op="pass")
            solo = score >= 7.3 and "J" + suit in hand
            return dict(op="call", suit=suit, alone=solo)

        cards = legal["cards"]
        trump = self.trump

        def cost(card):
            return effective(card, trump) == trump, strength(card, trump)

        choice = min(cards, key=cost)
        if self.phase == "play":
            if not self.trick:
                # Draw trump as maker when holding the right, otherwise cash an ace.
                if self.turn == self.maker and "J" + trump in cards:
                    choice = "J" + trump
                else:
                    choice = next((c for c in cards if c[0] == "A" and c[1] != trump), choice)
            elif side(winner_of(self.trick, trump)) != side(self.turn):
                winning = [c for c in cards if winner_of(
                    self.trick + [dict(id=self.turn, card=c)], trump) == self.turn]
                if winning:
                    choice = min(winning, key=cost)
        return dict(op=self.phase, card=choice)
