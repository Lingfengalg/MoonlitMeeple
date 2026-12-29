# SPDX-License-Identifier: GPL-3.0-or-later
"""Two-player six-card cribbage. All cards, scoring and turns live here."""
from collections import Counter
from copy import deepcopy
from itertools import combinations
from random import Random

RANKS = "A23456789TJQK"
SUITS = "CDHS"
DECK = tuple(rank+suit for rank in RANKS for suit in SUITS)
RANK = {card: RANKS.index(card[0])+1 for card in DECK}
PIP = {card: min(10, rank) for card, rank in RANK.items()}
GOAL = 121


def _check(condition, msg):
    if not condition:
        raise ValueError(msg)


def _label(card):
    return "♣♦♥♠"[SUITS.index(card[1])] + ("10" if card[0] == "T" else card[0])


def _total(parts):
    return sum(parts.values())


def hand_points(cards, starter, crib=False):
    """Return independent scoring categories for four kept cards and a starter."""
    five = [*cards, starter]
    ranks = [RANK[c] for c in five]
    pips = [PIP[c] for c in five]
    result = {}
    fifs = sum(sum(subset) == 15 for n in range(2, 6) for subset in combinations(pips, n))
    if fifs:
        result["十五"] = 2*fifs
    pairs = sum(n*(n-1) for n in Counter(ranks).values())
    if pairs:
        result["对子"] = pairs
    # Each distinct choice of physical cards counts once. Only maximal runs
    # score, so a double run of four cannot also earn its sub-runs of three.
    for n in (5, 4, 3):
        runs = sum(len(set(run)) == n and max(run)-min(run) == n-1
                   for run in combinations(ranks, n))
        if runs:
            result["顺子"] = runs*n
            break
    if all(c[1] == cards[0][1] for c in cards):
        if starter[1] == cards[0][1]:
            result["同花"] = 5
        elif not crib:
            result["同花"] = 4
    if "J"+starter[1] in cards:
        result["同花 J"] = 1
    return result


def peg_points(sequence):
    """Points earned by appending the last card to this uninterrupted count."""
    total = sum(PIP[c] for c in sequence)
    result = {}
    if total in (15, 31):
        result["十五" if total == 15 else "三十一"] = 2
    ranks = [RANK[c] for c in sequence]
    same = 1
    for r in reversed(ranks[:-1]):
        if r != ranks[-1]:
            break
        same += 1
    if same > 1:
        result[{2: "对子", 3: "三张同点", 4: "四张同点"}[same]] = same*(same-1)
    else:
        for n in range(len(ranks), 2, -1):
            tail = ranks[-n:]
            if len(set(tail)) == n and max(tail)-min(tail) == n-1:
                result["顺子"] = n
                break
    return result


