# SPDX-License-Identifier: GPL-3.0-or-later
"""Local four-seat rules, integration boundary and hidden-information checks."""
from collections import Counter
from copy import deepcopy
import json
import random
import unittest

from server.mahjong import (FACES, PLAYERS, TERMINALS, Mahjong, after, listening, winning)


WAIT = [3, 5, 9, 10, 11, 12, 13, 14, 18, 19, 20, 33, 33]
CHOW = [2, 3, 8, 10, 13, 15, 17, 18, 20, 23, 27, 29, 31]
PUNG = [4, 4, 1, 6, 8, 11, 14, 16, 20, 25, 28, 30, 32]
PONG4 = dict(kind="peng", tile=4, source=3, tiles=[4] * 3)


def start(seed=1234):
    return Mahjong([dict(id=n, name=f"本机{n}", bot=n > 2) for n in PLAYERS], 1, {}, seed)


def rig(defined, melds=None, draw=4, last=False):
    """Complete a partial deal from exactly four copies of each face."""
    m = start()
    cards = list(FACES) * 4
    for pos, faces in defined.items():
        m.hands[pos] = sorted(faces)
        for face in faces:
            cards.remove(face)
    for pos, groups in (melds or {}).items():
        m.melds[pos] = deepcopy(groups)
        for g in groups:
            for t in g["tiles"]:
                cards.remove(t)
    random.Random(39).shuffle(cards)
    for pos in PLAYERS:
        if pos not in defined:
            m.hands[pos] = []
        count = 13 - 3 * len(m.melds[pos]) + (pos == 1)
        while len(m.hands[pos]) < count:
            m.hands[pos].append(cards.pop())
        assert len(m.hands[pos]) == count
        m.hands[pos].sort()
    assert draw in m.hands[1]
    m.wall, m.drawn = cards, draw
    if last:
        m.rivers[3], m.wall = cards, []
    m._prepare()
    return m


def play(m, op, **params):
    m.act(m.turn, dict(op=op, **params))


def conserve(m):
    cards = Counter(m.wall)
    for pid in PLAYERS:
        cards.update(m.hands[pid])
        cards.update(m.rivers[pid])
        for g in m.melds[pid]:
            cards.update(g["tiles"])
    return cards == Counter(list(FACES) * 4) and sum(m.scores) == 0


def visible(m):
    return json.dumps([m.view(i) for i in PLAYERS], ensure_ascii=False, sort_keys=True)


class Patterns(unittest.TestCase):
    def test_closed_open_and_suit_edges(self):
        self.assertEqual(winning(WAIT + [4]), "平和")
        self.assertEqual(winning([0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 4, 5, 6, 6]), "平和")
        self.assertEqual(winning([27, 27, 27, 10, 11, 12, 33, 33], 2), "平和")
        self.assertEqual(winning([32, 32], 4), "平和")
        for bad in ([7, 8, 9, 3, 3], [16, 17, 18, 5, 5], [27, 28, 29, 5, 5],
                    [30, 31, 32, 0, 0], [0, 0, 0, 0, 0]):
            self.assertIsNone(winning(bad, 3))
        for bad in ([], [True, True], [1.0, 1], [35, 35], [-1, -1]):
            self.assertIsNone(winning(bad, 4))
        self.assertEqual(listening(tuple(sorted(WAIT))), (4,))
        self.assertEqual(listening((4,), (4, 4, 4)), ())

    def test_seven_different_pairs_and_orphans(self):
        pairs = [0, 3, 6, 9, 14, 18, 30] * 2
        self.assertEqual(winning(pairs), "七对")
        self.assertIsNone(winning([0, 0, 0, 0, 3, 3, 6, 6, 9, 9, 18, 18, 27, 27]))
        orphan = sorted(TERMINALS)
        self.assertEqual(winning(orphan + [33]), "十三幺")
        self.assertEqual(set(listening(tuple(orphan))), TERMINALS)
        self.assertIsNone(winning(orphan[1:] + [9, 9]))
        self.assertIsNone(winning(orphan + [2]))
        self.assertIsNone(winning(pairs, 1))


