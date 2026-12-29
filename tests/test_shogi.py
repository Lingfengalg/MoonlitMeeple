# SPDX-License-Identifier: GPL-3.0-or-later
"""Offline cases for two-seat traditional shogi. No server, browser or files."""
import unittest
from collections import Counter
from copy import deepcopy

from server.shogi import (
    P, L, N, S, G, B, R, K, SQUARES, HAND, Shogi,
    attacked, bare, board_moves, geometry, shifted, symbol,
)


ROUTE = "7g7f 3c3d 8h2b+ 4a5b B*4b 5a4a 2b3a".split()
idx = SQUARES.index


def game(seed=0):
    return Shogi([dict(id=1), dict(id=2)], 1, {}, seed)


def puzzle(pieces, held=None, turn=1):
    m = game()
    m.board = [0] * 81
    for sq, piece in pieces.items():
        m.board[idx(sq)] = piece
    assert m.board.count(K) == m.board.count(-K) == 1
    m.turn = turn
    for kind, count in (held or {}).items():
        m.held[turn-1][kind] = count
    m._begin()
    return m


def step(m, key):
    m.act(m.turn, dict(op="move", usi=key))


def inventory(m):
    totals = Counter(bare(v) for v in m.board if v)
    for stand in m.held:
        for k in HAND:
            totals[k] += stand[k]
    return totals


