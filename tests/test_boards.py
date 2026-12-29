# SPDX-License-Identifier: GPL-3.0-or-later
"""Rule checks and multi-seat replays for the local classic games. No network required."""
from copy import deepcopy
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server.boards import Chess, Go
from server.liarsdice import LiarsDice


def game(cls, count=2, seed=17, **options):
    seats = [dict(id=i, name=str(i), bot=False) for i in range(1, count+1)]
    return cls(seats, 1, options, seed=seed)


def play(g, *moves):
    for move in moves:
        if isinstance(g, Chess):
            action = dict(op="move", uci=move)
        else:
            action = dict(op="pass") if move is None else dict(op="place", i=move)
        g.act(g.turn, action)


class Rules(unittest.TestCase):
    def rejected(self, g, pid, action):
        ids = getattr(g, "ids", (1, 2))
        before = deepcopy([g.view(i) for i in ids])
        with self.assertRaises(ValueError):
            g.act(pid, action)
        self.assertEqual(before, [g.view(i) for i in ids])

    def bot_finish(self, g, limit):
        trace = []
        for _ in range(limit):
            if g.over:
                break
            pid = g.turn
            before = deepcopy(g.view(pid))
            action = g.bot_action()
            self.assertEqual(g.view(pid), before, "a suggestion must not commit a move")
            trace.append((pid, action))
            g.act(pid, action)
        self.assertTrue(g.over, "seed did not finish within test budget")
        return trace


