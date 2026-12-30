# SPDX-License-Identifier: GPL-3.0-or-later
"""Multi-game local tables. The Lua room remains on its own unchanged socket."""
from __future__ import annotations
from dataclasses import dataclass
import asyncio
import json
import logging
import math
import secrets
import time
import unicodedata

from .arena import Arena, WIRE as ARENA_WIRE
from .room_chat import RoomChat
from .registry import GAMES, validate_options

CODES = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
WAIT = 120
MAX = 10
LOG = logging.getLogger("jiangyue.tables")


def need(value, error="请求格式有误"):
    if not value:
        raise ValueError(error)


def basic(data, depth=0):
    # Bound collections and reject non-JSON numbers, surrogate text and prototype names.
    need(depth < 9)
    if type(data) is dict:
        need(len(data) <= 60)
        for k,v in data.items():
            need(type(k) is str and len(k) <= 80 and k not in ("__proto__", "constructor", "prototype"))
            basic(k, depth+1)
            basic(v, depth+1)
    elif type(data) is list:
        need(len(data) <= 256)
        for item in data:
            basic(item, depth+1)
    elif type(data) is str:
        need(not any(0xD800 <= ord(c) <= 0xDFFF for c in data))
    elif type(data) in (int, float):
        need(-2**53 < data < 2**53 and math.isfinite(data))
    else:
        need(data is None or type(data) is bool)


@dataclass(eq=False)
class Member:
    id: int
    name: str
    table: Table
    ws: object
    key: str
    bot: bool = False
    gone: float = 0
    account: str = ""

    def public(self):
        return dict(id=self.id, name=self.name, bot=self.bot, online=self.bot or self.ws is not None)


