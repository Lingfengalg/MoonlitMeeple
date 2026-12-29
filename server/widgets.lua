-- SPDX-License-Identifier: GPL-3.0-or-later
-- Web projections of FreeKill's UI.* specs. Only server-generated keys are
-- actionable. The skill and its request handler still own card/target rules.
local H=...

local function caption(v)
  return H.prompt(tostring(v),H.label(v))
end

local function contains(t,v)
  return type(t)=="table" and table.contains(t,v)
end

-- Skill objects are shared by all seats in a room. Retain this interaction's
-- own value across interleaved prompts, including simultaneous joint choices.
local function widget(req)
  local h=req.handler
  if not h then return end
  local item=H.item(req,"Interaction","1")
  local spec=item and item.spec
  if not spec then return end
  local sk=Fk.skills[h.skill_name]
  local interaction=sk and sk.interaction
  if not interaction then return end
  local kind=spec.type
  if kind~="combo" and kind~="cardname" and kind~="spin"
      and kind~="optionbox" and kind~="checkbox" then return end
  if not item.web then
    item.web={value=spec.default or spec.default_choice, spec=table.simpleClone(spec)}
  end
  interaction.data=item.web.value
  interaction.spec=item.web.spec
  return item,spec,interaction
end

local function multiple(spec)
  return spec.type=="checkbox" or (spec.type=="optionbox" and not spec.single and not spec.direct_send)
end

local function values(spec)
  return spec.type=="optionbox" and spec.options or spec.choices or {}
end

local function limits(spec)
  return spec.min_num or 0,spec.max_num or #values(spec)
end