class ChessTests(Rules):
    def setup_position(self, fen):
        # Target sparse endgames without accepting any client-authored FEN.
        g = game(Chess)
        g.board.set_fen(fen)
        self.assertTrue(g.board.is_valid())
        g.turn = 1 if g.board.turn else 2
        return g

    def test_start_move_validation_and_seat_projection(self):
        g = game(Chess)
        a, b = g.view(1), g.view(2)
        self.assertEqual(len(a["legal"]), 20)
        self.assertEqual(b["legal"], [])
        self.assertEqual(a["pieces"], b["pieces"])
        a["pieces"].clear()
        self.assertEqual(len(g.view(1)["pieces"]), 32)
        self.rejected(g, 2, dict(op="move", uci="e2e4"))
        for uci in ("0000", "e1h1", "e2e2", "e2e5", "e2e4q", "e7e5", "a9b0", None, 1234, {}):
            self.rejected(g, 1, dict(op="move", uci=uci))
        for op in ("accept", "claim", "decline", "position"):
            self.rejected(g, 1, dict(op=op))

    def test_complete_four_ply_mate_and_closed_result(self):
        g = game(Chess)
        play(g, "f2f3", "e7e5", "g2g4", "d8h4")
        self.assertEqual((g.over, g.winner, g.message), (True, 2, "将死"))
        self.assertEqual(g.view(1)["check"], "e1")
        self.assertIn("#", g.log[-2])
        self.assertEqual(g.view(1)["legal"], [])
        self.assertEqual(g.view(1), g.view(2))
        self.rejected(g, 1, dict(op="resign"))

    def test_castling_and_blocked_or_attacked_king_path(self):
        g = self.setup_position("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1")
        play(g, "e1g1", "e8c8")
        pieces = g.view(1)["pieces"]
        self.assertEqual([pieces[s] for s in ("g1", "f1", "c8", "d8")], list("KRkr"))
        g = self.setup_position("k4r2/8/8/8/8/8/8/4K2R w K - 0 1")
        self.rejected(g, 1, dict(op="move", uci="e1g1"))
        g = game(Chess)
        self.rejected(g, 1, dict(op="move", uci="e1g1"))

    def test_en_passant_and_expiry(self):
        g = game(Chess)
        play(g, "e2e4", "a7a6", "e4e5", "d7d5", "e5d6")
        self.assertEqual(g.view(2)["pieces"]["d6"], "P")
        self.assertNotIn("d5", g.view(2)["pieces"])
        self.assertEqual(g.view(1)["captured"], [["p"], []])
        g = game(Chess)
        play(g, "e2e4", "a7a6", "e4e5", "d7d5", "a2a3", "a6a5")
        self.rejected(g, 1, dict(op="move", uci="e5d6"))

    def test_promotion_choices_and_king_safety(self):
        for promotion in "qnrb":
            g = self.setup_position("7k/P7/8/8/8/8/8/5K2 w - - 0 1")
            self.rejected(g, 1, dict(op="move", uci="a7a8"))
            play(g, "a7a8"+promotion)
            self.assertEqual(g.view(1)["pieces"]["a8"], promotion.upper())
            self.assertEqual(g.over, promotion in "nb")
        g = self.setup_position("4r2k/8/8/8/8/8/4R3/4K3 w - - 0 1")
        self.rejected(g, 1, dict(op="move", uci="e2a2"))

    def test_stalemate_and_draw_thresholds(self):
        g = self.setup_position("7k/5K2/8/8/8/8/8/6Q1 w - - 0 1")
        play(g, "g1g6")
        self.assertEqual((g.over, g.winner, g.message), (True, 0, "逼和"))
        g = self.setup_position("7k/8/8/8/8/8/8/R4K2 w - - 99 54")
        self.assertTrue(g.view(1)["claim"])
        g.act(1, {"op":"claim"})
        self.assertEqual(g.message, "五十回合规则")
        g = self.setup_position("7k/8/8/8/8/8/8/R4K2 w - - 149 80")
        play(g, "a1a2")
        self.assertEqual((g.over, g.message), (True, "七十五回合规则"))

    def test_threefold_claim_and_fivefold_auto(self):
        cycle = ("g1f3", "g8f6", "f3g1", "f6g8")
        g = game(Chess)
        play(g, *(cycle*2))
        self.assertFalse(g.over)
        self.assertTrue(g.view(1)["claim"])
        self.assertFalse(g.view(2)["claim"])
        self.rejected(g, 2, {"op":"claim"})
        g.act(1, {"op":"claim"})
        self.assertEqual((g.winner, g.message), (0, "三次重复局面"))
        g = game(Chess)
        play(g, *(cycle*4))
        self.assertEqual((g.over, g.winner, g.message), (True, 0, "五次重复局面"))

    def test_offer_agreement_and_resignation(self):
        g = game(Chess)
        g.act(1, {"op":"offer"})
        self.rejected(g, 1, {"op":"accept"})
        self.rejected(g, 1, {"op":"offer"})
        g.act(2, {"op":"decline"})
        self.assertEqual(g.offer, 0)
        g.act(1, {"op":"offer"})
        play(g, "e2e4", "e7e5")
        self.assertEqual(g.offer, 0)
        g.act(1, {"op":"offer"})
        g.act(2, {"op":"accept"})
        self.assertEqual((g.over, g.winner), (True, 0))
        g = game(Chess)
        g.act(2, {"op":"resign"})
        self.assertEqual((g.over, g.winner), (True, 1))

    def test_two_bot_finish_and_exact_public_replay(self):
        g, replay = game(Chess), game(Chess)
        trace = self.bot_finish(g, 550)
        for pid, action in trace:
            replay.act(pid, action)
        self.assertEqual(g.view(1), replay.view(1))


