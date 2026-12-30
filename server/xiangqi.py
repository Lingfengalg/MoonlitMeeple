# SPDX-License-Identifier: GPL-3.0-or-later
"""Two-seat traditional Xiangqi with automatic casual repetition adjudication.

The board runs from a9 through i0. Uppercase is red. A move is the pair
(source, destination); the client submits only its four-character UCCI name.
"""
from functools import lru_cache
import random


SQUARES = tuple(chr(97+x) + str(9-y) for y in range(10) for x in range(9))
ORTH = ((1, 0), (-1, 0), (0, 1), (0, -1))
DIAG = ((1, 1), (1, -1), (-1, 1), (-1, -1))
PALACE = (frozenset(), frozenset(y*9+x for y in (7,8,9) for x in (3,4,5)),
          frozenset(y*9+x for y in (0,1,2) for x in (3,4,5)))
GLYPHS = dict(zip('RNBAKPCrnbakpc', '车马相仕帅兵炮车马象士将卒炮'))
KINGS = ('', 'K', 'k')
SIDES = ('', '红方', '黑方')
VALUES = {'K': 10000, 'R': 950, 'C': 455, 'N': 430, 'A': 205, 'B': 205, 'P': 110}
QUIET_LIMIT = 120


def initial():
    template = ('rnbakabnr', '.........', '.c.....c.', 'p.p.p.p.p', '.........',
                '.........', 'P.P.P.P.P', '.C.....C.', '.........', 'RNBAKABNR')
    return [c if c != '.' else '' for row in template for c in row]


def owner(piece):
    return (1 if piece.isupper() else 2) if piece else 0


def crossed(sq, pid):
    return sq < 45 if pid == 1 else sq >= 45


def require(condition, message):
    if not condition:
        raise ValueError(message)


def step(sq, dx, dy):
    x, y = sq % 9 + dx, sq // 9 + dy
    return y*9+x if 0 <= x < 9 and 0 <= y < 10 else None


@lru_cache(maxsize=90)
def geometry(sq):
    """Distinct orthogonal rays and horse legs in both lookup directions."""
    lines, outgoing, incoming = [], [], []
    for dx, dy in ORTH:
        ray = []
        at = step(sq, dx, dy)
        while at is not None:
            ray.append(at)
            at = step(at, dx, dy)
        lines.append(tuple(ray))
        for a in (-1, 1):
            jump = step(sq, 2*dx+a*dy, 2*dy+a*dx)
            if jump is not None:
                outgoing.append((jump, step(sq, dx, dy)))
                incoming.append((jump, step(jump, -dx, -dy)))
    return tuple(lines), tuple(outgoing), tuple(incoming)


def targets(board, src):
    """Potential destinations before occupancy and own-king safety checks."""
    piece = board[src]
    pid, kind = owner(piece), piece.upper()
    if kind in ('C','R'):
        for ray in geometry(src)[0]:
            screen = False
            for to in ray:
                if not board[to]:
                    if not screen:
                        yield to
                elif kind == 'C' and not screen:
                    screen = True
                else:
                    yield to
                    break
    elif kind == 'N':
        for to, leg in geometry(src)[1]:
            if not board[leg]:
                yield to
    elif kind == 'B':
        for dx, dy in DIAG:
            to = step(src, 2*dx, 2*dy)
            if to is not None and not crossed(to, pid) and not board[step(src, dx, dy)]:
                yield to
    elif kind in ('A','K'):
        for dx, dy in (ORTH if kind == 'K' else DIAG):
            to = step(src, dx, dy)
            if to in PALACE[pid]:
                yield to
    elif kind == 'P':
        to = step(src, 0, -1 if pid == 1 else 1)
        if to is not None:
            yield to
        if crossed(src, pid):
            for dx in (-1, 1):
                to = step(src, dx, 0)
                if to is not None:
                    yield to


