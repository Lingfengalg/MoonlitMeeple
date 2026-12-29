# SPDX-License-Identifier: GPL-3.0-or-later
"""拾星 · 尼姆。服务端持有局面，浏览器只提交一堆和取走数量。"""

INITIAL = (1, 3, 5, 7)


def best_move(piles, misere):
    """返回合法的 (堆索引, 数量)，有必胜走法时优先选择它。"""
    large = [i for i, size in enumerate(piles) if size > 1]
    if misere and len(large) == 1:
        # 反常玩法进入全单颗的残局时，给对手留下奇数颗。
        i = large[0]
        leave = 1 if piles.count(1) % 2 == 0 else 0
        return i, piles[i] - leave

    total = 0
    for size in piles:
        total ^= size
    for i, size in enumerate(piles):
        remaining = size ^ total
        if remaining < size:
            return i, size - remaining

    # 没有必胜着，或只剩偶数个单颗堆，固定取一颗，便于复验。
    return piles.index(max(piles)), 1


class Nim:
    def __init__(self, players, host, options, seed=None):
        ids = [p["id"] for p in players]
        if (len(ids) != 2 or any(type(i) is not int for i in ids)
                or set(ids) != {1, 2} or host not in ids):
            raise ValueError("需要两个座位")
        if (type(options) is not dict or set(options) - {"misere"}
                or type(options.get("misere", False)) is not bool):
            raise ValueError("请选择正常或反常玩法")
        self.misere = options.get("misere", False)
        self.piles = list(INITIAL)
        self.turn = 1
        self.moves = self.winner = 0
        self.last = None
        self.over = False
        self.winners = []

    def view(self, pid):
        # 完全信息游戏。返回快照，外部修改不会污染房间。
        return dict(piles=self.piles.copy(), misere=self.misere, turn=self.turn,
                    moves=self.moves, last=self.last.copy() if self.last else None,
                    over=self.over, winner=self.winner, winners=self.winners.copy())

    def act(self, pid, action):
        if self.over:
            raise ValueError("本局已经结束")
        if type(pid) is not int or pid != self.turn:
            raise ValueError("还没轮到你")
        if (type(action) is not dict or set(action) != {"op", "pile", "count"}
                or action["op"] != "take"):
            raise ValueError("每次只能从一堆取石")
        pile, count = action["pile"], action["count"]
        if type(pile) is not int or not 0 <= pile < len(self.piles):
            raise ValueError("请指定一堆星石")
        if type(count) is not int or not 1 <= count <= self.piles[pile]:
            raise ValueError("至少取一颗，且不能超过这一堆的余量")

        self.piles[pile] -= count
        self.moves += 1
        self.last = dict(player=pid, pile=pile, count=count)
        self.turn = 3 - pid
        if not any(self.piles):
            self.over = True
            self.winner = self.turn if self.misere else pid
            self.winners = [self.winner]
            self.turn = 0

    def bot_action(self):
        if self.over:
            raise ValueError("本局已经结束")
        pile, count = best_move(self.piles, self.misere)
        return dict(op="take", pile=pile, count=count)
