# SPDX-License-Identifier: GPL-3.0-or-later
"""Traditional two-person shogi. The only wire move syntax is USI.

A signed integer encodes side, face and promotion. Captured pieces return to
the captor's stand, never to a client-supplied board. All hands are public.
"""
from functools import lru_cache
import random


P, L, N, S, G, B, R, K = range(1, 9)
PROMOTE = 8
HAND = (R, B, G, S, N, L, P)
CODE = ".PLNSGBRK"
NAMES = ("", "步", "香", "桂", "银", "金", "角", "飞", "玉", "と", "成香", "成桂", "成银", "", "马", "龙")
VALUE = (0, 100, 295, 335, 455, 545, 790, 970, 20000, 560, 545, 535, 540, 0, 1010, 1190)
SIDE = ("", "先手", "后手")
SQUARES = tuple(str(9 - x) + chr(97 + y) for y in range(9) for x in range(9))
ORTH = ((0, -1), (0, 1), (-1, 0), (1, 0))
DIAG = ((-1, -1), (1, -1), (-1, 1), (1, 1))
GOLD = ORTH + ((-1, -1), (1, -1))
STEPS = {
    K: ORTH + DIAG, G: GOLD, S: DIAG + ((0, -1),), N: ((-1, -2), (1, -2)), P: ((0, -1),),
    P+8: GOLD, L+8: GOLD, N+8: GOLD, S+8: GOLD, B+8: ORTH, R+8: DIAG,
}
RAYS = {L: ((0, -1),), R: ORTH, R+8: ORTH, B: DIAG, B+8: DIAG}


def require(condition, message="这一步不符合将棋规则"):
    if not condition:
        raise ValueError(message)


def sign(pid):
    return 1 if pid == 1 else -1


def bare(piece):
    return abs(piece) - (8 if abs(piece) > K else 0)


def symbol(piece):
    if not piece:
        return ""
    key = CODE[bare(piece)]
    return ("+" if abs(piece) > K else "") + (key if piece > 0 else key.lower())


def zone(square, side):
    return square < 27 if side == 1 else square >= 54


def stranded(kind, square, side):
    depth = square // 9 if side == 1 else 8 - square // 9
    return (kind in (P, L) and not depth) or (kind == N and depth < 2)


def _path(square, dx, dy, jumps=False):
    x, y = square % 9 + dx, square // 9 + dy
    while 0 <= x < 9 and 0 <= y < 9:
        yield y * 9 + x
        if jumps:
            break
        x, y = x + dx, y + dy


@lru_cache(maxsize=2592)
def geometry(piece, origin):
    d = 1 if piece > 0 else -1
    return tuple(tuple(_path(origin, dx, dy*d, single))
                 for choices, single in ((STEPS, True), (RAYS, False))
                 for dx, dy in choices.get(abs(piece), ()))


@lru_cache(maxsize=162)
def threats(target, side):
    """Reverse attack rays for a square. Only the first blocker can attack."""
    short = {}
    for kind, steps in STEPS.items():
        for dx, dy in steps:
            for at in _path(target, -dx, -side*dy, True):
                short.setdefault(at, []).append(kind*side)
    lines = []
    for dx, dy in ORTH + DIAG:
        kinds = (B*side, (B+8)*side) if dx and dy else (R*side, (R+8)*side)
        if (dx, dy) == (0, side):
            kinds += (L*side,)
        lines.append((tuple(_path(target, dx, dy)), kinds))
    return tuple((sq, tuple(ids)) for sq, ids in short.items()), tuple(lines)


def attacked(board, target, side):
    short, lines = threats(target, side)
    for sq, allowed in short:
        if board[sq] in allowed:
            return True
    for path, allowed in lines:
        for sq in path:
            if board[sq]:
                if board[sq] in allowed:
                    return True
                break
    return False


def initial():
    row = [L, N, S, G, K, G, S, N, L]
    return ([-v for v in row] + [0, -R, 0, 0, 0, 0, 0, -B, 0] + [-P]*9 +
            [0]*27 + [P]*9 + [0, B, 0, 0, 0, 0, 0, R, 0] + row)


def usi(move):
    start, dest, promote = move
    return (CODE[-start] + "*" if start < 0 else SQUARES[start]) + SQUARES[dest] + ("+" if promote else "")


