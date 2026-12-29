# SPDX-License-Identifier: GPL-3.0-or-later
"""Two-seat Crokinole, in inches, with authoritative fixed-step shot simulation.

Only the launch parameters come from the client. Frames are a disposable trace
of a completed turn. See docs/rankings.md for the sources and model limits.
"""
from copy import deepcopy
from dataclasses import dataclass, replace
from math import cos, hypot, pi, radians, sin, sqrt
from random import Random

R = 0.625
HOLE = 0.6875
PEG = 0.19
LINE, EDGE = 12.0, 13.0
POSTS = tuple((4*cos((2*k+1)*pi/8), 4*sin((2*k+1)*pi/8)) for k in range(8))
# Coulomb friction. Away from objects, power 50 travels exactly 12 inches.
DRAG, CAPTURE_SPEED = 27.0, 13.5
DT, MAX_STEPS = 1/180, 420
EPS = 1e-9


def _check(ok, message):
    if not ok:
        raise ValueError(message)


def _number(action, key, lower, upper):
    n = action.get(key)
    _check(type(n) in (int, float) and lower <= n <= upper, "瞄准位置或力度超出范围")
    return float(n)


@dataclass(slots=True)
class Disc:
    id: int
    owner: int
    x: float
    y: float
    vx: float = 0.0
    vy: float = 0.0

    def value(self):
        # A line belongs to the less valuable neighbouring zone.
        edge = hypot(self.x, self.y) + R
        return 15 if edge < 4 else 10 if edge < 8 else 5 if edge < LINE else 0

    def render(self):
        return [self.id, self.owner, round(self.x, 4), round(self.y, 4)]

    def slide(self):
        """Advance one bounded step, checking the entire chord over the hole."""
        v = hypot(self.vx, self.vy)
        if not v:
            return False
        t = min(DT, v/DRAG)
        new_v = max(0., v - DRAG*t)
        if new_v < EPS:
            new_v = 0.
        travel = (v + new_v) * t / 2
        ux, uy = self.vx/v, self.vy/v
        if new_v <= CAPTURE_SPEED and abs(self.x) < 1 and abs(self.y) < 1:
            near = min(travel, max(0., -self.x*ux-self.y*uy))
            if ((self.x+near*ux)**2 + (self.y+near*uy)**2 <= (HOLE-R)**2
                    and v*v-2*DRAG*near <= CAPTURE_SPEED**2):
                return True
        self.x += ux*travel
        self.y += uy*travel
        self.vx, self.vy = ux*new_v, uy*new_v
        return False

    def bounce_post(self):
        d2 = self.x*self.x+self.y*self.y
        if d2 > (4+R+PEG)**2 or d2 < (4-R-PEG)**2:
            return False
        for px, py in POSTS:
            dx, dy = self.x-px, self.y-py
            if dx*dx+dy*dy >= (R+PEG)**2:
                continue
            d = hypot(dx, dy)
            nx, ny = (dx/d, dy/d) if d else (1., 0.)
            self.x, self.y = px+(R+PEG+EPS)*nx, py+(R+PEG+EPS)*ny
            approach = self.vx*nx+self.vy*ny
            if approach < 0:
                self.vx -= 1.78*approach*nx
                self.vy -= 1.78*approach*ny
            return True
        return False


def _collide(a, b):
    """Resolve one equal-mass contact, retaining tangential velocity."""
    dx, dy = b.x-a.x, b.y-a.y
    if dx*dx+dy*dy >= (2*R)**2:
        return False
    d = hypot(dx, dy)
    nx, ny = (dx/d, dy/d) if d else (1., 0.)
    gap = (2*R-d+EPS)/2
    a.x -= nx*gap
    a.y -= ny*gap
    b.x += nx*gap
    b.y += ny*gap
    approach = (a.vx-b.vx)*nx+(a.vy-b.vy)*ny
    if approach > 0:
        impulse = 0.94*approach
        a.vx -= impulse*nx
        a.vy -= impulse*ny
        b.vx += impulse*nx
        b.vy += impulse*ny
    return True


def _trace(discs):
    return [d.render() for d in discs]