class Table:
    def __init__(self, foyer, game, code, size, options, listed):
        self.foyer = foyer
        self.game, self.spec, self.code = game, GAMES[game], code
        self.size, self.options, self.listed = size, options, listed
        self.solo = game == "taikyoku" and options.get("solo") is True
        self.requires_pair = not self.spec.bot or (game == "taikyoku" and not self.solo)
        if self.solo:
            self.listed = False
        self.players = {}
        self.chat = RoomChat(code)
        self.arena = Arena(options.get("clock",15)) if options.get('arena') is True else None
        self.host, self.revision, self.match = 1, 0, 0
        self.engine = self.timer = None
        self.closed = False
        self.lock = asyncio.Lock()

    def people(self):
        return [p for p in self.players.values() if not p.bot and p.key]

    def roster(self):
        return [p.public() for p in sorted(self.players.values(),key=lambda p:p.id)]

    def open(self):
        if self.solo:
            return not self.closed and not self.players
        return not self.closed and (not self.engine or (self.game == "campaign" and not self.engine.over)) and len(self.players)<self.size

    def view(self, seat):
        stage = ("over" if self.engine.over else "play") if self.engine else "waiting"
        return dict(game=self.game, code=self.code, listed=self.listed, size=self.size,
                    **({"arena":self.arena.view()} if self.arena else {}),
                    options=self.options, host=self.host, me=seat.id, players=self.roster(),
                    stage=stage, revision=self.revision, match=self.match,
                    position=self.engine.view(seat.id) if self.engine else None)

    async def add(self, ws, name):
        need(self.open(), "这个房间已满或已开局")
        need(not any(p.name.casefold()==name.casefold() for p in self.players.values()), "昵称已被占用")
        pid = next(i for i in range(1,self.size+1) if i not in self.players)
        seat = Member(pid, name, self, ws, secrets.token_urlsafe(24),
                      account=getattr(ws, "account_subject", ""))
        if self.engine:
            self.engine.add_player(seat.public())
        self.players[pid] = seat
        if self.solo:
            self.start()
        self.chat.admit(seat)
        self.foyer.claim(ws, seat)
        await self.foyer.send(ws, "session", token=seat.key)
        await self.changed(public=True)

    def start(self):
        if self.arena:
            self.arena.require_pair(self)
        # A replacement host may be in seat 2. Pin both local engines to their original seats.
        people = sorted(self.people(), key=lambda p:p.id if self.arena else (p.id != self.host, p.id))
        need(people and all(p.ws is not None for p in people), "仍有成员离线，稍后再试")
        participants = list(people)
        first_host = self.host if self.arena else 1
        if self.solo:
            need(len(people) == 1, "人机对战只接受一位玩家")
            first_host = self.options["side"]
            level = {"easy":"入门", "normal":"标准", "hard":"进阶"}[self.options["level"]]
            participants.insert(2-first_host, Member(3-first_host, "电脑 · "+level, self, None, "", True))
        elif self.game != "campaign" and self.requires_pair:
            need(len(people)==self.size, "这款游戏需要所有玩家入座后才能开局，不补陪练")
        elif self.game != "campaign":
            for i in range(len(people)+1, self.size+1):
                participants.append(Member(i, "陪练 · "+str(i), self, None, "", True))
        roster = [dict(p.public(), id=i) for i,p in enumerate(participants,1)]
        engine = self.spec.engine(roster,first_host,dict(self.options),seed=self.foyer.seed)
        self.engine, self.match = engine, self.match+1
        self.players, self.host = {},first_host
        for i,p in enumerate(participants,1):
            p.id = i
            self.players[i] = p

    def cancel(self):
        if self.timer:
            self.timer.cancel()
            self.timer = None

    def schedule(self):
        self.cancel()
        if (self.closed or not self.engine or self.engine.over or self.game=="campaign" or
                not any(p.ws for p in self.people())):
            return
        if self.arena:
            return self.arena.arm(self)
        if self.requires_pair:
            return
        seat = self.players[self.engine.turn]
        if not seat.bot:
            return
        revision = self.revision
        self.timer = asyncio.get_running_loop().call_later(
            max(.06,self.spec.delay*self.foyer.pace), lambda: asyncio.create_task(self.advance(revision)))

    async def advance(self, revision):
        async with self.lock:
            if self.closed or self.revision != revision or not self.engine or self.engine.over:
                return
            self.timer = None
            try:
                engine = self.engine
                if self.players[engine.turn].bot:
                    if self.solo:
                        # Keep the room lock, but let chat and other tables run during search.
                        action = await asyncio.to_thread(engine.bot_action)
                    elif self.game in ARENA_WIRE and self.options.get('practice'):
                        moves = engine.view(engine.turn)['legal']
                        action = {"op":"move", ARENA_WIRE[self.game]:secrets.choice(moves)}
                    else:
                        action = engine.bot_action()
                    engine.act(engine.turn, action)
                    await self.changed()
            except Exception:
                LOG.exception("Local bot stopped")
                await self.abort()

    async def abort(self):
        self.cancel()
        self.engine = None
        self.players = {p.id:p for p in self.people()}
        await self.changed(public=True)
        for p in self.people():
            if p.ws:
                await self.foyer.send(p.ws, "error", message="当前对局已安全停止，可在房间内重开")

    async def changed(self, public=False):
        if self.arena:
            self.arena.sync(self)
        self.revision += 1
        live = [(p.ws,self.view(p)) for p in self.people() if p.ws]
        await asyncio.gather(*(self.foyer.send(ws,"state",state=v) for ws,v in live))
        self.schedule()
        if public and self.listed:
            await self.foyer.publish()

    async def close(self, note="房间已关闭"):
        self.cancel()
        self.closed = True
        self.foyer.rooms.pop(self.code,None)
        for seat in self.people():
            ws = seat.ws
            self.foyer.release(seat)
            if ws:
                await self.foyer.welcome(ws, note)
        self.players.clear()
        self.chat.recent.clear()
        self.engine = None
        await self.foyer.publish()

    async def leave(self, seat):
        if self.arena and self.engine:
            return await self.close("策略赛玩家离席，房间已关闭")
        ws = seat.ws
        self.foyer.release(seat)
        if ws:
            await self.foyer.welcome(ws)
        if not self.people() or (seat.id == self.host and self.game == "campaign" and self.engine):
            await self.close("主持人已关闭本团" if self.game=="campaign" else "房间已关闭")
            return
        if self.host == seat.id:
            self.host = next((p.id for p in self.people() if p.ws), self.people()[0].id)
        if not self.engine:
            self.players.pop(seat.id)
        elif self.game != "campaign" and self.requires_pair:
            # Explicit leave (or expiration), never an ordinary reconnect.
            # Preserve the remaining player's identity and host transfer.
            playing = not self.engine.over
            self.cancel()
            self.engine = None
            self.players.pop(seat.id, None)
            await self.changed(public=True)
            if playing:
                for person in self.people():
                    if person.ws:
                        await self.foyer.send(person.ws, "error", message="对手已离开，本局停止，可再邀请一位玩家")
            return
        elif self.game != "campaign":
            # The original seat cannot be claimed by a third party after leaving.
            seat.bot = True
        # In a running campaign a retired seat remains unclaimable and has no access.
        await self.changed(public=True)

    async def dispatch(self, seat, msg, ws):
        async with self.lock:
            need(not self.closed and self.players.get(seat.id) is seat and seat.ws is ws, "座位不可用")
            kind = msg.get("type")
            if self.arena and kind=="arena_ready":
                return await self.arena.bind(self, seat, msg)
            if kind=="leave":
                need(not self.arena or set(msg)=={"type"})
                await self.leave(seat)
                return
            need(type(msg.get("revision")) is int and msg["revision"]==self.revision, "局面已更新，请重新操作")
            try:
                if kind in ("start","rematch"):
                    need(set(msg)=={"type","revision"})
                    need(seat.id == self.host, "只有房主可开局")
                    need((kind=="start" and not self.engine) or
                         (kind=="rematch" and self.engine and self.engine.over), "当前不能开局")
                    self.start()
                    await self.changed(public=True)
                elif self.arena:
                    await self.arena.act(self, seat, msg)
                elif kind=="act":
                    need(set(msg)=={"type","revision","action"} and type(msg.get("action")) is dict)
                    need(self.engine and (not self.engine.over or self.game=="campaign"), "请先开局或等待重开")
                    need(type(msg["action"].get("op")) is str, "缺少操作类型")
                    was_open = self.open()
                    self.engine.act(seat.id, msg["action"])
                    await self.changed(public=was_open!=self.open())
                else:
                    raise ValueError("未知桌游指令")
            except ValueError:
                raise
            except (KeyError,IndexError,TypeError,OverflowError,AttributeError):
                raise ValueError("操作参数错误") from None
            except Exception:
                LOG.exception("Table stopped")
                await self.abort()


