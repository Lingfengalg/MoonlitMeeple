# SPDX-License-Identifier: GPL-3.0-or-later
"""大局将棋（Taikyoku shogi）：36×36 棋盘，双方各 402 枚棋子。

服务端保存唯一权威局面，浏览器只提交服务端给出的走法令牌（token）。
人机对手与玩家共用走法和结算逻辑；选招见 taikyoku_ai.py。
棋子走法数据与初始布局说明见 docs/taikyoku.md。
"""
# Integrated 2026-12-29. See docs/taikyoku.md for origin and rule references.
from __future__ import annotations

from array import array
import hashlib
import json
import random
from pathlib import Path

N = 36
CELLS = N * N  # 1296

# 方向：0 前、1 右前、2 右、3 右后、4 后、5 左后、6 左、7 左前（先手视角，前方 = 行号减一）
DIR_DR = (-1, -1, 0, 1, 1, 1, 0, -1)
DIR_DC = (0, 1, 1, 1, 0, -1, -1, -1)
HOOK_ORTHO = {0: (2, 6), 2: (0, 4), 4: (2, 6), 6: (0, 4)}
HOOK_DIAG = {1: (7, 3), 3: (1, 5), 5: (3, 7), 7: (1, 5)}

KIND_NORMAL = 0
KIND_AREA = 1
KIND_RANGE = 2
KIND_IGUI = 3

SIDE = ("", "先手", "后手")
REASONS = {
    "royal": "吃光对方王族棋子",
    "stalemate": "无子可动",
    "repetition": "同一局面重复三次",
    "no_progress": "连续 1,000 手无吃子或升变",
}

B36 = "0123456789abcdefghijklmnopqrstuvwxyz"