class GoTests(Rules):
    def test_sizes_edges_turn_and_immutable_view(self):
        for n in (9, 13, 19):
            g = game(Go, size=n)
            self.assertEqual(len(g.board), n*n)
            self.assertEqual(set(g.adj[n]), {0, n+1, 2*n})
            self.assertNotIn(n, g.adj[n-1])
            self.assertEqual(g.label(8), "J"+str(n))
            initial = g.view(1)
            initial["board"][0] = 2
            self.assertEqual(g.board[0], 0)
            self.rejected(g, 2, dict(op="place", i=0))
            for i in (-1, n*n, True, 0., "1", None):
                self.rejected(g, 1, dict(op="place", i=i))
            play(g, 0)
            self.rejected(g, 2, dict(op="place", i=0))
        for n in (0, 10, 20, True, "9"):
            with self.assertRaises(ValueError):
                game(Go, size=n)

    def test_corner_capture_suicide_and_multiple_chain_stones(self):
        g = game(Go)
        play(g, 1, 0, 9)
        self.assertEqual(g.captures, [1, 0])
        self.rejected(g, 2, dict(op="place", i=0))
        g = game(Go)
        play(g, 9, 0, 10, 1, 2)
        self.assertEqual(g.captures, [2, 0])
        self.assertEqual(g.board[:2], [0, 0])

    def test_ko_retake_after_threat(self):
        g = game(Go)
        play(g, 11, 12, 19, 22, 29, 30, 80, 20, 21)
        self.assertEqual(g.board[20], 0)
        self.assertEqual(g.captures, [1, 0])
        self.rejected(g, 2, dict(op="place", i=20))
        play(g, 1, 2, 20)
        self.assertEqual(g.board[21], 0)
        self.assertEqual(g.captures, [1, 1])

    def test_pass_review_dead_chain_and_resumption(self):
        g = game(Go)
        play(g, 0, 80, 1, 79, None, None)
        self.assertTrue(g.review)
        self.assertEqual(g.scores()[0], [2, 9.5])
        self.rejected(g, 1, {"op":"mark","i":3})
        self.rejected(g, 1, {"op":"place","i":3})
        g.act(2, {"op":"accept"})
        self.rejected(g, 2, {"op":"accept"})
        g.act(1, {"op":"mark","i":1})
        self.assertEqual((g.dead, g.accepted), ({0, 1}, set()))
        self.assertEqual(g.scores()[0], [0, 88.5])
        g.act(2, {"op":"mark","i":0})
        self.assertEqual(g.dead, set())
        g.act(1, {"op":"accept"})
        g.act(2, {"op":"resume"})
        self.assertEqual((g.turn, g.review, g.passes, g.accepted), (1, False, 0, set()))
        self.rejected(g, 1, {"op":"accept"})
        play(g, 2, 78, None, None)
        g.act(2, {"op":"accept"})
        g.act(1, {"op":"accept"})
        self.assertEqual((g.over, g.winner, g.scores()[0]), (True, 2, [3, 10.5]))
        self.rejected(g, 1, {"op":"resume"})

    def test_area_neutral_and_komi(self):
        g = game(Go)
        play(g, 1, 79, 9, 71, None, None)
        score, area = g.scores()
        self.assertEqual(score, [3, 10.5])
        self.assertEqual([area[0], area[80], area[40]], [1, 2, 0])
        g.act(1, {"op":"accept"})
        g.act(2, {"op":"accept"})
        self.assertTrue(g.over)
        self.assertEqual(g.winner, 2)

    def test_bot_full_match_replay(self):
        g, replay = game(Go), game(Go)
        trace = self.bot_finish(g, 350)
        self.assertGreater(g.ply, 30)
        for pid, action in trace:
            replay.act(pid, action)
        self.assertEqual(g.view(1), replay.view(2))
        self.assertEqual(g.accepted, {1, 2})