class Tables:
    def __init__(self, writer, packet, nickname, seed, pace, *, light=False):
        self.max_rooms = 4 if light else MAX
        self.rooms, self.keys, self.seated, self.visitors = {}, {}, {}, set()
        self.writer, self.packet, self.nickname = writer,packet,nickname
        self.seed, self.pace = seed,pace

    async def send(self, ws, kind, **values):
        await self.writer(ws, self.packet(kind, **values))

    def directory(self):
        return [dict(code=t.code,game=t.game,size=t.size,count=len(t.players),
                     **({"arena":True} if t.arena else {}))
                for t in self.rooms.values() if t.listed and t.open()]

    async def welcome(self, ws, note=""):
        self.visitors.add(ws)
        await self.send(ws,"state",state=dict(stage="hall", games=list(GAMES),
                                               rooms=self.directory(), note=note))

    async def publish(self):
        summary = self.directory()
        await asyncio.gather(*(self.send(ws,"rooms", rooms=summary) for ws in tuple(self.visitors)))

    def claim(self, ws, seat):
        self.visitors.discard(ws)
        self.seated[ws], self.keys[seat.key], seat.ws, seat.gone = seat,seat,ws,0

    def release(self, seat):
        self.seated.pop(seat.ws,None)
        self.keys.pop(seat.key,None)
        seat.chat_connection = None
        seat.ws, seat.key, seat.gone = None,"",0

    async def dispatch(self, ws, msg):
        basic(msg)
        need(type(msg) is dict and type(msg.get("type")) is str)
        if ws in self.seated:
            await self.seated[ws].table.dispatch(self.seated[ws],msg,ws)
            return
        kind = msg["type"]
        if kind=="resume":
            key = msg.get("token")
            seat = self.keys.get(key) if type(key) is str else None
            need(seat is not None and seat.account == getattr(ws, "account_subject", ""),
                 "房间已结束或重连窗口已过")
            need(not seat.table.arena or set(msg)=={"type","token"})
            async with seat.table.lock:
                need(seat.ws is None and self.keys.get(key) is seat, "这个座位已在另一页打开")
                self.claim(ws,seat)
                await seat.table.changed()
            return
        need(kind in ("create","join"),"请先加入房间")
        name = self.nickname(msg.get("name"))
        need(not name.startswith("陪练 ·") and any(not unicodedata.category(ch).startswith("Z") for ch in name),
             "请选择其他昵称")
        if kind=="create":
            need(not set(msg)-{"type","name","game","size","options","listed"})
            game, size, listed = msg.get("game"), msg.get("size"), msg.get("listed",False)
            need(type(game) is str and game in GAMES,"桌游未开放")
            spec = GAMES[game]
            need(type(size) is int and spec.low <= size <= spec.high and type(listed) is bool, "房间人数无效")
            options = validate_options(game,msg.get("options",{}))
            need(len(self.rooms)<self.max_rooms,"本机房间数已满")
            code = ""
            while not code or code in self.rooms:
                code = "J"+"".join(secrets.choice(CODES) for _ in range(5))
            table = self.rooms[code] = Table(self,game,code,size,options,listed)
        else:
            need(set(msg)=={"type","name","code"})
            code = msg.get("code")
            need(type(code) is str and len(code)==6 and code.isascii(),"房间码应为 6 位")
            table = self.rooms.get(code.upper())
            need(table,"没有找到这个房间")
        async with table.lock:
            await table.add(ws,name)

    async def disconnect(self, ws):
        self.visitors.discard(ws)
        seat = self.seated.pop(ws,None)
        if seat:
            async with seat.table.lock:
                if seat.ws is ws:
                    seat.chat_connection = None
                    seat.ws,seat.gone = None,time.monotonic()
                    await seat.table.changed()

    async def cleanup(self):
        for seat in list(self.keys.values()):
            if seat.gone and time.monotonic()-seat.gone > WAIT:
                async with seat.table.lock:
                    if seat.ws is None and seat.gone and self.keys.get(seat.key) is seat:
                        await seat.table.leave(seat)
