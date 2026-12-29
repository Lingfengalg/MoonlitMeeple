# SPDX-License-Identifier: GPL-3.0-or-later
"""鹭洲 · An original, public-information game of habitat and shifting tides."""
from copy import deepcopy
from random import Random


HABITATS = ("芦荡", "泥滩", "水湾")
# The pairs are stylized game objectives, not biological claims.
BIRDS = (("白鹭", 0, 1), ("反嘴鹬", 1, 2), ("翠鸟", 2, 0))
ROUNDS = 8
DIRECTIONS = ((1, 0), (1, -1), (0, -1), (-1, 0), (-1, 1), (0, 1))
AXES = tuple((q, r) for r in range(-3, 4) for q in range(-3, 4) if abs(q+r) <= 3)
INDEX = {xy: k for k, xy in enumerate(AXES)}
RINGS = tuple(max(abs(q), abs(r), abs(q+r)) for q, r in AXES)
NEIGHBORS = tuple(tuple(INDEX[q+dq, r+dr] for dq, dr in DIRECTIONS if (q+dq, r+dr) in INDEX)
                  for q, r in AXES)
# Three refuges 120 degrees apart. All rings are reachable from the first turn.
REFUGES = tuple(INDEX[p] for p in ((0, -2), (-2, 2), (2, 0)))


def _require(ok, text):
    if not ok:
        raise ValueError(text)


def _series(rng):
    """Each run of three differs. No consecutive duplicates at run boundaries."""
    values = []
    while len(values) < ROUNDS:
        group = [0, 1, 2]
        rng.shuffle(group)
        if values and values[-1] == group[0]:
            group[0], group[1] = group[1], group[0]
        values.extend(group)
    return values[:ROUNDS]


def _largest(board, pid):
    """Find the highest-valued connected domain of a single player."""
    left = {i for i, spot in enumerate(board) if spot and spot[0] == pid}
    best = (0, [])
    while left:
        todo, group, kinds = [min(left)], [], set()
        while todo:
            i = todo.pop()
            if i not in left:
                continue
            left.remove(i)
            group.append(i)
            kinds.add(board[i][1])
            todo.extend(j for j in NEIGHBORS[i] if j in left)
        score = len(group) + 2 * (len(kinds)-1)
        if score > best[0]:
            best = score, sorted(group)
    return best


def _visits(board, pid, tide, bird):
    """Each wetland can host at most one flock, no matter how many feeding edges."""
    _, nest, food = BIRDS[bird]
    ring, bonus = 0, 0
    sites = []
    for i, spot in enumerate(board):
        if not spot or spot[0] != pid:
            continue
        ring += RINGS[i] == tide
        if spot[1] == nest and any(board[j] and board[j][1] == food for j in NEIGHBORS[i]):
            sites.append(i)
            bonus += RINGS[i] == tide
    return ring, sites, bonus