def _simulate(board, launch):
    # A shot never writes into the preceding state. Trace and scoring use
    # separate representations so drawing precision cannot affect a ruling.
    pieces = [replace(d) for d in board] + [launch]
    entered = {d.id for d in board}
    touched = {launch.id}
    sunk = []
    hit = False
    frames = [_trace(pieces)]
    for step in range(MAX_STEPS):
        dropping = [d for d in pieces if d.slide()]
        if dropping:
            sunk.extend(d.owner for d in dropping)
            pieces = [d for d in pieces if d not in dropping]
        # A few local relaxation passes handle chains pinned against a peg.
        for _ in range(3):
            changed = False
            for i, a in enumerate(pieces):
                if a.bounce_post():
                    changed = True
                for j in range(i):
                    b = pieces[j]
                    if not (a.vx or a.vy or b.vx or b.vy):
                        continue
                    if _collide(a, b):
                        changed = True
                        touched.update((a.id, b.id))
                        if a.owner != b.owner:
                            hit = True
            if not changed:
                break
        keep = []
        for d in pieces:
            r2 = d.x*d.x + d.y*d.y
            if r2 < (LINE-R)**2:
                entered.add(d.id)
            elif d.id in entered or r2 >= EDGE**2 or not (d.vx or d.vy):
                continue
            keep.append(d)
        pieces = keep
        if not any(d.vx or d.vy for d in pieces):
            break
        if (step+1) % 6 == 0:
            frames.append(_trace(pieces))
    for d in pieces:
        d.vx = d.vy = 0.
    opposing = any(d.owner != launch.owner for d in board)
    valid = hit if opposing else bool(sunk) or any(
        d.id in touched and d.x*d.x+d.y*d.y <= (4+R)**2 for d in pieces)
    if not valid:
        pieces = [d for d in pieces if d.id not in touched]
        sunk = []
    frames.append(_trace(pieces))
    return pieces, sunk, valid, frames


def _start(pid, offset, radius=LINE):
    s = 1 if pid == 1 else -1
    angle = radians(offset)
    return s*radius*sin(angle), s*radius*cos(angle)


def _free(x, y, discs):
    return all((x-d.x)**2+(y-d.y)**2 >= (2*R)**2 for d in discs)


def _path_clear(x, y, tx, ty, circles):
    dx, dy = tx-x, ty-y
    length = dx*dx+dy*dy
    if length < EPS:
        return False
    for px, py, radius in circles:
        t = min(1., max(0., ((px-x)*dx+(py-y)*dy)/length))
        if (x+t*dx-px)**2+(y+t*dy-py)**2 < (radius+R)**2:
            return False
    return True


