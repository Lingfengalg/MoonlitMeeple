# SPDX-License-Identifier: GPL-3.0-or-later
"""Authority for classic open-information games. No client supplies a board or result."""
from random import Random

from . import _chess as chess


def check(condition, message="操作不合法"):
    if not condition:
        raise ValueError(message)


class Duel:
    def __init__(self, players, host, options, seed=None):
        check(len(players) == 2 and {p["id"] for p in players} == {1, 2})
        self.rng = Random(seed)
        self.turn = 1
        self.winner = 0
        self.over = False
        self.log = []
        self.message = ""

    def end(self, winner, reason):
        self.over, self.winner, self.message = True, winner, reason
        self.log.append(reason)

    def move(self, pid, a):
        check(not self.over and pid in (1, 2) and isinstance(a, dict), "本局已经结束")
        if a.get("op") == "resign":
            self.end(3-pid, f"{pid} 号认输")
            return False
        return True

    def base(self):
        return dict(turn=self.turn, over=self.over, winner=self.winner,
                    message=self.message, history=self.log[-48:])


class Chess(Duel):
    REASONS = {"CHECKMATE": "将死", "STALEMATE": "逼和", "INSUFFICIENT_MATERIAL": "子力不足",
               "FIVEFOLD_REPETITION": "五次重复局面", "SEVENTYFIVE_MOVES": "七十五回合规则",
               "FIFTY_MOVES": "五十回合规则", "THREEFOLD_REPETITION": "三次重复局面"}
    VALUE = (0, 100, 320, 330, 500, 900, 20000)

    def __init__(self, players, host, options, seed=None):
        super().__init__(players, host, options, seed)
        self.board = chess.Board()
        self.message = "白方先行"
        self.offer = 0
        self.captured = [[], []]

    def finish(self, outcome):
        winner = 0 if outcome.winner is None else (1 if outcome.winner else 2)
        self.end(winner, self.REASONS[outcome.termination.name])

    def act(self, pid, a):
        if not self.move(pid, a):
            return
        op = a.get("op")
        if op == "accept":
            check(self.offer == 3-pid, "没有待确认的和棋请求")
            return self.end(0, "双方同意和棋")
        if op == "offer":
            check(not self.offer, "已有和棋请求")
            self.offer = pid
            return
        if op == "decline":
            check(self.offer == 3-pid, "没有待确认的和棋请求")
            self.offer = 0
            return
        check(self.turn == pid, "还未轮到你")
        board = self.board
        if op == "claim":
            result = board.outcome(claim_draw=True)
            check(result is not None and result.winner is None, "未达可申和条件")
            return self.finish(result)
        uci = a.get("uci")
        check(op == "move" and type(uci) is str and 4 <= len(uci) <= 5, "请选择棋子和位置")
        # Do not allow null moves, Chess960 UCI aliases, or arbitrary promotions.
        move = next((m for m in board.legal_moves if m.uci() == uci), None)
        check(move is not None, "这一步会违反行棋规则")
        san = board.san(move)
        if board.is_capture(move):
            piece = board.piece_at(move.to_square)
            self.captured[pid-1].append(piece.symbol() if piece else ("p" if pid == 1 else "P"))
        self.log.append(f"{board.fullmove_number}{'.' if pid == 1 else '…'} {san}")
        board.push(move)
        self.turn = 3-pid
        if self.offer == self.turn:
            self.offer = 0
        outcome = board.outcome()
        if outcome:
            self.finish(outcome)
        else:
            self.message = ("白方" if self.turn == 1 else "黑方") + ("被将军" if board.is_check() else "行棋")

    def view(self, pid):
        b = self.board
        own = pid == self.turn and not self.over
        return self.base() | dict(
            pieces={chess.square_name(s): piece.symbol() for s, piece in b.piece_map().items()},
            legal=[m.uci() for m in b.legal_moves] if own else [], offer=self.offer,
            claim=own and b.can_claim_draw(), last=b.peek().uci() if b.move_stack else "",
            check=chess.square_name(b.king(b.turn)) if b.is_check() else "",
            captured=[list(c) for c in self.captured], ply=b.ply(), fen=b.fen())

    def bot_action(self):
        board = self.board
        if self.offer == 3-self.turn:
            return {"op": "accept" if board.ply() > 50 or board.can_claim_draw() else "decline"}
        if board.can_claim_draw():
            return {"op": "claim"}

        def evaluate(m):
            captured = board.piece_type_at(m.to_square) or (1 if board.is_en_passant(m) else 0)
            score = self.VALUE[captured]+self.VALUE[m.promotion or 0]+self.rng.random()*20
            score += 15 * board.is_castling(m) + 4*(3-chess.square_distance(m.to_square, chess.E4))
            board.push(m)
            try:
                if board.is_checkmate():
                    return 100000
                if board.is_attacked_by(board.turn, m.to_square):
                    score -= self.VALUE[board.piece_type_at(m.to_square)]*.75
                return score + (35 if board.is_check() else 0)
            finally:
                board.pop()
        moves = list(board.legal_moves)
        return {"op": "move", "uci": max(moves, key=evaluate).uci()}


