# SPDX-License-Identifier: GPL-3.0-or-later
"""Per-recipient card projections using an isolated FreeKill room.

Open via the normal role-mode draft. Construct narrowly scoped question data
and private/public piles in this throwaway VM only. No networking or files.
"""
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from server.engine import Engine

CASES = r"""
local H=...
H.enter(1)
local room=H.room
local me,other,third=Self,room:getPlayerById(2),room:getPlayerById(3)
local a=assert(me:getCardIds("h")[1])
local b,c,d=table.unpack(other:getCardIds("h"))
assert(b and c and d)
local checks={}
local function passed(k) checks[#checks+1]=k end
local function question(cmd,data)
  H.seq=H.seq+1
  return {id=H.seq,cmd=cmd,data=data,player=me,selected={}}
end
local function poxi(kind,extra,ids,second)
  local rows={{other.general,ids or {b}}}
  if second then rows[2]={me.general,{a}} end
  return question("AskForPoxi",{type=kind,data=rows,extra_data=extra or {},cancelable=true})
end
local function basic(extra,ids)
  extra=extra or {}
  extra.min=extra.min or 1
  extra.max=extra.max or 1
  extra.to=extra.to or other.id
  return poxi("AskForCardsChosen",extra,ids)
end
local function chosen(prompt,ids,vis,label)
  local flag={card_data={{label or other.general,ids or {b}}},visible_data=vis}
  return question("AskForCardChosen",{other,flag,prompt})
end
local function project(req,index,show,id)
  H.enter(1)
  local view=H.requestView(req)
  assert(not view.fallback,req.cmd.." unexpectedly delegated")
  local o=assert(view.choices[index])
  assert(not o.value and not o.id and not o.suit and not o.number)
  if show then
    assert(o.card and o.card.id==id,"allowed card missing: "..req.cmd.." "..tostring(req.data.type))
  else
    assert(o.card==nil,"face leaked: "..req.cmd.." "..tostring(req.data.type))
    assert(o.key=="position_"..index,"hidden slot is not opaque")
  end
end

assert(not me:cardVisible(b,nil,true))
project(basic(),1,false)
project(chosen("$ChooseCard"),1,false)
project(chosen("#ty__xinzhan-prey::"..other.id),1,false)
assert(not H.choiceVisible(basic(),a,true),"unrequested own card")
assert(not H.choiceVisible(basic(),c,true),"unrequested foreign card")
assert(not H.choiceVisible(basic(),999999,true),"unknown card")
passed("default_hide_and_request_membership")

local forced={[tostring(a)]=false,[tostring(b)]=false}
local own=basic({visible_data=forced},{a})
assert(not H.choiceVisible(own,a,true))
project(own,1,false)
project(basic({visible_data={[tostring(b)]=true}}),1,true,b)
project(chosen("#xixing-prey::"..other.id,{b},forced),1,false)
project(poxi("jianzheng",{jianzheng_cards={b},visible_data=forced}),1,false)
assert(not H.choiceVisible(chosen("#xixing-prey::"..other.id),b,false))
assert(not H.choiceVisible(chosen("#xixing-prey::"..other.id),b,{[b]=false}))
passed("forced_false_overrides_skill_self_and_hint")

project(poxi("jianzheng",{jianzheng_cards={b}}),1,true,b)
project(poxi("kuizhul",nil,nil,true),1,true,b)
project(poxi("ty__shangyi"),1,true,b)
project(poxi("sushou",{target=other.id},nil,true),1,true,b)
assert(not H.choiceVisible(poxi("sushou",{target=third.id}),b))
assert(not H.choiceVisible(poxi("unknown_skill"),b))
passed("explicit_skill_scoped_poxi_reveal")

local y=basic({skillName="yizhen",prompt="#yizhen-discard::"..other.id,pattern="."})
project(y,1,true,b)
project(basic({skillName="xianful",prompt="#xianful-cards::"..other.id,pattern=".",max=3}),1,true,b)
project(basic({skillName="xicha",min=2,max=2},{b,c}),1,true,b)
project(basic({skillName="fumouj",prompt="#fumouj-show::"..other.id..":2",max=2},{b,c}),1,true,b)
assert(not H.choiceVisible(basic({skillName="yizhen"}),b))
assert(not H.choiceVisible(basic({skillName="yizhen",prompt="#yizhen-discard::"..other.id,to=third.id}),b))
assert(not H.choiceVisible(basic({skillName="unrelated",prompt="#yizhen-discard::"..other.id}),b))
passed("general_method_requires_exact_owner_and_context")

project(chosen("#xixing-prey::"..other.id),1,true,b)
project(chosen("#pingzhi_show-yang::"..other.id),1,true,b)
project(chosen("#pingzhi_show-yin::"..other.id),1,true,b)
project(chosen("#mingshil-choose"),1,true,b)
project(chosen("#fumouj-show::"..other.id..":1"),1,true,b)
project(chosen("#xixing-prey::"..third.id),1,false)
passed("single_card_named_prompts_and_opaque_default")

-- The same real card may only be revealed to the actual request owner.
H.pending={[me.id]=y}
local mine=json.decode(H.snapshot(me.id))
local outsider=json.decode(H.snapshot(third.id))
assert(mine.request.choices[1].card.id==b and not outsider.request)
H.enter(third.id)
assert(not H.choiceVisible(y,b,true),"other seat inherited a prompt")
H.pending={}
H.enter(me.id)
passed("separate_seat_projections")

-- Seed pile locations only in this disposable fixture. Use the standard
-- Player and CardManager layout so upstream cardVisible runs unchanged.
local function pile(id,name)
  other:removeCards(Player.Hand,{id})
  other:addCards(Player.Special,{id},name)
  room:setCardArea(id,Card.PlayerSpecial,other.id)
end
pile(c,"$web_private")
pile(d,"web_public")
assert(not me:cardVisible(c,nil,true) and me:cardVisible(d,nil,true))
project(basic(nil,{c}),1,false)
project(chosen("#xixing-prey::"..other.id,{c}),1,false)
project(poxi("ty__shangyi",nil,{c}),1,false)
project(basic(nil,{d}),1,true,d)
project(basic({visible_data={[tostring(d)]=false}},{d}),1,false)
project(chosen("$ChooseCard",{d}),1,true,d)
local function seen(viewer,id)
  local state=json.decode(H.snapshot(viewer.id))
  for _,p in ipairs(state.players) do
    if p.id==other.id then
      for _,group in ipairs(p.piles) do
        for _,card in ipairs(group.cards) do if card.id==id then return true end end
      end
    end
  end
  return false
end
assert(not seen(me,c) and not seen(third,c) and seen(other,c))
assert(seen(me,d) and seen(third,d))
passed("private_and_public_pile_projection")

H.enter(me.id)
local equip=table.find(room.draw_pile,function(id)
  return Fk:getCardById(id).type==Card.TypeEquip
end)
assert(equip and table.removeOne(room.draw_pile,equip))
other:addCards(Player.Special,{equip},"$ty_ex__pojun")
room:setCardArea(equip,Card.PlayerSpecial,other.id)
project(chosen("$ChooseCard",{equip},nil,"ty_ex__pojun"),1,false)
project(chosen("#ty_ex__pojun-discard",{equip},nil,"ty_ex__pojun"),1,true,equip)
project(chosen("#ty_ex__pojun-discard",{equip},{[tostring(equip)]=false},"ty_ex__pojun"),1,false)
project(chosen("#ty_ex__pojun-discard",{c},nil,"ty_ex__pojun"),1,false)
passed("pojun_private_equipment_bound_to_exact_skill")

for _,id in ipairs(other:getCardIds("h")) do pile(id,"$web_empty") end
assert(other:isKongcheng())
local empty=question("AskForCardChosen",{other,"h","$ChooseCard"})
local v=H.requestView(empty)
assert(#v.choices==0 and not v.ok)
local noCards=basic(nil,{})
assert(not H.choiceVisible(noCards,b,true))
assert(#H.requestView(noCards).choices==0)
passed("empty_hand_no_actionable_cards")

-- AskForKingdom may occur after a privately delivered new general property.
-- The normal Room notifications must reach only the intended observer until
-- the matching broadcast has taken place. The old hero must not linger.
local function playerView(viewer,subject)
  local snap=json.decode(H.snapshot(viewer.id))
  for _,p in ipairs(snap.players) do if p.id==subject.id then return p end end
end
H.enter(me.id)
local fourth=room:getPlayerById(4)
local prior=fourth.general
assert(playerView(me,fourth).general.key==prior)
H.enter(me.id)
room:setPlayerGeneral(fourth,"zhaoyun",true,true)
local hidden=playerView(me,fourth)
assert(not hidden.general and #hidden.skills==0)
assert(playerView(fourth,fourth).general.key=="zhaoyun")
assert(not playerView(third,fourth).general)
H.enter(me.id)
room:broadcastProperty(fourth,"general")
assert(playerView(me,fourth).general.key=="zhaoyun")
assert(playerView(third,fourth).general.key=="zhaoyun")
passed("private_then_public_general_change")

H.enter(me.id)
local opponent=table.find(room.players,function(p) return p~=me and p.role~="lord" end)
assert(not me:roleVisible(opponent))
local hiddenRole=playerView(me,opponent).role
local ownRole=playerView(opponent,opponent).role
assert(hiddenRole~=ownRole)
H.enter(me.id)
room:setPlayerProperty(opponent,"role_shown",true)
assert(playerView(me,opponent).role==ownRole)
passed("identity_hidden_until_shown")

H.leave()
return json.encode(checks)
"""


def main():
    engine = Engine([dict(id=i, name=f"Seat {i}", ai=False) for i in range(1, 5)],
                    pack="tenyear", mode="role", seed=1234, free=True)
    for key in ("caocao", "liubei", "sunquan", "guanyu"):
        engine.advance()
        pid = next(iter(engine.h.pending.keys()))
        q = engine.snapshot(pid)["request"]
        assert q["free"] and engine.act(pid, q["id"], "pick", key)
        q = engine.snapshot(pid)["request"]
        assert q["ok"] and engine.act(pid, q["id"], "ok")
    engine.advance()
    try:
        checks = json.loads(engine.lua.execute(CASES, engine.h, name="@tests/visibility.lua", mode="t"))
    except Exception:
        print(engine.records[-3:], file=sys.stderr)
        raise
    assert not [e for e in engine.records if e[0] in {"ui", "error"}]
    print(json.dumps({"pass": True, "checks": checks, "count": len(checks)}, indent=2))


if __name__ == "__main__":
    main()
