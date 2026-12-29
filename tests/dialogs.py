# SPDX-License-Identifier: GPL-3.0-or-later
"""Custom dialog contract checks and optional in-process game replays."""
import argparse
import gc
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from server.engine import Engine

# Contract cases use a throwaway room and capture only the test request's reply.
CASES = r"""
local H=...
local checks={}
H.send=function(req,reply)
  req.captured=reply
  H.pending[1]=nil
  H.leave()
end
local function view(req)
  local result=H.requestView(req)
  H.leave()
  return result
end
local function open(name,props)
  local component={model={prop=props}}
  if name:sub(-4)==".qml" then component.url="packages/utility/qml/"..name
  else component.name=name end
  H.seq=H.seq+1
  local req={id=H.seq,cmd="CustomDialog",player=H.room:getPlayerById(1),
    data={component=component},selected={}}
  H.pending[1]=req
  return req,view(req)
end
local function choose(req,n)
  return H.act(1,req.id,"choice","dialog:"..n)
end
local function confirm(req)
  assert(view(req).ok and H.act(1,req.id,"ok"),"rejected reply")
  return req.captured
end

local r,v=open("ChooseGeneralSkillsBox",{
  cards={"liubei","guanyu"},skills={{"rende","jijiang"},{"wusheng","rende"}},
  min=1,max=2,cancelable=false})
assert(not v.fallback and #v.choices==3 and not v.ok)
assert(not choose(r,4) and not H.act(1,r.id,"cancel"))
assert(choose(r,3) and choose(r,1) and not choose(r,2))
assert(not r.canSubmit({"rende","rende"}) and not r.canSubmit({"jizhi"}))
local a=confirm(r)
assert(#a==2 and a[1]=="wusheng" and a[2]=="rende")
table.insert(checks,"grouped_skills_unique_ordered")

r,v=open("ChooseSkillBox",{skills={"wusheng","rende"},min=1,max=1,cancelable=true})
assert(v.cancel and H.act(1,r.id,"cancel") and r.captured=="__cancel")
r,v=open("ChooseSkillBox",{skills={"wusheng","rende"},min=1,max=1})
assert(choose(r,1) and choose(r,2) and confirm(r)[1]=="rende")
table.insert(checks,"single_skill_cancel_and_replace")

r,v=open("ChooseCardNamesBox.qml",{
  choices={"slash","peach"},allChoices={{"slash","peach","jink"}},
  minNum=1,maxNum=2,cancelable=false,repeatable=false})
assert(#v.choices==2 and not choose(r,3) and not r.canSubmit({"jink"}))
assert(choose(r,2) and choose(r,1))
a=confirm(r)
assert(a[1]=="peach" and a[2]=="slash")
table.insert(checks,"allowed_card_names_only")

r,v=open("ChooseCardListBox.qml",{
  listNames={"log_spade","log_club"},listCards={{},{1,2}},
  min=1,max=1,allowEmpty=false,cancelable=false})
assert(not v.fallback and not v.choices[1].enabled and not choose(r,1))
assert(not v.choices[2].card and not v.choices[2].value)
assert(choose(r,2) and confirm(r)[1]=="log_club")
table.insert(checks,"card_group_returns_name_only")

r,v=open("ChooseGeneralsAndChoiceBox.qml",{
  cards={"liubei","guanyu"},disable_cards={"liubei"},
  min=1,max=1,ok_options={"OK"},cancel_options={}})
assert(not choose(r,1) and choose(r,2))
a=confirm(r)
assert(a.choice=="OK" and #a.cards==1 and a.cards[1]=="guanyu")
table.insert(checks,"general_and_action")

for _,t in ipairs({
  {"UnknownBox",{}},
  {"ChooseCardNamesBox.qml",{choices={"slash"},repeatable=true,maxNum=2}},
  {"ChooseGeneralsAndChoiceBox.qml",{cards={"liubei"},ok_options={"a","b"}}}
}) do
  r,v=open(t[1],t[2])
  assert(v.fallback and not v.ok and not choose(r,1))
end
table.insert(checks,"unknown_or_unsupported_forms_not_submitted")

-- Test Tuoyu's three-slot reply with a locked middle area and an ordinary
-- hand lane. The fake hand is consumed by this adapter only.
H.enter(1)
local function tuoyu(assigned)
  local props={cards={1,2,3,4,5,6,7},areaCards=assigned,areaExcavated={true,false,true}}
  local req={options={},player={getCardIds=function() return props.cards end}}
  H.customDialog(req,{component={url="packages/tenyear/qml/TuoyuBox.qml",prop=props}})
  return req
end
assert(tuoyu({{1},{},{1}}).fallback)
assert(tuoyu({{1},{2},{}}).fallback)
assert(tuoyu({{100},{},{}}).fallback)
local spread=tuoyu({{1,2,3,4,5},{},{7}})
local function layout()
  local out={choices={}}
  spread.arrangement(out)
  return out
end
local start=layout()
assert(#start.arrange==3 and start.arrange[2].max==5 and start.ok)
assert(not spread.move("row_4") and not spread.move("move_55"))
assert(spread.move("row_2"))
local overflow=spread.move("move_1")
if overflow then assert(not layout().ok and not pcall(spread.reply)) end
assert(spread.move("row_3") and spread.move("move_1"))
local zones=spread.reply()
assert(#zones==3 and #zones[1]==5 and #zones[2]==0 and #zones[3]==2)
assert(zones[3][1]==7 and zones[3][2]==6)
H.leave()
table.insert(checks,"tuoyu_locked_capacity_membership_and_zone_indices")

return json.encode(checks)
"""