local function spinValues(spec,value)
  local lo,hi=math.tointeger(spec.from),math.tointeger(spec.to)
  assert(lo and hi and lo<=hi,"invalid number range")
  local list={}
  if hi-lo<=48 then
    for n=lo,hi do list[#list+1]=n end
  else
    -- Keep the full range reachable without a huge row of buttons.
    for _,n in ipairs({lo,value-10,value-1,value,value+1,value+10,hi}) do
      if n>=lo and n<=hi then table.insertIfNeed(list,n) end
    end
    table.sort(list)
  end
  return list
end

function H.widgetOptions(req)
  local item,spec,interaction=widget(req)
  local out={}
  if not item then return out end
  local current=interaction.data
  local list=spec.type=="spin" and spinValues(spec,current) or values(spec)
  local multi=multiple(spec)
  local _,high=limits(spec)
  for i,v in ipairs(list) do
    if type(v)=="string" or type(v)=="number" then
      local selected=current==v or (multi and contains(current,v))
      local enabled=item.enabled~=false
      if multi and type(current)=="table" and not selected and #current>=high then enabled=false end
      if spec.direct_send and type(item.refresh_data)=="table" then
        enabled=enabled and contains(item.refresh_data,v)
      end
      out[#out+1]={key="in:"..i,name=caption(v),value=v,selected=not not selected,
        enabled=enabled,directSend=spec.direct_send or nil}
    end
  end
  return out
end

function H.widgetCanSubmit(req)
  local item,spec,interaction=widget(req)
  if not item then return true end
  local v=interaction.data
  if spec.direct_send then return false end -- only through its enabled button
  if spec.type=="spin" then
    return type(v)=="number" and math.tointeger(v)~=nil and v>=spec.from and v<=spec.to
  end
  if not multiple(spec) then return contains(values(spec),v) end
  local lo,hi=limits(spec)
  if type(v)~="table" or #v<lo or #v>hi then return false end
  local used={}
  for _,entry in ipairs(v) do
    if used[entry] or not contains(values(spec),entry) then return false end
    used[entry]=true
  end
  return true
end

function H.widgetClick(req,o)
  if not o or not o.enabled then return false end
  local item,spec,interaction=widget(req)
  if not item then return false end
  -- Recompute the currently offered values. Never forward a browser value as
  -- a raw skill argument or a list of selected cards.
  local value
  for _,candidate in ipairs(H.widgetOptions(req)) do
    if candidate.key==o.key and candidate.enabled then value=candidate.value break end
  end
  if value==nil then return false end
  local h=req.handler
  if multiple(spec) then
    local nextValues=table.simpleClone(item.web.value or {})
    if contains(nextValues,value) then table.removeOne(nextValues,value)
    else nextValues[#nextValues+1]=value end
    value=nextValues
  end
  if spec.direct_send then
    -- FreeKill's finish action preserves the already selected cards/targets.
    h:update("Interaction","1","finish",value)
    if not h:feasible() then interaction.data=item.web.value return false end
    item.web.value=interaction.data
    return true,h:doOKButton()
  end
  h:update("Interaction","1","change",value)
  item.web.value=interaction.data
  return true
end

-- Only the intended recipient sees d.cards. In this command the upstream
-- server explicitly reveals that entire list (including disabled cards).
-- A cancel_choice is a real branch with an empty card list, not a timeout.
function H.cardChoiceSetup(req,d)
  local min,max=d.min or 1,d.max or 1
  local choices,cancels=d.choices or {"OK"},d.cancel_choices or {}
  local marker,allowed={},{}
  local filter
  if d.filter_skel and d.filter_skel~="" then
    local skel=Fk.skill_skels[d.filter_skel]
    filter=skel and skel.extra and skel.extra.choiceFilter
    assert(type(filter)=="function","missing choice filter")
  end
  req.options={}
  req.title=H.prompt(d.prompt,max==0 and "查看牌后选择" or "选择牌和操作")
  req.cancel=false
  req.min=#cancels>0 and 1 or min+1
  req.max=max+1

  for i,id in ipairs(d.cards or {}) do
    local card=assert(H.card(id),"invalid revealed card")
    local enabled=max>0 and not contains(d.disabled,id)
    allowed[id]=enabled
    req.options[#req.options+1]={key="face:"..i,name=card.name,value=id,card=card,enabled=enabled}
  end
  local function branches(list,isCancel)
    for _,choice in ipairs(list) do
      local key="branch:"..(#req.options+1)
      marker[key]={choice=choice,cancel=isCancel}
      req.options[#req.options+1]={key=key,name=caption(choice),value=key,enabled=true,
        desc=isCancel and "不选择牌时可用" or H.desc(choice)}
    end
  end
  branches(choices,false)
  branches(cancels,true)

  local function split(t)
    local ids,branch,used={},nil,{}
    for _,v in ipairs(t) do
      if used[v] then return end
      used[v]=true
      if marker[v] then
        if branch then return end
        branch=v
      elseif allowed[v] then ids[#ids+1]=v
      else return end
    end
    return ids,branch
  end

  local function valid(ids,key)
    local b=marker[key]
    if not b or not ids then return false end
    if b.cancel then return #ids==0 end
    if #ids<min or #ids>max then return false end
    return not filter or not not filter(table.simpleClone(ids),b.choice,d.extra_data or {})
  end
  req.test=function(value,t)
    local ids=split(t)
    if not ids then return false end
    if marker[value] then return valid(ids,value) end
    return allowed[value] and (max==1 or #ids<max)
  end
  req.canSubmit=function(t)
    local ids,key=split(t)
    return valid(ids,key)
  end
  req.reply=function(t)
    local ids,key=split(t)
    assert(valid(ids,key),"invalid cards and choice")
    return {cards=ids,choice=marker[key].choice}
  end
  -- This list contains numeric card IDs and string actions. The upstream
  -- table.removeOne rejects elements of a different type than the first.
  local function remove(t,v)
    local i=table.indexOf(t,v)
    if i>0 then table.remove(t,i) end
  end
  req.toggle=function(o)
    local t,v=req.selected,o.value
    if not o.enabled then return false end
    local ids,key=split(t)
    if not ids then return false end
    if contains(t,v) then
      remove(t,v)
    else
      if not req.test(v,t) then return false end
      if not marker[v] and max==1 and #ids==1 then remove(t,ids[1]) end
      if key then remove(t,key) end
      t[#t+1]=v
    end
    local now,branch=split(t)
    if branch and not valid(now,branch) then remove(t,branch) end
    return true
  end
end