class DiceTests(Rules):
    def test_seat_count_and_bid_validation(self):
        for n in (1, 7):
            with self.assertRaises(ValueError):
                game(LiarsDice, n)
        g = game(LiarsDice)
        self.rejected(g, 1, {"op":"call"})
        self.rejected(g, 2, dict(op="bid", count=2, face=5))
        for count, face in ((0,1), (11,1), (2,0), (1,7), (True,3), (2,False), (1.3,6), (2,[1])):
            self.rejected(g, 1, dict(op="bid", count=count, face=face))
        g.act(1, dict(op="bid", count=3, face=2))
        for count, face in ((2,6), (3,2), (3,1)):
            self.rejected(g, 2, dict(op="bid", count=count, face=face))
        g.act(2, dict(op="bid", count=3, face=3))
        g.act(1, dict(op="bid", count=4, face=1))
        self.assertEqual(g.bid, dict(by=1, count=4, face=1))

    def test_truth_bluff_equal_threshold_plain_ones(self):
        for n, loser in ((1, 2), (2, 1)):
            g = game(LiarsDice)
            g.dice = {1:[1, 1, 1, 1, 6], 2:[1]*5}
            g.act(1, dict(op="bid", count=n, face=6))
            g.act(2, dict(op="call"))
            self.assertEqual((g.last["actual"], g.last["loser"]), (1, loser))
            self.assertEqual((g.turn, g.counts[loser]), (loser, 4))
            self.assertEqual(g.round, 2)

    def test_personal_cups_and_public_reveal(self):
        g = game(LiarsDice, 4)
        cups = deepcopy(g.dice)
        for i in g.ids:
            v = g.view(i)
            self.assertIsNone(v["last"])
            self.assertNotIn("dice", v)
            self.assertEqual(v["cup"], cups[i])
            v["cup"].clear()
            self.assertEqual(g.dice[i], cups[i])
        g.act(1, dict(op="bid", count=20, face=6))
        self.assertEqual(g.bot_action(), dict(op="call"))
        g.act(2, dict(op="call"))
        stale = g.view(1)
        stale["last"]["dice"][2].clear()
        stale["last"]["bid"]["count"] = 0
        self.assertEqual(g.last["bid"]["count"], 20)
        for i in g.ids:
            v = g.view(i)
            self.assertEqual(v["last"]["dice"], cups)
            self.assertEqual(len(v["cup"]), v["counts"][i])
            self.assertEqual(v["last"]["round"], v["round"]-1)

    def test_bot_decision_ignores_hidden_cups(self):
        g, h = game(LiarsDice, 3), game(LiarsDice, 3)
        h.dice[2] = [1]*5
        h.dice[3] = [6]*5
        self.assertEqual(g.bot_action(), h.bot_action())
        for table in (g, h):
            table.act(1, dict(op="bid", count=3, face=3))
            table.act(2, dict(op="bid", count=4, face=5))
            table.act(3, dict(op="bid", count=5, face=6))
        self.assertEqual(g.bot_action(), h.bot_action())

    def test_tip_sampling_cannot_change_the_next_roll(self):
        g, replay = game(LiarsDice), game(LiarsDice)
        for _ in range(7):
            g.bot_action()
        for table in (g, replay):
            table.act(1, dict(op="bid", count=10, face=6))
            table.act(2, dict(op="call"))
        self.assertEqual(g.dice, replay.dice)

    def test_multiplayer_full_matches_replay_and_elimination(self):
        for n in range(2, 7):
            with self.subTest(seats=n):
                g = game(LiarsDice, n, seed=181+n)
                replay = game(LiarsDice, n, seed=181+n)
                trace = self.bot_finish(g, 1000)
                self.assertEqual([i for i in g.ids if g.counts[i]], [g.winner])
                self.assertEqual(g.round, 5*n-sum(g.counts.values()))
                for pid, action in trace:
                    self.assertEqual(pid, replay.turn)
                    self.assertGreater(replay.counts[pid], 0)
                    if action["op"] == "call":
                        cups, bid = deepcopy(replay.dice), dict(replay.bid)
                    replay.act(pid, action)
                    if action["op"] == "call":
                        actual = sum(c.count(bid["face"]) for c in cups.values())
                        loser = pid if actual >= bid["count"] else bid["by"]
                        self.assertEqual(replay.last["loser"], loser)
                        self.assertEqual(replay.last["dice"], cups)
                        self.assertEqual(replay.last["actual"], actual)
                        if not replay.over and not replay.counts[loser]:
                            self.rejected(replay, loser, dict(op="call"))
                for i in g.ids:
                    self.assertEqual(g.view(i)["cup"], [])
                    self.assertEqual(g.view(i), replay.view(i))
                self.rejected(g, g.winner, dict(op="call"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
