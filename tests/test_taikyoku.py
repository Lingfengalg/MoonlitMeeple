# SPDX-License-Identifier: GPL-3.0-or-later
"""离线验收：大局将棋规则、边界、视图大小与人机走法。"""
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server.taikyoku import (
    CELLS, ID_OF, INITIAL_BOARD, N, Taikyoku, _all_choices, _position_key,
    _royal_count, b36, decode_token, encode_token, gen_moves,
)

SEATS = [{"id": 1, "name": "甲", "bot": False, "online": True},
         {"id": 2, "name": "乙", "bot": False, "online": True}]


def empty_game(items, turn=1, no_progress=0):
    g = Taikyoku(SEATS, 1, {})
    g.board = [0] * CELLS
    for row, col, abbrev, seat in items:
        code = ID_OF[abbrev]
        g.board[row * N + col] = code if seat == 1 else -code
    g.turn = turn
    g.ply = 0
    g.noProgress = no_progress
    g.over = False
    g.winner = 0
    g.reason = ""
    g.history = []
    g.last = ""
    g.message = "轮到" + ("先手" if turn == 1 else "后手")
    g.choices = _all_choices(g.board, turn)
    g.seen = {_position_key(g.board, turn): 1}
    g._rows = list(g._row_status())
    return g


def full_token(game, frm, to, suffix=""):
    token = b36(frm) + b36(to) + suffix
    if token not in game.choices:
        raise AssertionError("缺少预期走法 " + token)
    return token