class Cribbage:
    """Card strings are rank then suit, e.g. TC (ten of clubs), AH (ace of hearts)."""

    def __init__(self, players, host, options, seed=None):
        _check(len(players) == 2 and {p["id"] for p in players} == {1, 2}, "克里比奇需要两位玩家")
        self.rng = Random(seed)
        self.dealer = self.rng.choice((1, 2))
        self.scores, self.previous = [0, 0], [0, 0]
        self.winner, self.over, self.hand_no = 0, False, 0
        self.history = []
        self._deal()

    def _note(self, text):
        self.message = text
        self.history.append(text)
        del self.history[:-40]

    def _deal(self):
        self.hand_no += 1
        self.phase = "discard"
        self.turn = 3-self.dealer
        deck = list(DECK)
        self.rng.shuffle(deck)
        self.hands = {self.turn: sorted(deck[:12:2], key=RANK.get),
                      self.dealer: sorted(deck[1:12:2], key=RANK.get)}
        self.stock = deck[12:]
        self.thrown = {1: [], 2: []}
        self.kept = {}
        self.starter = None
        self.pile, self.last_pile, self.summary, self.ready = [], [], [], []
        self.count = 0
        self._note(f"第 {self.hand_no} 副 · {self.dealer} 号坐庄，双方各送两张牌入摇篮")

    def _give(self, pid, parts, event):
        n = _total(parts)
        if n:
            i = pid-1
            self.previous[i] = self.scores[i]
            self.scores[i] = min(GOAL, self.scores[i] + n)
            details = "、".join(f"{k} +{v}" for k, v in parts.items())
            event += " · " + details
        self._note(event)
        if self.scores[pid-1] == GOAL:
            self._finish(pid, f"{pid} 号先到 {GOAL} 分，赢得本局")
        return self.over

    def _finish(self, winner, reason):
        self.over, self.winner, self.phase = True, winner, "end"
        self._note(reason)

    def _discard(self, pid, action):
        cards = action.get("cards")
        _check(type(cards) is list and len(cards) == 2 and
               all(type(c) is str and c in self.hands[pid] for c in cards) and cards[0] != cards[1],
               "请从自己的手牌中选择两张不同的牌")
        self.thrown[pid] = cards.copy()
        self.hands[pid] = [c for c in self.hands[pid] if c not in cards]
        self.kept[pid] = self.hands[pid].copy()
        self.turn = 3-pid
        if len(self.kept) == 2:
            self.phase = "cut"
            self._note(f"摇篮已齐 · {self.turn} 号切取公共底牌")
        else:
            self._note(f"{pid} 号已送两张暗牌入摇篮")

    def _cut(self, pid, action):
        at = action.get("at", 20)
        _check(type(at) is int and 4 <= at <= len(self.stock)-4, "切牌位置应在第 4 至 36 张之间")
        self.starter = self.stock[at]
        self.phase = "peg"
        bonus = {"翻 J": 2} if self.starter[0] == "J" else {}
        self._give(self.dealer, bonus, f"{pid} 号切出 {_label(self.starter)}，{self.dealer} 号为庄家")

    def _legal(self, pid):
        return [c for c in self.hands[pid] if self.count+PIP[c] <= 31]

    def _play(self, pid, action):
        card = action.get("card")
        _check(type(card) is str and card in self.hands[pid], "这张牌不在你的手中")
        _check(self.count+PIP[card] <= 31, "合计不能超过 31 点")
        self.hands[pid].remove(card)
        self.pile.append(dict(pid=pid, card=card))
        self.count += PIP[card]
        parts = peg_points([step["card"] for step in self.pile])
        other = 3-pid
        theirs, mine = self._legal(other), self._legal(pid)
        closed = not theirs and not mine
        if closed and self.count != 31:
            parts["末张"] = 1
        event = f"{pid} 号打出 {_label(card)}，合计 {self.count}"
        if not theirs and mine:
            event += f"，{other} 号无牌可接"
        if self._give(pid, parts, event):
            return
        if closed:
            self.last_pile, self.pile, self.count = self.pile, [], 0
            if not self.hands[1] and not self.hands[2]:
                self._show()
                return
            self.turn = other if self.hands[other] else pid
        else:
            self.turn = other if theirs else pid

    def _show(self):
        self.phase = "show"
        self.turn = 3-self.dealer
        crib = self.thrown[1]+self.thrown[2]
        for owner, cards, is_crib in ((self.turn, self.kept[self.turn], False),
                                      (self.dealer, self.kept[self.dealer], False),
                                      (self.dealer, crib, True)):
            parts = hand_points(cards, self.starter, is_crib)
            value = _total(parts)
            # Sorting prevents the crib reveal from exposing an artificial
            # ordering based on which seat discarded each individual card.
            self.summary.append(dict(pid=owner, crib=is_crib, cards=sorted(cards, key=RANK.get),
                                     parts=parts, points=value))
            label = "摇篮" if is_crib else "手牌"
            if self._give(owner, parts, f"{owner} 号{label}得 {value} 分"):
                return
        self._note(f"第 {self.hand_no} 副结算 · 双方确认后换庄")

    def act(self, pid, action):
        _check(not self.over, "本局已经结束")
        _check(type(pid) is int and pid in (1, 2) and isinstance(action, dict), "无效玩家或动作")
        op = action.get("op")
        if op == "resign":
            return self._finish(3-pid, f"{pid} 号认输，{3-pid} 号获胜")
        _check(pid == self.turn, "还未轮到你")
        if self.phase == "discard" and op == "discard":
            self._discard(pid, action)
        elif self.phase == "cut" and op == "cut":
            self._cut(pid, action)
        elif self.phase == "peg" and op == "play":
            self._play(pid, action)
        elif self.phase == "show" and op == "next":
            self.ready.append(pid)
            if len(self.ready) == 2:
                self.dealer = 3-self.dealer
                self._deal()
            else:
                self.turn = 3-pid
                self._note(f"{pid} 号已确认，等待 {self.turn} 号换庄")
        else:
            raise ValueError("当前阶段不能执行该操作")

    def view(self, pid):
        viewer = pid if type(pid) is int and pid in (1, 2) else 0
        # This allow-list is also used for reconnects. Never serialize the
        # stock, another seat's unplayed cards, or hidden crib contents.
        return dict(turn=self.turn, winner=self.winner, over=self.over, phase=self.phase,
                    dealer=self.dealer, handNo=self.hand_no, goal=GOAL, scores=self.scores.copy(),
                    previous=self.previous.copy(), counts=[len(self.hands[i]) for i in (1, 2)],
                    hand=self.hands.get(viewer, []).copy(), discarded=self.thrown.get(viewer, []).copy(),
                    cribCount=sum(len(c) for c in self.thrown.values()), starter=self.starter,
                    legal=self._legal(viewer) if self.phase == "peg" and self.turn == viewer else [],
                    count=self.count, pile=deepcopy(self.pile), lastPile=deepcopy(self.last_pile),
                    summary=deepcopy(self.summary), ready=self.ready.copy(), message=self.message,
                    history=self.history.copy())

    def bot_action(self):
        """Use the acting seat's cards and public state only."""
        _check(not self.over, "本局已经结束")
        pid = self.turn
        hand = self.hands[pid]
        if self.phase == "discard":
            unknown = [c for c in DECK if c not in hand]
            def merit(pair):
                kept = [c for c in hand if c not in pair]
                expectation = sum(_total(hand_points(kept, c)) for c in unknown) / len(unknown)
                gift = 2*(pair[0][0] == pair[1][0]) + 2*(sum(PIP[c] for c in pair) == 15)
                gift += sum(PIP[c] == 5 for c in pair)
                return expectation + (.65 if self.dealer == pid else -.65)*gift
            best = max(combinations(hand, 2), key=merit)
            return dict(op="discard", cards=list(best))
        if self.phase == "cut":
            return dict(op="cut", at=20)
        if self.phase == "show":
            return dict(op="next")
        def evaluate(card):
            score = _total(peg_points([p["card"] for p in self.pile]+[card]))
            return score, self.count+PIP[card] not in (5, 21), PIP[card]
        return dict(op="play", card=max(self._legal(pid), key=evaluate))
