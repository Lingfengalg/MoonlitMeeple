# SPDX-License-Identifier: GPL-3.0-or-later
"""Two browser seats. Strategies and local pairing stay off this server."""
import asyncio

WIRE = {"xiangqi": "ucci", "shogi": "usi"}
LIMIT = 15


def check(ok, message="策略消息格式错误"):
    if not ok:
        raise ValueError(message)


class Arena:
    def __init__(self, limit=LIMIT):
        check(type(limit) is int and limit in (5,15))
        self.limit = limit
        self.ready = set()  # Member objects, never reusable seat numbers
        self.deadline = self.timed_out = 0

    def sync(self, table):
        self.ready.intersection_update(p for p in table.people() if p.ws)
        if not table.engine or table.engine.over:
            self.timed_out = 0

    def view(self):
        return dict(ready=sorted(p.id for p in self.ready), limitMs=self.limit*1000,
                    timedOut=self.timed_out)

    def require_pair(self, table):
        check(table.game in WIRE and table.size == len(self.ready) == 2 and
              all(p.ws and p in self.ready and not p.bot for p in table.players.values()),
              "请等待两席都连接本机策略")

    def arm(self, table):
        if len(self.ready) != 2:
            return
        loop = asyncio.get_running_loop()
        rev = table.revision
        self.deadline = loop.time()+self.limit
        table.timer = loop.call_at(self.deadline, lambda: asyncio.create_task(self.expire(table, rev)))

    async def expire(self, table, rev):
        async with table.lock:
            if not table.closed and rev == table.revision:
                await self.pause(table)

    async def pause(self, table):
        self.timed_out = table.engine.turn
        self.ready.discard(table.players[self.timed_out])
        await table.changed()

    async def bind(self, table, seat, msg):
        check(set(msg) == {"type","ready"} and type(msg["ready"]) is bool)
        if msg["ready"] == (seat in self.ready):
            return
        if msg["ready"]:
            self.ready.add(seat)
            if self.timed_out == seat.id:
                self.timed_out = 0
        else:
            self.ready.discard(seat)
        await table.changed()

    async def act(self, table, seat, msg):
        g = table.engine
        check(g and not g.over, "当前没有进行中的策略赛")
        if msg["type"] == "arena_resign":
            check(set(msg) == {"type","revision"})
            action = {"op":"resign"}
        else:
            check(msg["type"] == "arena_move" and set(msg) == {"type","revision","index"})
            self.require_pair(table)
            check(g.turn == seat.id, "请等待己方回合")
            if asyncio.get_running_loop().time() >= self.deadline:
                return await self.pause(table)
            i = msg["index"]
            legal = g.view(seat.id)["legal"]
            check(type(i) is int and 0 <= i < len(legal), "策略着法编号无效")
            action = {"op":"move", WIRE[table.game]:legal[i]}
        g.act(seat.id, action)
        await table.changed()
