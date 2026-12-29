# SPDX-License-Identifier: GPL-3.0-or-later
"""Room-local chat protocol. Opaque socket identities only, no listener or network."""
import time
from types import SimpleNamespace
import unittest

from server.room_chat import RoomChat


class RoomChatTest(unittest.TestCase):
    def setUp(self):
        self.now = 100.0
        self.room = RoomChat("A1B2C3", clock=lambda: self.now)
        self.people = []
        self.alice = self.join(1, "阿月")
        self.bob = self.join(2, "小江")

    def join(self, number, name):
        seat = SimpleNamespace(id=number, name=name, ws=object())
        self.room.admit(seat)
        self.people.append(seat)
        return seat

    def sync(self, seat):
        targets, kind, payload = self.room.route(seat, seat.ws, self.people, {"type": "chat_sync"})
        self.assertEqual(targets, [seat.ws])
        self.assertEqual(kind, "chat_log")
        self.assertEqual(payload["code"], "A1B2C3")
        self.assertIsInstance(payload["messages"], list)
        return payload["messages"]

    def say(self, seat, text, receivers):
        before = int(time.time()) - 1
        targets, kind, payload = self.room.route(
            seat, seat.ws, self.people, {"type": "chat", "text": text})
        self.assertIsInstance(targets, list)
        self.assertCountEqual(targets, [s.ws for s in receivers])
        self.assertEqual((kind, payload["code"]), ("chat", "A1B2C3"))
        row = payload["message"]
        self.assertEqual((row["seat"], row["name"], row["text"]), (seat.id, seat.name, text))
        self.assertIs(type(row["id"]), int)
        self.assertGreaterEqual(row["at"], before)
        self.assertLessEqual(row["at"], int(time.time()) + 1)
        return row

    def test_two_people_sync_and_bidirectional_plain_text(self):
        a, b = self.alice, self.bob
        self.assertEqual(self.sync(a), [])
        first = self.say(a, "你好，轮到你了 🌙", [a])
        self.assertEqual(self.sync(b), [first])
        second = self.say(b, "<b>出牌</b> & 等一下", [a, b])
        self.assertGreater(second["id"], first["id"])
        self.now += 7
        self.assertEqual(self.sync(a), [first, second])
        self.assertEqual(self.sync(b), [first, second])

    def test_unsynced_and_offline_seats_do_not_receive_pushes(self):
        a, b = self.alice, self.bob
        silent = self.join(3, "旧客户端")
        self.sync(a)
        self.sync(b)
        first = self.say(a, "开局", [a, b])
        b.ws = None
        self.now += 2
        second = self.say(a, "有人掉线了", [a])
        self.assertEqual(self.sync(silent), [first, second])
        with self.assertRaises(ValueError):
            self.room.route(b, None, self.people, {"type": "chat_sync"})

    def test_join_cutoff_survives_socket_replacement_and_resync(self):
        a = self.alice
        self.sync(a)
        hidden = self.say(a, "加入前的内容", [a])
        late = self.join(3, "后来者")
        self.now += 2
        visible = self.say(a, "欢迎加入", [a])
        self.assertEqual(self.sync(late), [visible])
        old = late.ws
        late.ws = object()
        self.now += 2
        missed = self.say(a, "重连期间", [a])
        for message in [{"type": "chat_sync"}, {"type": "chat", "text": "过期连接"}]:
            with self.assertRaises(ValueError):
                self.room.route(late, old, self.people, message)
        self.now += 7
        self.assertEqual(self.sync(late), [visible, missed])
        back = self.say(late, "回来了", [a, late])
        self.assertEqual(self.sync(a), [hidden, visible, missed, back])

    def test_text_limit_uses_unicode_codepoints_and_never_truncates(self):
        self.sync(self.alice)
        maximum = "月" * 80 + "🌙" * 80
        accepted = self.say(self.alice, maximum, [self.alice])
        for text in [maximum + "字", "🌙" * 161, "甲" * 161]:
            self.now += 7
            with self.subTest(length=len(text)), self.assertRaises(ValueError):
                self.room.route(self.alice, self.alice.ws, self.people, {"type": "chat", "text": text})
        self.assertEqual(self.sync(self.alice), [accepted])

    def test_reject_invisible_multiline_and_non_text_values(self):
        a = self.alice
        self.sync(a)
        forbidden = ("\n", "\r", "\t", "\x00", "\x1f", "\x7f", "\x85", "\u200b", "\u200c",
                     "\u200d", "\u2028", "\u2029", "\u202e", "\u2060", "\u2066", "\ufeff")
        bad = [None, True, 5, ["文字"], {"text": "文字"}, "", "     ", "\u3000\u3000",
               "\u200d甲", "甲\u200d", "\u200d", "\ud800", "\ufeff", "\u0301"]
        bad.extend("甲" + char + "乙" for char in forbidden)
        for value in bad:
            self.now += 7
            with self.subTest(value=repr(value)), self.assertRaises(ValueError):
                self.room.route(a, a.ws, self.people, {"type": "chat", "text": value})
        for msg in [None, False, [], {}, {"type": "chat"}, {"type": "chat_log", "messages": []}]:
            self.now += 7
            with self.subTest(msg=msg), self.assertRaises(ValueError):
                self.room.route(a, a.ws, self.people, msg)
        self.assertEqual(self.sync(a), [])

    def test_sync_required_and_throttled_per_live_socket(self):
        a = self.alice
        with self.assertRaises(ValueError):
            self.room.route(a, a.ws, self.people, {"type": "chat", "text": "未同步"})
        self.assertEqual(self.sync(a), [])
        self.now += 2.99
        with self.assertRaises(ValueError):
            self.sync(a)
        self.now = 103.0
        self.assertEqual(self.sync(a), [])
        a.ws = object()
        self.assertEqual(self.sync(a), [])
        self.now += 3
        with self.assertRaises(ValueError):
            self.room.route(a, a.ws, self.people, {"type": "chat_sync", "code": "X9Y8Z7"})

    def test_composite_emoji_can_be_used_in_normal_chat(self):
        self.sync(self.alice)
        row = self.say(self.alice, "在这 👩\u200d💻", [self.alice])
        self.assertEqual(self.sync(self.bob), [row])

    def test_replacement_occupant_does_not_inherit_same_number_history(self):
        a, old = self.alice, self.bob
        self.sync(a)
        self.sync(old)
        hidden = self.say(a, "之前的玩家可见", [a, old])
        self.people.remove(old)
        new = self.join(old.id, "新玩家")
        self.now += 7
        self.assertEqual(self.sync(new), [])
        with self.assertRaises(ValueError):
            self.sync(old)
        visible = self.say(a, "新玩家在座", [a, new])
        self.now += 7
        self.assertEqual(self.sync(new), [visible])
        self.assertEqual(self.sync(a), [hidden, visible])

    def test_rolling_limit_is_per_seat_and_not_reset_by_reconnect(self):
        a, b = self.alice, self.bob
        self.sync(a)
        self.sync(b)
        sent = []
        for n in range(4):
            self.now = 100.0 + n
            sent.append(self.say(a, f"消息 {n}", [a, b]))
        a.ws = object()
        self.now = 105.9
        self.assertEqual(self.sync(a), sent)
        with self.assertRaises(ValueError):
            self.room.route(a, a.ws, self.people, {"type": "chat", "text": "窗口内第五条"})
        sent.append(self.say(b, "另一座位可正常发言", [a, b]))
        self.now = 106.1
        sent.append(self.say(a, "最早一条已过期", [a, b]))
        with self.assertRaises(ValueError):
            self.room.route(a, a.ws, self.people, {"type": "chat", "text": "窗口并未全部重置"})
        self.now += 7
        self.assertEqual(self.sync(b), sent)

    def test_twenty_message_room_limit_is_shared_and_slides_at_six_seconds(self):
        for n in range(3, 7):
            self.join(n, f"座位 {n}")
        for seat in self.people:
            self.sync(seat)
        sent = []
        for second in range(4):
            self.now = 100.0 + second
            for seat in self.people[:5]:
                sent.append(self.say(seat, f"{seat.id} 的第 {second} 条", self.people))
        sixth = self.people[5]
        self.now = 105.99
        with self.assertRaises(ValueError):
            self.room.route(sixth, sixth.ws, self.people, {"type": "chat", "text": "第 21 条"})
        self.now = 106.0
        sent.append(self.say(sixth, "已满六秒", self.people))
        self.assertEqual(self.sync(sixth), sent)

    def test_bounded_history_preserves_order_and_join_cutoff(self):
        a, b = self.alice, self.bob
        self.sync(a)
        sent = []
        for n in range(54):
            if n == 42:
                late = self.join(3, "新座位")
            self.now += 7
            sent.append(self.say(a, f"第 {n} 条", [a]))
        ids = [row["id"] for row in sent]
        self.assertEqual(ids, sorted(set(ids)))
        self.assertEqual(self.sync(b), sent[-48:])
        self.assertEqual(self.sync(late), sent[42:])

    def test_client_cannot_forge_author_identity_room_or_sequence(self):
        a, b = self.alice, self.bob
        self.sync(a)
        self.sync(b)
        msg = {"type": "chat", "text": "来自本人", "seat": b.id, "name": b.name,
               "code": "X9Y8Z7", "id": 998877, "at": 1}
        self.now += 7
        # Both strict rejection and dropping redundant client fields are safe.
        try:
            targets, kind, payload = self.room.route(a, a.ws, self.people, msg)
        except ValueError:
            self.assertEqual(self.sync(b), [])
        else:
            self.assertCountEqual(targets, [a.ws, b.ws])
            self.assertEqual((kind, payload["code"]), ("chat", "A1B2C3"))
            row = payload["message"]
            self.assertEqual((row["seat"], row["name"], row["text"]), (a.id, a.name, "来自本人"))
            self.assertNotEqual(row["id"], 998877)
            self.assertNotEqual(row["at"], 1)
            self.assertEqual(self.sync(b), [row])

    def test_seat_socket_binding_and_independent_rooms_with_same_seat_ids(self):
        a, b = self.alice, self.bob
        self.sync(a)
        self.sync(b)
        own = self.say(a, "甲桌消息", [a, b])
        other = RoomChat("X9Y8Z7", clock=lambda: self.now)
        guest = SimpleNamespace(id=a.id, name=a.name, ws=object())
        other.admit(guest)
        sync = {"type": "chat_sync"}
        self.assertEqual(other.route(guest, guest.ws, [guest], sync),
                         ([guest.ws], "chat_log", {"code": "X9Y8Z7", "messages": []}))
        targets, _, payload = other.route(guest, guest.ws, [guest], {"type": "chat", "text": "乙桌消息"})
        self.assertEqual(targets, [guest.ws])
        self.assertEqual(payload["code"], "X9Y8Z7")
        for sender, socket in [(a, b.ws), (a, guest.ws), (guest, guest.ws)]:
            for msg in [sync, {"type": "chat", "text": "冒名消息"}]:
                self.now += 7
                with self.assertRaises(ValueError):
                    self.room.route(sender, socket, self.people, msg)
        self.people.append(guest)
        second = self.say(a, "混入他房对象也不能推送", [a, b])
        self.assertEqual(self.sync(a), [own, second])
        self.assertEqual(other.route(guest, guest.ws, [guest], sync)[2]["messages"], [payload["message"]])


if __name__ == "__main__":
    unittest.main()
