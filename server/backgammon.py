# SPDX-License-Identifier: GPL-3.0-or-later
"""双陆棋，标准开局，无倍数方块的单局。点位 1..24，0 为杠，25 为收子区。"""
from copy import deepcopy
import random
from typing import NamedTuple


BAR, OFF = 0, 25


class Layout(NamedTuple):
    board: tuple  # 1 号为正，2 号为负
    bar: tuple
    off: tuple


class Move(NamedTuple):
    src: int
    die: int
    dst: int
    hit: bool


START = Layout((-2, 0, 0, 0, 0, 5, 0, 3, 0, 0, 0, -5,
                5, 0, 0, 0, -3, 0, -5, 0, 0, 0, 0, 2), (0, 0), (0, 0))


def relative(pid, point):
    """互换固定点号和距本方终点的距离。仅对盘内点位调用。"""
    return point if pid == 1 else 25 - point


def pips(pos, pid):
    sign = 1 if pid == 1 else -1
    return 25 * pos.bar[pid - 1] + sum(
        relative(pid, i) * abs(n) for i, n in enumerate(pos.board, 1) if n * sign > 0)


def moves_for_die(pos, pid, die):
    """逐骰生成走法。只要杠上有子，别的棋子都不能动。"""
    sign = 1 if pid == 1 else -1
    if pos.bar[pid - 1]:
        sources, farthest = [BAR], 25
    else:
        sources = [i for i, n in enumerate(pos.board, 1) if n * sign > 0]
        farthest = max((relative(pid, i) for i in sources), default=0)
    for src in sources:
        distance = 25 if src == BAR else relative(pid, src)
        if distance <= die:
            if farthest <= 6 and (distance == die or distance == farthest):
                yield Move(src, die, OFF, False)
            continue
        dst = relative(pid, distance - die)
        occupancy = pos.board[dst - 1] * sign
        if occupancy >= -1:
            yield Move(src, die, dst, occupancy == -1)


def apply_move(pos, pid, move):
    """纯函数，仅接收已经通过检验的走法。"""
    sign = 1 if pid == 1 else -1
    board, bar, off = map(list, pos)
    if move.src == BAR:
        bar[pid - 1] -= 1
    else:
        board[move.src - 1] -= sign
    if move.dst == OFF:
        off[pid - 1] += 1
    else:
        if move.hit:
            bar[2 - pid] += 1
            board[move.dst - 1] = 0
        board[move.dst - 1] += sign
    return Layout(tuple(board), tuple(bar), tuple(off))


def spend(dice, die):
    remaining = list(dice)
    remaining.remove(die)
    return tuple(remaining)


def legal_moves(pos, pid, dice):
    """最多前看四步。先最大化可用骰数，只能用一骰时才比较点数。"""
    cache = {}

    def depth(layout, remaining):
        if not remaining:
            return 0
        key = layout, remaining
        if key in cache:
            return cache[key]
        longest = 0
        for die in dict.fromkeys(remaining):
            rest = spend(remaining, die)
            for move in moves_for_die(layout, pid, die):
                length = 1 + depth(apply_move(layout, pid, move), rest)
                longest = max(longest, length)
                if longest == len(remaining):
                    cache[key] = longest
                    return longest
        cache[key] = longest
        return longest

    best = depth(pos, dice)
    choices = []
    for die in dict.fromkeys(dice):
        rest = spend(dice, die)
        for move in moves_for_die(pos, pid, die):
            if 1 + depth(apply_move(pos, pid, move), rest) == best:
                choices.append(move)
    if best == 1:
        high = max(m.die for m in choices)
        choices = [m for m in choices if m.die == high]
    return tuple(choices)


def outcome(pos, winner):
    loser = 3 - winner
    sign = 1 if loser == 1 else -1
    trapped = pos.bar[loser - 1] or any(
        n * sign > 0 and relative(winner, i) <= 6 for i, n in enumerate(pos.board, 1))
    if pos.off[loser - 1]:
        kind, value = "single", 1
    elif trapped:
        kind, value = "backgammon", 3
    else:
        kind, value = "gammon", 2
    return dict(winner=winner, kind=kind, points=value)


