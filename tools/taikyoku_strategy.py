# SPDX-License-Identifier: GPL-3.0-or-later
"""大局将棋双机擂台 v1：替换 choose 即可，无需连接会馆或处理配对。"""
import json
from pathlib import Path
import sys

# local_agent starts the strategy with -I, so explicitly locate this SDK's rules.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server.taikyoku import FORMS, captures, decode_token


def choose(p):
    """Return an index into THIS position's legal list, not a move string."""
    if p["v"] != 1 or p["game"] != "taikyoku":
        raise ValueError("需要大局将棋 v1 局面")
    board = p["board"]
    sign = 1 if p["me"] == 1 else -1

    def score(i):
        move = decode_token(p["legal"][i])
        frm, to, promote, _, _ = move
        value = 3 * promote
        for cell in captures(board, move):
            code = board[cell]
            weight = 10000 if FORMS[abs(code)].royal else 10
            value += weight if code * sign < 0 else -weight
        # 同分优先向对方阵地推进。
        return value, sign * (frm // 36 - to // 36)

    return max(range(len(p["legal"])), key=score)


if __name__ == "__main__":
    print(choose(json.load(sys.stdin)))