def b36(index):
    return B36[index // 36] + B36[index % 36]


def unb36(text):
    return B36.index(text[0]) * 36 + B36.index(text[1])


def encode_token(move):
    frm, to, promo, kind, mid = move
    if kind == KIND_NORMAL:
        suffix = "+" if promo else ""
    elif kind == KIND_RANGE:
        suffix = "R" if promo else "r"
    elif kind == KIND_AREA:
        suffix = ("A" if promo else "a") + b36(mid)
    else:
        suffix = ("I" if promo else "i") + b36(mid)
    return b36(frm) + b36(to) + suffix


def decode_token(token):
    if type(token) is not str or len(token) not in (4,5,7):
        raise ValueError("走法令牌无效")
    frm, to = unb36(token[:2]), unb36(token[2:4])
    suffix = token[4:]
    if not suffix:
        return frm, to, 0, KIND_NORMAL, None
    if suffix == "+":
        return frm, to, 1, KIND_NORMAL, None
    head = suffix[0]
    if not ((head in "rR" and len(suffix)==1) or (head in "aAiI" and len(suffix)==3)):
        raise ValueError("走法令牌无效")
    promo = 0 if head == head.lower() else 1
    low = head.lower()
    if low == "r":
        return frm, to, promo, KIND_RANGE, None
    if low == "a":
        return frm, to, promo, KIND_AREA, unb36(suffix[1:3])
    if low == "i":
        return frm, to, promo, KIND_IGUI, unb36(suffix[1:3])
    raise ValueError("走法令牌无效")


class _Form:
    __slots__ = ("id", "ab", "kanji", "name", "rank", "royal", "must_far",
                 "slides", "jumps", "hook", "area", "range_cap", "igui", "promo")

    def __init__(self, idx, ab, raw):
        self.id = idx
        self.ab = ab
        self.kanji = raw["kanji"]
        self.name = raw["name"]
        self.rank = int(raw.get("rank", 4))
        self.royal = bool(raw.get("royal"))
        self.must_far = bool(raw.get("mustPromoteFar"))
        self.slides = tuple((int(s[0]), int(s[1])) for s in raw.get("slides", []))
        self.jumps = tuple((int(j[0]), int(j[1])) for j in raw.get("jumps", []))
        hook = raw.get("hook")
        self.hook = None if not hook else (0 if hook == "orthogonal" else 1)
        self.area = int(raw.get("area", 0) or 0)
        self.range_cap = tuple(int(d) for d in raw.get("rangeCapture", []))
        self.igui = bool(raw.get("igui"))
        self.promo = None  # 由 build_forms 填充


def _load():
    folder = Path(__file__).resolve().parent
    raw = json.loads((folder / "taikyoku_pieces.json").read_text("utf8"))
    moves = json.loads((folder / "taikyoku_moves.json").read_text("utf8"))
    patterns = [dict(zip(moves["columns"], row, strict=True)) for row in moves["patterns"]]
    pieces = {}
    for row in raw["pieces"]:
        values = dict(zip(raw["columns"], row, strict=True))
        pattern = values.pop("movement")
        key = values["abbrev"]
        if type(pattern) is not int or not 0 <= pattern < len(patterns) or key in pieces:
            raise RuntimeError("大局将棋棋子表或走法编号无效")
        pieces[key] = values | patterns[pattern]
    if len(pieces) != 301:
        raise RuntimeError("大局将棋棋子表不完整")
    abbrs = sorted(pieces)
    id_of = {ab: i + 1 for i, ab in enumerate(abbrs)}
    forms = [None] + [_Form(i + 1, ab, pieces[ab]) for i, ab in enumerate(abbrs)]
    for form in forms[1:]:
        target = pieces[form.ab].get("promotesTo")
        form.promo = id_of[target] if target else None
    setup = json.loads((folder / "taikyoku_setup.json").read_text("utf8"))
    if not isinstance(setup, list) or len(setup) != CELLS:
        raise RuntimeError("大局将棋初始布局数据无效")
    board = []
    for cell in setup:
        if cell is None:
            board.append(0)
        else:
            code = id_of[cell[0]]
            board.append(code if int(cell[1]) == 0 else -code)
    if sum(x>0 for x in board) != 402 or any(x != -y for x,y in zip(board, reversed(board))):
        raise RuntimeError("大局将棋双方初始棋子不匹配")
    return id_of, forms, tuple(board)


ID_OF, FORMS, INITIAL_BOARD = _load()


def _in_zone(row, color):
    return row <= 10 if color == 0 else row >= 25


def _farthest(row, color):
    return row == 0 if color == 0 else row == 35


def gen_moves(board, frm):
    """生成 from 位置棋子的全部走法（包含升变/不升变等变体）。"""
    if frm < 0 or frm >= CELLS:
        return []
    code = board[frm]
    if code == 0:
        return []
    form = FORMS[code if code > 0 else -code]
    color = 0 if code > 0 else 1
    own_pos = code > 0
    fr, fc = divmod(frm, N)
    moves = []
    seen = set()

    def delta(direction):
        dr, dc = DIR_DR[direction], DIR_DC[direction]
        return (dr, dc) if color == 0 else (-dr, -dc)

    def push(to, kind, mid, promo):
        key = (to, kind, mid, promo)
        if key not in seen:
            seen.add(key)
            moves.append((frm, to, promo, kind, mid))

    can_prom = form.promo is not None
    must_far = form.must_far
    from_in = _in_zone(fr, color)

    def add_simple(to, kind, mid, captures_enemy):
        if not can_prom:
            push(to, kind, mid, 0)
            return
        tr = to // N
        to_in = _in_zone(tr, color)
        may = to_in and (not from_in or captures_enemy)
        must = to_in and _farthest(tr, color) and must_far
        if must:
            push(to, kind, mid, 1)
        elif may:
            push(to, kind, mid, 0)
            push(to, kind, mid, 1)
        else:
            push(to, kind, mid, 0)

    # 1) 滑行 / 限步
    for direction, max_range in form.slides:
        dr, dc = delta(direction)
        r, c, step = fr, fc, 0
        while True:
            r += dr
            c += dc
            step += 1
            if max_range > 0 and step > max_range:
                break
            if r < 0 or r >= N or c < 0 or c >= N:
                break
            to = r * N + c
            t = board[to]
            if t == 0:
                add_simple(to, KIND_NORMAL, None, False)
            else:
                if (t > 0) != own_pos:
                    add_simple(to, KIND_NORMAL, None, True)
                break

    # 2) 跳跃
    for jr, jc in form.jumps:
        if color == 1:
            jr, jc = -jr, -jc
        r, c = fr + jr, fc + jc
        if r < 0 or r >= N or c < 0 or c >= N:
            continue
        to = r * N + c
        t = board[to]
        if t == 0:
            add_simple(to, KIND_NORMAL, None, False)
        elif (t > 0) != own_pos:
            add_simple(to, KIND_NORMAL, None, True)

    # 3) 钩行：滑行途中可在空格处转直角继续滑行
    if form.hook is not None:
        dirs = (0, 2, 4, 6) if form.hook == 0 else (1, 3, 5, 7)
        turns_table = HOOK_ORTHO if form.hook == 0 else HOOK_DIAG
        for direction in dirs:
            turns = turns_table[direction]
            dr, dc = delta(direction)
            r, c = fr, fc
            while True:
                r += dr
                c += dc
                if r < 0 or r >= N or c < 0 or c >= N:
                    break
                mid = r * N + c
                t = board[mid]
                if t != 0:
                    if (t > 0) != own_pos:
                        add_simple(mid, KIND_NORMAL, None, True)
                    break
                for turn in turns:
                    tdr, tdc = delta(turn)
                    r2, c2 = r, c
                    while True:
                        r2 += tdr
                        c2 += tdc
                        if r2 < 0 or r2 >= N or c2 < 0 or c2 >= N:
                            break
                        tsq = r2 * N + c2
                        t2 = board[tsq]
                        if t2 == 0:
                            add_simple(tsq, KIND_NORMAL, None, False)
                        else:
                            if (t2 > 0) != own_pos:
                                add_simple(tsq, KIND_NORMAL, None, True)
                            break

    # 4) 狮子式「区域」走法：可走 1~2 步，第一步吃到敌子后可继续第二步
    if form.area >= 2:
        for d1 in range(8):
            dr1, dc1 = delta(d1)
            r1, c1 = fr + dr1, fc + dc1
            if r1 < 0 or r1 >= N or c1 < 0 or c1 >= N:
                continue
            sq1 = r1 * N + c1
            t1 = board[sq1]
            if t1 != 0 and (t1 > 0) == own_pos:
                continue
            if t1 == 0:
                add_simple(sq1, KIND_NORMAL, None, False)
            else:
                add_simple(sq1, KIND_NORMAL, None, True)
            for d2 in range(8):
                dr2, dc2 = delta(d2)
                r2, c2 = r1 + dr2, c1 + dc2
                if r2 < 0 or r2 >= N or c2 < 0 or c2 >= N:
                    continue
                sq2 = r2 * N + c2
                if sq2 == frm:
                    continue
                t2 = board[sq2]
                if t2 != 0 and (t2 > 0) == own_pos:
                    continue
                if t1 != 0:
                    add_simple(sq2, KIND_AREA, sq1, True)
                else:
                    add_simple(sq2, KIND_NORMAL, None, t2 != 0)

    # 5) 飞越吃：沿指定方向飞越并吃掉等级低于自己的棋子，可连续越过多个
    if form.range_cap:
        piece_rank = form.rank

        def push_range(to, caps_enemy):
            if not can_prom:
                push(to, KIND_RANGE, None, 0)
                return
            tr = to // N
            to_in = _in_zone(tr, color)
            may = to_in and (not from_in or caps_enemy)
            must = to_in and _farthest(tr, color) and must_far
            if must:
                push(to, KIND_RANGE, None, 1)
            elif may:
                push(to, KIND_RANGE, None, 0)
                push(to, KIND_RANGE, None, 1)
            else:
                push(to, KIND_RANGE, None, 0)

        for direction in form.range_cap:
            dr, dc = delta(direction)
            r, c = fr, fc
            caps_enemy = False
            while True:
                r += dr
                c += dc
                if r < 0 or r >= N or c < 0 or c >= N:
                    break
                rsq = r * N + c
                t = board[rsq]
                if t == 0:
                    push_range(rsq, caps_enemy)
                else:
                    t_rank = FORMS[t if t > 0 else -t].rank
                    if t_rank > piece_rank:
                        is_enemy = (t > 0) != own_pos
                        push_range(rsq, caps_enemy or is_enemy)
                        if is_enemy:
                            caps_enemy = True
                    else:
                        break

    # 6) 居食：原地吃掉相邻的敌子
    if form.igui:
        for direction in range(8):
            dr, dc = delta(direction)
            r, c = fr + dr, fc + dc
            if r < 0 or r >= N or c < 0 or c >= N:
                continue
            victim = r * N + c
            t = board[victim]
            if t != 0 and (t > 0) != own_pos:
                if can_prom and from_in:
                    push(frm, KIND_IGUI, victim, 0)
                    push(frm, KIND_IGUI, victim, 1)
                else:
                    push(frm, KIND_IGUI, victim, 0)

    return moves


def _all_choices(board, seat):
    """返回该席位所有合法走法的 {token: move} 字典。"""
    positive = seat == 1
    choices = {}
    for idx, code in enumerate(board):
        if code != 0 and (code > 0) == positive:
            for move in gen_moves(board, idx):
                choices[encode_token(move)] = move
    return choices


def _royal_count(board, seat):
    positive = seat == 1
    total = 0
    for code in board:
        if code != 0 and (code > 0) == positive:
            if FORMS[code if code > 0 else -code].royal:
                total += 1
    return total


def _position_key(board, turn):
    packed = array("h", board).tobytes()
    return hashlib.blake2b(packed + bytes((turn,)), digest_size=16).digest()


def _require(condition, message="这一步不符合大局将棋规则"):
    if not condition:
        raise ValueError(message)


def captures(board, move):
    """Occupied squares removed by a legal move, including friendly fire."""
    frm, to, _, kind, mid = move
    if kind == KIND_IGUI:
        return (mid,)
    if kind == KIND_AREA:
        return (mid, to) if board[to] else (mid,)
    if kind == KIND_RANGE:
        fr, fc = divmod(frm, N)
        tr, tc = divmod(to, N)
        step = ((tr > fr) - (tr < fr)) * N + (tc > fc) - (tc < fc)
        return tuple(i for i in range(frm + step, to + step, step) if board[i])
    return (to,) if board[to] else ()


def play_move(board, move):
    """Apply a generated move to the live board or an independent search board."""
    frm, to, promo, _, _ = move
    code = board[frm]
    taken = captures(board, move)
    for i in taken:
        board[i] = 0
    board[frm] = 0
    if promo:
        promoted = FORMS[abs(code)].promo
        code = promoted if code > 0 else -promoted
    board[to] = code  # 居食的终点就是起点
    return bool(taken or promo)


class Taikyoku:
    """两席对弈；真人桌与人机桌使用完全相同的规则。"""

    def __init__(self, players, host, options, seed=None):
        _require(type(players) is list and len(players) == 2 and all(
            type(p) is dict and type(p.get("id")) is int and p["id"] == i
            for i, p in enumerate(players, 1)), "大局将棋需要两个座位")
        _require(type(host) is int and host in (1, 2) and type(options) is dict
                 and not set(options) - {"solo", "level", "side", "arena", "clock"}
                 and type(options.get("solo", False)) is bool
                 and type(options.get("arena", False)) is bool
                 and not (options.get("solo") and options.get("arena"))
                 and type(options.get("clock", 15)) is int and options.get("clock", 15) in (5, 15)
                 and type(options.get("side", 1)) is int and options.get("side", 1) in (1, 2)
                 and options.get("level", "normal") in ("easy", "normal", "hard"), "对弈设置无效")
        self.level = options.get("level", "normal")
        self.rng = random.Random(seed)
        self.board = list(INITIAL_BOARD)
        self.ply = 0
        self.noProgress = 0
        self.turn = 1
        self.over = False
        self.winner = 0
        self.reason = ""
        self.message = "轮到先手"
        self.last = ""
        self.history = []
        self.choices = _all_choices(self.board, 1)
        self.seen = {_position_key(self.board, 1): 1}
        self._rows = list(self._row_status())

    def _row_status(self):
        counts = [0, 0]
        royals = [0, 0]
        for code in self.board:
            if code:
                seat = 0 if code > 0 else 1
                counts[seat] += 1
                if FORMS[code if code > 0 else -code].royal:
                    royals[seat] += 1
        return (dict(pieces=counts[0], royals=royals[0]), dict(pieces=counts[1], royals=royals[1]))

    def _finish(self, winner, reason, text):
        self.over = True
        self.winner = winner
        self.reason = reason
        self.message = text
        self.turn = 0
        self.choices = {}

    def _notation(self, token, move, mover):
        frm, to, promo, kind, mid = move
        form = FORMS[abs(self.board[frm])]
        fr, fc = divmod(frm, N)
        tr, tc = divmod(to, N)
        promo_text = "（升变为" + FORMS[form.promo].kanji + "）" if promo and form.promo else ""
        if kind == KIND_IGUI:
            vr, vc = divmod(mid, N)
            text = form.kanji + " 居食 行" + str(fr + 1) + "列" + str(fc + 1) + " 吃掉 行" + str(vr + 1) + "列" + str(vc + 1) + promo_text
        else:
            text = form.kanji + " 行" + str(fr + 1) + "列" + str(fc + 1) + " → 行" + str(tr + 1) + "列" + str(tc + 1)
            if kind == KIND_AREA and mid is not None:
                mr, mc = divmod(mid, N)
                text += "（两步吃：经 行" + str(mr + 1) + "列" + str(mc + 1) + "）"
            if kind == KIND_RANGE:
                text += "（飞越吃）"
            text += promo_text
        return str(self.ply + 1) + " " + ("▲" if mover == 1 else "△") + " " + text + "  " + token

    def _apply(self, move):
        progress = play_move(self.board, move)
        self.noProgress = 0 if progress else self.noProgress + 1
        self.ply += 1

    def act(self, pid, action):
        _require(type(pid) is int and pid in (1, 2), "无效席位")
        _require(not self.over, "本局已经结束")
        _require(type(action) is dict and type(action.get("op")) is str, "请选择走法")
        if action == {"op": "resign"}:
            self._finish(3 - pid, "resign", SIDE[pid] + "认输")
            return
        _require(pid == self.turn, "请等对方走棋")
        _require(set(action) == {"op", "m"} and action["op"] == "move"
                 and type(action["m"]) is str and action["m"] in self.choices,
                 "不能走到这里，请选择标出的落点")
        token = action["m"]
        move = self.choices[token]
        mover = self.turn
        self.history.append(self._notation(token, move, mover))
        self.history = self.history[-36:]
        self.last = token
        self._apply(move)
        # Publish final material even on the two early victory paths.
        self._rows = list(self._row_status())
        self.turn = 3 - mover
        next_seat = self.turn
        if _royal_count(self.board, next_seat) == 0:
            self._finish(mover, "royal", SIDE[mover] + "获胜 · " + REASONS["royal"])
            return
        next_choices = _all_choices(self.board, next_seat)
        if not next_choices:
            self._finish(mover, "stalemate", SIDE[mover] + "获胜 · " + REASONS["stalemate"])
            return
        key = _position_key(self.board, next_seat)
        visits = self.seen.get(key, 0) + 1
        self.seen[key] = visits
        self.choices = next_choices
        if visits >= 3:
            self._finish(0, "repetition", "和棋 · " + REASONS["repetition"])
        elif self.noProgress >= 1000:
            self._finish(0, "no_progress", "和棋 · " + REASONS["no_progress"])
        else:
            self.message = "轮到" + SIDE[self.turn]

    def view(self, pid):
        _require(type(pid) is int and pid in (1, 2), "无效席位")
        own = pid == self.turn and not self.over
        return dict(
            turn=self.turn,
            over=self.over,
            winner=self.winner,
            reason=self.reason,
            message=self.message,
            ply=self.ply,
            board=self.board.copy(),
            last=self.last,
            legal=list(self.choices) if own else [],
            history=self.history.copy(),
            noProgress=self.noProgress,
            counts=[dict(row) for row in self._rows],
        )

    def bot_action(self):
        _require(not self.over and self.choices, "本局已经结束")
        from .taikyoku_ai import choose
        return {"op": "move", "m": choose(self)}
