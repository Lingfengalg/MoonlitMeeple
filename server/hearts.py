# SPDX-License-Identifier: GPL-3.0-or-later
"""Traditional four-seat Hearts with private simultaneous exchange and no trumps."""
from copy import deepcopy
import random

SEATS = (1, 2, 3, 4)  # North, East, South, West, clockwise
RANKS = "23456789TJQKA"
SUITS = "SCDH"
DECK = tuple(rank + suit for suit in SUITS for rank in RANKS)
DIRECTIONS = ("left", "right", "across", "hold")
STEPS = dict(left=1, right=-1, across=2, hold=0)
TARGET = 100


def require(valid, message="当前不能这样操作"):
    if not valid:
        raise ValueError(message)


def clockwise(seat, step=1):
    return (seat - 1 + step) % 4 + 1


def rank(card):
    return RANKS.index(card[0])


def points(card):
    return 13 if card == "QS" else int(card[1] == "H")


def trick_winner(leader, cards):
    led = cards[0][1]
    return clockwise(leader, max((i for i, c in enumerate(cards) if c[1] == led),
                                 key=lambda i: rank(cards[i])))


def allowed(hand, trick, opening, broken):
    """Follow suit before considering restrictions on point discards or leads."""
    if trick:
        follow = [c for c in hand if c[1] == trick[0][1]]
        if follow:
            return follow
        if opening:
            return [c for c in hand if not points(c)] or hand[:]
    elif opening:
        return ["2C"]
    elif not broken:
        return [c for c in hand if c[1] != "H"] or hand[:]
    return hand[:]


def award(taken):
    if 26 in taken:
        return [0 if n == 26 else 26 for n in taken], taken.index(26) + 1
    return taken[:], None


class Hearts:
    def __init__(self, players, host, options, seed=None):
        require(len(players) == 4 and all(type(p.get("id")) is int and p["id"] == i
                                          for i, p in enumerate(players, 1)), "红心大战需要四席")
        require(type(host) is int and host in SEATS and options == {}, "请使用标准四人规则")
        self.rng = random.Random(seed)
        self.host = host
        self.scores = [0] * 4
        self.history = []
        self.board = 0
        self.over = False
        self.winners = []
        self._deal()

    def _deal(self):
        self.board += 1
        self.direction = DIRECTIONS[(self.board - 1) % 4]
        deck = list(DECK)
        self.rng.shuffle(deck)
        self.hands = {pid: sorted(deck[pid-1::4], key=DECK.index) for pid in SEATS}
        self.sent, self.received = {}, {}
        self.phase, self.turn = "pass", 1
        self.trick, self.log = [], []
        self.taken = [0] * 4
        self.broken = False
        self.leader = self.result = None
        if self.direction == "hold":
            self._start_play()

    def _start_play(self):
        if self.direction != "hold":
            # Nothing is revealed or moved until all four original hands have committed.
            for pid in SEATS:
                other = clockwise(pid, STEPS[self.direction])
                self.received[other] = self.sent[pid][:]
            for pid in SEATS:
                keep = [c for c in self.hands[pid] if c not in self.sent[pid]]
                self.hands[pid] = sorted(keep + self.received[pid], key=DECK.index)
        self.phase = "play"
        self.turn = self.leader = next(i for i in SEATS if "2C" in self.hands[i])

    def _legal(self, pid):
        if self.over or pid != self.turn:
            return {}
        if self.phase == "pass":
            return dict(count=3)
        if self.phase == "settled":
            return dict(next=True)
        return dict(cards=allowed(self.hands[pid], self.trick, not self.log, self.broken))

    def act(self, player, action):
        require(not self.over and type(player) is int and player == self.turn, "还没轮到你")
        require(type(action) is dict and type(action.get("op")) is str)
        op = action["op"]
        if self.phase == "settled":
            require(action == {"op": "next"})
            self._deal()
            return
        if self.phase == "pass":
            require(op == "pass" and set(action) == {"op", "cards"})
            cards = action["cards"]
            require(type(cards) is list and len(cards) == 3 and
                    all(type(c) is str and c in self.hands[player] for c in cards) and
                    len(set(cards)) == 3, "请选择三张不同的手牌")
            self.sent[player] = sorted(cards, key=DECK.index)
            if len(self.sent) == 4:
                self._start_play()
            else:
                self.turn = clockwise(player)
            return
        require(op == "play" and set(action) == {"op", "card"})
        card = action["card"]
        require(type(card) is str and card in self._legal(player)["cards"], "请遵守首墩、破心和跟牌规则")
        self.hands[player].remove(card)
        self.trick.append(card)
        if card[1] == "H":
            self.broken = True
        if len(self.trick) < 4:
            self.turn = clockwise(player)
            return
        winner = trick_winner(self.leader, self.trick)
        cost = sum(map(points, self.trick))
        self.taken[winner - 1] += cost
        # Compact public ledger. Subsequent seats are implicit in clockwise order.
        self.log.append([self.leader, self.trick, winner, cost])
        self.trick = []
        self.leader = self.turn = winner
        if len(self.log) == 13:
            self._settle()

    def _settle(self):
        delta, moon = award(self.taken)
        self.scores = [n + d for n, d in zip(self.scores, delta)]
        low = min(self.scores)
        tied = max(self.scores) >= TARGET and self.scores.count(low) > 1
        self.over = max(self.scores) >= TARGET and not tied
        if self.over:
            self.winners = [self.scores.index(low) + 1]
        self.result = dict(delta=delta, moon=moon, tied=tied)
        self.history.append([self.board, delta, moon])
        self.history = self.history[-16:]
        self.phase = "over" if self.over else "settled"
        self.turn = None if self.over else self.host

    def view(self, player):
        require(type(player) is int and player in SEATS, "无效座位")
        return deepcopy(dict(
            board=self.board, phase=self.phase, turn=self.turn, direction=self.direction,
            ready=len(self.sent), sent=self.sent.get(player, []), received=self.received.get(player, []),
            hand=self.hands[player], counts=[len(self.hands[i]) for i in SEATS], legal=self._legal(player),
            leader=self.leader, trick=self.trick, log=self.log, broken=self.broken, taken=self.taken,
            scores=self.scores, target=TARGET, result=self.result, history=self.history,
            over=self.over, winners=self.winners,
        ))

    def bot_action(self):
        """Use only this seat's legal hand, the public trick and the public ledger."""
        require(not self.over)
        if self.phase == "settled":
            return dict(op="next")
        if self.phase == "pass":
            hand = self.hands[self.turn]
            cards = sorted(hand, key=lambda c: (c in ("QS", "KS", "AS"), rank(c),
                           -sum(x[1] == c[1] for x in hand)), reverse=True)[:3]
            return dict(op="pass", cards=cards)
        cards = self._legal(self.turn)["cards"]
        if not self.trick:
            card = min(cards, key=lambda c: (points(c), rank(c)))
        elif cards[0][1] != self.trick[0][1]:
            card = max(cards, key=lambda c: (points(c), rank(c)))
        else:
            high = max(rank(c) for c in self.trick if c[1] == self.trick[0][1])
            duck = [c for c in cards if rank(c) < high]
            safe = [c for c in cards if not points(c)]
            if "QS" in duck:
                card = "QS"
            elif len(self.trick) == 3 and not any(map(points, self.trick)) and safe:
                card = max(safe, key=rank)
            elif duck:
                card = max(duck, key=rank)
            else:
                card = min(safe or cards, key=rank)
        return dict(op="play", card=card)
