# SPDX-License-Identifier: GPL-3.0-or-later
"""Six-deal, play-points-only Hold'em. A new match always starts from zero history."""
from collections import Counter
from copy import deepcopy
from itertools import combinations
import random


RANKS = "23456789TJQKA"
DECK = tuple(r + s for s in "cdhs" for r in RANKS)
LABELS = ("高牌", "一对", "两对", "三条", "顺子", "同花", "葫芦", "四条", "同花顺")
STREETS = ("preflop", "flop", "turn", "river")
HANDS, START, SMALL, BIG = 6, 200, 2, 4


def score5(cards):
    """Comparable tuple with all necessary kickers. Suits never break a tie."""
    values = sorted((RANKS.index(c[0]) + 2 for c in cards), reverse=True)
    groups = sorted(((n, v) for v, n in Counter(values).items()), reverse=True)
    (n, high), (m, second), *_ = groups
    flush = len({c[1] for c in cards}) == 1
    top = 5 if values == [14, 5, 4, 3, 2] else (
        values[0] if n == 1 and values[0] - values[-1] == 4 else 0)
    if flush and top:
        return 8, top
    if n == 4:
        return 7, high, second
    if n == 3 and m == 2:
        return 6, high, second
    if flush:
        return 5, *values
    if top:
        return 4, top
    category = 3 if n == 3 else 2 if m == 2 else 1 if n == 2 else 0
    return category, *(value for _, value in groups)


def score(cards):
    return max(score5(c) for c in combinations(cards, 5))


def label(key):
    return "皇家同花顺" if key == (8, 14) else LABELS[key[0]]


def award(committed, ranks, order):
    """Build from *all* contributions. Only live seats appear in ranks.

    order starts to the button's left, including seats that have folded.
    A single live hand needs no evaluator and is never shown.
    """
    layers, refund = [], {}
    floor = 0
    for level in sorted(set(committed.values()) - {0}):
        contributors = [p for p in order if committed[p] >= level]
        amount = (level - floor) * len(contributors)
        floor = level
        if len(contributors) == 1:
            refund[contributors[0]] = amount
            continue
        eligible = [p for p in contributors if p in ranks]
        # Dead money never gives folded seats the right to win a pool.
        if not eligible:
            eligible = layers[-1]["eligible"] if layers else [p for p in order if p in ranks]
        # A folded stake must not split a pool into artificial odd fragments.
        if layers and layers[-1]["eligible"] == eligible:
            layers[-1]["amount"] += amount
        else:
            layers.append(dict(amount=amount, eligible=eligible))
    for pot in layers:
        key = max(ranks[p] for p in pot["eligible"])
        winners = [p for p in pot["eligible"] if ranks[p] == key]
        unit, odd = divmod(pot["amount"], len(winners))
        shares = {p: unit + int(i < odd) for i, p in enumerate(winners)}
        pot.update(winners=winners, awards=shares, label=label(key) if key else "无人跟注")
    return layers, refund


def require(ok, why="操作格式有误"):
    if not ok:
        raise ValueError(why)


