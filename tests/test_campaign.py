# SPDX-License-Identifier: GPL-3.0-or-later
"""Run from the project root using unittest discovery. All saves are temporary."""
from copy import deepcopy
import json
import random
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from server import campaign as game


def players(ids=(1, 2, 3), names=("青灯", "河狸", "苇笛")):
    return [dict(id=i, name=s, bot=False) for i, s in zip(ids, names)]


def start(seed=26, ids=(1, 2, 3), names=("青灯", "河狸", "苇笛"), **options):
    return game.Campaign(players(ids, names), ids[0], options, seed=seed)


def dump(view):
    return json.dumps(view, ensure_ascii=False, sort_keys=True)


class CampaignTest(unittest.TestCase):
    def setUp(self):
        self.c = start()

    def blocked(self, pid, action):
        before = [dump(self.c.view(i)) for i in self.c.ids]
        with self.assertRaises(ValueError):
            self.c.act(pid, action)
        self.assertEqual(before, [dump(self.c.view(i)) for i in self.c.ids])

    def test_trial_group(self):
        data=dict(op='trial_group',v=1,crew=[[n,[12]*6,[75]*3] for n in self.c.names])
        self.blocked(2,data)
        self.blocked(1,dict(data,v=True))
        self.blocked(1,dict(data,crew=data['crew'][::-1]))
        bad=deepcopy(data)
        bad['crew'][-1][-1][-1]=101
        self.blocked(1,bad)
        self.c.act(2,dict(op='sheet',sheet=dict(private='secret')))
        self.c.act(1,data)
        self.assertTrue(all(s['percent']==[75]*3 for s in self.c.sheets))
        self.assertEqual(self.c.sheets[1]['private'],'secret')
        self.assertNotIn('secret',dump(self.c.view(3)))

    def test_trial_modes(self):
        self.blocked(2, dict(op="rules", rules=dict(trial="1d20")))
        self.c.act(1, dict(op="rules", rules=dict(trial="1d20", dc=12)))
        self.c.act(2,dict(op="sheet",sheet=dict(abilities=[9,12,12,12,12,12],percent=[65,10,40])))
        action = dict(op="trial", notation="1d20", stat=0, private=True)
        for bad in (dict(id=3),dict(stat=True),dict(notation="1d100"),dict(rolls=[20])):
            self.blocked(2,dict(action,**bad))
        other=self.c.view(3)
        with patch.object(self.c.rng,'randint',return_value=13):
            self.c.act(2,action)
        result=self.c.view(2)['history'][-1]['roll']
        self.assertEqual((result['score'],result['bonus'],result['success']),(12,-1,True))
        self.assertEqual(self.c.view(1)['history'][-1]['roll'],result)
        self.assertEqual(self.c.view(3),other)
        self.c.act(1,dict(op='rules',rules=dict(trial='1d100')))
        self.blocked(2,action)
        for n in (64,65,66):
            with patch.object(self.c.rng,'randint',return_value=n):
                self.c.act(2,dict(action,notation='1d100',private=False))
            self.assertEqual(self.c.view(3)['history'][-1]['roll']['success'],n<=65)
        self.assertEqual(self.c.view(3)['stage'],0)

    def test_solo_preview_and_late_join(self):
        solo = start(ids=(1,))
        self.assertEqual(len(solo.view(1)["crew"]), 1)
        for i in range(2, 9):
            solo.add_player(dict(id=i, name=f"远征{i}", bot=False))
        self.assertEqual(len(solo.view(8)["crew"]), 8)
        with self.assertRaises(ValueError):
            solo.add_player(dict(id=9, name="旁观"))
        self.assertEqual(len(solo.view(1)["crew"]), 8)
        with self.assertRaises(ValueError):
            self.c.add_player(dict(id=2, name="替身"))
        with self.assertRaises(ValueError):
            self.c.add_player(dict(id=42, name="助手", bot=True))
        self.c.act(1, dict(op="finish", success=True, text="已散团"))
        with self.assertRaises(ValueError):
            self.c.add_player(dict(id=4, name="访客"))

    def test_default_story_terminates_across_seeds(self):
        outcomes = []
        for seed in range(64):
            room = start(seed=seed)
            for turn in range(7):
                if room.over:
                    break
                owner = 1 + turn % 3
                scene = room.view(owner)["scene"]
                room.act(owner, dict(op="move", x=scene["x"], y=scene["y"]))
                room.act(owner, dict(op="check", challenge=True))
            self.assertTrue(room.over)
            outcome = room.view(2)["ending"]["success"]
            self.assertEqual(room.stage == 3, outcome)
            self.assertTrue(all(room.view(i)["ending"]["success"] == outcome for i in (1, 2, 3)))
            outcomes.append(outcome)
        self.assertEqual(set(outcomes), {True, False})

    def test_free_map_and_story_transition(self):
        self.c.act(1, dict(op="rules", rules={"free": True}))
        self.c.act(1, dict(op="paint", paint="fog", x=3, y=6))
        self.assertEqual(self.c.view(2)["board"][6][3], "?")
        self.assertIsNone(self.c.view(2)["scene"])
        self.c.act(1, dict(op="rules", rules={"free": False}))
        self.assertEqual(self.c.view(2)["board"][6][3], "+")
        self.assertEqual(self.c.view(2)["scene"]["name"], "缆桥的断索")

    def test_seat_guards(self):
        for seat in [False, True, 0, 1.0, 42, -1, None, [], "1"]:
            self.blocked(seat, dict(op="roll", dice="1d20"))
        for op in ("gm", "save", "load", "rules", "paint", "piece", "remove", "resolve", "finish"):
            self.blocked(3, dict(op=op, host=3, id=1, admin=True, role="gm"))
        for invalid in ({}, None, [], 123, True, {"op": []}, {"op": "admin"}):
            self.blocked(1, invalid)
        self.blocked(3, dict(op="move", id=2, x=4, y=2))
        self.blocked(3, dict(op="sheet", id=1, sheet={"name": "冒名"}))
        self.blocked(3, dict(op="check", id=1, stat=1))
        self.blocked(3, dict(op="chat", text="试图旁路", to=2))
        self.blocked(3, dict(op="roll", dice="1d6", to=2))

    def test_dice_boundaries(self):
        for expression in ("d6", "2D6 + 3", "1d1000-1000", "20d2+1000", "20d1000", "10d100-1"):
            self.c.act(2, dict(op="roll", dice=expression))
            roll = self.c.view(1)["history"][-1]["roll"]
            count, sides, mod, formula = game.dice_parts(expression)
            self.assertEqual(len(roll["faces"]), count)
            self.assertTrue(all(1 <= d <= sides for d in roll["faces"]))
            self.assertEqual(roll["total"], sum(roll["faces"]) + mod)
            self.assertEqual(roll["formula"], formula)
        for bad in (False, 1, [], "", "1", "0d8", "21d10", "1d1001", "2d0", "100d6",
                    "1d1", "d6-1001", "2d20*5", "1d6+1d6", "10d6\n+1", "1d6?x", "2d6-"):
            self.blocked(1, dict(op="roll", dice=bad))
        self.blocked(1, dict(op="roll", dice="d6", private="true"))
        self.blocked(1, dict(op="roll", dice="d6", private=1))

    def test_private_information_and_history_quotas(self):
        self.c.act(1, dict(op="gm", notes="熄灯信号七"))
        self.c.act(1, dict(op="roll", dice="3d19", private=True, label="暗中掷骰"))
        self.c.act(2, dict(op="chat", text="我有铜铃", private=True))
        self.c.act(2, dict(op="roll", dice="7d13", private=True))
        self.c.act(2, dict(op="sheet", sheet={"private": "遇见过船长"}))
        self.c.act(1, dict(op="chat", to=2, text="密码是潮汐"))
        self.c.act(2, dict(op="chat", text="公开招呼"))
        gm, player, other = (dump(self.c.view(pid)) for pid in self.c.ids)
        for marker in ("我有铜铃", "7d13", "遇见过船长", "密码是潮汐"):
            self.assertIn(marker, gm)
            self.assertIn(marker, player)
            self.assertNotIn(marker, other)
        for marker in ("熄灯信号七", "暗中掷骰", "3d19", "失踪的守灯人", "缆绳上有一串铜铃"):
            self.assertIn(marker, gm)
            self.assertNotIn(marker, player)
            self.assertNotIn(marker, other)
        self.assertIn("公开招呼", other)
        before = dump(self.c.view(3))
        for i in range(150):
            self.c.act(2, dict(op="chat", text=f"密语{i}", private=True))
        self.assertEqual(before, dump(self.c.view(3)))
        self.assertNotIn("我有铜铃", dump(self.c.view(2)))
        self.assertIn("密语149", dump(self.c.view(1)))

    def test_movement_and_fog(self):
        for x, y in ((True, 2), (0, 9), (12, 0), (-1, 2), (0, -4), (7.5, 2), (None, 1)):
            self.blocked(2, dict(op="move", x=x, y=y))
        self.c.act(1, dict(op="paint", paint="f", x=4, y=3))
        self.c.act(1, dict(op="paint", paint="fog", x=4, y=3))
        self.assertEqual(self.c.view(1)["board"][3][4], "f")
        self.assertEqual(self.c.view(2)["board"][3][4], "?")
        self.blocked(2, dict(op="move", x=4, y=3))
        self.c.act(1, dict(op="paint", paint="reveal", x=4, y=3))
        self.c.act(2, dict(op="move", x=4, y=3))
        self.assertEqual(self.c.view(3)["crew"][1]["y"], 3)
        self.blocked(1, dict(op="paint", x=4, y=3, paint="fog"))
        self.blocked(1, dict(op="paint", x=3, y=6, paint="fog"))
        self.blocked(1, dict(op="paint", x=2, y=4, paint=".f"))

    def test_hidden_pieces_are_not_sent(self):
        self.c.act(1, dict(op="piece", x=7, y=5, kind="hazard", label="沉船", hidden=True))
        piece = self.c.view(1)["pieces"][-1]
        self.assertNotIn(piece["id"], dump(self.c.view(2)))
        self.assertNotIn("沉船", dump(self.c.view(2)))
        self.c.act(1, dict(op="piece", piece=piece["id"], x=7, y=5, kind="hazard", label="沉船"))
        self.assertIn("沉船", dump(self.c.view(2)))
        self.c.act(1, dict(op="paint", paint="fog", x=7, y=5))
        self.assertNotIn("沉船", dump(self.c.view(2)))
        self.c.act(1, dict(op="remove", piece=piece["id"]))
        self.assertNotIn("沉船", dump(self.c.view(1)))
        self.blocked(1, dict(op="remove", piece=piece["id"]))
        self.blocked(1, dict(op="piece", x=1, y=1, kind="script", label="error"))
        for i in range(30):
            self.c.act(1, dict(op="piece", x=2, y=0, kind="npc", label=f"船员{i}"))
        self.blocked(1, dict(op="piece", x=2, y=0, kind="npc", label="超载"))

    def test_complete_adventure_and_functional_stats(self):
        self.c.act(1, dict(op="rules", rules=dict(difficulty=3, dice="2d6+1")))
        self.c.act(2, dict(op="sheet", sheet=dict(name="栖舟", role="工匠", stats=[2, 3, 4])))
        self.c.act(2, dict(op="check", stat=2))
        roll = self.c.view(3)["history"][-1]["roll"]
        self.assertEqual(roll["score"], roll["total"] + 4)
        self.assertEqual(self.c.stage, 0)
        self.c.act(2, dict(op="move", x=0, y=0))
        self.blocked(2, dict(op="check", challenge=True))
        for n in range(3):
            scene = self.c.view(2)["scene"]
            self.c.act(2, dict(op="move", x=scene["x"], y=scene["y"]))
            self.c.act(2, dict(op="check", challenge=True))
            self.assertEqual(self.c.view(3)["stage"], n + 1)
        self.assertTrue(self.c.over)
        self.assertTrue(self.c.view(3)["ending"]["success"])
        self.assertIsNone(self.c.view(1)["scene"])
        self.blocked(1, dict(op="resolve", success=True))
        self.blocked(2, dict(op="move", x=4, y=4))
        self.c.act(3, dict(op="chat", text="晚安"))

    def test_failure_ending_and_gm_ruling(self):
        self.c.act(1, dict(op="rules", rules={"difficulty": 21, "limit": 2}))
        self.c.act(1, dict(op="resolve", id=2, success=False))
        self.assertEqual(self.c.view(3)["crew"][1]["hp"], 4)
        self.assertEqual(self.c.tide, 1)
        self.blocked(1, dict(op="rules", rules={"limit": 1}))
        self.c.act(2, dict(op="check", challenge=True))
        self.assertTrue(self.c.over)
        self.assertFalse(self.c.view(2)["ending"]["success"])

    def test_free_campaign_and_input_validation(self):
        self.c = start(free=True)
        self.assertIsNone(self.c.view(2)["scene"])
        self.blocked(2, dict(op="check", challenge=True))
        self.blocked(1, dict(op="resolve", success=True))
        self.c.act(1, dict(op="rules", rules={"stats": ["心", "意", "信"], "title": "纸船", "dice": "d20"}))
        self.assertEqual(self.c.view(2)["rules"]["dice"], "1d20")
        self.c.act(2, dict(op="check", stat=0))
        self.assertIn("心", self.c.view(3)["history"][-1]["text"])
        for patch_value in ({"name": ""}, {"hp": 6}, {"stats": [6, 1]}, {"stats": [2, 1, -6]},
                            {"private": "a" * 321}, {"gear": "x\u202ey"}, {"role": "\udaff"}):
            self.blocked(2, dict(op="sheet", sheet=patch_value))
        self.blocked(1, dict(op="rules", rules={"stats": ["同名"] * 3}))
        self.blocked(1, dict(op="rules", rules={"free": 1}))
        self.blocked(1, dict(op="rules", rules={"dice": "100d200"}))
        self.blocked(1, dict(op="chat", text="\u0000x"))
        self.blocked(2, dict(op="sheet", sheet=dict(x=77, id=1, host=2, notes="<b>文字</b>")))
        self.c.act(2, dict(op="sheet", sheet=dict(notes="<b>文字</b>")))
        self.assertEqual(self.c.view(3)["crew"][1]["notes"], "<b>文字</b>")
        self.assertEqual(self.c.view(2)["crew"][1]["id"], 2)
        self.assertEqual(self.c.view(2)["crew"][1]["x"], 2)
        self.c.act(1, dict(op="finish", success=True, text="齐心渡海。"))
        self.assertEqual(self.c.view(2)["ending"]["text"], "齐心渡海。")

    def test_snapshots_and_command_inputs_are_detached(self):
        snapshot = self.c.view(1)
        snapshot["crew"][1]["stats"][0] = 999
        snapshot["rules"]["stats"].clear()
        snapshot["pieces"][0]["hidden"] = False
        self.assertEqual(len(self.c.view(2)["rules"]["stats"]), 3)
        self.assertEqual(len(self.c.view(2)["pieces"]), 1)
        self.assertLess(self.c.view(2)["crew"][1]["stats"][0], 10)
        payload = dict(op="sheet", sheet={"stats": [2, 3, 1]})
        self.c.act(2, payload)
        payload["sheet"]["stats"][0] = 100
        self.assertEqual(self.c.view(2)["crew"][1]["stats"][0], 2)

    def test_malformed_messages_have_no_side_effects(self):
        rng = random.Random(41)
        options = [None, [], {}, True, False, 3.25, "bad", "[]", -(10**80)]
        for _ in range(120):
            action = {k: rng.choice(options) for k in ("x", "y", "sheet", "text", "dice", "rules", "id")}
            action["op"] = rng.choice(["move", "sheet", "rules", "paint", "piece", "roll"])
            self.blocked(1, action)


