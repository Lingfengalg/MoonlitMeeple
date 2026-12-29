# SPDX-License-Identifier: GPL-3.0-or-later
"""Six ordinary brawl matches in isolated Lua rooms. No server or network.

The test seats choose their opening skills through Engine.act. The remaining
moves use FreeKill's own auto action. Robot seats are never driven by this test.
"""
import gc
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from server.engine import Engine

SEATS = (1, 2, 3)
SEED_BY_HUMANS = {1: 35, 2: 1234, 3: 1234}

# Inspect only in the test process. Hidden candidate lists are not in the API.
SELECTION = r"""
local H=...
H.enter(1)
assert(H.room:getSettings("gameMode")=="brawl_mode")
assert(H.room:getSettings("addLordSkill"))
assert(Fk.skills["#1v2_brawl&"])
local result={}
for _,p in ipairs(H.room.players) do
  result[#result+1]={
    id=p.id,role=p.role,avatar=p.general,
    chosen=p:getMark("_brawl_skills"),skills=p:getSkillNameList()
  }
end
H.leave()
return json.encode(result)
"""


def match(pack, humans, limit=900):
    seed = SEED_BY_HUMANS[humans]
    users = [dict(id=i, name=f"Seat {i}", ai=i > humans) for i in SEATS]
    game = Engine(users, pack=pack, mode="brawl", seed=seed)
    game.advance()
    expected_humans = set(range(1, humans+1))
    assert set(game.h.pending.keys()) == expected_humans
    req = game.h.room.current_request
    assert req.command == "CustomDialog"
    original = {}
    chosen = {}
    opening = {p["id"]: p for p in game.snapshot(1)["players"]}
    assert len({p["general"]["key"] for p in opening.values()}) == 3
    assert sorted(p["hp"] for p in opening.values()) == [4, 4, 5]
    assert all(not p["skills"] and not p["general"]["skills"] for p in opening.values())

    for pid in SEATS:
        component = req.data[pid].component
        assert component.name == "ChooseSkillBox"
        prop = component.model.prop
        required = 3 if opening[pid]["maxHp"] == 5 else 2
        assert prop.min == prop.max == required
        names = [prop.skills[i] for i in range(1, len(prop.skills)+1)]
        assert len(names) == required+1
        original[pid] = names
    assert len(set(sum(original.values(), []))) == 10

    def current(pid):
        return game.snapshot(pid)["request"]

    def click(pid, kind, value=None):
        return game.act(pid, current(pid)["id"], kind, value)

    # Interleave two players without sharing either player's selection.
    for pid in sorted(expected_humans):
        q = current(pid)
        assert q["command"] == "CustomDialog" and not q.get("fallback")
        assert not q.get("free") and not q["cancel"] and not q["ok"]
        assert len(q["choices"]) == len(original[pid]) == q["min"]+1 == q["max"]+1
        assert all(o["enabled"] and o["name"] and not o["selected"] for o in q["choices"])
        assert all("value" not in o for o in q["choices"])
        pending = game.h.pending[pid]
        offered = [pending.options[i].value for i in range(1, len(pending.options)+1)]
        assert offered == original[pid], (pid, offered, original[pid])
        assert not click(pid, "pick", "caocao")
        assert not click(pid, "choice", "dialog:99")
        assert not click(pid, "ok") and not click(pid, "cancel")
        assert click(pid, "choice", q["choices"][0]["key"])
        assert not game.act(pid, q["id"], "choice", q["choices"][1]["key"])
        assert not current(pid)["ok"]

    for pid in sorted(expected_humans, reverse=True):
        q = current(pid)
        assert q["choices"][0]["selected"] and sum(bool(o["selected"]) for o in q["choices"]) == 1
        for item in q["choices"][1:q["min"]]:
            assert click(pid, "choice", item["key"])
        assert current(pid)["ok"]
        assert not click(pid, "choice", q["choices"][-1]["key"])
        chosen[pid] = original[pid][:q["min"]]
        assert click(pid, "ok")

    game.advance()
    rows = json.loads(game.lua.execute(SELECTION, game.h, name="@tests/brawl.lua", mode="t"))
    assert sorted(row["role"] for row in rows) == ["lord", "rebel", "rebel"]
    players = {p["id"]: p for p in game.snapshot(1)["players"]}
    for row in rows:
        pid = row["id"]
        hero = row["avatar"]
        assert hero == opening[pid]["general"]["key"]
        selected = row["chosen"]
        assert len(selected) == len(set(selected)) == len(original[pid])-1
        assert set(selected) <= set(original[pid])
        if pid in chosen:
            assert selected == chosen[pid]
        needs = set(selected)
        if row["role"] == "lord":
            needs.update({"m_bahu", "m_feiyang"})
        assert needs <= set(row["skills"])
        visible = {s["key"] for s in players[pid]["skills"]}
        assert needs <= visible
        assert visible == {s["key"] for s in players[pid]["general"]["skills"]}

    for step in range(limit+1):
        game.advance()
        if game.h.over:
            break
        pid = next(iter(game.h.pending.keys()))
        q = current(pid)
        assert not q.get("fallback"), (pack, humans, step, q["command"])
        assert click(pid, "auto")
    end = game.snapshot(1)
    errors = [(level, msg[:180]) for level, msg in game.records if level in {"warn", "error", "ui"}]
    assert not errors, errors
    assert game.h.over and end["stage"] == "over" and end["winners"], (pack, humans, step)
    return dict(pack=pack, seed=seed, humanSeats=humans, robots=3-humans,
                offered=original, seats=rows, stepsAfterSelection=step,
                winners=end["winners"], finished=True)


if __name__ == "__main__":
    games = []
    for package in ("standard", "tenyear"):
        for count in (1, 2, 3):
            games.append(match(package, count))
            gc.collect()
    print(json.dumps({"pass": True, "mode": "brawl_mode", "games": games}, indent=2))
