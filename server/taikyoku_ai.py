# SPDX-License-Identifier: GPL-3.0-or-later
"""A bounded tactical opponent for the 36x36 board, not an external engine."""
from time import thread_time

from .taikyoku import FORMS, N, _position_key, captures, gen_moves, play_move

WIN = 10_000_000


def material(form):
    # Rank controls which pieces may be swept; it isn't the piece's exchange value.
    if form.royal:
        return 100_000
    reach = sum(48 if not length else min(length, 8) * 10 for _, length in form.slides)
    return (90 + reach + 16 * len(form.jumps) + 100 * form.area + 95 * form.igui
            + 160 * len(form.range_cap) + 280 * (form.hook is not None))


VALUE = (0,) + tuple(material(f) for f in FORMS[1:])


def gain(board, move, sign, enemy_royals):
    frm, _, promote, _, _ = move
    score = 0
    if promote:
        piece = abs(board[frm])
        score = VALUE[FORMS[piece].promo] - VALUE[piece]
    for square in captures(board, move):
        piece = board[square] * sign
        if piece > 0:
            score -= VALUE[piece] * 1.4
        else:
            if FORMS[-piece].royal:
                enemy_royals -= 1
                if not enemy_royals:
                    return WIN
            score += VALUE[-piece]
    return score


def strongest_reply(board, sign, royal_count):
    """Check every enemy piece for a tactical reply, including igui and sweeps."""
    best = None
    for pos, piece in enumerate(board):
        if piece * sign <= 0:
            continue
        for move in gen_moves(board, pos):
            value = gain(board, move, sign, royal_count)
            if value == WIN:
                return WIN
            if best is None or value > best:
                best = value
    # No legal reply is also a win for the player who just moved.
    return -WIN if best is None else max(0, best)


def choose(game):
    board = game.board
    sign = 1 if game.turn == 1 else -1
    own, enemy = (row["royals"] for row in game._rows[::sign])
    level = game.level
    noise = {"easy": 85, "normal": 14, "hard": 4}[level]
    targets = [divmod(i, N) for i, p in enumerate(board) if p * sign < 0 and FORMS[abs(p)].royal]
    ranked = []
    escapes = []
    for token, move in game.choices.items():
        score = gain(board, move, sign, enemy)
        if score == WIN:
            return token
        frm, to, _, _, _ = move
        royal = FORMS[abs(board[frm])].royal
        if not royal:
            # Prefer development and approach a real target, not just the far rank.
            r, c = divmod(to, N)
            distance = min((max(abs(r-y), abs(c-x)) for y,x in targets), default=0)
            score += (N - distance) * 1.5 + min(5, sign * (frm // N - r)) * 2
        score += game.rng.random() * noise
        ranked.append((score, token))
        if royal and own == 1:
            escapes.append((score, token))
    ranked.sort(reverse=True)
    if level == "easy":
        return ranked[0][1]

    # Work on copies. Limit expensive reply generation on the shared light host.
    hard = level == "hard"
    deadline = thread_time() + (.14 if hard else .065)
    candidates = ranked[:12 if hard else 5]
    if escapes:
        candidates += sorted(escapes, reverse=True)[:8]
    tried = set()
    best, selected = -2 * WIN, ranked[0][1]
    for score, token in candidates:
        if token in tried:
            continue
        if tried and thread_time() > deadline and best > -WIN / 2:
            break
        tried.add(token)
        move = game.choices[token]
        frm, to, promote, _, _ = move
        after = board.copy()
        progress = play_move(after, move)
        count = own + int(FORMS[abs(after[to])].royal) - int(FORMS[abs(board[frm])].royal)
        reply = strongest_reply(after, -sign, count)
        if reply == -WIN:
            return token
        visits = game.seen.get(_position_key(after, 3-game.turn), 0)
        if visits >= 2 or (not progress and game.noProgress >= 999):
            score = 0
        elif reply == WIN:
            score -= WIN
        else:
            score -= reply * (1 if hard else .75) + 80 * visits
            if hard:
                # Reward useful threats from the piece just developed, not raw mobility.
                threats = (gain(after, m, sign, enemy) for m in gen_moves(after, to))
                score += .15 * min(1800, max(0, max(threats, default=0)))
        if score > best:
            selected, best = token, score
    return selected
