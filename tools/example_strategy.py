# SPDX-License-Identifier: GPL-3.0-or-later
"""A small, deterministic starting point. Reads one position and writes one index."""
import json
import sys


def choose(p):
    xiangqi = p["game"] == "xiangqi"
    values = {"P":1, "L":3, "A":2, "N":4, "B":3 if xiangqi else 8,
              "S":5, "G":6, "C":5, "R":10, "K":100}
    def square(pair):
        if xiangqi:
            return (9-int(pair[1]))*9+ord(pair[0])-97
        return (ord(pair[1])-97)*9+9-int(pair[0])

    def score(i):
        move = p["legal"][i]
        dest = square(move[2:4])
        victim = p["board"][dest].upper().lstrip("+")
        forward = 0
        if move[1] != "*":
            start = square(move[:2])
            forward = (start//9-dest//9)*(1 if p["me"]==1 else -1)
        # Prefer captures, then promotion, development and central squares.
        recent = p["recent"]
        undo = move[2:4]+move[:2]
        repeats = 42*recent.count(move)+21*recent.count(undo)
        return (values.get(victim,0)*100 + 70*move.endswith("+") +
                8*(move[1]=="*") + forward - abs(dest%9-4) - repeats,
                (17*i+11*p["ply"])%23, -i)
    return max(range(len(p["legal"])),key=score)


if __name__ == "__main__":
    print(choose(json.load(sys.stdin)))