class Crokinole:
    """A four-round singles game. Player arrays use seat number minus one."""

    def __init__(self, players, host, options, seed=None):
        _check(len(players) == 2 and {p["id"] for p in players} == {1, 2}, "加拿大弹棋为双人游戏")
        self._seed = Random(seed).getrandbits(64)
        self.turn = self.round = 1
        self.winner = self.shot = 0
        self.over = False
        self.points = [0, 0]
        self.holes = [0, 0]
        self.remaining = [8, 8]
        self.discs = []
        self.history = []
        self.last = None
        self.message = "1 号先击，空盘须入内圈或进洞"

    def scores(self):
        result = [n*20 for n in self.holes]
        for d in self.discs:
            result[d.owner-1] += d.value()
        return result

    def view(self, pid):
        return dict(turn=self.turn, over=self.over, winner=self.winner, round=self.round,
                    shot=self.shot, points=self.points.copy(), remaining=self.remaining.copy(),
                    score=self.scores(), holes=self.holes.copy(), message=self.message,
                    discs=[dict(id=d.id, owner=d.owner, x=d.x, y=d.y) for d in self.discs],
                    history=deepcopy(self.history), last=deepcopy(self.last))

    def _launch_position(self, pid, offset):
        x, y = _start(pid, offset)
        if _free(x, y, self.discs):
            return x, y
        # At most fifteen discs can be in play. Even an entirely screened arc
        # can be played from its outer tangent while touching the shooting line.
        _check(not any(_free(*_start(pid, n), self.discs) for n in range(-45, 46)),
               "起点已有棋子，请沿本方弧线换个位置")
        return _start(pid, offset, LINE+R)

    def act(self, pid, action):
        _check(not self.over, "本局已经结束")
        _check(type(pid) is int and pid in (1, 2) and isinstance(action, dict), "无效玩家或动作")
        if action.get("op") == "resign":
            self.over = True
            self.winner = 3-pid
            self.message = f"{pid} 号认输，{self.winner} 号获胜"
            return
        _check(self.turn == pid, "还未轮到你")
        _check(action.get("op") == "shoot", "请先瞄准再弹射")
        offset = _number(action, "offset", -45, 45)
        tx = _number(action, "x", -20, 20)
        ty = _number(action, "y", -20, 20)
        power = _number(action, "power", 1, 100)
        x, y = self._launch_position(pid, offset)
        size = hypot(tx-x, ty-y)
        _check(size > 1e-6, "瞄准点不能与起点重合")
        speed = sqrt(2*DRAG*LINE)*power/50
        serial = (self.round-1)*16+self.shot+1
        disc = Disc(serial, pid, x, y, speed*(tx-x)/size, speed*(ty-y)/size)
        was_open = not any(d.owner != pid for d in self.discs)
        pieces, sunk, valid, frames = _simulate(self.discs, disc)
        self.discs = pieces
        for owner in sunk:
            self.holes[owner-1] += 1
        self.remaining[pid-1] -= 1
        self.shot += 1
        if not valid:
            explanation = "未进内圈" if was_open else "未碰对方棋子"
            detail = f"{explanation}，本击涉及的棋子移出"
        elif sunk:
            detail = "、".join(f"{owner} 号入洞 +20" for owner in sunk)
        elif was_open:
            detail = "进入内圈"
        else:
            detail = "有效碰撞"
        self.message = f"{pid} 号第 {8-self.remaining[pid-1]} 击 · {detail}"
        self.last = dict(id=serial, player=pid, valid=valid, frames=frames,
                         message=self.message, roundEnd=self.shot == 16)
        if self.shot == 16:
            self._end_round()
        else:
            self.turn = 3-pid

    def _end_round(self):
        a, b = self.scores()
        awards = [2, 0] if a > b else [0, 2] if b > a else [1, 1]
        self.history.append(dict(round=self.round, score=[a, b], points=awards))
        self.points = [p+w for p, w in zip(self.points, awards)]
        self.message = f"第 {self.round} 轮结算 {a} 比 {b}"
        if self.round == 4:
            self.over = True
            p, q = self.points
            self.winner = 1 if p > q else 2 if p < q else 0
            self.message += f" · 赛点 {p} 比 {q} · "
            self.message += f"{self.winner} 号获胜" if self.winner else "双方平局"
            return
        self.round += 1
        self.turn = 2 if self.round % 2 == 0 else 1
        self.shot = 0
        self.remaining = [8, 8]
        self.holes = [0, 0]
        self.discs = []
        self.message += f" · 新一轮 {self.turn} 号先击"

    def bot_action(self):
        _check(not self.over, "本局已经结束")
        rng = Random(self._seed ^ ((self.round-1)*16+self.shot))
        pid = self.turn
        entries = [i for i in range(-45, 46, 3) if _free(*_start(pid, i), self.discs)]
        if not entries:
            entries = [i for i in range(-45, 46) if _free(*_start(pid, i), self.discs)] or [0]
        opponents = [d for d in self.discs if d.owner != pid]
        obstacles = [(px, py, PEG) for px, py in POSTS]
        choices = []
        for target in opponents or [None]:
            tx, ty = (target.x, target.y) if target else (0., 0.)
            circles = obstacles + [(d.x, d.y, R) for d in self.discs if d is not target]
            for offset in entries:
                x, y = self._launch_position(pid, offset)
                reach = hypot(tx-x, ty-y)
                line = _path_clear(x, y, tx, ty, circles)
                merit = (100 if line else 0) + (target.value() if target else 0)
                choices.append((merit - reach/3 + rng.uniform(0, 4), offset, tx, ty, reach))
        _, offset, x, y, reach = max(choices)
        if opponents:
            power = min(96., 50*sqrt((reach+rng.uniform(8, 17))/LINE))
            error = .22
        else:
            power = rng.uniform(48., 55.)
            error = .13
        return dict(op="shoot", offset=offset, x=x+rng.uniform(-error, error),
                    y=y+rng.uniform(-error, error), power=power)
