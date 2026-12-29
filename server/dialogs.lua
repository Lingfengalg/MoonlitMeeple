-- SPDX-License-Identifier: GPL-3.0-or-later
-- Server-side projections of the pinned FreeKill/utility dialog contracts.
-- Component URLs are identifiers only. They are never loaded or evaluated.
local H=...

local function skillTitle(general,key)
  local prefix=type(general)=="string" and H.label(general) or ""
  return (prefix~="" and (prefix.." · ") or "")..H.label(key)
end

local function groupText(req,ids)
  -- The current users of ChooseCardListBox group the recipient's own hand.
  -- Keep foreign, unrevealed cards out of names, descriptions and keys.
  local known,unknown={},0
  for _,id in ipairs(ids) do
    if req.player:cardVisible(id,nil,true) then
      local c=H.card(id)
      if c then known[#known+1]=c.suit..c.number.." "..c.name end
    else
      unknown=unknown+1
    end
  end
  if unknown>0 then known[#known+1]="未公开 "..unknown.." 张" end
  return table.concat(known,"、")
end

-- Tuoyu's three fixed return slots are independent of the number of unlocked
-- areas. Show only unlocked destinations and keep the unassigned hand as a
-- separate lane. Reuse the normal arrangement capacity and membership checks.
local function tuoyu(req,p)
  local hand=req.player:getCardIds("h")
  local available,placed,slot={},{},{}
  local rows={{}}
  local names={"手牌"}
  local capacities={#hand}
  if type(p)~="table" or #p.cards~=#hand then req.fallback=true return end
  for _,id in ipairs(p.cards) do
    if available[id] or not table.contains(hand,id) then req.fallback=true return end
    available[id]=true
  end
  for i=1,3 do
    local ids=p.areaCards[i] or {}
    if p.areaExcavated[i] then
      if #ids>5 then req.fallback=true return end
      for _,id in ipairs(ids) do
        if not available[id] or placed[id] then req.fallback=true return end
        placed[id]=true
      end
      rows[#rows+1]=ids
      names[#rows]="tuoyu"..i
      capacities[#rows]=5
      slot[#rows]=i
    elseif #ids>0 then req.fallback=true return end
  end
  if #rows==1 then req.fallback=true return end
  for _,id in ipairs(p.cards) do
    if not placed[id] then table.insert(rows[1],id) end
  end
  H.arrangeSetup(req,{cards=rows,names=names,limits={},capacities=capacities,
    prompt=p.prompt,is_free=true,cancelable=false})
  local arranged=req.reply
  req.reply=function()
    local groups=arranged()
    local answer={{},{},{}}
    for zone=2,#groups do answer[slot[zone]]=groups[zone] end
    return answer
  end
end

-- The selection is supplied by the original Danggu request. A browser can
-- only return a current eligible option, never a free-text deputy ID.
local function attendant(req,p,option)
  local good = {}
  local function valid(key)
    return type(key)=="string" and key:match("^changshi__[%a_]+$") and Fk.generals[key]
  end
  if type(p)~="table" or not valid(p.mainGeneral) or type(p.deputyGenerals)~="table" then
    req.fallback=true return
  end
  req.title="结党 · 为"..H.label(p.mainGeneral).."选择一名互相认可的常侍"
  req.min,req.max=1,1
  for n,key in ipairs(p.deputyGenerals) do
    if valid(key) and key~=p.mainGeneral and not good[key] then
      local allowed=key~=p.disabledGeneral
      local gen=H.general(key)
      local desc=H.label(":"..key.."-specificSkillDesc")
      if #gen.skills==0 and not desc:match("^:") then
        gen.skills={{key=key,name=desc:match("^([^：]+)") or desc,desc=desc}}
      end
      if allowed then good[key]=true end
      option(req,"attendant:"..n,gen.name,key,{general=gen,enabled=allowed,
        desc=allowed and desc or "与本次主将不相容"})
    end
  end
  if not next(good) then req.fallback=true return end
  req.canSubmit=function(t) return #t==1 and good[t[1]]==true end
  req.reply=function(t) return {general=t[1]} end
end

-- An original, turn-based kite challenge for the upstream Yufeng input.
-- No QML or game assets are read. The public skill and its effects are unchanged.
-- The client supplies one of three headings. Only this private prompt owns
-- position, reached stars and the final score returned to the Lua skill.
function H.kiteSetup(req)
  local routes={
    {3,2,3,4,5,6}, {5,6,5,4,3,2}, {4,3,2,3,4,5}, {5,4,5,6,5,4},
    {3,3,4,5,6,5}, {5,5,4,3,2,3}, {4,5,5,4,3,2}, {3,2,2,3,4,4}
  }
  local route=routes[(req.windowId+req.player.id)%#routes+1]
  local zones={}
  for i,safe in ipairs(route) do
    local typhoon=(safe+(i%2==0 and 2 or -2)-1)%7+1
    zones[i]={storm=typhoon,star=i%2==0 and safe or nil}
  end
  local steps={4}
  local score,failed=0,false
  local moves={rise=-1,level=0,dive=1}
  local function finished() return failed or #steps==7 end
  req.min,req.max=0,0
  req.flightView=function(out)
    local done=finished()
    out.flight={zones=zones,steps=steps,score=score,failed=failed,done=done}
    out.ok=done
    out.prompt=done and ((failed and "遇到风暴" or "平安抵达").." · 已收集 "..score.." 颗星，请确认结算") or
      "御风 · 向右前进一格，收集星星并避开风暴"
    if not done then
      for _,action in ipairs({{"rise","上升"},{"level","平飞"},{"dive","下降"}}) do
        local height=steps[#steps]+moves[action[1]]
        table.insert(out.choices,{key=action[1],name=action[2],enabled=height>=1 and height<=7})
      end
    end
  end
  req.move=function(key)
    if finished() or moves[key]==nil then return false end
    local height=steps[#steps]+moves[key]
    if height<1 or height>7 then return false end
    local zone=zones[#steps]
    table.insert(steps,height)
    if height==zone.storm then failed=true end
    if height==zone.star then score=score+1 end
    return true
  end
  req.reply=function() return tostring(score)..","..tostring(failed) end
end

function H.customDialog(req,d,option,cardOption,genOptions)
  local component=d.component or {}
  if component.url=="packages/mobile/qml/JieDangBox.qml" then return attendant(req,component.prop,option) end
  if component.url=="packages/tenyear/qml/TuoyuBox.qml" then return tuoyu(req,component.prop) end
  local p=component.model and component.model.prop
  if type(p)~="table" then req.fallback=true return end
  local name,url=component.name,component.url
  local allowed,seen={},{}
  local count=0
  local function add(value,title,extra)
    if type(value)~="string" or value=="" or seen[value] then return end
    seen[value]=true
    extra=extra or {}
    if extra.enabled~=false then
      allowed[value]=true
      count=count+1
    end
    option(req,"dialog:"..(#req.options+1),title,value,extra)
  end
  local function skill(g,k)
    if type(k)=="string" and Fk.skills[k] then
      -- Only attach the ID of an already displayed source, never a hidden seat.
      local owner=type(g)=="string" and Fk.generals[g] and H.label(g)~="" and g or nil
      add(k,skillTitle(g,k),{desc=H.desc(k),ownerKey=owner})
    end
  end
  local title
  req.min,req.max=p.min or 1,p.max or 1
  req.cancel=p.cancelable==true
  req.reply=function(t) return table.simpleClone(t) end

  if name=="ChooseGeneralSkillsBox" then
    title="选择武将技能"
    for i,row in ipairs(p.skills or {}) do
      for _,k in ipairs(row) do skill((p.cards or {})[i],k) end
    end
  elseif name=="ChooseSkillBox" then
    title="选择技能"
    for i,k in ipairs(p.skills or {}) do skill((p.generals or {})[i],k) end
  elseif url=="packages/utility/qml/ChooseCardNamesBox.qml" then
    title="选择牌名"
    req.min,req.max=p.minNum or 1,p.maxNum or 1
    if p.repeatable and req.max>1 then req.fallback=true return end
    -- allChoices is for layout and may contain unavailable names.
    for _,k in ipairs(p.choices or {}) do add(k,H.label(k),{desc=H.desc(k)}) end
  elseif url=="packages/utility/qml/ChooseCardListBox.qml" then
    title="选择一组牌"
    for i,k in ipairs(p.listNames or {}) do
      local ids=(p.listCards or {})[i] or {}
      add(k,H.label(k).." · "..#ids.." 张",
        {enabled=p.allowEmpty or #ids>0,desc=groupText(req,ids)})
    end
  elseif url=="packages/utility/qml/ChooseGeneralsAndChoiceBox.qml" then
    -- Qiexie uses one affirmative branch. Multiple independent branches
    -- require a different UI and must not silently pick the first.
    local yes,no=p.ok_options or {},p.cancel_options or {}
    if #yes~=1 or #no>1 then req.fallback=true return end
    title="选择武将"
    req.cancel=#no==1
    for _,key in ipairs(p.cards or {}) do
      local g=H.general(key)
      if g then
        add(key,g.name,{general=g,enabled=not table.contains(p.disable_cards or {},key)})
      end
    end
    req.reply=function(t) return {cards=table.simpleClone(t),choice=yes[1]} end
  else
    req.fallback=true
    return
  end

  if count<req.min or req.min<0 or req.max<req.min then req.fallback=true return end
  req.max=math.min(req.max,count)
  req.title=H.prompt(p.prompt,title)
  req.canSubmit=function(t)
    if #t<req.min or #t>req.max then return false end
    local used={}
    for _,v in ipairs(t) do
      if not allowed[v] or used[v] then return false end
      used[v]=true
    end
    return true
  end
end
