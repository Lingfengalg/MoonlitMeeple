# SPDX-License-Identifier: GPL-3.0-or-later
"""Exercise two trusted local strategies using the live v1 input and rules, offline."""
import argparse
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server.taikyoku import Taikyoku
from tools.local_agent import compute


def play(first, second, plies, seconds):
    game = Taikyoku([{"id": 1}, {"id": 2}], 1, {"arena": True, "clock": seconds})
    recent = []
    while not game.over and game.ply < plies:
        seat = game.turn
        view = game.view(seat)
        p = {k: view[k] for k in ("turn", "board", "ply", "last", "legal", "noProgress")}
        p.update(v=1, type="think", game="taikyoku", match=1, revision=game.ply+1,
                 me=seat, check="", reserves=[], recent=recent,
                 budgetMs=3500 if seconds == 5 else 12000)
        i = compute((first, second)[seat-1], p)
        move = p["legal"][i]
        game.act(seat, {"op": "move", "m": move})
        recent = recent[-11:] + [move]
        print(game.history[-1], flush=True)
    print(game.message if game.over else "到达自测手数，未判胜负。")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="大局将棋离线自测：只运行自己信任的本机 Python 策略")
    demo = Path(__file__).with_name("taikyoku_strategy.py")
    for side in ("first", "second"):
        ap.add_argument(side, nargs="?", type=Path, default=demo)
    ap.add_argument("--plies", type=int, default=10)
    ap.add_argument("--seconds", type=int, choices=(5, 15), default=15)
    args = ap.parse_args()
    if args.plies < 1 or not all(p.is_file() and p.suffix == ".py" for p in (args.first, args.second)):
        ap.error("请检查策略路径和自测手数")
    play(args.first.resolve(), args.second.resolve(), args.plies, args.seconds)
