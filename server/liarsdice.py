# SPDX-License-Identifier: GPL-3.0-or-later
"""Traditional liar's dice. Plain faces (ones are not wild), one die lost per bluff."""
import random
from copy import deepcopy
from math import comb


def require(condition, message):
    if not condition:
        raise ValueError(message)


class LiarsDice:
    def __init__(self, players, host, options, seed=None):
        self.ids = [p["id"] for p in players]
        require(2 <= len(self.ids) <= 6 and self.ids == list(range(1,len(players)+1)), "人数应为 2 到 6")
        self.rng = random.Random(seed) if seed is not None else random.SystemRandom()
        self.bot_rng = random.Random(f"bot:{seed}") if seed is not None else random.SystemRandom()
        self.counts = {pid:5 for pid in self.ids}
        self.round, self.winner, self.over = 0, 0, False
        self.last, self.turn, self.log = None, 1, []
        self.roll()

    def roll(self):
        self.round += 1
        self.dice = {pid:sorted(self.rng.randint(1,6) for _ in range(v)) for pid,v in self.counts.items()}
        self.bid = None
        self.log.append(f"第 {self.round} 轮 · {self.turn} 号先叫")

    def after(self, pid):
        return next(i for i in self.ids[pid:]+self.ids[:pid] if self.counts[i])

    def act(self, pid, action):
        require(not self.over and pid in self.ids and type(action) is dict, "本局已经结束")
        require(self.counts[pid] > 0, "已出局，可继续观战")
        require(pid == self.turn, "还未轮到你")
        op = action.get("op")
        if op == "bid":
            count, face = action.get("count"), action.get("face")
            require(type(count) is int and 1 <= count <= sum(self.counts.values()) and
                    type(face) is int and 1 <= face <= 6, "叫数或点数超出范围")
            require(not self.bid or (count,face) > (self.bid["count"],self.bid["face"]), "请叫更高的数量或同数量下更大的点数")
            self.bid = dict(by=pid,count=count,face=face)
            self.log.append(f"{pid} 号 · {count} 个 {face} 点")
            self.turn = self.after(pid)
        elif op == "call":
            require(self.bid, "第一位玩家需要先叫数")
            visible = {i:lst[:] for i,lst in self.dice.items()}
            actual = sum(v.count(self.bid["face"]) for v in visible.values())
            loser = pid if actual >= self.bid["count"] else self.bid["by"]
            self.last = dict(round=self.round, by=pid, bid=dict(self.bid), actual=actual, dice=visible, loser=loser)
            self.log.append(f"{pid} 号开盅 · 实有 {actual} 个 {self.bid['face']} 点，{loser} 号失去一骰")
            self.counts[loser] -= 1
            if not self.counts[loser]:
                self.log.append(f"{loser} 号出局")
            alive = [i for i in self.ids if self.counts[i]]
            if len(alive) == 1:
                self.winner, self.over = alive[0], True
                self.log.append(f"{self.winner} 号获胜")
                return
            self.turn = loser if self.counts[loser] else self.after(loser)
            self.roll()
        else:
            raise ValueError("请选择叫数或开盅")
        self.log = self.log[-40:]

    def bot_action(self):
        # Decide only from own cup, public bid, and the number of unseen dice.
        pid = self.turn
        own = self.dice[pid]
        total = sum(self.counts.values())
        unseen = total - len(own)
        def odds(count, face):
            needed = max(0, count - own.count(face))
            return sum(comb(unseen,k) * (1/6)**k * (5/6)**(unseen-k) for k in range(needed,unseen+1))
        low = (self.bid["count"], self.bid["face"]) if self.bid else (0,0)
        options = [(odds(n,f)+self.bot_rng.random()*.12,n,f)
                   for f in range(1,7) for n in [max(1,low[0]+int(f <= low[1]))] if n <= total]
        if self.bid and (not options or odds(*low) < self.bot_rng.uniform(.18,.54)):
            return {"op":"call"}
        _,n,f = max(options)
        return {"op":"bid","count":n,"face":f}

    def view(self, pid):
        return dict(turn=self.turn,over=self.over,winner=self.winner,round=self.round,
                    counts=dict(self.counts),cup=[] if self.over else self.dice[pid][:],last=deepcopy(self.last),
                    bid=dict(self.bid) if self.bid else None,history=self.log[-24:])