def attacked(board, sq, pid):
    """Check threats to an occupied square from pid, including facing generals."""
    rook, cannon, horse, pawn, king, elephant, guard = 'RCNPKBA' if pid == 1 else 'rcnpkba'
    lines, _, reverse = geometry(sq)
    for axis, ray in enumerate(lines):
        screen = False
        for at in ray:
            p = board[at]
            if not p:
                continue
            if screen:
                if p == cannon:
                    return True
                break
            if p == rook:
                return True
            if p == king and (sq in PALACE[pid] and at == ray[0] or
                              axis >= 2 and board[sq] == KINGS[3-pid]):
                return True
            if p == pawn and at == ray[0] and (
                    (axis < 2 and crossed(at,pid)) or axis == (2 if pid == 1 else 3)):
                return True
            screen = True
    if any(board[src] == horse and not board[leg] for src,leg in reverse):
        return True
    # Guards and elephants only matter when scoring a non-royal target.
    if not crossed(sq,pid):
        for dx,dy in DIAG:
            mid = step(sq,dx,dy)
            if mid is None:
                continue
            if sq in PALACE[pid] and board[mid] == guard:
                return True
            src = step(sq,2*dx,2*dy)
            if src is not None and board[src] == elephant and not board[mid]:
                return True
    return False


def moved(board, src, to):
    after = board.copy()
    after[to], after[src] = after[src], ''
    return after


def legal_moves(board, pid):
    king = board.index(KINGS[pid])
    for src, piece in enumerate(board):
        if owner(piece) != pid:
            continue
        for to in targets(board, src):
            target = board[to]
            if owner(target) == pid or target == KINGS[3-pid]:
                continue
            if not attacked(moved(board,src,to),to if src == king else king,3-pid):
                yield src,to