class Backgammon:
    def __init__(self, players, host, options, seed=None):
        ids = [p["id"] for p in players]
        if (len(ids) != 2 or any(type(pid) is not int for pid in ids)
                or set(ids) != {1, 2} or host not in ids or options != {}):
            raise ValueError("双陆棋需要两名玩家，无额外设置")
        self.rng = random.SystemRandom() if seed is None else random.Random(seed)
        self.pos = START
        self.over, self.winner, self.winners = False, 0, []
        self.result = self.last = None
        self.history = []
        self.round, self.moves = 1, 0
        self.opening = self._pair()
        while self.opening[0] == self.opening[1]:
            self.opening = self._pair()
        self.turn = 1 if self.opening[0] > self.opening[1] else 2
        self._roll(self.opening)

    def _pair(self):
        return self.rng.randint(1, 6), self.rng.randint(1, 6)

    def _roll(self, pair):
        self.rolled = pair
        self.roll_by = self.turn
        self.dice = pair * 2 if pair[0] == pair[1] else pair
        self.last = dict(op="roll", player=self.turn, pair=list(pair))
        self._continue()

    def _continue(self):
        self.legal = legal_moves(self.pos, self.turn, self.dice)
        if self.legal:
            self.phase = "move"
        else:
            if self.dice:
                self.last["skipped"] = list(self.dice)
            self.phase, self.turn, self.dice = "roll", 3 - self.turn, ()
            self.round += 1
        self.history = (self.history + [self.last])[-6:]

    def act(self, pid, action):
        if self.over:
            raise ValueError("本局已经结束")
        if type(pid) is not int or pid != self.turn:
            raise ValueError("还没轮到你")
        if type(action) is not dict:
            raise ValueError("指令格式错误")
        if self.phase == "roll":
            if action != {"op": "roll"}:
                raise ValueError("请先掷骰")
            self._roll(self._pair())
            return
        if set(action) != {"op", "src", "die"} or action["op"] != "move":
            raise ValueError("请指定棋子起点和一枚可用骰子")
        src, die = action["src"], action["die"]
        if type(src) is not int or type(die) is not int:
            raise ValueError("点位与骰子必须是整数")
        move = next((m for m in self.legal if m.src == src and m.die == die), None)
        if not move:
            raise ValueError("请先从杠上回场，并尽量用满骰子。若只能用一枚则优先大骰")
        self.pos = apply_move(self.pos, pid, move)
        self.dice = spend(self.dice, die)
        self.moves += 1
        self.last = dict(op="move", player=pid, **move._asdict())
        if self.pos.off[pid - 1] == 15:
            self.result = outcome(self.pos, pid)
            self.over, self.phase, self.turn = True, "over", 0
            self.winner, self.winners = pid, [pid]
            self.legal = self.dice = ()
            self.history = (self.history + [self.last])[-6:]
            return
        self._continue()

    def view(self, pid):
        return dict(board=list(self.pos.board), bar=list(self.pos.bar), off=list(self.pos.off),
                    pips=[pips(self.pos, i) for i in (1, 2)], turn=self.turn, phase=self.phase,
                    opening=list(self.opening), rolled=list(self.rolled), rollBy=self.roll_by,
                    round=self.round, moves=self.moves, dice=list(self.dice),
                    legal=[m._asdict() for m in self.legal] if pid == self.turn else [],
                    last=deepcopy(self.last), history=deepcopy(self.history),
                    over=self.over, winner=self.winner, winners=self.winners.copy(),
                    result=self.result.copy() if self.result else None)

    def bot_action(self):
        if self.over:
            raise ValueError("本局已经结束")
        if self.phase == "roll":
            return {"op": "roll"}

        def priority(move):
            src, dst, pid = move.src, move.dst, self.turn
            distance = 25 if src == BAR else relative(pid, src)
            sign = 1 if pid == 1 else -1
            source = abs(self.pos.board[src - 1]) if src != BAR else 0
            target = self.pos.board[dst - 1] * sign if dst != OFF else 0
            score = (60 * (dst == OFF) + 24 * move.hit + 16 * (target == 1)
                     + 9 * (source == 1) - 10 * (source == 2) + distance)
            return score, move.die, distance

        choice = max(self.legal, key=priority)
        return dict(op="move", src=choice.src, die=choice.die)