class Go(Duel):
    """Area scoring; positional superko; two passes open a bilateral dead-chain review."""
    def __init__(self, players, host, options, seed=None):
        super().__init__(players, host, options, seed)
        n = options.get("size", 9)
        check(type(n) is int and n in (9, 13, 19), "棋盘可选 9、13 或 19 路")
        self.n = n
        self.board = [0] * (n*n)
        self.adj = [tuple(j for j in (i-n, i+n, i-1, i+1)
                          if 0 <= j < n*n and (j//n == i//n or j % n == i % n)) for i in range(n*n)]
        self.seen = {bytes(self.board)}
        self.captures = [0, 0]
        self.passes = 0
        self.komi = 7.5
        self.review = False
        self.dead = set()
        self.accepted = set()
        self.last = None
        self.ply = 0
        self.message = "黑先，白贴 7.5 目"

    def group(self, b, i):
        group, liberties, stack = {i}, set(), [i]
        while stack:
            for j in self.adj[stack.pop()]:
                if j not in group and b[j] == b[i]:
                    group.add(j)
                    stack.append(j)
                elif b[j] == 0 and b[i]:
                    liberties.add(j)
        return group, liberties

    def trial(self, i, color):
        check(self.board[i] == 0, "这里已有棋子")
        b = self.board.copy()
        b[i] = color
        removed = set()
        for j in self.adj[i]:
            if b[j] == 3-color:
                group, liberty = self.group(b, j)
                if not liberty:
                    removed.update(group)
                    for k in group:
                        b[k] = 0
        own, liberties = self.group(b, i)
        check(liberties, "禁入点，不能自提")
        check(bytes(b) not in self.seen, "全局同形，不能立即回提或重复棋局")
        return b, removed, own, liberties

    def scores(self):
        b = [0 if i in self.dead else v for i, v in enumerate(self.board)]
        score = [b.count(1), b.count(2) + self.komi]
        area = [0] * len(b)
        scanned = set()
        for i, c in enumerate(b):
            if c or i in scanned:
                continue
            group, _ = self.group(b, i)
            scanned.update(group)
            boundary = {b[j] for p in group for j in self.adj[p] if b[j]}
            if len(boundary) == 1:
                color = boundary.pop()
                score[color-1] += len(group)
                for j in group:
                    area[j] = color
        return score, area

    def point(self, a):
        i = a.get("i")
        check(type(i) is int and 0 <= i < self.n**2, "请选择棋盘上的交叉点")
        return i

    def label(self, i):
        return "ABCDEFGHJKLMNOPQRST"[i % self.n] + str(self.n-i//self.n)

    def act(self, pid, a):
        if not self.move(pid, a):
            return
        op = a.get("op")
        name = "黑" if pid == 1 else "白"
        if self.review:
            if op == "mark":
                i = self.point(a)
                check(self.board[i], "请选择要标记的棋块")
                chain = self.group(self.board, i)[0]
                self.dead.symmetric_difference_update(chain)
                self.accepted.clear()
                self.message = name + ("标记死子 " if i in self.dead else "取消标记 ") + self.label(i)
            elif op == "accept":
                check(pid not in self.accepted, "已确认点目，请等待对方")
                self.accepted.add(pid)
                self.turn = 3-pid
                self.message = name + "方确认点目"
                if len(self.accepted) == 2:
                    score, _ = self.scores()
                    winner = 1 if score[0] > score[1] else 2
                    self.end(winner, f"黑 {score[0]} · 白 {score[1]}，{'黑' if winner==1 else '白'}胜 {abs(score[0]-score[1]):g} 目")
            elif op == "resume":
                self.review, self.passes, self.turn = False, 0, self.after_pass
                self.accepted.clear()
                self.dead.clear()
                self.message = name + "方要求续弈"
                self.log.append(self.message)
            else:
                raise ValueError("请先完成点目或申请续弈")
            return
        check(self.turn == pid, "还未轮到你")
        if op == "pass":
            self.passes += 1
            self.last = None
            self.message = name + "方停一手"
            if self.passes == 2:
                self.review = True
                self.after_pass = 3-pid
                self.message = "双方停手，请标记死子并共同确认"
        else:
            check(op == "place", "请落子或停一手")
            i = self.point(a)
            b, removed, _, _ = self.trial(i, pid)
            self.seen.add(bytes(b))
            self.board = b
            self.captures[pid-1] += len(removed)
            self.passes = 0
            self.last = i
            self.message = name + " " + self.label(i) + (f"  提 {len(removed)} 子" if removed else "")
        self.log.append(f"{self.ply+1} · {self.message}")
        self.ply += 1
        self.turn = 3-pid

    def view(self, pid):
        score, area = self.scores() if self.review else (None, None)
        return self.base() | dict(
            size=self.n, board=self.board.copy(), last=self.last, captures=self.captures.copy(),
            passes=self.passes, review=self.review, komi=self.komi, dead=sorted(self.dead),
            accepted=sorted(self.accepted), score=score, area=area, ply=self.ply)

    def bot_action(self):
        if self.review:
            return {"op": "accept"}
        if self.passes and self.ply > self.n*self.n*.6:
            return {"op": "pass"}
        choices = []
        own = self.turn
        for i, c in enumerate(self.board):
            if c or all(self.board[j] == own for j in self.adj[i]):
                continue
            try:
                _, removed, chain, liberty = self.trial(i, own)
            except ValueError:
                continue
            score = len(removed)*18 + min(4, len(liberty)) + self.rng.random()*5
            if len(liberty) == 1:
                score -= 5 + len(chain)
            if any(self.board[j] == own and len(self.group(self.board, j)[1]) == 1 for j in self.adj[i]):
                score += 9
            if score > 0:
                choices.append((score, i))
        return {"op": "place", "i": max(choices)[1]} if choices else {"op": "pass"}