class Poker:
    def __init__(self, players, host, options, seed=None):
        self.ids = [p["id"] for p in players]
        require(2 <= len(players) <= 6 and len(set(self.ids)) == len(players)
                and all(type(p) is int and p > 0 for p in self.ids), "需要 2 至 6 个不同的座位")
        require(host in self.ids and not options)
        self.host = host
        self.rng = random.SystemRandom() if seed is None else random.Random(seed)
        self.bot_rng = random.Random(None if seed is None else "poker.bot." + str(seed))
        self.stack = dict.fromkeys(self.ids, START)
        self.dealer = self.ids[0]
        self.hand = self.turn = self.winner = 0
        self.winners, self.history = [], []
        self.over = False
        self._deal()

    def _order(self, after):
        i = self.ids.index(after) + 1
        return self.ids[i:] + self.ids[:i]

    def _pay(self, p, chips):
        self.stack[p] -= chips
        self.bet[p] += chips
        self.put[p] += chips

    def _deal(self):
        self.hand += 1
        self.seated = [p for p in self.ids if self.stack[p] > 0]
        if self.hand > 1:
            if len(self.seated) == 2:
                # Never give a surviving big blind the big blind twice in a row.
                next_big = next(p for p in self._order(self.bb) if p in self.seated)
                self.dealer = next(p for p in self.seated if p != next_big)
            else:
                self.dealer = next(p for p in self._order(self.dealer) if p in self.seated)
        clockwise = [p for p in self._order(self.dealer) if p in self.seated]
        self.sb, self.bb = (self.dealer, clockwise[0]) if len(clockwise) == 2 else clockwise[:2]
        self.deck = list(DECK)
        self.rng.shuffle(self.deck)
        self.hole = {p: [] for p in self.ids}
        for _ in range(2):
            for p in clockwise:
                self.hole[p].append(self.deck.pop())
        self.before = self.stack.copy()
        self.board, self.folded, self.actions, self.last = [], set(), [], {}
        self.phase, self.index, self.result = "betting", 0, None
        self.put = dict.fromkeys(self.ids, 0)
        self.bet = self.put.copy()
        self.acted_at = {}
        self.target = self.increment = BIG
        for p, blind, word in ((self.sb, SMALL, "小盲"), (self.bb, BIG, "大盲")):
            self._pay(p, min(blind, self.stack[p]))
            self._record(p, word, self.bet[p])
        self._advance(self.bb)

    def _record(self, p, word, amount=0):
        move = dict(player=p, street=STREETS[self.index], word=word, amount=amount)
        self.last[p] = move
        self.actions.append(move)

    def _live(self):
        return [p for p in self.seated if p not in self.folded]

    def _advance(self, after):
        """Stop only at a real decision. No dry side pots or empty streets."""
        while True:
            live = self._live()
            active = [p for p in live if self.stack[p]]
            if len(live) == 1:
                return self._settle(live)
            if len(active) == 1:
                # A short blind/all-in may cost less than the nominal big blind.
                self.target = max(self.bet[p] for p in live if p != active[0])
            for p in self._order(after):
                if p in active and (self.bet[p] < self.target or
                                    (len(active) > 1 and p not in self.acted_at)):
                    self.turn = p
                    return
            if self.index == 3:
                return self._settle(live)
            self.index += 1
            self.deck.pop()  # burn
            self.board.extend(self.deck.pop() for _ in range(3 if self.index == 1 else 1))
            self.bet = dict.fromkeys(self.ids, 0)
            self.acted_at, self.last = {}, {}
            self.target, self.increment = 0, BIG
            after = self.dealer

    def legal(self, pid):
        if self.over or pid != self.turn:
            return {}
        if self.phase == "show":
            return {"next": True}
        due = self.target - self.bet[pid]
        cap = self.bet[pid] + self.stack[pid]
        minimum = self.target + self.increment
        # Several short all-ins can collectively reopen action. Compare against
        # the price this particular player last accepted, not the last raiser.
        reopened = pid not in self.acted_at or self.target - self.acted_at[pid] >= self.increment
        opponent = any(self.stack[q] > 0 for q in self._live() if q != pid)
        can_raise = reopened and opponent
        return {"check": due == 0, "call": min(due, self.stack[pid]), "fold": True,
                "min": minimum, "max": cap, "raise": can_raise and cap >= minimum,
                "allin": cap <= self.target or can_raise}

    def act(self, pid, action):
        require(not self.over, "这场比赛已经结束")
        require(type(pid) is int and pid == self.turn, "还没轮到你")
        require(type(action) is dict and type(action.get("op")) is str)
        op = action["op"]
        require(set(action) == ({"op", "to"} if op == "raise" else {"op"}))
        allowed = self.legal(pid)
        require(allowed.get(op) if op in ("fold", "call", "check", "allin", "raise", "next") else False,
                "当前不可执行此操作")
        if op == "next":
            self._deal()
            return
        if op == "raise":
            require(type(action["to"]) is int and allowed["min"] <= action["to"] <= allowed["max"],
                    "加注总额超出范围")
        if op == "fold":
            self.folded.add(pid)
            self._record(pid, "弃牌")
        elif op == "check":
            self._record(pid, "过牌")
        else:
            if op == "call":
                total = self.bet[pid] + allowed["call"]
            else:
                total = action["to"] if op == "raise" else allowed["max"]
            payment = total - self.bet[pid]
            raised = total > self.target
            word = "跟注" if not raised else ("加至" if self.target else "下注")
            if raised:
                self.increment = max(self.increment, total - self.target)
                self.target = total
            self._pay(pid, payment)
            self._record(pid, "全下" if not self.stack[pid] else word, total if raised else payment)
        self.acted_at[pid] = self.bet[pid]
        self._advance(pid)

    def _settle(self, live):
        show = len(live) > 1
        ranks = {p: score(self.hole[p] + self.board) if show else () for p in live}
        pots, refund = award(self.put, ranks, self._order(self.dealer))
        for p, amount in refund.items():
            self.stack[p] += amount
        for pot in pots:
            for p, chips in pot["awards"].items():
                self.stack[p] += chips
        delta = {p: self.stack[p] - self.before[p] for p in self.ids}
        self.result = dict(showdown=show, pots=pots, refund=refund, delta=delta,
                           total=sum(pot["amount"] for pot in pots), hand=self.hand)
        self.history.append(self.result)
        self.put = dict.fromkeys(self.ids, 0)
        self.bet = self.put.copy()
        self.target = 0
        self.over = self.hand == HANDS or sum(v > 0 for v in self.stack.values()) == 1
        self.phase = "over" if self.over else "show"
        if self.over:
            high = max(self.stack.values())
            self.winners = [p for p in self.ids if self.stack[p] == high]
            self.winner = self.winners[0] if len(self.winners) == 1 else 0
            self.turn = 0
        else:
            # The host can review results at their own pace. The shared room
            # controller takes over for the host if their seat becomes a bot.
            self.turn = self.host

    def view(self, pid):
        require(type(pid) is int and pid in self.ids, "座位不存在")
        players = []
        for p in self.ids:
            shown = bool(self.result and self.result["showdown"] and p in self._live())
            cards = self.hole[p] if shown or p == pid else []
            rank = label(score(cards + self.board)) if cards and len(self.board) >= 3 else ""
            players.append(dict(id=p, stack=self.stack[p], committed=self.put[p],
                                streetBet=self.bet[p], inHand=p in self.seated,
                                folded=p in self.folded, shown=shown, cards=cards, rank=rank,
                                allin=not self.result and p in self._live() and self.stack[p] == 0,
                                last=self.last.get(p)))
        return deepcopy(dict(hand=self.hand, limit=HANDS, phase=self.phase,
                             dealer=self.dealer, sb=self.sb, bb=self.bb, small=SMALL, big=BIG,
                             street=STREETS[self.index], turn=self.turn, board=self.board,
                             players=players, pot=sum(self.put.values()), target=self.target,
                             legal=self.legal(pid), result=self.result, actions=self.actions[-48:],
                             history=self.history[:-1] if self.result else self.history,
                             over=self.over, winner=self.winner, winners=self.winners))

    def bot_action(self):
        require(not self.over, "这场比赛已经结束")
        p = self.turn
        options = self.legal(p)
        if options.get("next"):
            return {"op": "next"}
        # Only own cards, public information and an independent random stream.
        a, b = self.hole[p]
        if self.board:
            strength = min(.94, .18 + score(self.hole[p] + self.board)[0] * .16)
        else:
            strength = .14 + (RANKS.index(a[0]) + RANKS.index(b[0])) / 50
            strength += .25 if a[0] == b[0] else .07 if a[1] == b[1] else 0
        pot = sum(self.put.values())
        price = options["call"]
        risk = price / max(pot + price, 1)
        roll = self.bot_rng.random()
        if options["raise"] and roll < strength ** 2 * .39 and price <= 24:
            to = max(options["min"], self.target + (pot + price) // 3)
            return {"op": "raise", "to": min(to, options["max"])}
        if options["check"]:
            return {"op": "check"}
        if strength + .28 * (1 - roll) < risk + .14:
            return {"op": "fold"}
        return {"op": "call"}