def shifted(board, side, move):
    start, dest, promote = move
    after = board.copy()
    if start < 0:
        after[dest] = -start * side
    else:
        after[dest] = after[start] + (PROMOTE * side if promote else 0)
        after[start] = 0
    return after


def board_moves(board, side):
    king = board.index(K*side)
    for start, piece in enumerate(board):
        kind = piece * side
        if kind <= 0:
            continue
        for path in geometry(piece, start):
            for dest in path:
                target = board[dest]
                if target * side > 0 or abs(target) == K:
                    break
                after = shifted(board, side, (start, dest, False))
                if not attacked(after, dest if kind == K else king, -side):
                    if not stranded(kind, dest, side):
                        yield start, dest, False
                    if kind in (P, L, N, S, B, R) and (zone(start, side) or zone(dest, side)):
                        yield start, dest, True
                if target:
                    break


def legal_moves(board, side, held):
    """Generate only legal board moves and drops; never expose pseudo-legal moves."""
    yield from board_moves(board, side)
    if not any(held):
        return
    king, other = board.index(K*side), board.index(-K*side)
    pawn_files = {i % 9 for i, piece in enumerate(board) if piece == side*P}
    for kind in HAND:
        if not held[kind]:
            continue
        for dest, target in enumerate(board):
            if target or stranded(kind, dest, side):
                continue
            if kind == P and dest % 9 in pawn_files:
                continue
            move = -kind, dest, False
            after = shifted(board, side, move)
            if attacked(after, king, -side):
                continue
            # A newly dropped pawn checks from the adjacent square. A reply
            # cannot interpose or capture by dropping, so board moves suffice.
            if kind == P and dest - 9*side == other and not any(board_moves(after, -side)):
                continue
            yield move


def declaration(board, held, pid):
    side = sign(pid)
    king = board.index(side*K)
    camp = [bare(piece) for i, piece in enumerate(board)
            if 0 < side*piece != K and zone(i, side)]
    score = sum((5 if k in (R, B) else 1)*(held[k] + camp.count(k)) for k in HAND)
    minimum = 28 if pid == 1 else 27
    eligible = zone(king, side) and not attacked(board, king, -side) and len(camp) >= 10 and score >= minimum
    return dict(count=len(camp), score=score, minimum=minimum, entered=zone(king, side), eligible=eligible)


