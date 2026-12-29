# SPDX-License-Identifier: GPL-3.0-or-later
"""Ephemeral, opt-in room messages. Never attach conversation data to a game snapshot."""
from collections import deque
import time
import unicodedata


def emoji_join(value, index):
    # Joined pictographs may include a variation selector before the joiner.
    def pictograph(ch):
        return 0x1F000 <= ord(ch) <= 0x1FAFF or 0x2300 <= ord(ch) <= 0x27FF

    left = index - 1
    if left >= 0 and value[left] == "\ufe0f":
        left -= 1
    return (left >= 0 and index + 1 < len(value) and
            pictograph(value[left]) and pictograph(value[index + 1]))


def message_text(raw):
    if type(raw) is not str or len(raw) > 480:
        raise ValueError("请输入一条短消息。")
    raw = unicodedata.normalize("NFC", raw)
    # Permit the joiner used by compound emoji, but not bidi overrides,
    # line breaks, surrogate halves, private-use or hidden control characters.
    if any((unicodedata.category(c)[0] == "C" and not
            (c == "\u200d" and emoji_join(raw, i))) or
           unicodedata.category(c) in ("Zp", "Zl") for i, c in enumerate(raw)):
        raise ValueError("请发送单行文字，去掉不可见的控制字符。")
    value = raw.strip()
    if len(value) > 160 or not any(unicodedata.category(c)[0] in "LNPS" for c in value):
        raise ValueError("消息需要 1 到 160 个字符。")
    return value


class RoomChat:
    def __init__(self, code, clock=time.monotonic):
        self.code = code
        self.clock = clock
        self.number = 0
        self.recent = deque(maxlen=48)
        self.activity = deque()

    def admit(self, seat):
        # A replacement occupant with the same seat number gets a new cutoff.
        seat.chat_room = self
        seat.chat_from = self.number
        seat.chat_connection = None
        seat.chat_activity = deque()
        seat.chat_sync_time = None

    def route(self, seat, ws, people, msg):
        """Validate and snapshot targets without awaiting, outside the rules lock."""
        people = tuple(people)
        if (ws is None or seat.ws is not ws or getattr(seat, "chat_room", None) is not self
                or not any(s is seat for s in people)):
            raise ValueError("请先进入房间。")
        if type(msg) is not dict:
            raise ValueError("无效的聊天消息。")
        now = self.clock()
        if msg == {"type": "chat_sync"}:
            if seat.chat_sync_time is not None and seat.chat_connection is ws and now - seat.chat_sync_time < 3:
                raise ValueError("聊天记录已同步。")
            seat.chat_connection = ws
            seat.chat_sync_time = now
            return [ws], "chat_log", dict(code=self.code, messages=[
                row for row in self.recent if row["id"] > seat.chat_from])
        if msg.get("type") != "chat" or set(msg) != {"type", "text"}:
            raise ValueError("只能发送文字。")
        if seat.chat_connection is not ws:
            raise ValueError("请在聊天连接恢复后再发送。")
        text = message_text(msg["text"])
        for recent, limit in ((seat.chat_activity, 4), (self.activity, 20)):
            while recent and now - recent[0] >= 6:
                recent.popleft()
            if len(recent) >= limit:
                raise ValueError("消息有些密，稍等几秒再发。")
        seat.chat_activity.append(now)
        self.activity.append(now)
        self.number += 1
        item = dict(id=self.number, at=int(time.time()), seat=seat.id,
                    name=seat.name, text=text)
        self.recent.append(item)
        targets = [s.ws for s in people if s.ws is not None and
                   getattr(s, "chat_room", None) is self and s.chat_connection is s.ws]
        return targets, "chat", dict(code=self.code, message=item)
