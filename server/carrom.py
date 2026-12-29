# SPDX-License-Identifier: GPL-3.0-or-later
"""Two-seat, single-board carrom. Only aim inputs cross the client trust boundary."""
from copy import deepcopy
from math import atan2, cos, degrees, hypot, pi, radians, sin, sqrt
from random import Random

# Centimetres. Origin at the centre. Positive y points to the white seat.
HALF, HOLE, BASE = 36.9, 2.225, 25.15
R, S, DRAG, RANGE = 1.55, 2.02, 116., 420.
CORNER = HALF - HOLE
QUEEN = 19
COINS = ((), range(1, 10), range(10, 19))
POCKETS = [(x, y) for x in (-CORNER, CORNER) for y in (-CORNER, CORNER)]


def x_base(base):
    return .235 * base if abs(base) == 100 else base * .2


def rack(angle):
    board = {QUEEN: (0., 0.)}
    ids = [None, iter(COINS[1]), iter(COINS[2])]
    for k in range(6):
        theta = angle + k * pi / 3
        for step, dist in ((0, 1), (0, 2), (pi / 6, sqrt(3))):
            board[next(ids[1 + k % 2])] = (2 * R * dist * cos(theta + step),
                                           2 * R * dist * sin(theta + step))
    return board


def trace(samples):
    """First frame + deltas, in 1 mm steps. (999,999) = left the board."""
    count = min(len(samples), 21)
    frames, previous = [], {}
    for idx in range(count):
        snap = samples[round(idx * (len(samples) - 1) / max(count - 1, 1))]
        row = []
        for i, coord in snap.items():
            if previous.get(i) != coord:
                row.extend((i, *coord))
        for i in previous.keys() - snap.keys():
            row.extend((i, 999, 999))
        frames.append(row)
        previous = snap
    return frames


def simulate(board, start, angle, power, record=True):
    """Dry sliding, damped cushions and frictionless normal impulses.

    A step covers at most 0.48 cm even at full speed. Sleeping discs do not
    initiate contact checks. Only the server computes final positions.
    """
    speed = sqrt(2 * DRAG * RANGE) * power / 100
    # id, x, y, vx, vy, radius, mass
    pieces = [[0, *start, speed * sin(angle), -speed * cos(angle), S, 15.]]
    pieces.extend([i, x, y, 0., 0., R, 5.4] for i, (x, y) in board.items())
    sunk, samples, hit = [], [], False
    elapsed = next_sample = 0.

    def sample():
        if record:
            samples.append({p[0]: (round(p[1] * 10), round(p[2] * 10)) for p in pieces})

    for _ in range(1600):
        moving = [p for p in pieces if p[3] or p[4]]
        if not moving:
            break
        if record and elapsed >= next_sample:
            sample()
            next_sample += .036
        dt = min(1 / 90, .48 / max(hypot(p[3], p[4]) for p in moving))
        elapsed += dt
        for p in moving:
            vx, vy = p[3:5]
            f = max(0., 1 - DRAG * dt / hypot(vx, vy))
            p[1] += vx * dt * (.5 + .5 * f)
            p[2] += vy * dt * (.5 + .5 * f)
            p[3] *= f
            p[4] *= f
            if ((abs(p[1]) - CORNER) ** 2 + (abs(p[2]) - CORNER) ** 2 <= HOLE ** 2):
                sunk.append(p[0])
                pieces.remove(p)
                continue
            edge = HALF - p[5]
            for axis in (1, 2):
                if abs(p[axis]) > edge:
                    sign = 1 if p[axis] > 0 else -1
                    p[axis] = sign * edge
                    p[axis + 2] = -sign * abs(p[axis + 2]) * .81

        tested = set()
        for a in moving:
            if a[0] in sunk:
                continue
            tested.add(a[0])
            for b in pieces:
                if b[0] in tested:
                    continue
                gap = a[5] + b[5]
                dx = b[1] - a[1]
                if abs(dx) >= gap:
                    continue
                dy = b[2] - a[2]
                d2 = dx * dx + dy * dy
                if d2 >= gap * gap - 1e-9:
                    continue
                if not a[0] or not b[0]:
                    hit = True
                dist = sqrt(d2) or 1e-8
                nx, ny = dx / dist, dy / dist
                mass = a[6] + b[6]
                fix = (gap - dist) / mass
                a[1] -= nx * fix * b[6]
                a[2] -= ny * fix * b[6]
                b[1] += nx * fix * a[6]
                b[2] += ny * fix * a[6]
                vx, vy = a[3] - b[3], a[4] - b[4]
                closing = vx * nx + vy * ny
                if closing <= 0:
                    continue
                # Rewind the relative vector to first contact for an accurate cut.
                dot = vx * dx + vy * dy
                back = (gap * gap - d2) / (dot + sqrt(dot * dot + (gap * gap - d2) * (vx * vx + vy * vy)))
                nx, ny = (dx + back * vx) / gap, (dy + back * vy) / gap
                kick = 1.92 * (vx * nx + vy * ny) / mass
                a[3] -= kick * nx * b[6]
                a[4] -= kick * ny * b[6]
                b[3] += kick * nx * a[6]
                b[4] += kick * ny * a[6]
    sample()
    final = {i: (x, y) for i, x, y, *_ in pieces if i}
    return final, sunk, hit, trace(samples)


