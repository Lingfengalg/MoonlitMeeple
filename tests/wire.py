# SPDX-License-Identifier: GPL-3.0-or-later
"""Measure only the loopback test client's own data. Use --seed 1234 on the server."""
import argparse
import asyncio
from datetime import datetime, timezone
import json
from pathlib import Path

from websockets.asyncio.client import ClientConnection, connect


class OutputCounter:
    def __init__(self, socket):
        self.socket = socket
        self.count = 0

    def __getattr__(self, name):
        return getattr(self.socket, name)

    def write(self, data):
        self.count += len(data)
        return self.socket.write(data)


class Meter(ClientConnection):
    inbound = 0

    def connection_made(self, transport):
        self.outbound = OutputCounter(transport)
        super().connection_made(self.outbound)

    def data_received(self, data):
        self.inbound += len(data)
        return super().data_received(data)


async def run_game(port, current):
    address = f"127.0.0.1:{port}"
    async with connect(
        "ws://" + address + "/ws", origin="http://" + address,
        subprotocols=["moonlit.v1"] if current else None, proxy=None,
        create_connection=Meter, compression="deflate", open_timeout=5, close_timeout=3
    ) as client:
        ext = client.response.headers.get("Sec-WebSocket-Extensions", "")
        if current:
            assert client.subprotocol == "moonlit.v1"
            assert all(k in ext for k in ("permessage-deflate","server_no_context_takeover",
                       "client_no_context_takeover"))
        else:
            assert not client.subprotocol and not ext
        assert json.loads(await client.recv())["state"]["stage"] == "lobby"
        client.inbound = client.outbound.count = 0
        logical = moves = frames = 0
        trace = []
        async def send(**kw):
            nonlocal logical
            data = json.dumps(kw, ensure_ascii=False, separators=(",",":"))
            logical += len(data.encode())
            await client.send(data)
        await send(type="create", name="舟", size=2, pack="standard", mode="role")
        async with asyncio.timeout(110):
            while len(trace)<1800:
                data = await client.recv()
                logical += len(data.encode())
                frames += 1
                item = json.loads(data)
                if item["type"] == "session":
                    continue
                assert item["type"] == "state", "server rejected the replay"
                s = item["state"]
                trace.append((s["stage"],s.get("round"),s.get("phase"),s.get("winners"),
                              [(p.get("hp"),p.get("handCount"),p.get("dead")) for p in s["players"]]))
                if s["stage"] == "room":
                    assert len(trace) == 1
                    await send(type="start")
                elif s["stage"] == "over":
                    assert s.get("winners")
                    break
                elif s.get("request"):
                    await asyncio.sleep(.045)
                    await send(type="act",requestId=s["request"]["id"],kind="auto")
                    moves += 1
            else:
                raise AssertionError("replay did not reach settlement")
        result = dict(moves=moves,frames=frames,rounds=s.get("round"),winnerCount=len(s["winners"]),
                      received=client.inbound,sent=client.outbound.count,
                      bytes=client.inbound+client.outbound.count,logical=logical,
                      extension=ext or "none")
        await send(type="leave")
        assert json.loads(await client.recv())["state"]["stage"] == "lobby"
        return result,trace


async def main(port):
    assert 1024 <= port <= 65535
    plain, before = await run_game(port,False)
    compressed, after = await run_game(port,True)
    assert before == after, "Use a fixed-seed test instance. Two game traces differ."
    ratio = compressed["bytes"]/plain["bytes"]
    assert ratio < .70
    data = {"pass":True,"timestamp":datetime.now(timezone.utc).isoformat(),
            "url":f"http://127.0.0.1:{port}","matchingTraces":True,
            "measure":"Application WebSocket bytes in both directions, including WS framing, from create through settlement. No HTTP handshake, TCP headers or TLS.",
            "mode":"two seats, standard FreeKill, delegated decisions, single test client with a bot",
            "legacy":plain,"current":compressed,"reductionPercent":round(100*(1-ratio),2)}
    out = Path(__file__).resolve().parents[1] / "proof"
    out.mkdir(exist_ok=True)
    text = json.dumps(data,ensure_ascii=False,indent=2)
    (out/"wire-test.json").write_text(text+"\n",encoding="utf8")
    print(text)


if __name__=="__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("port",type=int)
    asyncio.run(main(parser.parse_args().port))
