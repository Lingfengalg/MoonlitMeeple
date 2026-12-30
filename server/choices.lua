-- SPDX-License-Identifier: GPL-3.0-or-later
-- Transport adapter for FreeKill RequestHandler + UI emulation. The browser
-- submits a single click. Raw targets, card lists and replies never cross it.
local H=...
local dashboard={PlayCard=true,AskForUseCard=true,AskForResponseCard=true,AskForUseActiveSkill=true}
local itemKind={card="CardItem",target="Photo",skill="SkillButton"}
local function noop() end
local function allowed(item) return item and (item.enabled or item.selected) or false end
local function item(req,group,key)
  local h=req and req.handler
  if not h then return end
  return h.scene:getAllItems(group)[key]
end
H.item=item
local function option(req, key, name, value, extra)
  local o=extra or {}
  o.key,o.name,o.value=key,name,value
  if o.enabled==nil then o.enabled=true end
  table.insert(req.options,o)
end
local function cardOption(req,cid,hidden,group)
  local pos=#req.options+1
  local key="position_"..pos
  if hidden then option(req,key,"暗置手牌 "..pos,cid,{hidden=true,desc=group or "牌面不可见"})
  else
    local card=H.card(cid)
    if card then option(req,key,card.name,cid,{card=card,desc=group}) end
  end
end
local function genOptions(req,list,number,reply)
  req.title="选择武将"
  req.min=number or 1
  req.max=req.min
  req.display="AskForGeneral"
  for _,key in ipairs(list) do
    local g=H.general(key)
    if g then option(req,key,g.name,key,{general=g}) end
  end
  req.reply=reply
end
local function enter(req)
  H.enter(req.player.id)
  if req.handler then H.room.current_request_handler=req.handler end
  if req.cmd=="AskForUseActiveSkill" then
    local sk=Fk.skills[req.data[1]]
    if sk then sk._extra_data=req.data[4] end
  end
end
local function prepare(req)
  enter(req)
  if req.ready then return end
  req.ready=true
  req.options={}
  local cmd,d=req.cmd,req.data or {}
  req.min,req.max=1,1
  req.display=cmd
  req.reply=function(t) return t[1] end
  if dashboard[cmd] then
    local h=assert(H.room.request_handlers[cmd]):new(req.player,req.data)
    h.change={}
    req.handler=h
    h:setup()
  elseif cmd=="CustomDialog" and d.component and d.component.name=="ChooseInitialGeneralBox" then
    req.free=H.room:getSettings("enableFreeAssign")==true and H.opts.mode=="role"
    req.initial=true
    local prop=d.component.model.prop
    genOptions(req,prop.generals,prop.choiceNum,function(t)
      return {table.concat(t,","),"kingdom,"..(req.kingdom or "")}
    end)
  elseif cmd=="CustomDialog" then
    H.customDialog(req,d,option,cardOption,genOptions)
  elseif cmd=="AskForGeneral" then
    genOptions(req,d[1],d[2],function(t) return t end)
  elseif cmd=="MiniGame" and d.type=="mobile__yufeng" then
    H.kiteSetup(req)
  elseif cmd=="MiniGame" and d.type=="2v2_sel" and d.data then
    genOptions(req,d.data.me,1,req.reply)
  elseif cmd=="AskForSkillInvoke" then
    req.title=H.prompt(d[2],"是否发动「"..H.label(d[1]).."」？")
    req.cancel=true
    req.min,req.max=0,0
    req.reply=function() return "1" end
  elseif cmd=="AskForChoices" or cmd=="AskForOptions" then
    req.title=H.prompt(d[6],"请选择 · "..H.label(d[5]))
    req.min,req.max=d[3][1],d[3][2]
    req.cancel=d[4]
    for i,v in ipairs(d[1]) do
      local key=type(v)=="string" and v or ("option_"..i)
      local title=type(v)=="table" and (v.text or v.name or v[1]) or v
      option(req,key,H.prompt(tostring(title),H.label(title)),v,{desc=H.desc(title)})
    end
    req.reply=function(t) return t end
  elseif cmd=="AskForAG" then
    req.title=H.prompt(d[3],"选取一张牌")
    if d[3]=="amazing_grace_skill" then req.title="五谷丰登 · 请选择一张牌" end
    req.cancel=d[2]
    for _,id in ipairs(d[1]) do cardOption(req,id,false) end
  elseif cmd=="AskForCardChosen" then
    req.title=H.prompt(d[3],"选择一张牌")
    local target,flag=d[1],d[2]
    if type(target)=="number" then target=H.room:getPlayerById(target) end
    if type(flag)=="string" and target then
      local seenHidden=false
      for _,area in ipairs({"h","e","j"}) do
        if flag:find(area,1,true) then
          for _,id in ipairs(target:getCardIds(area)) do
            if area=="h" and not Self:cardVisible(id,nil,true) then
              if not seenHidden then option(req,"hidden","随机手牌",-1,{desc="从未公开的手牌中抽取一张"}) end
              seenHidden=true
            else
              cardOption(req,id,false,({h="手牌",e="装备区",j="判定区"})[area])
            end
          end
        end
      end
    else
      for _,row in ipairs(flag.card_data or {}) do
        for _,id in ipairs(row[2]) do
          local visible=H.choiceVisible(req,id,flag.visible_data)
          cardOption(req,id,not visible,H.label(row[1]))
        end
      end
    end
  elseif cmd=="AskForPoxi" then
    local method=assert(Fk.poxi_methods[d.type])
    local extra=d.extra_data or {}
    local visible=extra.visible_data
    req.getPrompt=function()
      local prompt=method.prompt
      if type(prompt)=="function" then prompt=prompt(d.data,extra,req.selected) end
      return H.prompt(prompt,"选择牌")
    end
    req.cancel=d.cancelable
    req.min,req.max=extra.min or 0,extra.max or 999
    for _,row in ipairs(d.data) do
      for _,id in ipairs(row[2]) do
        local hide=not H.choiceVisible(req,id,visible)
        cardOption(req,id,hide,H.label(row[1]))
      end
    end
    req.test=function(v,t) return method.card_filter(v,t,d.data,extra) end
    req.canSubmit=function(t) return method.feasible(t,d.data,extra) end
    req.reply=function(t) return t end
  elseif cmd=="AskForArrangeCards" then
    H.arrangeSetup(req,d)
  elseif cmd=="AskForCardsAndChoice" then
    H.cardChoiceSetup(req,d)
  elseif cmd=="AskForMoveCardInBoard" then
    req.title="选择要移动的牌"
    for _,id in ipairs(d.cards) do cardOption(req,id,false) end
    req.reply=function(t) return {cardId=t[1],pos=d.cardsPosition[table.indexOf(d.cards,t[1])]} end
  elseif cmd=="GetPlayerHandcards" then
    req.title="确认当前手牌顺序"
    req.min,req.max=0,0
    req.reply=function() return req.player:getCardIds("h") end
  else
    req.fallback=true
  end
  if not req.handler and req.min>0 and #req.options==0 then req.fallback=true end
