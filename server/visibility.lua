-- SPDX-License-Identifier: GPL-3.0-or-later
-- Request-scoped projection. No card or skill ID is supplied by the browser.
local H=...

local function flag(map,id)
  if type(map)=="boolean" then return map end
  if type(map)~="table" then return end
  local a,b=map[tostring(id)],map[id]
  if a==false or b==false then return false end
  if a==true or b==true then return true end
end

local function rowOf(rows,id)
  if type(rows)~="table" then return end
  for i,row in ipairs(rows) do
    if type(row)=="table" and type(row[2])=="table" and table.contains(row[2],id) then
      return i,row[1]
    end
  end
end

-- These specific server-side skill effects expressly show the named hand.
-- A generic AskForCardsChosen, or a similar-looking row label, grants nothing.
local function poxiHand(d,extra,owner,index,label)
  if index~=1 then return false end
  if d.type=="sushou" then return extra.target==owner.id end
  if label~=owner.general then return false end
  if d.type=="jianzheng" or d.type=="kuizhul" or d.type=="ty__shangyi" then
    return true
  end
  if d.type~="AskForCardsChosen" or extra.to~=owner.id then return false end
  local key=extra.skillName
  if key=="xianful" then return extra.prompt=="#xianful-cards::"..owner.id end
  if key=="yizhen" then return extra.prompt=="#yizhen-discard::"..owner.id end
  if key=="xicha" then return extra.min==2 and extra.max==2 end
  return key=="fumouj" and type(extra.max)=="number" and
    extra.prompt=="#fumouj-show::"..owner.id..":"..extra.max
end

local function chosen(d,player,area,id,owner,label)
  local target=type(d[1])=="table" and d[1].id or d[1]
  local prompt=d[3]
  if area==Card.DrawPile then
    return target==player.id and prompt=="#chengce-prey" and label=="pile_draw"
  end
  if not owner or owner.id~=target then return false end
  if area==Card.PlayerSpecial then
    -- The attacker must choose an equipment card in Pojun's set-aside pile.
    return prompt=="#ty_ex__pojun-discard" and label=="ty_ex__pojun"
      and owner:getPileNameOfId(id)=="$ty_ex__pojun"
      and Fk:getCardById(id).type==Card.TypeEquip
  end
  if area~=Card.PlayerHand or label~=owner.general then return false end
  return prompt=="#mingshil-choose" or prompt=="#xixing-prey::"..target
    or prompt=="#pingzhi_show-yang::"..target or prompt=="#pingzhi_show-yin::"..target
    or prompt=="#fumouj-show::"..target..":1"
end

function H.choiceVisible(req,id,visible)
  if not req or not req.player or req.player~=Self or type(req.data)~="table" then return false end
  if type(id)~="number" or not Fk:getCardById(id) then return false end
  local d=req.data
  local rows,extra
  if req.cmd=="AskForPoxi" then
    rows,extra=d.data,d.extra_data or {}
  elseif req.cmd=="AskForCardChosen" and type(d[2])=="table" then
    rows,extra=d[2].card_data,d[2]
  else return false end
  local index,label=rowOf(rows,id)
  if not index then return false end

  -- A false in either map overrides even normal visibility and explicit skill
  -- exceptions. Unknown cards stay unknown outside this exact question.
  local declared,hint=flag(extra.visible_data,id),flag(visible,id)
  if declared==false or hint==false then return false end
  if declared==true or hint==true or Self:cardVisible(id,nil,true) then return true end
  local area=H.room:getCardArea(id)
  local owner=H.room:getCardOwner(id)
  if req.cmd=="AskForPoxi" then
    return area==Card.PlayerHand and owner~=nil and owner~=Self
      and poxiHand(d,extra,owner,index,label)
  end
  return chosen(d,Self,area,id,owner,label)
end
