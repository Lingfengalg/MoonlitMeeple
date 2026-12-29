# SPDX-License-Identifier: GPL-3.0-or-later
"""Offline UI contract checks with the pinned FreeKill request handlers.

Use one throwaway, in-process Lua room. Inject representative requests at the
adapter boundary and intercept H.send before any artificial response can reach
the running game. With --games, also play two separate ordinary role games.
"""
import argparse
import gc
from pathlib import Path
import json
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from server.engine import Engine

CHECKS = r"""
local H=...
local pass={}
local function mark(test)
  table.insert(pass,test)
end
local function expect(condition,msg)
  if not condition then error(msg or "widget contract failed") end
end
H.pending={}
H.send=function(req,reply)
  req.captured=reply
  H.pending[req.player.id]=nil
  H.leave()
end
local function open(pid,cmd,d)
  H.seq=H.seq+1
  local req={id=H.seq,cmd=cmd,data=d,selected={},player=H.room:getPlayerById(pid)}
  H.pending[pid]=req
  return req
end
local function skill(pid,name,extra)
  return open(pid,"AskForUseActiveSkill",{name,"",true,extra or {}})
end
local function view(req)
  local data=H.requestView(req)
  H.leave()
  expect(not data.fallback,req.cmd.." unexpectedly delegated to AI")
  return data
end
local function act(req,kind,value)
  return H.act(req.player.id,req.id,kind,value)
end
local function choose(req,key)
  expect(act(req,"choice",key),"choice rejected: "..key)
end
local function confirm(req)
  expect(view(req).ok,"cannot confirm "..req.cmd)
  expect(act(req,"ok"),"confirmation rejected")
  expect(req.captured~=nil,"no reply")
  return req.captured
end

-- Spin is the upstream implementation also used by Room:askToNumber.
local a=skill(1,"spin_skill",{min=2,max=4})
local b=skill(2,"spin_skill",{min=7,max=9})
local first=view(a)
expect(#first.inline==3 and first.inline[1].selected and first.inline[1].name=="2","spin default")
expect(not act(a,"choice","in:4"),"accepted an invalid number")
local stale=a.id
choose(a,"in:3")
expect(not H.act(1,stale,"choice","in:1"),"stale spin click")
choose(b,"in:2")
expect(view(a).inline[3].selected and view(b).inline[2].selected,"mixed seats")
expect(confirm(a).interaction_data==4 and confirm(b).interaction_data==8,"spin result")
mark("spin_range_stale_and_seat_isolation")

local combo=skill(1,"zhenze_active")
expect(view(combo).inline[1].selected,"combo default")
choose(combo,"in:2")
expect(confirm(combo).interaction_data=="zhenze_recover","combo result")
mark("combo_original_single_choice")

local pick=skill(1,"#huirui_active")
expect(not view(pick).ok,"empty option submitted")
choose(pick,"in:1")
expect(confirm(pick).interaction_data=="huirui_gain","branch reply")
mark("optionbox_manual_confirmation")

-- This skill exposes choices only after targeting a player. Discard must
-- never be offered for a player without cards, even with an explicit key.
local direct=skill(1,"woheng")
local buttons=view(direct).inline
expect(not buttons[1].enabled and not buttons[2].enabled,"early direct action")
expect(not act(direct,"choice","in:1"),"chose before target")
expect(act(direct,"target",2),"legal target rejected")
local state=view(direct)
expect(state.inline[1].enabled and not state.inline[2].enabled,"wrong refreshed options")
expect(not state.ok and not act(direct,"ok"),"bypassed mandatory branch")
expect(not act(direct,"choice","in:2"),"disabled branch accepted")
choose(direct,"in:1")
expect(direct.captured and direct.captured.interaction_data=="draw_card","direct result")
expect(direct.captured.targets[1]==2 and #direct.captured.targets==1,"lost target")
mark("optionbox_direct_target_and_refresh")

local player=H.room:getPlayerById(1)
local hp,maxHp=player.hp,player.maxHp
player.hp,player.maxHp=3,4
local suits=skill(1,"ty__zhongtao")
expect(#view(suits).inline==4,"checkbox choices")
choose(suits,"in:1")
expect(not view(suits).ok and not act(suits,"ok"),"too few suits")
choose(suits,"in:4")
expect(not act(suits,"choice","in:2"),"too many suits")
choose(suits,"in:1")
choose(suits,"in:2")
local picked=confirm(suits).interaction_data
expect(#picked==2 and picked[1]=="club" and picked[2]=="diamond","checkbox order")
player.hp,player.maxHp=hp,maxHp
mark("checkbox_count_and_deselection")

local function mixed()
  return open(1,"AskForCardsAndChoice",{
    cards={1,2,3},disabled={2},choices={"gongxin_discard","gongxin_put"},
    cancel_choices={"Cancel"},min=1,max=1})
end
local req=mixed()
local start=view(req)
expect(#start.choices==6 and not start.ok and not start.cancel,"initial card choices")
expect(start.choices[2].card.id==2 and not start.choices[2].enabled,"disabled card visibility")
expect(not act(req,"choice","face:2"),"disabled card selected")
expect(not act(req,"choice","branch:4"),"premature action")
choose(req,"face:1")
choose(req,"face:3")
expect(not act(req,"choice","branch:6"),"cancel with cards")
choose(req,"branch:4")
choose(req,"branch:5")
local result=confirm(req)
expect(#result.cards==1 and result.cards[1]==3 and result.choice=="gongxin_put","card branch result")
mark("cards_choice_disabled_swap_and_result")

req=mixed()
view(req)
choose(req,"branch:6")
result=confirm(req)
expect(#result.cards==0 and result.choice=="Cancel","cancel branch became timeout")
mark("cards_choice_explicit_cancel")

local reveal=open(1,"AskForCardsAndChoice",{cards={1,2},choices={"OK"},min=0,max=0})
local seen=view(reveal)
expect(seen.choices[1].card.id==1 and not seen.choices[1].enabled,"view did not reveal")
expect(not act(reveal,"choice","face:1"),"view accepted selection")
choose(reveal,"branch:3")
result=confirm(reveal)
expect(result.choice=="OK" and #result.cards==0,"view result")
mark("view_only_cards")

-- A test-only filter exercises the public SkillSkeleton.extra.choiceFilter
-- callback and validates the same restrictions on both click and submit.
Fk.skill_skels["web_fixture"]={extra={
  choiceFilter=function(cards,choice,extra)
    return choice=="OK" and #cards==2 and cards[1]==extra.first
  end
}}
local check=open(1,"AskForCardsAndChoice",{
  cards={1,2,3},choices={"OK"},min=1,max=2,
  filter_skel="web_fixture",extra_data={first=2}})
view(check)
choose(check,"face:1")
expect(not act(check,"choice","branch:4"),"filter bypassed")
choose(check,"face:1")
choose(check,"face:2")
choose(check,"face:3")
expect(not act(check,"choice","face:1"),"extra card")
choose(check,"branch:4")
expect(not check.canSubmit({2,2,"branch:4"}),"duplicate card")
expect(not check.canSubmit({2,9999,"branch:4"}),"foreign card")
expect(not check.canSubmit({3,2,"branch:4"}),"filter order bypass")
result=confirm(check)
expect(result.cards[1]==2 and result.cards[2]==3 and #result.cards==2,"ordered choice result")
Fk.skill_skels["web_fixture"]=nil
mark("cards_choice_filter_order_and_membership")
return json.encode(pass)
"""