class Shogi:
    """Two seats, public reserves, a private legal list for the player to move."""
    def __init__(self, players, host, options, seed=None):
        require(type(players) is list and len(players) == 2 and all(
            type(p) is dict and type(p.get("id")) is int and p["id"] == i
            for i, p in enumerate(players, 1)), "日本将棋需要两席")
        require(type(host) is int and host in (1, 2) and (type(options) is dict and
                set(options) <= {"arena","clock","practice"} and
                type(options.get("arena",False)) is bool and type(options.get("practice",False)) is bool and
                type(options.get("clock",15)) is int and options.get("clock",15) in (5,15)), "使用标准九路棋盘")
        self.rng = random.Random(seed)
        self.board = initial()
        self.held = [[0] * 8 for _ in range(2)]
        self.turn = 1
        self._begin()

    def _begin(self):
        self.ply = self.winner = 0
        self.over = False
        self.last = self.reason = ""
        self.history, self.checks = [], []
        self.seen = {self._key(): [0]}
        self._prepare()

    def _key(self):
        return self.turn, tuple(self.board), tuple(self.held[0]), tuple(self.held[1])

    def _prepare(self):
        side = sign(self.turn)
        king = self.board.index(side*K)
        self.check = SQUARES[king] if attacked(self.board, king, -side) else ""
        self.camps = [declaration(self.board, self.held[i-1], i) for i in (1, 2)]
        self.choices = {usi(move): move for move in legal_moves(self.board, side, self.held[self.turn - 1])}
        self.message = SIDE[self.turn] + ("被将军" if self.check else "行棋")

    def _finish(self, winner, reason, text):
        self.over, self.winner, self.reason, self.message = True, winner, reason, text
        self.choices.clear()

    def _record(self, mover):
        # A repeated position includes both stands and the next player.
        self.checks.append(mover if self.check else 0)
        visits = self.seen.setdefault(self._key(), [])
        visits.append(self.ply)
        if not self.choices:
            if self.check:
                return self._finish(mover, "mate", "将死")
            return self._finish(mover, "blocked", "无合法着手")
        if len(visits) >= 4:
            # Compare every move from the first to the fourth occurrence, not
            # just the instant at which the fourth position was reached.
            for offset, player in enumerate((self.turn, mover)):
                sequence = self.checks[visits[-4]+offset:self.ply:2]
                if sequence and all(p == player for p in sequence):
                    return self._finish(3-player, "perpetual", SIDE[player]+"连续将军判负")
            return self._finish(0, "repetition", "同一局面出现四次 · 千日手")
        if self.ply >= 500 and not self.check:
            self._finish(0, "limit", "五百手持将棋")

    def act(self, pid, action):
        require(type(pid) is int and pid in (1, 2), "无效席位")
        require(not self.over, "本局已结束")
        require(type(action) is dict and type(action.get("op")) is str, "请选择着法")
        if action == {"op": "resign"}:
            return self._finish(3-pid, "resign", SIDE[pid]+"认输")
        require(pid == self.turn, "请等对方走棋")
        if action == {"op": "claim"}:
            require(self.camps[pid-1]["eligible"], "尚未满足入玉宣言条件")
            return self._finish(pid, "entering", "入玉宣言胜")
        key = action.get("usi")
        require(set(action) == {"op", "usi"} and action["op"] == "move" and
                type(key) is str and key in self.choices, "不能走到这里，请选择标出的着点")
        move = self.choices[key]
        start, dest, promoted = move
        capture = self.board[dest]
        kind = abs(self.board[start]) if start >= 0 else -start
        self.board = shifted(self.board, sign(pid), move)
        if capture:
            self.held[pid-1][bare(capture)] += 1
        if start < 0:
            self.held[pid-1][kind] -= 1
        self.ply += 1
        self.last = key
        suffix = "打" if start < 0 else "成" if promoted else ""
        notation = SQUARES[dest][0] + "一二三四五六七八九"[dest//9] + NAMES[kind] + suffix
        self.history.append(f'{self.ply} {"▲" if pid == 1 else "△"} {notation}  {key}')
        self.history = self.history[-36:]
        self.turn = 3 - pid
        self._prepare()
        self._record(pid)

    def view(self, pid):
        require(type(pid) is int and pid in (1, 2), "无效席位")
        own = pid == self.turn and not self.over
        return dict(turn=self.turn, over=self.over, winner=self.winner, reason=self.reason,
                    message=self.message, ply=self.ply, check=self.check, last=self.last,
                    board=[symbol(p) for p in self.board], history=self.history.copy(),
                    reserves=[{CODE[k]: row[k] for k in HAND if row[k]} for row in self.held],
                    legal=list(self.choices) if own else [], repetitions=len(self.seen[self._key()]),
                    camps=[dict(v) for v in self.camps], claim=own and self.camps[pid-1]["eligible"])

    def bot_action(self):
        require(not self.over, "本局已结束")
        if self.camps[self.turn-1]["eligible"]:
            return dict(op="claim")
        side = sign(self.turn)
        enemy = self.board.index(-side * K)
        held = self.held[2-self.turn]

        def quality(move):
            start, dest, promotion = move
            board = shifted(self.board, side, move)
            gain = self.board[dest]
            check = attacked(board, enemy, side)
            if check and not any(legal_moves(board, -side, held)):
                return 1_000_000
            value = VALUE[abs(gain)] + VALUE[bare(gain)] * .78
            if promotion:
                value += VALUE[abs(board[dest])] - VALUE[abs(self.board[start])]
            if start >= 0 and attacked(self.board, start, -side):
                value += VALUE[abs(self.board[start])] * .24
            cost = VALUE[abs(board[dest])]
            if attacked(board, dest, -side):
                value -= cost * (1.14 if attacked(board, dest, side) else 1.57)
            if check:
                value += 103
            if start < 0:
                value -= cost * .08
            distance = max(abs(enemy % 9 - dest % 9), abs(enemy // 9 - dest // 9))
            if cost < VALUE[K]:
                value += (8 - distance)*4 + (12 if zone(dest, side) else 0)
                if start >= 0:
                    value += (start//9 - dest//9) * side * 8
            else:
                value -= 19
            return value + self.rng.random() * 21

        key = max(self.choices, key=lambda name: quality(self.choices[name]))
        return dict(op="move", usi=key)
