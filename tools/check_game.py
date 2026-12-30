# SPDX-License-Identifier: GPL-3.0-or-later
"""Measure a trusted adapter without starting HTTP or saving a player view."""
from __future__ import annotations

import argparse
import gzip
import json
import re

from server.registry import GAMES, WEB, validate_options


def encode(obj):
    return json.dumps(obj, allow_nan=False, ensure_ascii=False, separators=(",", ":")).encode("utf8")


STATIC_DEP = re.compile(r"""(?:\b(?:export|import)\s+[^'";]*?\bfrom\s*|\bimport\s*(?:\(\s*)?)['"]([^'"\r\n]+)['"]""")


def client_files(client):
    """Include local ES module imports. The supported client tree is flat."""
    paths = set()
    pending = [WEB/(client + suffix) for suffix in (".js", ".css")]
    while pending:
        path = pending.pop()
        if path in paths:
            continue
        if path.is_symlink() or path.resolve().parent != WEB or not path.is_file():
            raise ValueError(f"Invalid client files for {client}")
        paths.add(path)
        if path.suffix == ".js":
            for source in STATIC_DEP.findall(path.read_text("utf8")):
                if not re.fullmatch(r"[.]/[A-Za-z0-9_-]+[.]js", source):
                    raise ValueError(f"Nonlocal module in {path.name}")
                pending.append(WEB/source[2:])
    return sorted(paths)


def size_report(name, count, seed, steps=1):
    spec = GAMES[name]
    if not spec.low <= count <= spec.high:
        raise ValueError(f"{name} requires {spec.low}..{spec.high} seats")
    meta = json.loads((WEB/"games.json").read_bytes())["games"][name]
    client = meta.get("client", name)
    files = client_files(client)
    sizes = [p.read_bytes() for p in files]
    raw = sum(map(len, sizes))
    compressed = sum(len(gzip.compress(data, compresslevel=6, mtime=0)) for data in sizes)
    if raw > 128*1024:
        raise ValueError(f"{name} initial JS and CSS exceed 128 KiB")
    people = [dict(id=i, name=f"第{i}席", bot=False, online=True) for i in range(1, count+1)]
    engine = spec.engine(people, 1, validate_options(name, {}), seed=seed)
    moves = total = peak = initial = 0
    if engine.over:
        raise ValueError(f"{name} unexpectedly finished at creation")
    while True:
        for who in range(1, count+1):
            position = engine.view(who)
            if type(position) is not dict or set(position).intersection({"deck", "hands", "token", "seed", "password"}):
                raise ValueError(f"{name} unsafe top-level view for seat {who}")
            size = len(encode(position))
            peak = max(peak, size)
            if moves == 0:
                initial = max(initial, size)
                if position != engine.view(who):
                    raise ValueError(f"{name} unstable initial view for seat {who}")
            total += size
        if initial > 16*1024 or (moves == 1 and peak > 32*1024):
            raise ValueError(f"{name} view budget exceeded")
        if engine.over or name == "campaign" or not spec.bot or moves >= steps:
            break
        player = engine.turn
        if type(player) is not int or not 1 <= player <= count:
            raise ValueError(f"{name} invalid turn")
        move = engine.bot_action()
        if type(move) is not dict or type(move.get("op")) is not str:
            raise ValueError(f"{name} invalid bot action")
        if len(encode(dict(type="act", action=move, revision=moves+2))) > 4096:
            raise ValueError(f"{name} move exceeds 4096 bytes")
        engine.act(player, move)
        moves += 1
    return dict(game=name, seats=count, jsCss=raw, gzip=compressed, first=initial, peak=peak,
                bytesAcrossViews=total, steps=moves, finished=engine.over)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("game", choices=["all",*sorted(GAMES)])
    cli.add_argument("--report", action="store_true", help="Save the full --play all report locally")
    cli.add_argument("--seed", type=int, default=1234)
    cli.add_argument("--seats", type=int, help="Seat count for one game, default is its minimum")
    cli.add_argument("--play", action="store_true", help="Run bots until a natural end using the default rules")
    cli.add_argument("--limit", default=3000, type=int, help="Fail if --play is unfinished after this many moves")
    args = cli.parse_args()
    if not 1<=args.limit<=20000 or not 0 <= args.seed < 2**52:
        cli.error("Check the seed or the move limit")
    if args.game=="all" and args.seats is not None:
        cli.error("Select one game before passing --seats")
    if args.game=="campaign" and args.play:
        cli.error("Campaign requires a real GM. Run tests/fullrooms.mjs instead.")
    if args.play and args.game!="all" and not GAMES[args.game].bot:
        cli.error(args.game+" does not provide a trainer bot; play it with two human seats instead")
    if args.report and (args.game!="all" or not args.play):
        cli.error("Use --report with all --play")
    rows=[]
    for name in (sorted(GAMES) if args.game=="all" else [args.game]):
        spec = GAMES[name]
        if args.play and not spec.bot:
            # 不提供陪练的游戏无法由机器人试玩，在批量试玩中跳过
            print(json.dumps({"game":name,"skipped":"no trainer bot"},ensure_ascii=False),flush=True)
            continue
        count = spec.low if args.seats is None else args.seats
        result = size_report(name, count, args.seed, args.limit if args.play else 1)
        rows.append(result)
        print(json.dumps(result, separators=(",",":")), flush=True)
        if args.play and name!="campaign" and not result["finished"]:
            raise SystemExit(name+" did not finish within the selected limit")

    if args.report:
        from datetime import datetime, timezone
        output=WEB.parent/"proof"
        output.mkdir(exist_ok=True)
        data={"pass":True,"timestamp":datetime.now(timezone.utc).isoformat(),
              "seed":args.seed,"limit":args.limit,"adapters":rows}
        (output/"adapters-test.json").write_text(json.dumps(data,indent=2)+"\n",encoding="utf8")


if __name__ == "__main__":
    main()