def notation(board,src,to):
    piece = board[src]
    pid = owner(piece)
    def number(n):
        return '一二三四五六七八九'[n-1] if pid == 1 else str(n)
    def file(sq):
        return number(9-sq%9 if pid == 1 else sq%9+1)
    prefix = GLYPHS[piece]+file(src)
    if piece.upper() in 'RNCP':
        aligned = [sq for sq in range(src%9,90,9) if board[sq] == piece]
        if len(aligned) > 1:
            if pid == 2:
                aligned.reverse()
            column = aligned.index(src)
            tags = {2:'前后',3:'前中后',4:'前二三后',5:'前二三四后'}[len(aligned)]
            prefix = tags[column]+GLYPHS[piece]
            if piece.upper() == 'P' and any(sum(board[i] == piece for i in range(x,90,9))>1
                                             for x in range(9) if x != src%9):
                prefix += file(src)
    distance = (src//9-to//9)*(1 if pid==1 else -1)
    action = '进' if distance>0 else '退' if distance<0 else '平'
    end = file(to) if src%9 != to%9 else number(abs(distance))
    return prefix+action+end


class Xiangqi:
    def __init__(self, players, host, options, seed=None):
        require(type(players) is list and len(players)==2 and all(
            type(p) is dict and type(p.get('id')) is int and p['id']==i
            for i,p in enumerate(players,1)), '中国象棋需要两个席位')
        require(type(host) is int and host in (1,2) and (type(options) is dict and
                set(options) <= {"arena","clock","practice"} and
                type(options.get("arena",False)) is bool and type(options.get("practice",False)) is bool and
                type(options.get("clock",15)) is int and options.get("clock",15) in (5,15)), '本桌使用标准开局')
        self.rng = random.Random(seed)
        self.board = initial()
        self.turn = 1
        self._begin()

    def _begin(self):
        self.over = False
        self.last = self.reason = ''
        self.ply = self.quiet = self.winner = self.offered = 0
        self.history, self.checks, self.captured = [], [], [[],[]]
        self.seen = {self._key():[0]}
        self._prepare()

    def _key(self):
        return self.turn, tuple(self.board)

    def _prepare(self):
        square = self.board.index(KINGS[self.turn])
        self.check = SQUARES[square] if attacked(self.board,square,3-self.turn) else ''
        self.choices = {SQUARES[a]+SQUARES[b]:(a,b) for a,b in legal_moves(self.board,self.turn)}
        self.message = SIDES[self.turn]+('被将军' if self.check else '行棋')

    def _finish(self, winner, reason, text):
        self.over, self.winner, self.reason, self.message = True,winner,reason,text
        self.choices.clear()
        self.offered = 0

    def _adjudicate(self, mover, capture):
        # A captured piece can never return. Earlier positions are unreachable,
        # so only the current no-capture interval needs to remain in memory.
        if capture:
            self.seen.clear()
            self.checks.clear()
            self.quiet = 0
        else:
            self.quiet += 1
            self.checks.append(mover if self.check else 0)
        visits = self.seen.setdefault(self._key(),[])
        visits.append(self.quiet)
        if not self.choices:
            if self.check:
                return self._finish(mover,'mate','将死')
            return self._finish(mover,'blocked','困毙')
        if not any(piece and piece.upper() in 'RNCP' for piece in self.board):
            return self._finish(0,'material','双方只剩将帅及士象')
        if len(visits) >= 3:
            perpetual = []
            for offset, pid in enumerate((self.turn, mover)):
                span = self.checks[visits[-3]+offset:self.quiet:2]
                if span and all(checker==pid for checker in span):
                    perpetual.append(pid)
            if len(perpetual)==1:
                return self._finish(3-perpetual[0],'perpetual',SIDES[perpetual[0]]+'长将判负')
            return self._finish(0,'repetition','三次重复局面')
        if self.quiet >= QUIET_LIMIT:
            self._finish(0,'limit','连续 120 手未吃子')

    def act(self, pid, action):
        require(type(pid) is int and pid in (1,2),'无效席位')
        require(not self.over,'本局已结束')
        require(type(action) is dict and type(action.get('op')) is str,'请选择着法')
        if action == {'op':'resign'}:
            return self._finish(3-pid,'resign',SIDES[pid]+'认输')
        require(pid==self.turn,'请等对方走棋')
        if action == {'op':'accept'}:
            require(self.offered==3-pid,'对方尚未提和')
            return self._finish(0,'agreed','双方议和')
        key = action.get('ucci')
        offer = action.get('offer',False)
        require(action['op']=='move' and type(key) is str and key in self.choices and
                type(offer) is bool and not set(action)-{'op','ucci','offer'},'请选择标出的合法着点')
        src,to = self.choices[key]
        capture = self.board[to]
        if capture:
            self.captured[pid-1].append(capture)
        mark = notation(self.board,src,to)
        self.board = moved(self.board,src,to)
        self.offered = pid if offer else 0
        self.last, self.ply, self.turn = key, self.ply+1, 3-pid
        self._prepare()
        self.history.append(f'{self.ply} {mark} {key}'+(' 将' if self.check else ''))
        self.history = self.history[-40:]
        self._adjudicate(pid,capture)

    def view(self, pid):
        require(type(pid) is int and pid in (1,2),'无效席位')
        return dict(turn=self.turn, over=self.over, winner=self.winner, reason=self.reason,
                    message=self.message, check=self.check, ply=self.ply, quiet=self.quiet,
                    last=self.last, board=self.board.copy(), history=self.history.copy(),
                    captured=[row.copy() for row in self.captured], offered=self.offered,
                    legal=list(self.choices) if pid==self.turn and not self.over else [],
                    repetitions=len(self.seen[self._key()]))

    def bot_action(self):
        require(not self.over,'本局已结束')
        pid = self.turn
        other = 3-pid
        king = self.board.index(KINGS[other])
        def score(move):
            src,to = move
            after = moved(self.board,src,to)
            captured = self.board[to].upper()
            kind = after[to].upper()
            check = attacked(after,king,pid)
            if check and not any(legal_moves(after,other)):
                return 100_000
            value = VALUES.get(captured,0)
            if kind != 'K':
                if attacked(self.board,src,other):
                    value += VALUES[kind]*.28
                if attacked(after,to,other):
                    value -= VALUES[kind]*(.72 if attacked(after,to,pid) else 1.08)
                advance = (src//9-to//9)*(1 if pid==1 else -1)
                value += advance*(13 if kind=='P' else 3)
                value += 4-abs(4-to%9)
                if kind=='P' and not crossed(src,pid) and crossed(to,pid):
                    value += 56
            else:
                value -= 9
            if check:
                value += 46
            if (other,tuple(after)) in self.seen:
                value -= 170
            return value + self.rng.random()*20
        return dict(op='move',ucci=max(self.choices,key=lambda key:score(self.choices[key])))