class MahjongTest(unittest.TestCase):
    def reject(self, m, pid, action):
        before = visible(m)
        with self.assertRaises(ValueError):
            m.act(pid, action)
        self.assertEqual(visible(m), before)

    def test_table_contract_private_snapshot_and_local_bot(self):
        m = start()
        self.assertEqual(m.turn, 1)
        self.assertEqual(len(m.wall), 83)
        public = m.view(1)
        self.assertEqual([x["count"] for x in public["seats"]], [14, 13, 13, 13])
        self.assertEqual([x["wind"] for x in public["seats"]], list("东南西北"))
        self.assertTrue(conserve(m))
        for pid in PLAYERS:
            state = m.view(pid)
            self.assertFalse(set(state) & {"wall", "hands", "pending", "deck", "_claims", "rng", "seed"})
            self.assertEqual(state["hand"], m.hands[pid])
            self.assertTrue(all("hand" not in item and "drawn" not in item for item in state["seats"]))
            if pid != 1:
                self.assertIsNone(state["drawn"])
                self.assertIsNone(state["suggested"])
                self.assertFalse(state["legal"])
                self.assertFalse(state["listen"])
        # The recommendation and complete first-seat view cannot depend on
        # another seat's concealed values or future draws.
        m.hands[2], m.hands[3] = m.hands[3], m.hands[2]
        m.wall.reverse()
        m._prepare()
        self.assertEqual(m.view(1), public)
        public["hand"].clear()
        public["seats"][0]["river"].append(9)
        public["legal"][0]["op"] = "tampered"
        m.bot_action()["op"] = "tampered"
        self.assertEqual(len(m.view(1)["hand"]), 14)
        self.assertTrue(conserve(m))
        self.assertIn(m.bot_action(), m.view(1)["legal"])

    def test_illegal_actions_cannot_advance_or_use_boolean_tiles(self):
        m = rig({1: [0, 1, 4]})
        for pid in (True, 0, 2, 5, 1.0, None, [], "1"):
            self.reject(m, pid, m.bot_action())
            if pid is not True:
                self.assertRaises(ValueError, m.view, pid if pid != 2 else False)
        for malformed in (None, 1, True, {}, {"op": []}, {"op": "pass"}, {"op": "hu"},
                          {"op": "next"}, {"op": "gang"}, {"op": "chi", "start": 2},
                          {"op": "discard", "tile": 1, "pid": 1}):
            self.reject(m, 1, malformed)
        for tile in (True, False, -1, 34, "0", 0.0, 1.0, [], {}, None):
            self.reject(m, 1, dict(op="discard", tile=tile))
        for seats in ([], [1, 2, 2, 4], [1, 2, 3], [True, 2, 3, 4]):
            self.assertRaises(ValueError, Mahjong, [dict(id=i) for i in seats], 1, {})

    def test_hu_then_pung_then_chow_and_no_intermediate_exposure(self):
        for expected in ("hu", "peng", "chi"):
            m = rig({1: [4], 2: CHOW, 3: PUNG, 4: WAIT})
            play(m, "discard", tile=4)
            self.assertEqual((m.phase, m.turn), ("claim", 4))
            self.assertEqual(m.legal, [{"op": "hu"}, {"op": "pass"}])
            self.reject(m, 3, {"op": "peng"})
            if expected == "hu":
                play(m, "hu")
                self.assertEqual(m.scores, [-1, 0, 0, 1])
                self.assertEqual(m.settlements[0]["kind"], "ron")
            else:
                play(m, "pass")
                self.assertEqual(m.turn, 3)
                self.assertNotIn("chi", [a["op"] for a in m.legal])
                if expected == "peng":
                    play(m, "peng")
                    self.assertEqual(m.melds[3][0]["tiles"], [4, 4, 4])
                else:
                    play(m, "pass")
                    self.assertEqual(m.turn, 2)
                    self.reject(m, 2, dict(op="chi", start=3))
                    play(m, "chi", start=2)
                    self.assertEqual(m.melds[2][0]["tiles"], [2, 3, 4])
                self.assertFalse(m.rivers[1])
                self.assertEqual(m.phase, "discard")
                self.assertIsNone(m.drawn)
                self.reject(m, m.turn, dict(op="hu"))
            self.assertTrue(conserve(m))

    def test_nearest_win_and_deferred_lower_claim(self):
        for decision in ("hu", "later", "peng", "chi"):
            m = rig({1: [4], 2: WAIT, 3: PUNG, 4: WAIT})
            play(m, "discard", tile=4)
            self.assertEqual(m.turn, 2)
            if decision == "hu":
                play(m, "hu")
                self.assertEqual(m.settlements[0]["winner"], 2)
            else:
                selected = dict(op="chi", start=3)
                m.act(2, selected)
                selected["start"] = 0
                self.assertEqual(m.turn, 4)
                self.assertFalse(m.melds[2])
                self.assertEqual(m.hands[2], sorted(WAIT))
                self.assertFalse(m.view(2)["legal"])
                if decision == "later":
                    play(m, "hu")
                    self.assertEqual(m.settlements[0]["winner"], 4)
                else:
                    play(m, "pass")
                    self.assertEqual(m.turn, 3)
                    play(m, "peng" if decision == "peng" else "pass")
                    self.assertEqual(m.turn, 3 if decision == "peng" else 2)
                    self.assertEqual(m.melds[m.turn][0]["kind"], decision)
            self.assertTrue(conserve(m))

    def test_kong_supplement_score_and_hidden_faces(self):
        m = rig({1: [4] * 4, 2: WAIT})
        replacement = m.wall[0]
        play(m, "an", tile=4)
        self.assertEqual(m.scores, [6, -2, -2, -2])
        self.assertEqual(m.drawn, replacement)
        self.assertEqual((m.turn, m.phase), (1, "discard"))
        self.assertEqual(m.view(1)["seats"][0]["melds"][0]["tile"], 4)
        for pid in (2, 3, 4):
            v = m.view(pid)
            self.assertEqual(v["seats"][0]["melds"], [{"kind": "an"}])
            self.assertNotIn("tile", v["last"])
            self.assertNotIn("五万", "".join(v["history"]))
        self.assertTrue(conserve(m))
        m = rig({1: [4], 2: [4, 4, 4], 3: CHOW, 4: CHOW})
        replacement = m.wall[0]
        play(m, "discard", tile=4)
        play(m, "gang")
        self.assertEqual(m.scores, [-3, 3, 0, 0])
        self.assertEqual((m.turn, m.drawn), (2, replacement))
        self.assertEqual(m.view(4)["seats"][1]["melds"][0]["tiles"], [4] * 4)
        self.assertTrue(conserve(m))

    def test_rob_added_kong_and_cancel_payment_or_take_replacement(self):
        for stop in (True, False):
            m = rig({1: [4], 2: WAIT, 3: CHOW, 4: CHOW}, {1: [PONG4]})
            replacement = m.wall[0]
            play(m, "add", tile=4)
            self.assertEqual((m.turn, m.phase), (2, "rob"))
            self.assertEqual(m.scores, [0] * 4)
            self.assertEqual(m.melds[1][0], PONG4)
            self.assertTrue(conserve(m))
            self.reject(m, 2, {"op": "chi", "start": 3})
            if stop:
                play(m, "hu")
                self.assertEqual(m.scores, [-1, 1, 0, 0])
                self.assertEqual(m.melds[1][0], PONG4)
                self.assertEqual(m.settlements[0]["kind"], "rob")
                self.assertFalse(m.kongs)
                self.assertEqual(m.wall[0], replacement)
            else:
                play(m, "pass")
                self.assertEqual(m.scores, [3, -1, -1, -1])
                self.assertEqual(m.melds[1][0]["kind"], "add")
                self.assertEqual(m.drawn, replacement)
                self.assertEqual(m.turn, 1)
            self.assertTrue(conserve(m))

    def test_last_discard_can_win_but_cannot_claim_without_wall(self):
        m = rig({1: [4], 2: CHOW, 3: PUNG, 4: WAIT}, last=True)
        play(m, "discard", tile=4)
        self.assertEqual(m.turn, 4)
        play(m, "pass")
        self.assertEqual(m.settlements[0]["kind"], "draw")
        self.assertTrue(conserve(m))
        m = rig({1: [4] * 4}, last=True)
        self.reject(m, 1, dict(op="an", tile=4))

    def test_declared_wait_locks_to_draw_and_still_allows_win(self):
        m = rig({1: WAIT + [27]}, draw=27)
        self.assertEqual(m.view(1)["listen"]["27"], [4])
        self.assertEqual(m.view(2)["listen"], {})
        self.reject(m, 1, dict(op="ting", tile=3))
        play(m, "ting", tile=27)
        self.assertTrue(m.view(3)["seats"][0]["ready"])
        self.assertEqual(m.view(1)["waits"], [4])
        for _ in range(20):
            if m.turn == 1 and m.phase == "discard":
                break
            if m.phase in ("claim", "rob"):
                play(m, "pass")
            else:
                play(m, "discard", tile=m.drawn)
        self.assertEqual(m.turn, 1)
        self.assertEqual([a for a in m.legal if a["op"] != "hu"], [dict(op="discard", tile=m.drawn)])
        self.reject(m, 1, dict(op="discard", tile=next(t for t in m.hands[1] if t != m.drawn)))
        self.assertEqual(m._responses(1, 4, 4, False), [])  # already holds a draw
        play(m, "discard", tile=m.drawn)
        self.assertEqual(m._responses(1, 4, 4, False), [{"op": "hu"}])
        self.assertTrue(conserve(m))

    def test_special_self_draws_and_summary_authority(self):
        for faces, value in ((WAIT + [4], 1), ([0, 3, 6, 9, 14, 18, 30] * 2, 2),
                             (sorted(TERMINALS) + [33], 4)):
            m = rig({1: faces}, draw=faces[-1])
            play(m, "hu")
            self.assertEqual(m.scores, [3 * value, -value, -value, -value])
            self.assertEqual(m.settlements[0]["base"], value)
            self.assertEqual(m.phase, "summary")
            self.reject(m, 2, {"op": "next"})
            play(m, "next")
            self.assertEqual((m.turn, m.dealer), (2, 2))
            self.assertEqual(m.view(2)["seats"][1]["wind"], "东")
            self.assertTrue(conserve(m))

    def test_four_exhaustions_rotate_dealer_and_share_first(self):
        m = start()
        while not m.over:
            self.assertLess(m.ply, 1400)
            if m.phase == "discard":
                play(m, "discard", tile=m.drawn)
            elif m.phase == "summary":
                self.assertFalse(m.wall)
                self.assertEqual(sum(len(d) for d in m.rivers.values()), 84)
                play(m, "next")
            else:
                play(m, "pass")
            self.assertTrue(conserve(m))
        self.assertEqual([s["dealer"] for s in m.settlements], list(PLAYERS))
        self.assertTrue(all(s["kind"] == "draw" for s in m.settlements))
        self.assertEqual(m.winners, list(PLAYERS))
        self.assertEqual(m.winner, 0)
        self.reject(m, 1, {"op": "next"})
        self.assertRaises(ValueError, m.bot_action)

    def test_seeded_full_circles_keep_all_tiles_and_points(self):
        options = set()
        for seed in (0, 1, 4, 14, 26, 37, 42, 1234):
            m = start(seed)
            while not m.over:
                self.assertLess(m.ply, 1000)
                p, action = m.turn, m.bot_action()
                view = m.view(p)
                self.assertEqual(action, view["suggested"])
                self.assertIn(action, view["legal"])
                self.assertEqual(m.view(after(p))["legal"], [])
                options.add(action["op"])
                m.act(p, action)
                self.assertTrue(conserve(m))
            self.assertEqual(len(m.settlements), 4)
            self.assertEqual(m.scores, [sum(r["delta"][n] for r in m.settlements) for n in range(4)])
            self.assertTrue(all(sum(r["delta"]) == 0 for r in m.settlements))
            self.assertEqual(m.winners, [p for p in PLAYERS if m.scores[p-1] == max(m.scores)])
            self.assertTrue(all(m.view(pid)["settlements"] == m.settlements for pid in PLAYERS))
        self.assertTrue({"hu", "gang", "an", "add", "pass", "chi", "peng", "ting", "next"} <= options)


if __name__ == "__main__":
    unittest.main()