end
local function inline(req)
  local out={}
  local h=req.handler
  if not h then return out end
  local special=item(req,"SpecialSkills","1")
  for _,name in ipairs(special and special.skills or {}) do
    table.insert(out,{key="sp:"..name,name=name=="_normal_use" and "正常使用" or H.label(name),
      value=name,special=true,selected=name==(h.skill_name or "_normal_use"),enabled=true})
  end
  table.insertTable(out,H.widgetOptions(req))
  return out
end
-- Match the actual meaning of cancel in each native request handler. The
-- response handlers leave a conversion skill before declining a response.
local function cancelLabel(cmd,h)
  if cmd=="AskForSkillInvoke" then return "放弃发动" end
  if not h then return end
  if cmd=="PlayCard" or cmd=="AskForUseActiveSkill" then
    if h.sub_selection_flag then return "返回上一步" end
    -- A follow-up step can cancel distribution but keep the cards (Yiji).
    if cmd=="AskForUseActiveSkill" then return "取消" end
    if h.selected_card then return "撤销选择" end
    return "退出技能"
  end
  if cmd=="AskForUseCard" or cmd=="AskForResponseCard" then
    return h.skill_name and "退出技能" or "放弃响应"
  end
end
local function requestView(req)
  prepare(req)
  local h,cmd,d=req.handler,req.cmd,req.data or {}
  local out={id=req.id,free=req.free,command=req.display,choices={},min=req.min,max=req.max,
    prompt=req.getPrompt and req.getPrompt() or req.title,cancel=not not req.cancel,ok=false}
  local selected=req.selected
  if req.fallback then
    out.prompt="此询问需要专用界面，请点「代我选择」交由新月杀处理"
    out.fallback=true
  elseif req.flightView then
    req.flightView(out)
  elseif req.arrangement then
    req.arrangement(out)
  elseif h then
    local source=h.prompt
    local prompt="请根据提示操作"
    if cmd=="PlayCard" then prompt="选择手牌或技能，或结束出牌"
    elseif cmd=="AskForUseActiveSkill" then prompt="发动「"..H.label(d[1]).."」" source=source or d[2]
    else prompt="请打出或使用「"..H.label(d[1]).."」" source=source or d[3] end
    out.prompt=H.prompt(source,prompt)
    -- Only the native simultaneous point-fight picker gets the concealed tray.
    if cmd=="AskForUseActiveSkill" and d[1]=="choose_cards_skill" and
        type(d[2])=="string" and d[2]:match("^#askForPindian:") then
      out.pindian=true
    end
    out.ok=not not item(req,"Button","OK").enabled and H.widgetCanSubmit(req)
    out.cancel=not not item(req,"Button","Cancel").enabled
    if cmd=="PlayCard" then out.cancel=not not (h.skill_name or h.selected_card) end
    out.inline={}
    for _,o in ipairs(inline(req)) do
      table.insert(out.inline,{key=o.key,name=o.name,selected=o.selected,
        enabled=o.enabled,directSend=o.directSend})
    end
  else
    for _,o in ipairs(req.options) do
      local position=table.indexOf(selected,o.value)
      local sel=position~=-1
      local enabled=o.enabled and (sel or req.toggle~=nil or req.max==1 or #selected<req.max)
      if enabled and not sel and req.test then enabled=req.test(o.value,selected) end
      table.insert(out.choices,{key=o.key,name=o.name,desc=o.desc,card=o.card,
        general=o.general,ownerKey=o.ownerKey,enabled=not not enabled,selected=sel,order=sel and position or nil})
    end
    out.ok=(#selected>=req.min and #selected<=req.max)
    if req.canSubmit then out.ok=not not req.canSubmit(selected) end
    if req.initial and selected[1] then
      local keys=Fk:getKingdomsNeedToChoose(selected[1])
      if #keys>0 then
        out.kingdoms={{key="kingdom:",name="随机",enabled=true,selected=(req.kingdom or "")==""}}
        for _,k in ipairs(keys) do
          table.insert(out.kingdoms,{key="kingdom:"..k,name=H.label(k),enabled=true,selected=k==req.kingdom})
        end
      end
    end
  end
  if out.cancel and not out.cancelLabel then out.cancelLabel=cancelLabel(cmd,h) end
  return out
end
local function active(req,fn)
  -- Before the native 2v2 seating choice the roster exists but the circular
  -- alive_players list hasn't been constructed. Supply it only to UI emulation.
  local room=H.room
  local saved=room.alive_players
  if #saved==0 and req.cmd=="AskForUseActiveSkill" and not room.game_finished then
    room.alive_players=room.players
  end
  local ok,res,aux=pcall(fn,req)
  room.alive_players=saved
  if not ok then
    req.fallback=true
    req.handler=nil
    req.ready=true
    H.note("ui",req.cmd..": "..tostring(res))
    return nil
  end
  return res,aux
end
function H.requestView(req)
  if not req then return end
  return active(req,requestView) or {id=req.id,command=req.cmd,choices={},ok=false,cancel=false,
    fallback=true,prompt="此询问暂用新月杀托管，请点「代我选择」"}
end
local function click(req,kind,value)
  local state=requestView(req)
  local h=req.handler
  if req.fallback then return false end
  if kind=="pick" and req.free and type(value)=="string" and Fk:canUseGeneral(value) then
    local general=H.general(value)
    if not general then return false end
    local index=table.findIndex(req.options,function(opt) return opt.key==value end)
    if index==-1 then
      if req.custom then table.remove(req.options,1) end
      table.insert(req.options,1,{key=value,value=value,enabled=true,name=general.name,general=general})
      req.custom=true
    end
    req.kingdom=nil
    req.selected={value}
    return true
  elseif kind=="ok" and state.ok then
    if h then
      if not H.widgetCanSubmit(req) or not h:feasible() then return false end
      return true,h:doOKButton()
    end
    return true,req.reply(req.selected)
  elseif kind=="cancel" and state.cancel then
    if not h then return true,"__cancel" end
    if req.cmd=="PlayCard" and h.selected_card and not h.skill_name then
      h:update("CardItem",h.selected_card.id,"click",{selected=false})
      return true
    end
    return true,h:doCancelButton()
  elseif kind=="end" and req.cmd=="PlayCard" then
    return true,h:doEndButton()
  elseif kind=="choice" and req.move then
    return req.move(value)
  elseif kind=="choice" and h then
    for _,o in ipairs(inline(req)) do
      if value==o.key and o.enabled then
        if o.special then h:update("SpecialSkills","1","click",o.value)
        else return H.widgetClick(req,o) end
        return true
      end
    end
  elseif kind=="choice" then
    for _,o in ipairs(state.kingdoms or {}) do
      if o.key==value and o.enabled then req.kingdom=string.sub(value,9) return true end
    end
    for i,o in ipairs(state.choices) do
      if o.key==value and o.enabled then
        if req.initial then req.kingdom=nil end
        if req.toggle then return req.toggle(req.options[i]) end
        local v=req.options[i].value
        if o.selected then table.removeOne(req.selected,v)
        else
          if req.max==1 then req.selected={} end
          table.insert(req.selected,v)
        end
        return true
      end
    end
  elseif h and itemKind[kind] then
    local group=itemKind[kind]
    local it=item(req,group,value)
    if not allowed(it) then return false end
    h:update(group,value,"click",{selected=not it.selected})
    return true
  end
  return false
end
function H.act(pid,rid,kind,value)
  local req=H.pending[pid]
  if not req or req.id~=rid then return false end
  if kind=="auto" then
    H.auto(pid)
    return true
  end
  local ok,result=active(req,function() return click(req,kind,value) end)
  H.leave()
  if not ok then return false end
  if result~=nil then H.send(req,result)
  else H.seq=H.seq+1 req.id=H.seq end
  return true
end