def encode(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode("utf8")


class TaikyokuTests(unittest.TestCase):
    def test_setup_and_initial_views(self):
        self.assertEqual(len(INITIAL_BOARD), 1296)
        self.assertEqual(sum(1 for c in INITIAL_BOARD if c > 0), 402)
        self.assertEqual(sum(1 for c in INITIAL_BOARD if c < 0), 402)
        g = Taikyoku(SEATS, 1, {})
        self.assertEqual(len(g.choices), 512)
        self.assertEqual(_royal_count(g.board, 1), 2)
        self.assertEqual(_royal_count(g.board, 2), 2)
        first = g.view(1)
        self.assertEqual(first["turn"], 1)
        self.assertFalse(first["over"])
        self.assertEqual(len(first["legal"]), 512)
        self.assertEqual(g.view(2)["legal"], [])
        self.assertLessEqual(len(encode(first)), 16 * 1024)
        self.assertFalse({"token", "seed", "password", "hands", "deck"} & set(first))
        for options in ({"x": 1}, [], None):
            with self.assertRaises(ValueError):
                Taikyoku(SEATS, 1, options)
        for players in ([{"id": 1}], [{"id": 1}, {"id": 3}], [{"id": 1}, {"id": 1}]):
            with self.assertRaises(ValueError):
                Taikyoku(players, 1, {})
        with self.assertRaises(ValueError):
            Taikyoku(SEATS, 3, {})

    def test_token_round_trip(self):
        for move in [(900, 864, 0, 0, None), (900, 864, 1, 0, None),
                     (100, 200, 0, 2, None), (100, 200, 1, 2, None),
                     (300, 400, 0, 1, 350), (300, 400, 1, 1, 350),
                     (500, 500, 0, 3, 501), (500, 500, 1, 3, 501)]:
            self.assertEqual(decode_token(encode_token(move)), move)

    def test_perft_two_plies(self):
        g = Taikyoku(SEATS, 1, {})
        self.assertEqual(len(g.choices), 512)
        total = 0
        base = list(g.board)
        for token, move in list(g.choices.items()):
            h = empty_game([])
            h.board = base.copy()
            h.turn = 1
            h.choices = g.choices
            h._apply(move)
            h.turn = 2
            total += len(_all_choices(h.board, 2))
        self.assertEqual(total, 261150)

    def test_full_move_and_turn_validation(self):
        g = Taikyoku(SEATS, 1, {})
        token = full_token(g, 900, 864)
        g.act(1, {"op": "move", "m": token})
        self.assertEqual(g.turn, 2)
        self.assertEqual(g.ply, 1)
        self.assertEqual(g.last, token)
        self.assertEqual(len(g.history), 1)
        self.assertIn("▲", g.history[0])
        self.assertEqual(g.board[900], 0)
        self.assertEqual(g.board[864], ID_OF["P"])
        before = g.view(2)
        self.assertNotEqual(before["legal"], [])
        self.assertLessEqual(len(encode(before)), 32 * 1024)
        for pid, action in [(1, {"op": "move", "m": b36(864) + b36(828)}),
                            (2, {"op": "move", "m": "zzzz"}),
                            (2, {"op": "move", "m": token, "extra": 1}),
                            (2, {"op": "move", "m": 5}), (2, []), (2, None), (True, {"op": "move", "m": token}),
                            (2, {"op": "pass"})]:
            with self.assertRaises(ValueError):
                g.act(pid, action)
        self.assertEqual(g.view(2), before)

    def test_resign_and_finished_guard(self):
        g = Taikyoku(SEATS, 1, {})
        g.act(1, {"op": "resign"})
        self.assertTrue(g.over)
        self.assertEqual(g.winner, 2)
        self.assertEqual(g.reason, "resign")
        self.assertEqual(g.turn, 0)
        self.assertEqual(g.view(2)["legal"], [])
        for pid, action in [(1, {"op": "resign"}), (2, {"op": "move", "m": "zzzz"})]:
            with self.assertRaises(ValueError):
                g.act(pid, action)

    def test_promotion_options_and_forced_promotion(self):
        # 从区外走进升变区：升变、不升变都可选
        board = [0] * CELLS
        board[11 * N + 5] = ID_OF["P"]
        moves = gen_moves(board, 11 * N + 5)
        tokens = {encode_token(m) for m in moves}
        dst = b36(10 * N + 5)
        self.assertIn(b36(11 * N + 5) + dst, tokens)
        self.assertIn(b36(11 * N + 5) + dst + "+", tokens)
        # 到达对方底线：歩兵必须升变
        board = [0] * CELLS
        board[1 * N + 5] = ID_OF["P"]
        tokens = {encode_token(m) for m in gen_moves(board, 1 * N + 5)}
        dst = b36(0 * N + 5)
        self.assertIn(b36(1 * N + 5) + dst + "+", tokens)
        self.assertNotIn(b36(1 * N + 5) + dst, tokens)
        # 在升变区内平移且不吃子：只能不升变
        board = [0] * CELLS
        board[5 * N + 5] = ID_OF["P"]
        tokens = {encode_token(m) for m in gen_moves(board, 5 * N + 5)}
        dst = b36(4 * N + 5)
        self.assertIn(b36(5 * N + 5) + dst, tokens)
        self.assertNotIn(b36(5 * N + 5) + dst + "+", tokens)
        # 在升变区内吃子：可选升变
        board = [0] * CELLS
        board[5 * N + 5] = ID_OF["P"]
        board[4 * N + 5] = -ID_OF["P"]
        tokens = {encode_token(m) for m in gen_moves(board, 5 * N + 5)}
        self.assertIn(b36(5 * N + 5) + dst, tokens)
        self.assertIn(b36(5 * N + 5) + dst + "+", tokens)

    def test_range_capture_rules(self):
        # 角将（rank 3）可飞越并吃掉等级更低的棋子；遇到等级不低于自己的棋子的格子会停下
        items = [(20, 20, "BG", 1), (18, 18, "P", 2), (16, 16, "K", 2)]
        g = empty_game(items + [(10, 10, "K", 1)])
        moves = gen_moves(g.board, 20 * N + 20)
        range_tokens = {encode_token(m) for m in moves if m[3] == 2}
        # NE 方向：(19,19) 空、(18,18) 敌歩可越过并吃掉、(17,17) 空、(16,16) 太子(rank 0) 阻挡
        self.assertIn(b36(20 * N + 20) + b36(19 * N + 19) + "r", range_tokens)
        self.assertIn(b36(20 * N + 20) + b36(18 * N + 18) + "r", range_tokens)
        self.assertIn(b36(20 * N + 20) + b36(17 * N + 17) + "r", range_tokens)
        self.assertNotIn(b36(20 * N + 20) + b36(16 * N + 16) + "r", range_tokens)
        # 等级相同（rank 3 vs rank 3）也不能越过
        g2 = empty_game([(20, 20, "BG", 1), (18, 18, "RO", 2), (10, 10, "K", 1), (5, 5, "K", 2)])
        tokens = {encode_token(m) for m in gen_moves(g2.board, 20 * N + 20) if m[3] == 2}
        self.assertIn(b36(20 * N + 20) + b36(19 * N + 19) + "r", tokens)
        self.assertNotIn(b36(20 * N + 20) + b36(18 * N + 18) + "r", tokens)
        self.assertNotIn(b36(20 * N + 20) + b36(17 * N + 17) + "r", tokens)

    def test_igui_and_two_step_area(self):
        g = empty_game([(10, 10, "K", 1), (30, 20, "LN", 1), (29, 20, "P", 2), (0, 0, "K", 2)])
        frm = 30 * N + 20
        moves = gen_moves(g.board, frm)
        tokens = {encode_token(m) for m in moves}
        # 居食：原地吃掉相邻敌子（相邻格 (29,20) 的敌歩）
        igui = b36(frm) + b36(frm) + "i" + b36(29 * N + 20)
        self.assertIn(igui, tokens)
        # 狮子两步吃：先吃 (29,20) 敌歩，再走到其后方 (28,20)
        area = b36(frm) + b36(28 * N + 20) + "a" + b36(29 * N + 20)
        self.assertIn(area, tokens)
        # 走居食后：敌子消失、狮子留在原地
        g2 = empty_game([(10, 10, "K", 1), (30, 20, "LN", 1), (29, 20, "P", 2), (0, 0, "K", 2)])
        g2.act(1, {"op": "move", "m": igui})
        self.assertEqual(g2.board[29 * N + 20], 0)
        self.assertEqual(g2.board[frm], ID_OF["LN"])
        self.assertEqual(g2.ply, 1)
        self.assertEqual(g2.noProgress, 0)
        # 走两步吃后：中间敌子消失、狮子到 (28,20)
        g3 = empty_game([(10, 10, "K", 1), (30, 20, "LN", 1), (29, 20, "P", 2), (0, 0, "K", 2)])
        g3.act(1, {"op": "move", "m": area})
        self.assertEqual(g3.board[29 * N + 20], 0)
        self.assertEqual(g3.board[frm], 0)
        self.assertEqual(g3.board[28 * N + 20], ID_OF["LN"])

    def test_hook_moves(self):
        g = empty_game([(10, 10, "K", 1), (20, 20, "HM", 1), (0, 0, "K", 2)])
        frm = 20 * N + 20
        tokens = {encode_token(m) for m in gen_moves(g.board, frm)}
        # 鉤行：向右滑行一格到 (20,21) 后转直角，可继续向上/向下滑行
        self.assertIn(b36(frm) + b36(17 * N + 21), tokens)
        self.assertIn(b36(frm) + b36(23 * N + 21), tokens)
        # 不转向：沿原方向继续滑行
        self.assertIn(b36(frm) + b36(20 * N + 25), tokens)

    def test_royal_capture_win_and_stalemate(self):
        # 吃光对方最后一个王族（太子）获胜；歩兵到底线必须升变
        g = empty_game([(10, 10, "K", 1), (1, 0, "P", 1), (0, 0, "CP", 2)])
        token = full_token(g, 1 * N, 0, "+")
        g.act(1, {"op": "move", "m": token})
        self.assertTrue(g.over)
        self.assertEqual(g.winner, 1)
        self.assertEqual(g.reason, "royal")
        for seat in (1,2):
            self.assertEqual(g.view(seat)["counts"][1], {"pieces":0,"royals":0})
        # 对方无子可动判负
        g2 = empty_game([(10, 10, "K", 1), (20, 0, "P", 1), (35, 35, "K", 2),
                         (35, 34, "P", 2), (34, 35, "P", 2), (34, 34, "P", 2)])
        self.assertNotEqual(g2.choices, {})
        quiet = full_token(g2, 20 * N, 19 * N)
        g2.act(1, {"op": "move", "m": quiet})
        self.assertTrue(g2.over)
        self.assertEqual(g2.winner, 1)
        self.assertEqual(g2.reason, "stalemate")

    def test_repetition_and_no_progress_draw(self):
        g = empty_game([(20, 20, "K", 1), (5, 5, "K", 2)])
        cycle = [
            (1, 20 * N + 20, 19 * N + 20), (2, 5 * N + 5, 6 * N + 5),
            (1, 19 * N + 20, 20 * N + 20), (2, 6 * N + 5, 5 * N + 5),
        ]
        for _ in range(2):
            for pid, frm, to in cycle:
                self.assertEqual(g.turn, pid)
                g.act(pid, {"op": "move", "m": full_token(g, frm, to)})
        self.assertTrue(g.over)
        self.assertEqual(g.winner, 0)
        self.assertEqual(g.reason, "repetition")
        # 连续无人吃子/升变达到 1000 半步 → 和棋
        g2 = empty_game([(20, 20, "K", 1), (5, 5, "K", 2)], no_progress=999)
        g2.act(1, {"op": "move", "m": full_token(g2, 20 * N + 20, 19 * N + 20)})
        self.assertTrue(g2.over)
        self.assertEqual(g2.winner, 0)
        self.assertEqual(g2.reason, "no_progress")

    def test_range_can_sweep_allies_without_conferring_promotion(self):
        g = Taikyoku(SEATS,1,{})
        self.assertEqual(sum(g.board[m[1]]>0 and m[0]!=m[1] for m in g.choices.values()),226)
        g.act(1, {"op":"move","m":"x5xtr"})
        self.assertEqual(g.view(1)["counts"],[dict(pieces=378,royals=2),dict(pieces=402,royals=2)])
        self.assertTrue(all(g.board[i]==0 for i in range(1193,1217)))
        self.assertEqual(g.board[1217], ID_OF["RO"])
        p = 5*N+4
        test = empty_game([(0,0,"K",1),(35,35,"K",2),(5,4,"RO",1),(5,5,"P",1),(5,7,"P",2)])
        self.assertIn(b36(p)+b36(p+2)+"r", test.choices)
        self.assertNotIn(b36(p)+b36(p+2)+"R", test.choices)
        self.assertIn(b36(p)+b36(p+3)+"R", test.choices)

    def test_tei_hook_endpoint_and_knight_edge(self):
        # v6.2.3 generator: the independent hook may take the first enemy.
        for owner in (0,1,-1):
            b=[0]*CELLS
            src,dst=15*N+15,18*N+18
            b[src]=ID_OF["PC"]
            b[dst]=owner*ID_OF["P"]
            destinations={m[1] for m in gen_moves(b,src)}
            self.assertEqual(dst in destinations, owner==-1)
        for sign,r,to in [(1,3,1),(-1,32,34)]:
            for victim in (0,1):
                b=[0]*CELLS
                b[r*N+10]=sign*ID_OF["N"]
                b[to*N+9]=-sign*victim*ID_OF["P"]
                promos={m[2] for m in gen_moves(b,r*N+10) if m[1]==to*N+9}
                self.assertEqual(promos,{0,1} if victim else {0})

    def test_bad_move_encodings_rejected(self):
        for bad in [None,True,"","100","0000rrr","0000r1","0000a","zzzzA??","0000!"]:
            with self.assertRaises(ValueError):
                decode_token(bad)

    def test_repeated_full_setup_draw(self):
        # Reach a real finish from the unmodified starting position.
        g = Taikyoku(SEATS,1,{})
        for _ in range(2):
            for token in ["oana","bpcp","naoa","cpbp"]:
                self.assertIn(token,g.choices)
                g.act(g.turn,dict(op="move",m=token))
        self.assertTrue(g.over)
        self.assertEqual((g.reason,g.winner,g.ply),("repetition",0,8))

    def test_bot_does_not_modify_position_and_detached_view(self):
        g = Taikyoku(SEATS, 1, {})
        before = g.view(1)
        self.assertIn(g.bot_action()["m"], g.choices)
        self.assertEqual(g.view(1), before)
        token = full_token(g, 900, 864)
        g.act(1, {"op": "move", "m": token})
        a = g.view(2)
        original = g.view(2)["board"][0]
        a["board"][0] = 999
        a["history"].append("tamper")
        a["legal"].clear()
        self.assertEqual(g.view(2)["board"][0], original)
        self.assertEqual(len(g.view(2)["legal"]), len(g.choices))
        self.assertEqual(len(g.view(2)["history"]), 1)


class Trainer(unittest.TestCase):
    def test_levels_choose_legal_openings_without_friendly_losses(self):
        for level in ("easy","normal","hard"):
            g = Taikyoku(SEATS, 1, {"level":level}, seed=13)
            for pid in (1,2):
                action=g.bot_action()
                self.assertIn(action["m"],g.choices)
                g.act(pid,action)
                self.assertEqual(g.view(pid)["counts"][pid-1]["pieces"],402)

    def test_take_last_royal_and_stop(self):
        for seat in (1,2):
            g=empty_game([(31,20,"K",seat),(21,20,"R",seat),(20,20,"K",3-seat)],turn=seat)
            g.act(seat,g.bot_action())
            self.assertEqual((g.winner,g.reason),(seat,"royal"))
            with self.assertRaises(ValueError):
                g.bot_action()

    def test_rescue_last_royal_before_taking_material(self):
        g=empty_game([(30,9,"K",1),(23,9,"R",2),(31,19,"R",1),
                      (30,19,"P",2),(0,0,"K",2)])
        g.act(1,g.bot_action())
        self.assertFalse(g.over)
        g.act(2,g.bot_action())
        self.assertNotEqual(g.winner,2)

    def test_two_step_capture_and_sweep_cost(self):
        g=empty_game([(32,26,"K",1),(0,0,"K",2),(20,20,"LN",1),
                      (19,20,"R",2),(18,20,"R",2)])
        g.act(1,g.bot_action())
        self.assertEqual(g.view(1)["counts"][1]["pieces"],1)
        g=empty_game([(32,26,"K",1),(0,0,"K",2),(20,20,"BG",1),
                      (19,19,"R",1),(18,18,"P",2),(19,21,"P",2)])
        g.act(1,g.bot_action())
        self.assertEqual(g.view(1)["counts"][0]["pieces"],3)
        self.assertEqual(g.view(1)["counts"][1]["pieces"],2)


if __name__ == "__main__":
    unittest.main(verbosity=2)