def contracts():
    game = Engine([dict(id=i, name=f"Seat {i}", ai=False) for i in (1, 2)],
                  pack="tenyear", mode="role", seed=1234)
    game.advance()
    return json.loads(game.lua.execute(CASES, game.h, name="@tests/dialogs.lua", mode="t"))


# Play real standard-role games. Use ordinary adapter clicks on the first
# occurrence of each dialog, FreeKill auto decisions on all remaining turns.
def replay(index, pair, budget=1000):
    from collections import Counter
    game = Engine([dict(id=i, name=f"Seat {i}", ai=False) for i in (1, 2)],
                  pack="tenyear", mode="role", free=True, seed=8600 + index)
    seen = Counter()
    def act(kind, value=None):
        q = game.snapshot(pid)["request"]
        if not game.act(pid, q["id"], kind, value):
            raise AssertionError((index, q["command"], kind, value))
    for name in pair:
        game.advance()
        pid = next(iter(game.h.pending.keys()))
        act("pick", name)
        act("ok")
    for step in range(budget + 1):
        game.advance()
        if game.h.over:
            break
        pid = next(iter(game.h.pending.keys()))
        request = game.snapshot(pid)["request"]
        if request["command"] != "CustomDialog":
            act("auto")
            continue
        component = game.h.pending[pid].data.component
        kind = component.name or component.url.split("/")[-1]
        assert not request.get("fallback"), (index, kind)
        seen[kind] += 1
        if seen[kind] == 1:
            if request.get("arrange"):
                lanes = request["arrange"]
                assert len(lanes) >= 2 and all(x["max"] == 5 for x in lanes[1:])
                act("choice", lanes[1]["key"])
                request = game.snapshot(pid)["request"]
                source = next(o for o in request["choices"] if o["enabled"] and o["zone"] == 1)
                act("choice", source["key"])
            else:
                for _ in range(request["min"]):
                    request = game.snapshot(pid)["request"]
                    option = next(o for o in request["choices"] if o["enabled"] and not o["selected"])
                    act("choice", option["key"])
            act("ok")
        else:
            act("auto")
    assert game.h.over and seen, (index, step, seen)
    errors = [(level, msg[:140]) for level, msg in game.records if level in {"error", "ui", "warn"}]
    assert not errors, errors
    return dict(index=index, pair=pair, seed=8600+index, steps=step, dialogs=dict(seen),
                finished=bool(game.h.over))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--games", action="store_true", help="replay eight actual matches without networking")
    options = parser.parse_args()
    checks = contracts()
    report = {"pass": True, "count": len(checks), "checks": checks}
    if options.games:
        report["games"] = []
        for index, pair in [
            (35, ("ty__zhaoxiang", "furongfuqian")),
            (54, ("tymou__xuyou", "ty_ex__caifuren")),
            (114, ("zhoubuyi", "ty_wei__sunshangxiang")),
            (163, ("liupanxi", "ty__yanxiang")),
            (205, ("ty__sunziliufang", "quanhuijie")),
            (231, ("goddianwei", "caiyang")),
            (242, ("ty__mayunlu", "child__sunquan")),
            (258, ("liuxiecaojie", "goddengai")),
        ]:
            gc.collect()
            report["games"].append(replay(index, pair))
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