class Wetland:
    """2–4 seated players. A placement is one atomic server action."""
    def __init__(self, players, host, options, seed=None):
        ids = [p["id"] for p in players]
        _require(2 <= len(ids) <= 4 and all(type(i) is int for i in ids)
                 and sorted(ids) == list(range(1, len(ids)+1)), "鹭洲支持 2 至 4 位玩家")
        _require(type(host) is int and host in ids, "未找到房主座位")
        self.n = len(ids)
        self.active = sorted(ids)
        self.first = host
        self.round = 1
        self.over = False
        self.winner = 0
        self.winners = []
        self.message = "湿地初开，第一群候鸟正在接近。"
        self.board = [None] * len(AXES)
        self.scores = [0] * self.n
        self.locks = [2] * self.n
        self.ledger = []
        self.domains = []
        self.log = []
        self.ply = 0
        self.last = None
        rng = Random(seed)
        for i, kind in zip(REFUGES, rng.sample(range(3), 3)):
            self.board[i] = (0, kind)
        birds, rings = _series(rng), _series(rng)
        self.calendar = [dict(bird=b, tide=r+1) for b, r in zip(birds, rings)]
        # Four nine-tile packets, each with all three terrain x current combinations.
        # Only the four available tiles are public. Reserve order never leaves the server.
        self.reserve = []
        for _ in range(4):
            group = [(k, shift) for k in range(3) for shift in (-1, 0, 1)]
            rng.shuffle(group)
            for kind, shift in group:
                self.reserve.append(dict(id=len(self.reserve)+1, kind=kind, shift=shift))
        self.market = [self.reserve.pop(0) for _ in range(4)]
        self._begin()

    def _begin(self):
        self.order = sorted(self.active, key=lambda pid: (pid-self.first) % self.n)
        self.turn = self.order[0]
        self.tide = self.calendar[self.round-1]["tide"]
        self.bird = self.calendar[self.round-1]["bird"]
        self.locked = 0
        self.built = [0] * self.n

    def _available(self):
        return [i for i, spot in enumerate(self.board) if spot is None
                and any(self.board[j] is not None for j in NEIGHBORS[i])]

    def _tide_for(self, tile):
        if self.locked:
            return self.tide
        return max(1, min(3, self.tide+tile["shift"]))

    def _can_lock(self, pid):
        return (not self.over and self.turn == pid and not self.locked
                and self.locks[pid-1] > 0 and len(self.order) > 1)

    def _restoration(self, cell, kind):
        other = {self.board[j][1] for j in NEIGHBORS[cell] if self.board[j]}
        return 1 + len(other - {kind})

    def _end(self, reason):
        high = max(self.scores[pid-1] for pid in self.active)
        self.winners = [pid for pid in self.active if self.scores[pid-1] == high]
        self.winner = self.winners[0] if len(self.winners) == 1 else 0
        self.over = True
        self.turn, self.order = 0, []
        self.message = reason + ("，并列第一" if len(self.winners)>1 else f"，{self.winner} 号获胜")
        self.log.append(self.message)

    def _settle(self):
        rows = []
        for pid in self.active:
            ring, sites, bonus = _visits(self.board, pid, self.tide, self.bird)
            points = ring + 2*len(sites) + bonus
            self.scores[pid-1] += points
            build = self.built[pid-1]
            rows.append(dict(pid=pid, build=build, ring=ring, sites=sites, bonus=bonus,
                             total=build+points))
        self.ledger.append(dict(round=self.round, bird=self.bird, tide=self.tide, rows=rows))
        parts = " · ".join(f"{r['pid']} 号 +{r['total']}" for r in rows)
        self.log.append(f"第 {self.round} 轮合计  {parts}")
        if self.round == ROUNDS:
            for pid in self.active:
                points, cells = _largest(self.board, pid)
                self.domains.append(dict(pid=pid, points=points, cells=cells))
                self.scores[pid-1] += points
            self._end("八轮迁徙结束")
        else:
            self.first = min(self.active, key=lambda pid: (pid-self.first-1) % self.n)
            self.round += 1
            self._begin()
            self.message = f"上轮  {parts}"

    def _advance(self):
        if self.order:
            self.turn = self.order[0]
        else:
            self._settle()

    def _resign(self, pid):
        self.active.remove(pid)
        if pid in self.order:
            self.order.remove(pid)
        # Past work remains a public food source, with no future income for this seat.
        self.board = [(0, t[1]) if t and t[0] == pid else t for t in self.board]
        self.message = f"{pid} 号退出，保留栖地转为公地"
        self.log.append(self.message)
        if len(self.active) == 1:
            self._end("仅剩一名巡护员")
        else:
            self._advance()

    def act(self, pid, action):
        _require(not self.over, "本局已经结束")
        _require(type(pid) is int and pid in self.active, "该座位未参与本局")
        _require(type(action) is dict and type(action.get("op")) is str, "无法识别操作")
        if action["op"] == "resign":
            _require(len(action) == 1, "退出请求包含多余内容")
            return self._resign(pid)
        _require(self.turn == pid, "还未轮到你")
        _require(action["op"] == "plant" and set(action) <= {"op", "tile", "cell", "lock"},
                 "请选择地块和落点")
        tile_id, cell, lock = action.get("tile"), action.get("cell"), action.get("lock", False)
        _require(type(tile_id) is int and type(cell) is int and type(lock) is bool, "地块或潮闸格式有误")
        idx = next((k for k, t in enumerate(self.market) if t["id"] == tile_id), None)
        _require(idx is not None, "地块已被取走，请重新选择")
        _require(cell in self._available(), "只能修复紧邻已有湿地的空格")
        _require(not lock or self._can_lock(pid), "本轮不能再锁潮")
        tile = self.market[idx]
        kind = tile["kind"]
        points = self._restoration(cell, kind)
        before = self.tide
        self.tide = self._tide_for(tile)
        self.board[cell] = (pid, kind)
        self.scores[pid-1] += points
        self.built[pid-1] = points
        if lock:
            self.locks[pid-1] -= 1
            self.locked = pid
        if self.reserve:
            self.market[idx] = self.reserve.pop(0)
        else:
            self.market.pop(idx)
        self.ply += 1
        self.last = dict(pid=pid, cell=cell, tile=tile_id, round=self.round, before=before,
                         tide=self.tide, lock=lock, points=points)
        self.message = (f"{pid} 号修复 {cell+1} 号{HABITATS[kind]} +{points}"
                        f" · 潮环 {before} → {self.tide}" + (" · 已锁潮" if lock else ""))
        self.log.append(self.message)
        self.order.pop(0)
        self._advance()

    def _preview(self, pid, tile, cells):
        result = []
        for i in cells:
            future = self.board.copy()
            future[i] = (pid, tile["kind"])
            build = self._restoration(i, tile["kind"])
            ring, sites, bonus = _visits(future, pid, self._tide_for(tile), self.bird)
            result.append(dict(cell=i, build=build, ring=ring, sites=sites, bonus=bonus,
                               total=build+ring+2*len(sites)+bonus))
        return result

    def view(self, pid):
        _require(type(pid) is int and 1 <= pid <= self.n, "无效座位")
        legal = self._available() if self.turn == pid and not self.over else []
        choices = [dict(t, tide=self._tide_for(t), preview=self._preview(pid, t, legal))
                   for t in self.market]
        board = [dict(q=q, r=r, ring=RINGS[i], owner=t[0] if t else None, kind=t[1] if t else None)
                 for i, ((q, r), t) in enumerate(zip(AXES, self.board))]
        data = dict(turn=self.turn, over=self.over, winner=self.winner, winners=self.winners,
                    board=board, active=self.active, order=self.order, market=choices,
                    legal=legal, tide=self.tide, locked=self.locked, canLock=self._can_lock(pid),
                    locks=self.locks, bird=self.bird, round=self.round, calendar=self.calendar,
                    scores=self.scores, ply=self.ply, last=self.last, message=self.message,
                    log=self.log, ledger=self.ledger, domains=self.domains)
        return deepcopy(data)

    def bot_action(self):
        """Evaluate visible choices only, deterministically. No hidden draw simulation."""
        _require(not self.over, "本局已经结束")
        pid = self.turn
        cells = self._available()
        # Estimated value of an outward/inward shift, taking other players into account.
        def net(tide):
            value = 0
            for seat in self.active:
                ring, _, bonus = _visits(self.board, seat, tide, self.bird)
                value += (ring + bonus) * (1 if seat == pid else -1/(len(self.active)-1))
            return value
        tides = [0] + [net(r) for r in range(1, 4)]
        best, move = -1e9, None
        for tile in self.market:
            kind, new = tile["kind"], self._tide_for(tile)
            for option in self._preview(pid, tile, cells):
                i = option["cell"]
                future = self.board.copy()
                future[i] = (pid, kind)
                land = _largest(future, pid)[0]
                score = option["total"] + .36*land + .28*tides[new]
                # Value recurring migrations, but discount delayed benefits.
                for offset, plan in enumerate(self.calendar[self.round:self.round+3], 1):
                    _, sites, _ = _visits(future, pid, plan["tide"], plan["bird"])
                    score += len(sites)*.86/offset
                # A food source may activate an opponent's nearby nesting patch.
                if kind == BIRDS[self.bird][2]:
                    for other in self.active:
                        if other != pid:
                            old = _visits(self.board, other, new, self.bird)
                            after = _visits(future, other, new, self.bird)
                            score -= (len(after[1])-len(old[1])) * 1.15/(len(self.active)-1)
                if score > best:
                    best = score
                    lock = self._can_lock(pid) and tides[new]+(RINGS[i] == new) >= min(tides[1:])+2
                    move = dict(op="plant", tile=tile["id"], cell=i, lock=lock)
        _require(move is not None, "没有可落地块")
        return move