def replay(pair, budget=320):
    """Use the real room, including its normal selection and victory logic."""
    game = Engine([dict(id=i, name=f"Seat {i}", ai=False) for i in (1, 2)],
                  pack="tenyear", mode="role", seed=1234, free=True)
    used = []
    def act(kind, value=None):
        req = game.snapshot(pid)["request"]
        if not game.act(pid, req["id"], kind, value):
            raise AssertionError((pair, req["command"], kind, value))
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
        state = game.snapshot(pid)
        req = state["request"]
        assert not req.get("fallback"), (pair, req["command"])
        if req["command"] == "AskForCardsAndChoice":
            branch = next(o for o in req["choices"] if o["enabled"] and o["key"].startswith("branch:"))
            act("choice", branch["key"])
            act("ok")
            used.append("viewCardsAndChoice")
            continue
        if req["command"] != "PlayCard":
            act("auto")
            continue
        player = next(p for p in state["players"] if p["id"] == pid)
        skills = {s["key"] for s in player["skills"] if s["enabled"]} - set(used)
        if "caiyun" in skills:
            act("skill", "caiyun")
            act("target", 3-pid)
            q = game.snapshot(pid)["request"]
            assert not q["ok"] and q["inline"][0]["enabled"]
            act("choice", q["inline"][0]["key"])
            used.append("caiyun")
        elif "ty__zhongtao" in skills:
            act("skill", "ty__zhongtao")
            number = min(4, 1 + player["maxHp"] - player["hp"])
            for option in game.snapshot(pid)["request"]["inline"][:number]:
                act("choice", option["key"])
            act("ok")
            used.append("ty__zhongtao")
        elif "tunan" in skills:
            act("skill", "tunan")
            act("target", 3-pid)
            act("ok")
            used.append("tunan")
        elif "yijiao" in skills:
            act("skill", "yijiao")
            act("choice", "in:3")
            act("target", 3-pid)
            act("ok")
            used.append("yijiao")
        else:
            act("auto")
    required = ({"caiyun", "ty__zhongtao"} if pair[0] == "luwenyi"
                else {"tunan", "viewCardsAndChoice", "yijiao"})
    assert required.issubset(used) and game.h.over, (pair, used, step)
    errors = [(level, msg[:140]) for level, msg in game.records if level in {"error", "ui", "warn"}]
    assert not errors, errors
    return dict(pair=pair, seed=1234, checked=used, finished=bool(game.h.over), steps=step)


def contracts():
    players = [dict(id=i, name=f"W{i}", ai=False) for i in range(1, 5)]
    engine = Engine(players, pack="tenyear", mode="role", seed=1234)
    engine.advance()
    try:
        checks = json.loads(engine.lua.execute(CHECKS, engine.h, name="@tests/widgets.lua", mode="t"))
    except Exception:
        for level, message in engine.records[-6:]:
            print(level, message, file=sys.stderr)
        raise
    return checks


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--games", action="store_true", help="also play two actual matches without networking")
    options = parser.parse_args()
    checks = contracts()
    report = {"pass": True, "fixture": "offline request adapter", "count": len(checks), "checks": checks}
    if options.games:
        report["games"] = []
        for pair in [("luwenyi", "ty_wei__machao"), ("lvkai", "licaiwei")]:
            gc.collect()
            report["games"].append(replay(pair))
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
