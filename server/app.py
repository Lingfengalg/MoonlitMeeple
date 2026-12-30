# SPDX-License-Identifier: GPL-3.0-or-later
"""Loopback-only rooms and seat-scoped WebSocket transport for FreeKill."""
import argparse
import asyncio
from collections import deque
from dataclasses import dataclass
from http import HTTPStatus
import json
import logging
from pathlib import Path
import secrets
import time
import sys
import unicodedata
from websockets.asyncio.server import serve
from websockets.datastructures import Headers
from websockets.exceptions import ConnectionClosed
from websockets.http11 import Response
from websockets.extensions.permessage_deflate import ServerPerMessageDeflateFactory
from .assets import serve_asset
from .account_gate import AccountGate
from .room_chat import RoomChat
from . import local_art, local_voice, local_fonts, private_socket, desktop_music
from .engine import Engine, BASE, now_us
from .tables import Tables

HOST = "127.0.0.1"
WIRE = "moonlit.v1"
MODES = [
    dict(key="role", name="身份局", size=0),
    dict(key="landlord", name="欢乐斗地主", size=3),
    dict(key="duo", name="欢乐成双", size=4),
    dict(key="brawl", name="1v2 大乱斗", size=3),
]
LOBBY = dict(stage="lobby", modes=MODES, packs=["standard","tenyear","mobile","fusion"])
TYPES = {".html":"text/html; charset=utf-8", ".css":"text/css; charset=utf-8",
         ".js":"text/javascript; charset=utf-8", ".svg":"image/svg+xml", ".woff2":"font/woff2",
         ".json":"application/json; charset=utf-8", ".png":"image/png", ".jpg":"image/jpeg",
         ".webp":"image/webp"}
BOT_NAMES = ["青崖","长风","鸣沙","北辰","江舟","听雨","孤鸿","云岚"]
MAX_ROOMS=4
LIGHT_ROOMS=3
RECONNECT=45
LOG=logging.getLogger("jiangyue")

def packet(kind, **fields):
    return json.dumps({"type":kind,**fields},ensure_ascii=False,separators=(",",":"),allow_nan=False)

async def send(ws, data):
    try:
        async with asyncio.timeout(3):
            await ws.send(data)
    except (ConnectionClosed, TimeoutError):
        return

class Invalid(ValueError):
    pass

def require(condition,message="请求格式有误"):
    if not condition:
        raise Invalid(message)

def nickname(name):
    require(isinstance(name,str))
    name=unicodedata.normalize("NFC",name.strip())
    require(1<=len(name)<=12 and not any(unicodedata.category(ch)[0]=="C" for ch in name),
            "昵称须为 1 至 12 个可见字符")
    return name

@dataclass(eq=False)
class Seat:
    id: int
    name: str
    ws: object
    room: object
    token: str
    ai: bool=False
    gone: float=0
    account: str=""

    def brief(self):
        return dict(id=self.id,seat=self.id,name=self.name,ai=self.ai,
                    online=self.ai or self.ws is not None,handCount=0,skills=[],equip=[],judge=[])