class Rules(unittest.TestCase):
    def reject(self, game, pid, command):
        state = [game.view(i) for i in (1, 2)]
        with self.assertRaises(ValueError):
            game.act(pid, command)
        self.assertEqual([game.view(i) for i in (1, 2)], state)

    def test_opening_perft_and_orientation(self):
        m = game()
        self.assertEqual("".join(m.view(1)["board"][:9]), "lnsgkgsnl")
        self.assertEqual("".join(m.view(1)["board"][-9:]), "LNSGKGSNL")
        self.assertEqual(inventory(m), {K: 2, R: 2, B: 2, G: 4, S: 4, N: 4, L: 4, P: 18})
        self.assertIn("7g7f", m.view(1)["legal"])
        self.assertFalse(m.view(2)["legal"])

        # No hand piece can be held before either side has played its first move.
        def perft(board, d, depth):
            if depth == 1:
                return sum(1 for _ in board_moves(board, d))
            return sum(perft(shifted(board, d, move), -d, depth-1) for move in board_moves(board, d))
        self.assertEqual([perft(m.board, 1, n) for n in (1, 2, 3)], [30, 900, 25470])

    def test_attack_scanner_agrees_with_movement_for_every_piece(self):
        for side in (1, -1):
            for kind in (P, L, N, S, G, B, R, K, P+8, L+8, N+8, S+8, B+8, R+8):
                for origin in (0, 8, 19, 35, 40, 72, 80):
                    board = [0] * 81
                    board[origin] = side * kind
                    reaches = {t for path in geometry(side * kind, origin) for t in path}
                    self.assertEqual({sq for sq in range(81) if attacked(board, sq, side)}, reaches)
        board = [0] * 81
        board[idx("5c")], board[idx("5d")] = -L, P
        self.assertTrue(attacked(board, idx("5d"), -1))
        self.assertFalse(attacked(board, idx("5e"), -1))
        self.assertFalse(attacked(board, idx("5b"), -1))

    def test_promotion_from_inside_outside_and_forced_by_dead_rank(self):
        base = {"9i": K, "1a": -K}
        for kind, origin, dest in ((P, "5d", "5c"), (S, "5c", "4d"), (B, "5c", "4b"),
                                   (R, "5d", "5a"), (L, "5f", "5c")):
            m = puzzle(base | {origin: kind})
            self.assertIn(origin+dest, m.choices)
            self.assertIn(origin+dest+"+", m.choices)
        for kind, origin, dest in ((P, "5b", "5a"), (L, "5e", "5a"),
                                   (N, "5d", "4b"), (N, "5c", "6a")):
            m = puzzle(base | {origin: kind})
            self.assertNotIn(origin+dest, m.choices)
            step(m, origin+dest+"+")
            self.assertEqual(m.board[idx(dest)], kind + 8)
        back = puzzle(base | {"5h": -P}, turn=2)
        self.assertNotIn("5h5i", back.choices)
        step(back, "5h5i+")
        self.assertEqual(symbol(back.board[idx("5i")]), "+p")
        for kind in (G, P+8, L+8, N+8, S+8, B+8, R+8):
            m = puzzle(base | {"5c": kind})
            self.assertFalse(any(k.endswith("+") for k in m.choices))
        self.assertNotIn("7g7f+", game().choices)

    def test_promoted_piece_abilities_and_friendly_blockers(self):
        base = {"9i": K, "1a": -K}
        for kind, reach in ((G, 6), (S, 5), (N, 2), (P+8, 6), (L+8, 6), (N+8, 6), (S+8, 6)):
            m = puzzle(base | {"5e": kind})
            self.assertEqual(len({k[:4] for k in m.choices if k.startswith("5e")}), reach)
        dragon = puzzle(base | {"5e": R+8, "5c": P})
        for k in ("5e4d", "5e5d", "5e9e"):
            self.assertIn(k, dragon.choices)
        for k in ("5e3c", "5e5c", "5e5b"):
            self.assertNotIn(k, dragon.choices)
        horse = puzzle(base | {"5e": B+8})
        self.assertIn("5e5d", horse.choices)
        self.assertIn("5e3c", horse.choices)
        self.assertNotIn("5e5c", horse.choices)
        self.assertNotIn("5e1a", horse.choices)  # The opposing king is never captured.

    def test_capture_demotes_and_drop_resets_ownership(self):
        m = puzzle({"9i": K, "1a": -K, "5d": R, "5c": -(S+8)})
        expected = inventory(m)
        step(m, "5d5c+")
        self.assertEqual(m.held[0][S], 1)
        self.assertEqual(m.view(2)["reserves"][0], {"S": 1})
        step(m, "1a2a")
        self.assertNotIn("S*5c", m.choices)
        self.assertNotIn("S*5e+", m.choices)
        step(m, "S*5e")
        self.assertEqual(m.board[idx("5e")], S)
        self.assertFalse(m.held[0][S])
        self.assertEqual(inventory(m), expected)

    def test_nifu_does_not_count_promoted_pawns_and_drop_rank_limits(self):
        pieces = {"9i": K, "1a": -K, "5g": P, "4g": P+8}
        m = puzzle(pieces, {P: 1, L: 1, N: 1})
        self.assertNotIn("P*5f", m.choices)
        self.assertIn("P*4f", m.choices)
        for bad in ("P*3a", "L*4a", "N*5a", "N*5b", "P*9i", "P*1a"):
            self.assertNotIn(bad, m.choices)
        self.assertIn("N*5c", m.choices)
        back = puzzle(pieces, {P: 1, L: 1, N: 1}, turn=2)
        for bad in ("P*4i", "L*4i", "N*4h", "N*4i"):
            self.assertNotIn(bad, back.choices)
        self.assertIn("P*5f", back.choices)

    def test_check_evasions_drops_pins_and_king_contact(self):
        base = {"5i": K, "1a": -K, "5a": -R}
        m = puzzle(base, {P: 1})
        self.assertEqual(m.check, "5i")
        self.assertIn("P*5h", m.choices)
        self.assertNotIn("P*4h", m.choices)
        self.reject(m, 1, dict(op="move", usi="5i5h"))
        step(m, "P*5h")
        self.assertEqual(m.check, "")
        m = puzzle(base | {"5h": G})
        self.assertNotIn("5h4h", m.choices)
        self.assertIn("5h5g", m.choices)
        m = puzzle({"5i": K, "5g": -K})
        self.assertNotIn("5i5h", m.choices)

    def test_drop_pawn_mate_prohibited_other_mates_and_pawn_checks_allowed(self):
        box = {"9i": K, "5a": -K, "4a": -L, "6a": -L, "4b": -P, "6b": -P}
        m = puzzle(box | {"5c": G}, {P: 1, G: 1})
        self.reject(m, 1, {"op": "move", "usi": "P*5b"})
        step(m, "G*5b")
        self.assertEqual((m.reason, m.winner), ("mate", 1))
        m = puzzle(box | {"5c": P, "5d": R})
        step(m, "5c5b")
        self.assertEqual((m.reason, m.winner), ("mate", 1))
        open_square = dict(box)
        del open_square["4a"]
        m = puzzle(open_square | {"5c": G}, {P: 1})
        step(m, "P*5b")
        self.assertIn("5a4a", m.choices)
        m = puzzle(box | {"4a": -G, "5c": G}, {P: 1})
        step(m, "P*5b")
        self.assertIn("4a5b", m.choices)

    def test_ordinary_repetition_needs_four_positions_including_stands(self):
        m = puzzle({"9i": K, "1a": -K})
        key = m._key()
        m.held[1][P] += 1
        self.assertNotEqual(key, m._key())
        m.held[1][P] -= 1
        m.turn = 2
        self.assertNotEqual(key, m._key())
        m.turn = 1
        for n in range(3):
            for key in ("9i8i", "1a2a", "8i9i", "2a1a"):
                self.assertFalse(m.over)
                step(m, key)
            self.assertEqual(m.view(1)["repetitions"], n+2)
        self.assertEqual((m.reason, m.winner), ("repetition", 0))

    def test_perpetual_checker_loses_regardless_of_move_order(self):
        for first in (1, 2):
            seq = ["4c5c", "5a4a", "5c4c", "4a5a"]
            if first == 2:
                seq = seq[1:] + seq[:1]
            m = puzzle({"9i": K, "5a": -K, "4c" if first == 1 else "5c": R}, turn=first)
            for key in seq*3:
                step(m, key)
            self.assertEqual((m.reason, m.winner), ("perpetual", 2))

    def test_entering_king_count_points_turn_and_check(self):
        pieces = {"5b": K, "1i": -K, "4b": G, **{str(i)+"c": P for i in range(1, 10)}}
        m = puzzle(pieces, {R: 2, B: 1, S: 2})
        self.assertEqual((m.camps[0]["count"], m.camps[0]["score"]), (10, 27))
        self.reject(m, 1, {"op": "claim"})
        hands = {R: 2, B: 1, S: 3}
        blocked = puzzle(pieces | {"5a": -R}, hands)
        self.assertFalse(blocked.view(1)["claim"])
        outside = dict(pieces)
        del outside["3c"]
        outside["3d"] = P
        few = puzzle(outside, hands | {N: 4})
        self.assertEqual(few.camps[0]["count"], 9)
        self.assertFalse(few.view(1)["claim"])
        m = puzzle(pieces, hands)
        self.assertTrue(m.view(1)["claim"])
        self.assertFalse(m.view(2)["claim"])
        self.reject(m, 2, {"op": "claim"})
        m.act(1, {"op": "claim"})
        self.assertEqual((m.reason, m.winner), ("entering", 1))
        reversed_board = {SQUARES[80-idx(sq)]: -pc for sq, pc in pieces.items()}
        m = puzzle(reversed_board, {R: 2, B: 1, S: 2}, 2)
        m.act(2, {"op": "claim"})
        self.assertEqual(m.winner, 2)

    def test_limit_waits_for_check_to_end(self):
        m = puzzle({"9i": K, "4c": R, "5a": -K})
        m.ply = 499
        step(m, "4c5c")
        self.assertFalse(m.over)
        step(m, "5a4a")
        self.assertEqual((m.reason, m.winner), ("limit", 0))

    def test_detached_state_wrong_player_and_bad_commands(self):
        m = game()
        before = deepcopy(m.view(1))
        data = m.view(1)
        data["board"][0] = "K"
        data["reserves"][0]["P"] = 18
        data["camps"][0]["eligible"] = True
        data["legal"].clear()
        self.assertEqual(before, m.view(1))
        for bad in (False, True, None, 2, 0, 1.0, "1", {}):
            self.reject(m, bad, {"op": "move", "usi": "7g7f"})
        for bad in ([], None, {"op": []}, {"op": "claim"}, {"op": "drop", "usi": "P*5e"},
                    {"op": "move", "usi": "7g7f", "winner": 1}, {"op": "resign", "id": 2}):
            self.reject(m, 1, bad)
        for bad in ("P*5e", "7g7e", "0i0a", "3c3d", "7g7f+", 0, True, [], None):
            self.reject(m, 1, dict(op="move", usi=bad))
        m.act(2, dict(op="resign"))
        self.assertEqual(m.winner, 1)
        self.reject(m, 1, dict(op="move", usi="7g7f"))

    def test_regular_start_reaches_checkmate_in_seven_plies(self):
        m = game()
        inventory0 = inventory(m)
        for key in ROUTE:
            self.assertIn(key, m.view(m.turn)["legal"])
            step(m, key)
            self.assertEqual(inventory(m), inventory0)
        self.assertEqual((m.winner, m.reason, m.check), (1, "mate", "4a"))
        self.assertEqual(m.view(1)["reserves"], [{"S": 1}, {}])
        self.assertEqual(m.view(1), m.view(2))
        self.reject(m, 2, {"op": "resign"})
        self.assertRaises(ValueError, m.bot_action)

    def test_bot_finishes_with_only_legal_moves_and_all_pieces(self):
        results = set()
        for seed in range(16):
            m = game(seed)
            original = inventory(m)
            while not m.over:
                self.assertLess(m.ply, 550)
                command = m.bot_action()
                self.assertNotEqual(command["op"], "resign")
                m.act(m.turn, command)
                self.assertEqual(inventory(m), original)
            results.add(m.reason)
        self.assertIn("mate", results)
        self.assertLessEqual(results, {"mate", "blocked", "perpetual", "repetition", "limit", "entering"})


if __name__ == "__main__":
    unittest.main()