class Carrom:
    def __init__(self, players, host, options, seed=None):
        ids = [p["id"] for p in players]
        if (len(ids) != 2 or any(type(i) is not int for i in ids) or set(ids) != {1, 2}
                or type(host) is not int or host not in ids or options != {}):
            raise ValueError("印度弹棋需要两名玩家，采用单盘规则")
        rng = Random(seed)
        self.board = rack(radians(rng.uniform(22, 38)))
        self.shot, self.turn, self.tries = 0, 1, 0
        self.opening, self.over = True, False
        self.queen = self.cover = self.winner = 0
        self.winners, self.history = [], []
        self.result = self.last = self._hint = None
        self.due, self.paid = [0, 0], [False, False]
        self._bases()

    def _bases(self):
        """Open ranges on the shooting line, expressed in local coordinates."""
        self.ranges = []
        self.sign = 1 if self.turn == 1 else -1
        if self.over:
            return
        # A dense blockade is exceptional. Prefer the normal line, then seek
        # the closest clear parallel line towards the centre of the board.
        for shift in range(44):
            self.row = row = BASE - shift
            nearby = [(self.sign * x, self.sign * y - row) for x, y in self.board.values()
                      if abs(self.sign * y - row) < S + R + .015]
            for base in range(-100, 101):
                x = x_base(base)
                if any((cx - x) ** 2 + dy * dy < (S + R + .015) ** 2 for cx, dy in nearby):
                    continue
                if self.ranges and self.ranges[-1][1] + 1 == base:
                    self.ranges[-1][1] = base
                else:
                    self.ranges.append([base, base])
            if self.ranges:
                break

    def _return(self, coin):
        # Deterministic centre-out placement, without moving settled pieces.
        for ring in range(8):
            count = max(1, ring * 8)
            for n in range(count):
                a = n * 2 * pi / count
                x, y = 3.13 * ring * cos(a), 3.13 * ring * sin(a)
                if all(hypot(x - cx, y - cy) >= R * 2 + .01 for cx, cy in self.board.values()):
                    self.board[coin] = (x, y)
                    self.last['returned'].append(coin)
                    return
        raise RuntimeError("无法还子")

    def _count(self, pid):
        return sum(i not in self.board for i in COINS[pid])

    def _end(self, winner, value, bonus, kind):
        if not self.queen and QUEEN not in self.board:
            self._return(QUEEN)
        self.due, self.cover = [0, 0], 0
        self.turn, self.over, self.winner, self.winners = 0, True, winner, [winner]
        self.result = dict(winner=winner, base=value, bonus=bonus, points=value + bonus, kind=kind)
        self.last["events"].append(kind)

    def _settle(self, pid, sunk, hit, before):
        """Adjudicate a completed stroke, after removing all pocketed pieces."""
        other = 3 - pid
        own = [i for i in sunk if i in COINS[pid]]
        red, scratch = QUEEN in sunk, 0 in sunk
        pending = self.cover == pid
        events = self.last["events"]
        if self.opening:
            if not hit:
                self.tries += 1
                if scratch or self.tries >= 3:
                    self.turn, self.tries = other, 0
                    events.append("开局未碰子，换边")
                else:
                    events.append(f"未碰子，余 {3 - self.tries} 次开局机会")
                return
            self.opening = False
            events.append("开盘")
        again = bool(own)
        both_out = self._count(pid) == self._count(other) == 9
        if scratch:
            events.append("母子落袋")
            if both_out or (self._count(pid) == 9 and QUEEN in self.board):
                self._end(other, 1 if self.queen == pid else 3, 0, "末子与母子同袋")
                return
            if self._count(other) == 9 and QUEEN in self.board:
                # The optional point for a striker is not claimed in single-board play.
                self._end(other, 9 - self._count(pid), 3, "母子与对方末子同袋")
                return
            for i in own:
                self._return(i)
            self.due[pid - 1] += 1
            if red:
                self._return(QUEEN)
                again = bool(own or before)
            elif pending and not own:
                self._return(QUEEN)
                self.cover = 0
            elif pending:
                events.append("下一击继续掩护")
        elif pending:
            self.cover = 0
            if own:
                self.queen = pid
                events.append("掩护成功")
            else:
                self._return(QUEEN)
                events.append("掩护未成")
        elif red:
            if self.due[pid - 1] or not (before or own or self.paid[pid - 1]):
                self._return(QUEEN)
                events.append("暂不能取红后")
                again = False
            elif own and (before or len(own) > 1):
                self.queen = pid
                events.append("同击掩护")
            else:
                self.cover, again = pid, True
                events.append("下一击需掩护")

        for seat in (pid, other):
            for i in COINS[seat]:
                if not self.due[seat - 1]:
                    break
                if i not in self.board:
                    self._return(i)
                    self.due[seat - 1] -= 1
                    self.paid[seat - 1] = True
                    events.append("白还一子" if seat == 1 else "黑还一子")
        left = 9 - self._count(pid)
        enemy = 9 - self._count(other)
        if not left and not enemy:
            if not self.queen:
                self._end(other, 3, 0, "未掩护双清")
            else:
                self._end(pid, 0 if self.queen == pid else 1, 3 if self.queen == pid else 0, "同击双清")
        elif not left and not self.queen:
            self._end(other, 3, 0, "红后未收先清台")
        elif not enemy and not self.queen:
            self._end(other, left, 3, "红后未收先清对方")
        elif not left or not enemy:
            win = pid if not left else other
            self._end(win, enemy + left, 3 if self.queen == win else 0, "收齐九子")
        else:
            self.turn = pid if again else other
            events.append("连击" if again else "换边")

    def act(self, pid, action):
        if self.over or type(pid) is not int or self.turn != pid:
            raise ValueError("尚未轮到你或本盘已结束")
        if (type(action) is not dict or set(action) != {"op", "base", "angle", "power"}
                or action["op"] != "shoot"):
            raise ValueError("请提交底线位置、角度和力度")
        base, angle, power = action["base"], action["angle"], action["power"]
        if (type(base) is not int or not any(lo <= base <= hi for lo, hi in self.ranges)
                or type(angle) not in (int, float) or not -180 <= angle <= 180
                or type(power) not in (int, float) or not 1 <= power <= 100):
            raise ValueError("位置被挡，或角度、力度超出范围")
        before = self._count(pid)
        start = self.sign * x_base(base), self.sign * self.row
        direction = radians(angle) + (0 if pid == 1 else pi)
        self.board, sunk, hit, frames = simulate(self.board, start, direction, power)
        self.shot += 1
        self._hint = None
        self.last = dict(player=pid, sunk=sunk, returned=[], events=[], frames=frames)
        self._settle(pid, sunk, hit, before)
        self.history = (self.history + [{k: v for k, v in self.last.items() if k != "frames"}])[-4:]
        self._bases()

    def view(self, pid):
        return dict(turn=self.turn, shot=self.shot, opening=self.opening, tries=self.tries,
                    discs=[[i, round(x * 100), round(y * 100)] for i, (x, y) in self.board.items()],
                    potted=[self._count(1), self._count(2)], due=self.due.copy(), row=self.row,
                    ranges=deepcopy(self.ranges), queen=self.queen, cover=self.cover, over=self.over,
                    hint=self.bot_action() if self.turn and self.turn == pid else None,
                    last=deepcopy(self.last), history=deepcopy(self.history), winner=self.winner,
                    winners=self.winners.copy(), result=deepcopy(self.result))

    def bot_action(self):
        if self.over:
            raise ValueError("本盘已结束")
        if self._hint is None:
            self._hint = self._plan()
        return self._hint.copy()

    def _plan(self):
        """Prefer unobstructed direct shots through a virtual contact disc."""
        rng = Random(self.shot * 131 + self.turn)
        positions = {i: (self.sign * x, self.sign * y) for i, (x, y) in self.board.items()}
        own = [i for i in COINS[self.turn] if i in positions]
        want_red = QUEEN in positions and not self.due[self.turn - 1] and (
            len(own) < 9 or self.paid[self.turn - 1])
        targets = ([QUEEN] if want_red else []) + ([] if want_red and len(own) == 1 else own)
        bases = {n for lo, hi in self.ranges for n in (*range(lo, hi, 10), hi, (lo + hi) // 2)}
        if self.opening:
            return dict(op="shoot", base=4, angle=1.2, power=84)
        best = fallback = None
        for i in targets:
            x, y = positions[i]
            obstacles = [p for j, p in positions.items() if j != i]
            priority = 7 if i == QUEEN and len(own) <= 3 else 0
            for base in sorted(bases):
                bx = x_base(base)
                dx, dy = x - bx, y - self.row
                length = hypot(dx, dy)
                clear = path_free(bx, self.row, x, y, obstacles, S + R)
                quality = 30 * clear + priority - length * .05 + rng.random() * 7
                if fallback is None or quality > fallback[0]:
                    offset = rng.uniform(-1.45, 1.45)
                    a = degrees(atan2(dx, -dy)) + degrees(offset / length)
                    fallback = quality, dict(op="shoot", base=base, angle=round((a + 180) % 360 - 180, 3),
                                             power=rng.randint(39, 55))
            for hx, hy in POCKETS:
                dist = hypot(hx - x, hy - y)
                nx, ny = (hx - x) / dist, (hy - y) / dist
                gx, gy = x - nx * (S + R), y - ny * (S + R)
                if max(abs(gx), abs(gy)) > HALF - S or not path_free(x, y, hx, hy, obstacles, 2 * R):
                    continue
                for base in sorted(bases):
                    bx = x_base(base)
                    dx, dy = gx - bx, gy - self.row
                    length = hypot(dx, dy)
                    align = (dx * nx + dy * ny) / max(length, .001)
                    if align < .43 or not path_free(bx, self.row, gx, gy, obstacles, S + R):
                        continue
                    score = priority + 5 * align - .043 * dist - .022 * length
                    if best is None or score > best[0]:
                        power = 100 * sqrt((length + (dist + 7) / (1.38 * align) ** 2) / RANGE)
                        best = score, dict(op="shoot", base=base, angle=round(degrees(atan2(dx, -dy)), 3),
                                           power=round(min(power, 100), 2))
        return (best or fallback)[1]


def path_free(x, y, tx, ty, obstacles, gap):
    dx, dy = tx - x, ty - y
    d2 = dx * dx + dy * dy or 1
    for ox, oy in obstacles:
        u = min(1, max(0, ((ox - x) * dx + (oy - y) * dy) / d2))
        if (x + dx * u - ox) ** 2 + (y + dy * u - oy) ** 2 < (gap + .025) ** 2:
            return False
    return True