class Table:
    def __init__(self,hub,code,size,pack,mode,free):
        self.free=free
        self.practice=False
        self.hub,self.code,self.size,self.pack,self.mode=hub,code,size,pack,mode
        self.seats={}
        self.chat=RoomChat(code)
        self.host=None
        self.engine=None
        self.tick=None
        self.generation=0
        self.failed=False
        self.auto_steps=0
        self.lock=asyncio.Lock()

    def add(self,name,ws):
        require(self.engine is None,"该房间已开局")
        require(len(self.seats)<self.size,"房间已满")
        require(all(p.name.casefold()!=name.casefold() for p in self.seats.values()),"已有同名玩家，请换一个昵称")
        pid=next(i for i in range(1,self.size+1) if i not in self.seats)
        seat=Seat(pid,name,ws,self,secrets.token_urlsafe(24) if ws else "",not ws)
        seat.account=getattr(ws,"account_subject","")
        self.seats[pid]=seat
        if ws:
            self.chat.admit(seat)
            self.hub.tokens[seat.token]=seat
            self.hub.members[ws]=seat
            if self.host is None:self.host=pid
        return seat

    def humans(self):
        return [p for p in self.seats.values() if not p.ai]

    def view(self,seat):
        if self.engine and not self.failed:
            data=self.engine.snapshot(seat.id)
            data["generation"]=self.generation
            for p in data["players"]:
                member=self.seats[p["id"]]
                p["online"]=member.ai or member.ws is not None
                p["ai"]=member.ai
            data.setdefault("request",None)
            req=data["request"]
            if req:
                waiting=self.engine.h.pending[seat.id]
                req["id"]+=self.generation*1000000
                req["windowId"]=waiting.windowId+self.generation*1000000
                budget=int((waiting.timeout or self.hub.timeout)*1000000)
                req["durationMs"]=budget//1000
                end=waiting.started+budget
                req["remainingMs"]=max(0,(end-now_us())//1000)
        else:
            data=dict(stage="room",me=seat.id,players=[p.brief() for p in self.seats.values()],
                      request=None,hand=[],log=[])
        data.update(code=self.code,host=self.host,size=self.size,pack=self.pack,mode=self.mode,free=self.free,
                    modes=MODES,practice=self.practice)
        return data

    async def broadcast(self):
        # Take all snapshots prior to yielding control. Do not reuse another seat's view.
        outgoing=[(p.ws,packet("state",state=self.view(p))) for p in self.humans() if p.ws]
        await asyncio.gather(*(send(ws,data) for ws,data in outgoing))

    def start(self):
        while len(self.seats)<self.size:
            name=next("机·"+n for n in BOT_NAMES if all(p.name!="机·"+n for p in self.seats.values()))
            self.add(name,None)
        self.failed=False
        self.auto_steps=0
        self.engine=Engine([s.brief() for s in sorted(self.seats.values(),key=lambda p:p.id!=self.host)],pack=self.pack,mode=self.mode,
                           seed=self.hub.seed,timeout=self.hub.timeout,free=self.free,practice=self.practice)

    def stop_timer(self):
        if self.tick:
            self.tick.cancel()
            self.tick=None

    def schedule(self):
        self.stop_timer()
        if not self.engine or self.failed or not any(p.ws for p in self.humans()):return
        h=self.engine.h
        if h.over:return
        if h.delay is not None:
            seconds=min(0.55,max(0.04,h.delay/1000))*self.hub.pace
            reason="delay_done"
        else:
            pending=list(h.pending.keys())
            bots=[i for i in pending if self.seats[i].ai or h.pending[i].cmd=="EmptyRequest"]
            if bots:
                seconds,reason=0.03,bots[0]
            elif pending:
                seconds=max(0.03,((h.timer or now_us())-now_us())/1000000)
                reason="request_timer"
            else:
                seconds,reason=0.02,"reply"
        loop=asyncio.get_running_loop()
        self.tick=loop.call_later(max(.01,seconds),lambda:asyncio.create_task(self.wake(reason,self.tick)))

    async def wake(self,reason,handle):
        async with self.lock:
            if handle is not self.tick or self.failed or not self.engine:return
            self.tick=None
            try:
                self.auto_steps+=1
                if self.auto_steps>3000:raise RuntimeError("automatic step limit")
                if isinstance(reason,int):
                    self.engine.h.auto(reason)
                else:self.engine.h.step(reason)
                await self.refresh()
            except Exception:
                await self.fail()

    async def refresh(self):
        if self.engine and self.engine.h.over and not list(self.engine.h.winners.values()):
            if any(level=="error" for level,_ in self.engine.records):
                raise RuntimeError("upstream rule error")
        await self.broadcast()
        self.schedule()

    async def fail(self):
        LOG.exception("Room stopped safely")
        self.stop_timer()
        self.failed=True
        self.engine=None
        self.seats={i:p for i,p in self.seats.items() if not p.ai}
        await self.broadcast()
        for p in self.humans():
            if p.ws:await send(p.ws,packet("error",message="引擎未能完成本局。已返回房间，可更换武将包后重开。"))

    async def remove(self,seat):
        self.hub.members.pop(seat.ws,None)
        self.hub.tokens.pop(seat.token,None)
        seat.chat_connection=None
        seat.ws=None
        if self.engine:
            seat.ai=True
            # Keep a pending native request valid until the AI answers it.
            if not self.engine.h.over:self.engine.h.retire(seat.id)
        else:self.seats.pop(seat.id,None)
        humans=self.humans()
        if not humans:
            self.stop_timer()
            self.engine=None
            self.hub.rooms.pop(self.code,None)
            self.chat.recent.clear()
            return
        if self.host==seat.id:
            self.host=next((s.id for s in humans if s.ws),humans[0].id)
        await self.refresh()

    async def action(self,seat,msg):
        async with self.lock:
            require(self.seats.get(seat.id) is seat and seat.ws is not None,"座位已变更")
            action=msg["type"]
            if action=="discards":
                require(set(msg)=={"type"} and self.engine is not None,"请先进入牌局")
                await send(seat.ws,packet("discards",code=self.code,generation=self.generation,
                                          **json.loads(self.engine.h.discards(seat.id))))
                return
            if action=="leave":
                ws=seat.ws
                await self.remove(seat)
                await send(ws,packet("state",state=LOBBY))
                return
            try:
                if action in ("start","rematch"):
                    require(self.host==seat.id,"只有房主可以开局")
                    require(all(p.ws for p in self.humans()),"还有玩家正在重连")
                    if action=="start":
                        require(not self.engine,"已在对局中")
                    else:
                        require(self.engine and self.engine.h.over,"请等待本局结束")
                        self.engine=None
                        self.generation+=1
                        self.seats={i:p for i,p in self.seats.items() if not p.ai}
                    self.start()
                elif action=="act":
                    require(self.engine and not self.engine.h.over,"不在对局中")
                    require(set(msg)<={"type","kind","value","requestId"})
                    rid,kind,v=msg.get("requestId"),msg.get("kind"),msg.get("value")
                    require(type(rid) is int and 0<rid<2**53)
                    require(isinstance(kind,str) and kind in {"card","target","skill","choice","pick","ok","cancel","end","auto"})
                    require(v is None or (type(v) is int and abs(v)<2**31) or
                            (isinstance(v,str) and len(v)<=300 and not any(0xD800<=ord(c)<=0xDFFF for c in v)))
                    waiting=self.engine.h.pending[seat.id]
                    require(waiting is not None,"请等待你的行动")
                    event_id=waiting.started
                    require(self.engine.act(seat.id,rid-self.generation*1000000,kind,v),"操作已过期或不在可选范围内")
                    self.auto_steps=0
                    current=self.engine.h.pending[seat.id]
                    if current and current.started==event_id:
                        await send(seat.ws,packet("state",state=self.view(seat)))
                        return
                else:raise Invalid("未知房间操作")
                await self.refresh()
            except Invalid:raise
            except Exception:
                await self.fail()

class Hub:
    def __init__(self,port=8765,seed=None,timeout=180,pace=1,light=False):
        self.port,self.seed,self.timeout,self.pace=port,seed,timeout,pace
        self.rooms,self.tokens,self.members={},{},{}
        self.clients=set()
        self.account_gate=None
        self.desktop_music=False
        self.client_dir=None
        self.art=local_art.Library()
        self.voice=local_voice.Library()
        self.fonts=local_fonts.Library()
        self.art_last_check=-10.0
        self.art_scanning=False
        self.tables=Tables(send,packet,nickname,seed,pace,light=light)
        self.light=light
        # Three full eight-seat tables fit without requiring AI stand-ins.
        # Python and asset caches are shared. Each live game owns one Lua VM.
        self.max_clients=24
        self.max_rooms=LIGHT_ROOMS if light else MAX_ROOMS
        self.authorities={f"{HOST}:{port}",f"localhost:{port}"}
        self.origins=["http://"+host for host in self.authorities]

    def http(self,ws,request):
        # Only the FreeKill document may play a browser-created local track.
        media="blob:" if request.path.split("?",1)[0] in ("/freekill","/index.html") else "'none'"
        def response(code,body=b"",mime="text/plain; charset=utf-8",headers=None):
            h=Headers({"Content-Type":mime,"Content-Length":str(len(body)),"Connection":"close",
                       "Cache-Control":"no-store","X-Content-Type-Options":"nosniff",
                       "Referrer-Policy":"no-referrer","Cross-Origin-Resource-Policy":"same-origin",
                       "Content-Security-Policy":f"default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'none'; connect-src 'self' ws://127.0.0.1:{self.port} ws://localhost:{self.port}; img-src 'self' blob:; media-src {media}"})
            for k,v in (headers or {}).items():
                if k in h:
                    del h[k]
                h[k]=v
            if code==304:
                del h["Content-Length"]
            return Response(code,HTTPStatus(code).phrase,h,body)
        hosts=request.headers.get_all("Host")
        if len(hosts)!=1 or hosts[0] not in self.authorities:
            return response(403)
        path=request.path
        if path in ("/ws","/tables"):
            if request.headers.get_all("Origin")!=["http://"+hosts[0]]:return response(403)
            if len(self.clients)>=self.max_clients:return response(503)
            # v0.2 sockets used no extensions. Keep their exact handshake, including
            # the fast leave/close path. Only the reviewed v1 client opts into RFC 7692.
            offered = [v.strip() for line in request.headers.get_all("Sec-WebSocket-Protocol")
                       for v in line.split(",")]
            if WIRE not in offered and "Sec-WebSocket-Extensions" in request.headers:
                del request.headers["Sec-WebSocket-Extensions"]
            return None
        if request.headers.get_all("Upgrade"):return response(403)
        if path==desktop_music.ROUTE and self.desktop_music:
            return desktop_music.response(request,response)
        if path.startswith(local_fonts.PREFIX):
            return self.fonts.response(path[len(local_fonts.PREFIX):],request,response)
        if path.startswith(local_voice.PREFIX):
            return self.voice.response(path[len(local_voice.PREFIX):],request,response)
        if path.startswith(local_art.PREFIX):
            return self.art.response(path[len(local_art.PREFIX):],request,response)
        filename=path.split("?",1)[0]
        if filename=="/table-foley.mp3":
            path=BASE/"web"/"table-foley.mp3"
            try:
                if not path.is_file() or path.resolve()!=path or path.stat().st_size!=18240:return response(404)
                status,body,extra=serve_asset(path,request.headers)
            except OSError:return response(404)
            return response(status,body,"audio/mpeg",extra)
        if filename=="/":filename="/portal.html"
        if filename=="/freekill":filename="/index.html"
        if not filename.startswith("/") or "/" in filename[1:] or "\\" in filename or ":" in filename:
            return response(404)
        root=BASE/"web"
        path=root/filename[1:]
        if path.suffix not in TYPES or path.name.startswith(".") or not path.is_file() or path.resolve().parent!=root:
            return response(404)
        try:
            status,body,extra=serve_asset(path,request.headers)
        except OSError:
            return response(404)
        if filename=="/games.json":
            extra["X-Moonlit-Mode"]="light" if self.light else "normal"
        return response(status,body,TYPES[path.suffix],extra)

    async def dispatch(self,ws,msg):
        require(type(msg) is dict and type(msg.get("type")) is str)
        action=msg["type"]
        if ws in self.members:
            member=self.members[ws]
            await member.room.action(member,msg)
            return
        if action=="resume":
            token=msg.get("token")
            seat=self.tokens.get(token) if type(token) is str else None
            require(seat is not None and seat.account==getattr(ws,"account_subject",""),
                    "房间已结束或重连时间已过")
            room=seat.room
            async with room.lock:
                require(seat.ws is None and self.tokens.get(token) is seat,"座位已由另一个标签页连接")
                seat.ws,seat.gone=ws,0
                self.members[ws]=seat
                await room.refresh()
            return
        require(action in ("create","join"),"请先创建或加入房间")
        name=nickname(msg.get("name"))
        if action=="create":
            if len(self.rooms)>=self.max_rooms:
                # Reap only seats whose normal reconnect grace has passed.
                await self.expire_seats()
            require(len(self.rooms)<self.max_rooms,
                    f"新月杀已开满 {self.max_rooms} 桌。可凭六位房号加入已有牌桌，或稍后再试。")
            size,pack,mode=msg.get("size"),msg.get("pack","standard"),msg.get("mode","role")
            require(type(size) is int and 2<=size<=8,"人数应为 2 至 8 人")
            require(pack in LOBBY["packs"],"未知武将包")
            selected=next((m for m in MODES if m["key"]==mode),None)
            require(selected and selected["size"] in (0,size),"该模式人数不符")
            practice=msg.get("practice",False)
            require(type(practice) is bool,"未知人机难度")
            free=msg.get("free",False)
            require(type(free) is bool and (not free or mode=="role"),"仅身份局支持自由点将")
            code=str(secrets.randbelow(900000)+100000)
            while code in self.rooms:code=str(secrets.randbelow(900000)+100000)
            room=self.rooms[code]=Table(self,code,size,pack,mode,free)
            room.practice=practice
        else:
            code=msg.get("code")
            require(type(code) is str and len(code)==6 and code.isascii() and code.isdecimal(),"请输入六位房号")
            room=self.rooms.get(code)
            require(room,"房间不存在")
        async with room.lock:
            require(room.code in self.rooms,"房间已关闭")
            seat=room.add(name,ws)
            await send(ws,packet("session",token=seat.token))
            await room.broadcast()

    async def room_message(self,ws,platform,msg):
        seat=(self.tables.seated if platform else self.members).get(ws)
        try:
            if not seat:
                raise ValueError("请先进入房间。")
            room=seat.table if platform else seat.room
            people=room.people() if platform else room.humans()
            targets,kind,fields=room.chat.route(seat,ws,people,msg)
        except ValueError as exc:
            await send(ws,packet("chat_error",message=str(exc)))
            return
        payload=packet(kind,**fields)
        await asyncio.gather(*(send(target,payload) for target in targets))

    async def connection(self,ws):
        self.clients.add(ws)
        rate=deque()
        platform=ws.request.path=="/tables"
        monitor=asyncio.create_task(self.account_gate.watch(ws)) if self.account_gate else None
        try:
            if platform:await self.tables.welcome(ws)
            else:await send(ws,packet("state",state=LOBBY))
            async for data in ws:
                now=time.monotonic()
                while rate and now-rate[0]>1:rate.popleft()
                if len(rate)>=32:
                    await ws.close(1008,"too many actions")
                    return
                rate.append(now)
                try:
                    require(isinstance(data,str))
                    msg=json.loads(data)
                    if type(msg) is dict and msg.get('type') in ('chat','chat_sync'):
                        await self.room_message(ws,platform,msg)
                        continue
                    if platform:
                        try:await self.tables.dispatch(ws,msg)
                        except ValueError as exc:await send(ws,packet("error",message=str(exc)))
                    else:await self.dispatch(ws,msg)
                except Invalid as exc:await send(ws,packet("error",message=str(exc)))
                except (ValueError,TypeError,RecursionError):await send(ws,packet("error",message="收到无法识别的请求"))
        except ConnectionClosed:pass
        finally:
            self.clients.discard(ws)
            if monitor:
                monitor.cancel()
                await asyncio.gather(monitor,return_exceptions=True)
            if platform:await self.tables.disconnect(ws)
            seat=self.members.pop(ws,None)
            if seat:
                room=seat.room
                async with room.lock:
                    if seat.ws is ws:
                        seat.chat_connection=None
                        seat.ws=None
                        seat.gone=time.monotonic()
                        await room.refresh()

    async def cleanup(self):
        await self.tables.cleanup()
        await self.expire_seats()

    async def expire_seats(self):
        for seat in list(self.tokens.values()):
            if not seat.gone or time.monotonic()-seat.gone<RECONNECT:continue
            async with seat.room.lock:
                if (seat.gone and time.monotonic()-seat.gone>=RECONNECT and not seat.ws
                        and self.tokens.get(seat.token) is seat):
                    await seat.room.remove(seat)

    async def process_request(self,ws,request):
        if request.path==desktop_music.ROUTE and self.desktop_music:
            return await asyncio.to_thread(self.http,ws,request)
        if not request.path.startswith((local_art.PREFIX,local_voice.PREFIX,local_fonts.PREFIX)):
            response=self.http(ws,request)
            if response is None and self.account_gate and not await self.account_gate.verify(ws,request):
                return ws.respond(HTTPStatus.UNAUTHORIZED,"Sign-in required")
            return response
        # Keep file I/O off the event loop. Authorize the image manifest before a rescan.
        initial=await asyncio.to_thread(self.http,ws,request)
        if (request.path!=local_art.PREFIX+"manifest" or initial.status_code!=200 or
                request.headers.get_all("X-Moonlit-Rescan")!=["1"]):
            return initial
        if self.art_scanning or time.monotonic()-self.art_last_check<2:
            return ws.respond(HTTPStatus.TOO_MANY_REQUESTS,"Check already in progress")
        self.art_scanning=True
        try:
            if self.client_dir:
                # The native client is mounted explicitly at process start. A
                # browser cannot request a scan of the entire installation.
                return ws.respond(409,"Restart the local preview to reload its native media")
            updated=await asyncio.to_thread(local_art.load,self.art.root)
            audio=await asyncio.to_thread(local_voice.load,self.voice.root)
            fonts=await asyncio.to_thread(local_fonts.load,self.fonts.root)
            if any(bank.ignored.get("mount") for bank in (updated,audio,fonts)):
                return ws.respond(HTTPStatus.UNPROCESSABLE_ENTITY,"Invalid or oversized directory")
            self.art,self.voice,self.fonts=updated,audio,fonts
            return self.http(ws,request)
        finally:
            self.art_last_check=time.monotonic()
            self.art_scanning=False

    def listener(self, *, socket_path=None):
        # RFC 7692 is negotiated, so old clients see the same JSON and can opt out.
        # No shared dictionary between private states or prior sessions.
        wire=ServerPerMessageDeflateFactory(server_no_context_takeover=True,
                client_no_context_takeover=True,server_max_window_bits=12,
                client_max_window_bits=12,compress_settings={"level":4,"memLevel":4})
        options=dict(process_request=self.process_request,origins=self.origins,
                     extensions=[wire],subprotocols=[WIRE],
                     select_subprotocol=lambda connection,offered: WIRE if WIRE in offered else None,
                     compression=None,max_size=4096,max_queue=8,open_timeout=30,close_timeout=2,
                     ping_interval=20,ping_timeout=20,server_header=None)
        if socket_path is not None:
            from websockets.asyncio.server import unix_serve
            return unix_serve(self.connection,socket_path,**options)
        return serve(self.connection,HOST,self.port,**options)

async def run(args):
    hub=Hub(args.port,args.seed,args.timeout,args.pace,light=args.light)
    if getattr(args,"account_socket",None):
        if not getattr(args,"ssh_only",False):raise ValueError("Account checks require the Unix listener")
        hub.account_gate=AccountGate(args.account_socket,args.account_host,tunnel_until=args.tunnel_until)
    hub.client_dir=getattr(args,"client_dir",None)
    if hub.client_dir:
        if getattr(args,"ssh_only",False):
            raise ValueError("原生客户端目录仅供本机预览")
        from .native_client import read_client
        hub.art,hub.voice,hub.fonts=read_client(hub.client_dir)
    else:
        hub.art=local_art.load(args.pack_dir or args.art_dir or local_art.DEFAULT)
        hub.voice=local_voice.load(args.pack_dir or local_voice.DEFAULT)
        hub.fonts=local_fonts.load(args.pack_dir or local_fonts.DEFAULT)
    if hub.fonts.selected:
        print("可选本机字体",len(hub.fonts.selected),"款",flush=True)
    if hub.voice.selected or hub.voice.ignored:
        print("本机短音效",len(hub.voice.selected),"项，需核对",sum(hub.voice.ignored.values()),"项",flush=True)
    if hub.art.selected or hub.art.ignored:
        print("本机图像",len(hub.art.selected),"项，需核对",sum(hub.art.ignored.values()),"项",flush=True)
    ssh_only=getattr(args,"ssh_only",False)
    hub.desktop_music=not ssh_only and not args.pack_dir and not args.art_dir and not hub.client_dir
    marker=private_socket.stop_marker(BASE,args.port,ssh_only)
    last=marker.stat().st_mtime_ns if marker.is_file() else None
    async with private_socket.listening(hub,BASE,ssh_only) as socket_path:
        if socket_path is not None:
            print(f"SSH only · local forwarding argument: -L 127.0.0.1:{args.port}:{socket_path}",flush=True)
        print(f"江月 · 桌游会馆 / FreeKill Lua 5.4    http://{HOST}:{args.port}/",flush=True)
        while True:
            await asyncio.sleep(1)
            if marker.is_file() and marker.stat().st_mtime_ns!=last:break
            await hub.cleanup()
        for room in hub.rooms.values():room.stop_timer()
        for table in hub.tables.rooms.values():table.cancel()

def main():
    cli=argparse.ArgumentParser(description="江月 · 本机牌局")
    cli.add_argument("--port",type=int,default=8765)
    local=cli.add_mutually_exclusive_group()
    local.add_argument("--art-dir",type=Path,
                       help="仅替换本机图片目录，短音效仍取自默认目录")
    local.add_argument("--pack-dir",type=Path,
                       help="只读本机授权图片、语音和短音效，默认 .local/resource_pak")
    local.add_argument("--client-dir",type=Path,help="只读本机已解压的新月杀客户端，不安装素材，重启后刷新")
    cli.add_argument("--seed",type=int,help="固定开局种子，仅限回归测试")
    cli.add_argument("--pace",type=float,default=1,help="展示等待时间倍率，0 到 2")
    cli.add_argument("--timeout",type=int,default=180,help="每次询问的秒数")
    cli.add_argument("--light",action="store_true",help="小型主机，限制为 3 间新月杀、4 间普通桌游和 24 个连接")
    cli.add_argument("--ssh-only",action="store_true",help="Linux 私有实例，仅创建进程专属 Unix 套接字，自动启用轻量模式")
    cli.add_argument("--account-socket",type=Path,help="配合 --ssh-only，复查已授权的会话")
    cli.add_argument("--account-host",help="账号入口的主机和端口，不含协议与路径")
    cli.add_argument("--tunnel-until",type=int,default=0,help="可选，独立 SSH 转发的 Unix 到期时间")
    cli.add_argument("--stop",action="store_true",help="请求本项目的指定端口服务平稳退出")
    args=cli.parse_args()
    if not 1024<=args.port<=65535 or not 10<=args.timeout<=1800 or not 0<=args.pace<=2:
        cli.error("请检查端口、出手时间或速度")
    if args.seed is not None and not 0<=args.seed<2**52:cli.error("种子必须为 0 至 2^52-1")
    if (bool(args.account_host)!=bool(args.account_socket) or (args.account_socket and not args.ssh_only)
            or (args.tunnel_until and (not args.account_socket or not 0<args.tunnel_until<=time.time()+86400))):
        cli.error("账号复查须同时配置私有套接字和 HTTPS 主机，限时隧道最长一天。")
    if args.ssh_only:
        if not private_socket.supported():cli.error("--ssh-only 仅支持 Linux，不会改用 TCP。")
        args.light=True
    if args.stop:
        marker=private_socket.stop_marker(BASE,args.port,args.ssh_only)
        marker.parent.mkdir(exist_ok=True)
        marker.touch()
        return
    if hasattr(sys.stdout,"reconfigure"):
        sys.stdout.reconfigure(encoding="utf8")
    try:asyncio.run(run(args))
    except KeyboardInterrupt:pass
    except ValueError as exc:raise SystemExit(str(exc)) from None
    except OSError as exc:raise SystemExit(f"本机监听失败 ({exc})。可用 --port 改用其他本机端口。") from None

if __name__=="__main__":main()