class SavesTest(unittest.TestCase):
    def setUp(self):
        folder = game.ROOT / ".local"
        folder.mkdir(exist_ok=True)
        temporary = tempfile.TemporaryDirectory(dir=folder)
        self.addCleanup(temporary.cleanup)
        self.folder = Path(temporary.name).resolve() / "saves"
        replace = patch.object(game, "SAVES", self.folder)
        replace.start()
        self.addCleanup(replace.stop)

    def test_public_recovery_and_gm_data_survive_roster_changes(self):
        original = start(ids=(10, 30, 20))
        original.act(10, dict(op="gm", notes="GM旧笔记"))
        original.act(10, dict(op="paint", x=5, y=3, paint="fog"))
        original.act(30, dict(op="sheet", sheet=dict(name="水手", private="旧私记")))
        original.act(30, dict(op="chat", text="旧密语", private=True))
        original.act(20, dict(op="chat", text="应保留", private=True))
        original.act(10, dict(op="resolve", success=True))
        original.act(10, dict(op="save"))
        key = original.view(10)["saveKey"]
        self.assertRegex(key, r"^[a-f0-9]{32}$")
        self.assertNotIn(key, dump(original.view(20)))
        self.assertNotIn("saveKey", original.view(30))
        stored = next(self.folder.glob("*.json"))
        self.assertNotIn(key, stored.name)
        self.assertNotIn(key, stored.read_text(encoding="utf8"))
        new = start(ids=(9, 4, 8), names=("新主持", "新队员", "苇笛"))
        new.act(9, dict(op="load", key=key))
        self.assertEqual(new.view(4)["stage"], 1)
        self.assertIsNone(new.view(9)["saveKey"])
        self.assertIn("GM旧笔记", dump(new.view(9)))
        self.assertNotIn("旧密语", dump(new.view(4)))
        self.assertNotIn("旧私记", dump(new.view(4)))
        self.assertNotIn("GM旧笔记", dump(new.view(4)))
        self.assertNotIn("应保留", dump(new.view(8)))
        self.assertNotIn("应保留", dump(new.view(4)))
        new.act(9, dict(op="load", key=key, restorePrivate=[8]))
        self.assertIn("应保留", dump(new.view(8)))
        self.assertNotIn("应保留", dump(new.view(4)))
        self.assertNotIn("旧私记", dump(new.view(4)))
        self.assertEqual(new.view(4)["crew"][1]["name"], "水手")
        self.assertEqual(new.view(4)["crew"][1]["id"], 4)
        self.assertEqual(new.view(4)["board"][3][5], "?")
        new.act(9, dict(op="save"))
        self.assertNotEqual(key, new.view(9)["saveKey"])
        same = start()
        same.act(1, dict(op="load", key=key))
        self.assertNotIn("旧私记", dump(same.view(2)))
        self.assertNotIn("旧密语", dump(same.view(2)))
        same.act(1, dict(op="load", key=key, restorePrivate=[2]))
        self.assertIn("旧私记", dump(same.view(2)))
        self.assertIn("旧密语", dump(same.view(2)))
        self.assertNotIn("应保留", dump(same.view(3)))

    def sample(self):
        src = start()
        src.act(1, dict(op="gm", notes="主持私录"))
        src.act(1, dict(op="sheet", sheet={"private": "主持角色私记"}))
        src.act(1, dict(op="roll", label="主持私骰", dice="1d12", private=True))
        src.act(2, dict(op="chat", text="公开信号"))
        for pid in (2, 3):
            src.act(pid, dict(op="sheet", sheet={"private": f"私记{pid}", "notes": f"公开笔记{pid}"}))
            src.act(pid, dict(op="chat", text=f"去信{pid}", private=True))
            src.act(1, dict(op="chat", text=f"回信{pid}", to=pid))
            src.act(pid, dict(op="roll", label=f"私骰{pid}", dice="2d10", private=True))
            src.act(1, dict(op="roll", label=f"指定骰{pid}", dice="3d6", to=pid))
        src.act(1, dict(op="save"))
        return src, src.view(1)["saveKey"]

    def check_scope(self, room, allowed=()):
        gm = dump(room.view(room.host))
        for gm_only in ("主持私录", "主持角色私记", "主持私骰", "失踪的守灯人"):
            self.assertIn(gm_only, gm)
        for slot, pid in enumerate(room.ids[1:], 2):
            view = room.view(pid)
            raw = dump(view)
            for gm_only in ("主持私录", "主持角色私记", "主持私骰", "失踪的守灯人"):
                self.assertNotIn(gm_only, raw)
            self.assertFalse(set(view).intersection({"gmNotes", "saveKey", "fog", "roster", "receipts"}))
            self.assertIn("公开信号", raw)
            self.assertIn(f"公开笔记{slot}", raw)
            self.assertEqual(view["crew"][slot-1]["private"], f"私记{slot}" if pid in allowed else "")
            for who in (2, 3):
                for marker in ("私记", "私骰", "去信", "回信", "指定骰"):
                    self.assertEqual(f"{marker}{who}" in raw, who == slot and pid in allowed)
            self.assertEqual(sum("whisper" in item for item in view["history"]), 4 if pid in allowed else 0)

    def reject_restore(self, room, pid, key, approved):
        before = [dump(room.view(i)) for i in room.ids]
        with self.assertRaises(ValueError):
            room.act(pid, dict(op="load", key=key, restorePrivate=approved, host=pid, role="gm"))
        self.assertEqual(before, [dump(room.view(i)) for i in room.ids])

    def test_same_names_same_ids_even_same_seed_do_not_authorize_a_new_room(self):
        src, key = self.sample()
        dst = start()
        dst.act(1, dict(op="load", key=key, sameRoom=True, owner=True, restoreAll=True))
        self.check_scope(dst)
        # A redacted branch cannot leak old records on resave or later consent.
        dst.act(1, dict(op="save"))
        branch = dst.view(1)["saveKey"]
        self.assertNotEqual(branch, key)
        archived = dump(game.load_data(branch))
        for marker in ("私记2", "去信2", "回信2", "私骰3", "指定骰3"):
            self.assertNotIn(marker, archived)
        third = start()
        third.act(1, dict(op="load", key=branch, restorePrivate=[2, 3]))
        self.check_scope(third)
        self.check_scope(src, [2, 3])

    def test_release_is_per_current_id_only_for_one_load_and_only_by_gm(self):
        _, key = self.sample()
        dst = start(ids=(21, 37, 9))
        self.reject_restore(dst, 37, key, [37])
        self.reject_restore(dst, 21, key, [2])
        dst.act(21, dict(op="load", key=key, restorePrivate=[37]))
        self.check_scope(dst, [37])
        dst.act(21, dict(op="load", key=key, restorePrivate=[9]))
        self.check_scope(dst, [9])
        dst.act(21, dict(op="load", key=key))
        self.check_scope(dst)
        dst.act(21, dict(op="load", key=key, restorePrivate=[9, 37]))
        self.check_scope(dst, [37, 9])

    def test_invalid_release_list_does_not_restore_any_part(self):
        _, key = self.sample()
        room = start()
        room.act(1, dict(op="gm", notes="保持原状"))
        room.act(1, dict(op="save"))
        for bad in (None, True, False, "2", 2, {}, [None], [1], [True], [False], [2.0],
                    ["2"], [0], [-1], [9], [[2]], [{"id": 2}], [2, 2], [3, 2, 1], [2, 99]):
            with self.subTest(approved=bad):
                self.reject_restore(room, 1, key, bad)

    def test_swapped_renamed_or_ambiguous_seats_cannot_receive_saved_secrets(self):
        _, key = self.sample()
        for names in (("青灯", "苇笛", "河狸"), ("青灯", "代班", "苇笛"), ("青灯", "河狸", "河狸")):
            dst = start(names=names)
            # Changing the public character name does not change room identity.
            dst.act(2, dict(op="sheet", sheet={"name": "河狸"}))
            self.reject_restore(dst, 1, key, [2])
            self.reject_restore(dst, 1, key, [2, 3])
            dst.act(1, dict(op="load", key=key))
            self.check_scope(dst)
        duplicated = start(names=("青灯", "River", "river"))
        duplicated.act(1, dict(op="save"))
        blank = start(names=("青灯", "River", "苇笛"))
        self.reject_restore(blank, 1, duplicated.view(1)["saveKey"], [2])

    def test_current_campaign_keeps_exact_checkpoints_even_after_cross_room_read(self):
        room, early = self.sample()
        room.act(1, dict(op="save", fresh=True))
        late = room.view(1)["saveKey"]
        _, outside = self.sample()
        room.act(1, dict(op="load", key=outside))
        self.check_scope(room)
        for key in (early, late, early):
            room.act(1, dict(op="load", key=key))
            self.check_scope(room, [2, 3])
        self.assertNotIn("_receipts", dump(room.view(1)))
        self.assertNotIn("_receipts", dump(game.load_data(early)))

    def test_legacy_file_and_replaced_checkpoint_have_no_implicit_grant(self):
        room, key = self.sample()
        legacy = game.load_data(key)
        self.assertEqual(legacy["schema"], "jiangyue.beacon.1")
        self.assertEqual(set(legacy), {"schema", "roster", "sheets", "rules", "board", "fog",
                                       "pieces", "stage", "tide", "ending", "notes", "history"})
        # Simulate a pre-upgrade snapshot. The live campaign did not write it.
        old_key = "a" * 32
        game.save_data(old_key, legacy)
        room.act(1, dict(op="load", key=old_key))
        self.check_scope(room)
        room.act(1, dict(op="load", key=old_key, restorePrivate=[3]))
        self.check_scope(room, [3])
        # Merely reusing a familiar filename cannot authorize different bytes.
        legacy["sheets"][1]["private"] = "替换内容"
        game.save_data(key, legacy)
        room.act(1, dict(op="load", key=key))
        self.check_scope(room)
        self.assertNotIn("替换内容", dump(room.view(2)))

    def test_wrong_size_and_corrupt_archive_are_atomic(self):
        src = start()
        src.act(1, dict(op="save"))
        key = src.view(1)["saveKey"]
        dst = start(ids=(5, 4))
        before = dump(dst.view(5))
        with self.assertRaises(ValueError):
            dst.act(5, dict(op="load", key=key))
        self.assertEqual(before, dump(dst.view(5)))
        file = next(self.folder.glob("*.json"))
        file.write_bytes(file.read_bytes().replace(b'"hp":5', b'"hp":0'))
        before = dump(src.view(1))
        for bad in ("../", "1" * 32, "b" * 33, [], None, key, "__init__.py", "a/b" * 8):
            with self.assertRaises(ValueError):
                src.act(1, dict(op="load", key=bad))
            self.assertEqual(before, dump(src.view(1)))

    def test_malformed_structure_even_with_valid_tag(self):
        room = start()
        room.act(2, dict(op="roll", dice="4d6-3"))
        room.act(1, dict(op="save"))
        before = dump(room.view(1))
        key = room.view(1)["saveKey"]
        valid = game.load_data(key)
        for field, bad in (("fog", [500]), ("schema", "old"), ("board", []),
                           ("stage", 3), ("ending", 42), ("roster", None),
                           ("pieces", [{"id": "strange"}]), ("sheets", [[]]), ("notes", 42)):
            game.save_data(key, dict(valid, **{field: bad}))
            with self.assertRaises(ValueError):
                room.act(1, dict(op="load", key=key))
            self.assertEqual(before, dump(room.view(1)))
        bad = deepcopy(valid)
        bad["history"][-1]["roll"]["total"] = 72
        game.save_data(key, bad)
        with self.assertRaises(ValueError):
            room.act(1, dict(op="load", key=key))
        self.assertEqual(before, dump(room.view(1)))

    def test_max_group_save_and_full_story_recovery(self):
        members = players(tuple(range(1, 9)), tuple(f"水手{i}" for i in range(8)))
        room = game.Campaign(members, 1, {}, seed=13)
        room.act(1, dict(op="rules", rules={"difficulty": 2}))
        room.act(2, dict(op="check", challenge=True))
        room.act(1, dict(op="piece", x=5, y=4, hidden=True, label="私密线索", kind="item"))
        for i in range(1, 9):
            room.act(i, dict(op="roll", dice="20d1000+1000", private=True))
            for j in range(23):
                room.act(i, dict(op="chat", text=f"{i}-{j}" + "航" * 250, private=True))
        for j in range(100):
            room.act(3, dict(op="chat", text=f"{j}" + "船" * 250))
        room.act(1, dict(op="save"))
        key = room.view(1)["saveKey"]
        copy = game.Campaign(members, 1, {}, seed=13)
        copy.act(1, dict(op="load", key=key))
        self.assertEqual(copy.view(8)["restores"], 1)
        self.assertNotIn("私密线索", dump(copy.view(8)))
        self.assertIn("私密线索", dump(copy.view(1)))
        for who in (6, 8):
            scene = copy.view(who)["scene"]
            copy.act(who, dict(op="move", x=scene["x"], y=scene["y"]))
            copy.act(who, dict(op="check", challenge=True))
        self.assertTrue(copy.view(3)["ending"]["success"])

    def test_disk_error_and_explicit_checkpoints(self):
        room = start()
        room.act(1, dict(op="save"))
        key = room.view(1)["saveKey"]
        room.act(1, dict(op="resolve", success=True))
        with patch.object(Path, "replace", side_effect=OSError("simulated")):
            with self.assertRaises(ValueError):
                room.act(1, dict(op="save"))
        self.assertEqual(key, room.view(1)["saveKey"])
        self.assertEqual(len(list(self.folder.iterdir())), 1)
        self.assertEqual(game.load_data(key)["stage"], 0)
        room.act(1, dict(op="save"))
        self.assertEqual(game.load_data(key)["stage"], 1)
        room.act(1, dict(op="save", fresh=True))
        key2 = room.view(1)["saveKey"]
        self.assertNotEqual(key, key2)
        room.act(1, dict(op="finish", success=False, text="潮汐将至"))
        room.act(1, dict(op="save"))
        other = start()
        other.act(1, dict(op="load", key=key2))
        self.assertTrue(other.over)
        other.act(1, dict(op="load", key=key))
        self.assertFalse(other.over)


if __name__ == "__main__":
    unittest.main()
