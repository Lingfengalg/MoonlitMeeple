-- SPDX-License-Identifier: GPL-3.0-or-later
-- A positive list of information for a single seat. Never send room:serialize(),
-- the raw event stream, player object, random state or a pending request's data.
local H=...
dofile("lua/client/i18n/zh_CN.lua")
local phases={"回合开始","准备","判定","摸牌","出牌","弃牌","结束","回合外","结算"}
local suits={"♠","♣","♥","♦",""}
local numbers={"A","2","3","4","5","6","7","8","9","10","J","Q","K"}
local card_type={"基本","锦囊","装备"}
local kingdoms={wei="魏",shu="蜀",wu="吴",qun="群",jin="晋",god="神",wild="野"}
local roles={role={lord="主公",loyalist="忠臣",rebel="反贼",renegade="内奸"},
  landlord={lord="地主",rebel="农民"},brawl={lord="地主",rebel="农民"},duo={loyalist="冷方",rebel="暖方"}}
local function clean(s)
  if type(s)~="string" then return "" end
  return (s:gsub("<[bB][rR]%s*/?>"," "):gsub("<[^>]->",""):gsub("&nbsp;"," "):gsub("&lt;","＜"):gsub("&gt;","＞")
    :gsub("&amp;","&"):gsub(" +"," "):gsub("^%s+",""):gsub("%s+$",""))
end
local function label(key)
  if type(key)=="number" then return tostring(key) end
  if type(key)~="string" or key=="" then return "" end
  return clean(Fk:translate(key))
end
H.label=label
function H.desc(key)
  if type(key)~="string" then return "" end
  local s=label(":"..key)
  if s==":"..key then return "" end
  return s
end
local function who(id)
  if not id or id=="" then return "" end
  if type(id)=="table" then id=id.id end
  local p=H.room and H.room:getPlayerById(tonumber(id))
  if not p then return tostring(id or "") end
  return p.general and p.general~="" and label(p.general) or p.serverplayer:getScreenName()
end
local function apply(s,t)
  return (s:gsub("%%([%a%d_]+)",function(k) return t[k] or "" end))
end
function H.prompt(value,fallback)
  if type(value)~="string" or value=="" then return fallback end
  local parts=value:split(":")
  local key=parts[1]
  local s=label(key)
  if s==key and (s:sub(1,1)=="#" or s:sub(1,1)=="$") then return fallback end
  local text=apply(s,{src=who(parts[2]),dest=who(parts[3]),arg=label(parts[4]),arg2=label(parts[5]),
    arg3=label(parts[6]),arg4=label(parts[7]),arg5=label(parts[8])})
  if text=="" then return fallback end
  return text
end
local function flags(t,item)
  t.enabled=not not (item and (item.enabled or item.selected))
  t.selected=not not (item and item.selected)
  return t
end
local function skill(name,it)
  return flags({key=name,name=label(name),desc=H.desc(name)},it)
end
function H.general(key)
  local g=Fk.generals[key]
  if not g then return nil end
  local list,seen={},{}
  for _,sk in ipairs(table.connect(g.skills,g.other_skills)) do
    local name=type(sk)=="string" and sk or sk.name
    if not seen[name] and not name:startsWith("#") then
      seen[name]=true
      table.insert(list,skill(name))
    end
  end
  return {key=key,name=label(key),kingdom=kingdoms[g.kingdom] or label(g.kingdom),
    hp=g.hp,maxHp=g.maxHp,skills=list,pack=g.package.name}
end
function H.card(id,req)
  local c=type(id)=="table" and id or Fk:getCardById(id)
  if not c then return end
  local cid=type(id)=="number" and id or c.id
  return flags({id=cid,key=c.name,name=label(c.name),desc=H.desc(c.name),
    suit=suits[c.suit] or "",number=numbers[c.number] or "",type=card_type[c.type] or "衍生"},
    H.item(req,"CardItem",cid))
end
local function cards(ids,req)
  local t={}
  for _,id in ipairs(ids) do
    local card=H.card(id,req)
    if card then table.insert(t,card) end
  end
  return t
end
-- Only the public equipment and judging areas have an installed face.
-- The physical ID, suit and rank remain the target of native card selection,
-- even for a virtual equip or a converted delayed trick (e.g. Guose).
local function publicZone(p,area,req)
  local result={}
  for _,id in ipairs(p:getCardIds(area)) do
    local item=H.card(id,req)
    if item then
      local face=p:getVirtualEquip(id) or Fk:getCardById(id)
      if face.name~=item.key then
        item.printedName=item.name
        item.key=face.name
        item.name=label(face.name)
        item.type=card_type[face.type] or "衍生"
        item.desc=H.desc(face.name)
      end
      item.subtype=face:getSubtypeString()
      -- A weapon's printed range is not the player's modified attack range.
      -- Do not run dynamic skill callbacks or infer hidden modifiers here.
      if face.sub_type==Card.SubtypeWeapon and not face.dynamicAttackRange and type(face.attack_range)=="number" then
        item.weaponRange=face.attack_range
      end
      result[#result+1]=item
    end
  end
  return result
end
local function publicMarks(p)
  local list={}
  for _,key in ipairs(p:getMarkNames()) do
    if type(key)=="string" and key:sub(1,1)=="@" then
      local name=H.label(key)
      local raw=p:getMark(key)
      local value=""
      -- @@ and picture marks carry private data. Show the translated title
      -- only. Never pass mark tables, player objects or internal values.
      if key:match("^@[^@!$&%[]") then
        if type(raw)=="number" then value=tostring(raw)
        elseif type(raw)=="string" then
          local translated=H.label(raw)
          if translated~=raw and #translated<130 then value=translated end
        end
      end
      if name~=key and name~="" and #name<145 then
        table.insert(list,{name=name,value=value})
      end
    end
  end
  table.sort(list,function(a,b) return a.name==b.name and a.value<b.value or a.name<b.name end)
  return list
end
local function visiblePiles(p,me)
  local result={}
  local function add(name,ids)
    local seen={}
    for _,id in ipairs(ids) do
      if me:cardVisible(id,nil,false) then table.insert(seen,id) end
    end
    return {name=name,count=#ids,cards=cards(seen)}
  end
  for key,ids in pairs(p.special_cards or {}) do
    if #ids>0 then
      local name=H.label(key)
      if name==key then name=H.label((key:gsub("^%$",""))) end
      if name=="" or name==key or name==key:sub(2) then name="技能牌堆" end
      table.insert(result,add(name,ids))
    end
  end
  -- A team mate or visibility skill may expressly reveal a hand. Respect the
  -- engine per card, including partial visibility. No view of a hidden hand.
  if p~=me and not p.dead and H.room:getBanner("RoundCount") then
    local hand=add("可见手牌",p:getCardIds("h"))
    if #hand.cards>0 then table.insert(result,hand) end
  end
  -- The pinned mobile utility explicitly publishes cards with the in-area
  -- display marker. Unlike buddy reveal, this is a public subset. Do not
  -- send the raw mark or treat any unrelated hand mark as authorization.
  if (H.opts.pack=="mobile" or H.opts.pack=="fusion") and not p.dead and H.room:getBanner("RoundCount") then
    local mobile=require "packages.mobile.mobile_util"
    local open={}
    for _,cid in ipairs(p:getCardIds("h")) do
      local c=Fk:getCardById(cid)
      if H.room:getCardArea(cid)==Card.PlayerHand and c:getMark(mobile.CardDisplayedMark)~=0 and
          mobile.cardIsVisible(H.room,c) then open[#open+1]=cid end
    end
    if #open>0 then result[#result+1]={name="明置手牌",count=#open,cards=cards(open)} end
  end
  table.sort(result,function(a,b) return a.name<b.name end)
  return result
end
local function player(p,me,req,index)
  local mine=p==me
  local revealed=H.over or p.dead or me:roleVisible(p) or H.opts.mode~="role"
  local role=revealed and roles[H.opts.mode][p.role] or "未知"
  local name=p.serverplayer:getScreenName()
  -- The native engine can set a general privately before the kingdom prompt.
  -- Wait until this exact seat receives the matching PropertyUpdate.
  local known=mine or H.over or (H.revealed[me.id] or {})[p.id]==p.general
  local keys=known and p:getSkillNameList() or {}
  local skills={}
  if mine and req and req.handler then
    for key in pairs(req.handler.scene:getAllItems("SkillButton")) do
      table.insertIfNeed(keys,key)
    end
  end
  for _,key in ipairs(keys) do
    local info=skill(key,mine and H.item(req,"SkillButton",key))
    local active=Fk.skills[key]
    if active and active:hasTag(Skill.Switch) then
      info.switchState=p:getSwitchSkillState(key)==fk.SwitchYang and "阳" or "阴"
      info.buttonKind="switch"
    elseif active and active:hasTag(Skill.Wake) then info.buttonKind="wake"
    elseif active and active:hasTag(Skill.Limited) then info.buttonKind="limited"
    elseif active and active:hasTag(Skill.Quest) then info.buttonKind="quest"
    elseif active and active:hasTag(Skill.Compulsory) then info.buttonKind="compulsory"
    end
    table.insert(skills,info)
  end
  local summary=H.over and (H.room:getBanner("GameSummary") or {})[p.seat]
  local stats={}
  if summary then
    for _,k in ipairs({"turn","recover","recoverBy","damage","damaged","kill","draw","control"}) do
      stats[k]=tonumber(summary[k]) or 0
    end
  end
  local general=known and H.general(p.general) or nil
  if general and kingdoms[p.kingdom] then general.kingdom=kingdoms[p.kingdom] end
  if general and (p.gender==General.Male or p.gender==General.Female) then
    general.gender=p.gender==General.Male and "male" or "female"
  end
  if H.opts.mode=="brawl" and general then
    general.skills=skills general.hp=p.hp general.maxHp=p.maxHp
  end
  return flags({id=p.id,seat=p.seat>0 and p.seat or index,name=name,role=role,
    ai=p.serverplayer:getState()==fk.Player_Robot,online=true,general=general,
    hp=p.hp,maxHp=p.maxHp,shield=p.shield or 0,handCount=#p:getCardIds("h"),
    dead=not not p.dead,dying=not not p.dying,linked=not not p.chained,flipped=p.faceup==false,
    skills=skills,marks=publicMarks(p),piles=visiblePiles(p,me),
    equip=publicZone(p,"e",mine and req or nil),judge=publicZone(p,"j"),stats=stats},
    H.item(req,"Photo",p.id))
end
-- The native layer delivers to controllers individually. A private GameLog
-- must never become a public broadcast via the first seat's screen. Keep a
-- bounded journal, public card faces and one sequence space per recipient.
local streams={}
local function stream(id)
  if not streams[id] then streams[id]={seq=0,log={},cards={},cues={}} end
  return streams[id]
end
H.metrics={played=0,responded=0,dying=0,damage=0,draw=0,death=0}
local function keep(list,value,limit)
  table.insert(list,value)
  if #list>limit then table.remove(list,1) end
end
local function cue(view,data)
  view.seq=view.seq+1
  data.seq=view.seq
  keep(view.cues,data,16)
end
local function seat(id)
  if type(id)=="table" then id=id.id end
  if type(id)~="number" then return end
  local p=H.room:getPlayerById(id)
  if p then return p.id end
end
local function shown(id,player)
  local pid=seat(player)
  if not pid then return "" end
  local p=H.room:getPlayerById(pid)
  if id==pid or H.over or (H.revealed[id] or {})[pid]==p.general then return who(pid) end
  return p.serverplayer:getScreenName()
end
local function face(c)
  -- CBOR represents a virtual card by a Card instance, potentially containing
  -- private subcards, marks and skill names. Copy the announced face only.
  if type(c)=="number" then
    if c<=0 then return end
    c=Fk:getCardById(c,true)
  end
  if type(c)~="table" or not Fk.all_card_types[c.name] then return end
  return {key=c.name,name=label(c.name),suit=suits[c.suit] or "",
    number=numbers[c.number] or "",type=card_type[c.type] or "衍生"}
end
local function cardText(c)
  return c and ("【"..c.name..c.suit..c.number.."】") or ""
end
local function param(a)
  if type(a)=="table" then return cardText(face(a)) end
  return label(a)
end
local kinds={
  ["$GameStart"]="start",["$RoundStart"]="round",["$TurnStart"]="turn",
  ["#UseCard"]="play",["#UseCardToTargets"]="play",["#UseCardToCard"]="response",
  ["#UseVCard"]="play",["#UseVCardToTargets"]="play",["#UseVCardToCard"]="response",
  ["#UseV0Card"]="play",["#UseV0CardToTargets"]="play",["#UseV0CardToCard"]="response",
  ["#ResponsePlayCard"]="response",["#ResponsePlayVCard"]="response",["#ResponsePlayV0Card"]="response",
  ["#Damage"]="damage",["#DamageWithNoFrom"]="damage",["#LoseHP"]="loss",["#HealHP"]="recover",
  ["#EnterDying"]="dying",["#KillPlayer"]="death",["#KillPlayerWithNoKiller"]="death",
  ["#InvokeSkill"]="skill",["#InvokeSkillTo"]="skill",
  ["#UseCardNullified"]="nullified",["#RespondCardNullified"]="nullified",["#TargetNullified"]="nullified",
  ["#StartJudgeReason"]="judgeStart",["#InitialJudge"]="judgeDraw",
  ["#ChangedJudge"]="retrial",["#JudgeResult"]="judge",
}
local nature={normal_damage="普通",fire_damage="火",thunder_damage="雷",ice_damage="冰"}
local fxTypes={control=true,defensive=true,drawcard=true,masochism=true,negative=true,
  offensive=true,special=true,support=true,switch=true}
-- Keep only faces from #ShowPindianCard delivered to THIS viewer. Never
-- inspect another controller's request, selection, subcards or result object.
-- A single point fight may compare the same initiator with several players.
local function pointNotice(view,id,e)
  local ev=H.room.logic:getCurrentEvent()
  if not ev or ev.event~=GameEvent.Pindian then return end
  local from=seat(e.from)
  if not from then return end
  if not view.point or view.point.event~=ev.id or e.type=="#StartPindianReason" then
    view.point={event=ev.id,faces={}}
  end
  local pair=view.point
  if e.type=="#StartPindianReason" then
    local reason=label(e.arg)
    if reason==e.arg or #reason>72 then reason="" end
    keep(view.log,shown(id,from).." 发起拼点"..(reason~="" and " · "..reason or ""),60)
  elseif e.type=="#ShowPindianCard" then
    local public=face(e.arg)
    pair.faces[from]=public
    if public then keep(view.log,shown(id,from).." 拼点亮出 "..cardText(public),60) end
  else
    local other=type(e.to)=="table" and seat(e.to[1])
    if not other or other==from or (e.arg~="pindianwin" and e.arg~="pindiannotwin") then return end
    -- A tie is a non-win. Never infer the winner by comparing printed ranks.
    local result=e.arg=="pindianwin" and "赢" or "未赢"
    keep(view.log,shown(id,from).." 与 "..shown(id,other).." 拼点，发起方"..result,60)
    if pair.faces[from] and pair.faces[other] then
      cue(view,{kind="pindian",actor=from,targets={other},title=result,
        card=pair.faces[from],opponentCard=pair.faces[other]})
    end
    pair.faces[other]=nil
  end
end
-- An Amazing Grace tray belongs to the recipient of FillAG, including
-- private and nested skill trays. Never reconstruct it from a global tag.
local function offersNotice(view,cmd,raw)
  if cmd=="CloseAG" then view.offer=nil return end
  if cmd=="FillAG" then
    view.offer=nil
    local ids=cbor.decode(raw)[1]
    if type(ids)~="table" or #ids==0 or #ids>32 then return end
    local rows,seen={},{}
    for _,cid in ipairs(ids) do
      if type(cid)~="number" or cid<=0 or cid%1~=0 or seen[cid] then return end
      local public=face(cid)
      if not public then return end
      seen[cid]=true
      table.insert(rows,{cid=cid,card=public})
    end
    view.offer=rows
  elseif cmd=="TakeAG" and view.offer then
    local d=cbor.decode(raw)
    local actor=seat(d[1])
    if not actor then return end
    for _,row in ipairs(view.offer) do
      if row.cid==d[2] and not row.takenBy then row.takenBy=actor return end
    end
  end
end
local function offered(view,req)
  if not view.offer or H.over then return end
  local rows,keys={},{}
  if req and req.cmd=="AskForAG" then
    for _,o in ipairs(req.options or {}) do
      if o.card then keys[o.value]=o.key end
    end
  end
  for _,row in ipairs(view.offer) do
    local item={card=row.card,takenBy=row.takenBy}
    if not row.takenBy then item.choiceKey=keys[row.cid] end
    table.insert(rows,item)
  end
  return rows
end
-- The native wire contains physical IDs even for secret transfers. Use exactly
-- the recipient's visibility test, as the upstream client does after a move.
local zones={[Card.PlayerHand]="手牌",[Card.PlayerEquip]="装备区",[Card.PlayerJudge]="判定区"}
local function moveNotice(view,id,m)
  local from,to,by=seat(m.from),seat(m.to),seat(m.proposer)
  local me=H.room:getPlayerById(id)
  local ev=H.room.logic:getCurrentEvent()
  if not me or not ev or ev.event~=GameEvent.MoveCards then return end
  for _,info in ipairs(m.moveInfo or {}) do
    local cid,src,dst=info.cardId,info.fromArea,m.toArea
    local zone=zones[src]
    if type(cid)=="number" and cid>0 and H.room:getCardArea(cid)==dst then
      local entering=dst==Card.DiscardPile
      if entering or src==Card.DiscardPile then
        view.pile=view.pile or {}
        view.pileVersion=(view.pileVersion or 0)+1
        view.pile[cid]=nil
      end
      local kind
      if zone and from and by and from~=by then
        if m.skillName=="snatch_skill" and m.moveReason==fk.ReasonPrey and dst==Card.PlayerHand and by==to then kind="snatch" end
        if m.skillName=="dismantlement_skill" and m.moveReason==fk.ReasonDiscard and entering then kind="dismantlement" end
      end
      if dst==Card.PlayerEquip and to then kind="wear"; by=to
      elseif not kind and src==Card.PlayerEquip and from then kind="unequip"; by=from end
      if entering or kind then
        local ok,seen=pcall(me.cardVisible,me,cid,m)
        local card=ok and seen and face(cid) or nil
        if entering and card then view.pile[cid]=card end
        if kind then
          local verb=({snatch="顺走",dismantlement="拆掉",wear="装备",unequip="失去装备"})[kind]
          local other=(kind=="snatch" or kind=="dismantlement") and from or nil
          local text=shown(id,by).." "..verb.."了 "..(other and (shown(id,other).." 的"..zone.." ") or "")
          keep(view.log,text..(card and cardText(card) or "一张暗牌"),60)
          cue(view,{kind=kind,actor=by,targets=other and {other} or nil,title=zone,card=card})
        end
      end
    end
  end
end

-- Requested only while the discard viewer is open. Never serialize the draw
-- pile or expose a card ID. The engine appends new discards at the end.
function H.discards(id)
  local view=stream(id)
  local rows={}
  for i,cid in ipairs(H.room.discard_pile) do
    local known=view.pile and view.pile[cid]
    rows[i]=known or false
  end
  return json.encode({revision=view.pileVersion or 0,cards=rows})
end
-- Public judge evidence is scoped to this recipient and this native event.
-- "good" in JudgeData means a pattern matched. A delayed trick matching
-- its harmful condition is not good news for its target.
local delayed={
  supply_shortage={"非梅花 ♣ 生效","跳过摸牌阶段","本牌不跳过摸牌"},
  indulgence={"非红桃 ♥ 生效","跳过出牌阶段","本牌不跳过出牌"},
  lightning={"黑桃 ♠ 2 至 9 生效","触发 3 点雷电伤害","未命中"},
}
local function recordJudge(view,e,row)
  local ev=H.room.logic:getCurrentEvent()
  local parent=ev and ev:findParent(GameEvent.Judge,true)
  if not parent then return end
  local target=seat(parent.data.who)
  if not target then return end
  local kind=row.kind
  if kind=="judgeStart" and row.actor==target then
    view.decision={event=parent.id,key=e.arg,info={actor=target,title=row.title or "判定",seq=view.seq+1}}
    local rule=delayed[e.arg]
    if rule then view.decision.info.rule=rule[1] end
    return
  end
  if kind=="judgeDraw" and (not view.decision or view.decision.event~=parent.id) then
    view.decision={event=parent.id,info={actor=target,title="判定",seq=view.seq+1}}
  end
  local item=view.decision
  if not item or item.event~=parent.id or not row.card then return end
  local info=item.info
  if kind=="retrial" and row.targets and row.targets[1]==target then
    info.changedBy=row.actor
    info.skill=row.title or "改判"
    info.previous=info.card
  elseif (kind~="judgeDraw" and kind~="judge") or row.actor~=target then return end
  if kind=="judgeDraw" then info.initial=row.card end
  info.card=row.card
  info.seq=view.seq+1
  if kind=="judge" then info.final=true end
end
local function judgeView(view)
  local item=view.decision
  if not item or item.info.seq+8<view.seq then return end
  if not item.info.final then
    local ev=H.room.logic:getCurrentEvent()
    local parent=ev and ev:findParent(GameEvent.Judge,true)
    if not parent or parent.id~=item.event then return end
  end
  return item.info
end
local function notice(id,cmd,raw,count)
  local view=stream(id)
  if cmd=="FillAG" or cmd=="TakeAG" or cmd=="CloseAG" then return offersNotice(view,cmd,raw) end
  if cmd=="LogEvent" then
    local d=cbor.decode(raw)
    -- Keep only a bounded hint until the next public skill log. The hidden
    -- general, deputy and any native file paths are never sent to a browser.
    view.voice=nil
    if type(d)=="table" and d.type=="PlaySkillSound" and type(d.name)=="string"
        and #d.name<=128 and d.name:match("^[%w_+%-]+$")
        and type(d.i)=="number" and d.i>=1 and d.i<=99 and d.i%1==0 then
      view.voice={name=d.name,number=d.i,general=d.general}
    end
    return
  end
  if cmd=="MoveCards" then
    for _,m in ipairs(cbor.decode(raw)[1]) do
      moveNotice(view,id,m)
      local actor=seat(m.to)
      if m.moveReason==fk.ReasonDraw and actor and m.toArea==Card.PlayerHand and #m.moveInfo>0 then
        local n=#m.moveInfo
        if count then H.metrics.draw=H.metrics.draw+n end
        keep(view.log,shown(id,actor).." 摸了 "..n.." 张牌",60)
        cue(view,{kind="draw",actor=actor,amount=n})
      end
    end
    return
  end
  if cmd=="Animate" then
    -- Only decorate the matching skill log already delivered to this one
    -- recipient. Never forward an upstream URL, arbitrary type or hidden name.
    local d=cbor.decode(raw)
    if d.type=="InvokeSkill" or d.type=="InvokeUltSkill" then
      local last=view.cues[#view.cues]
      if last and last.kind=="skill" and last.actor==d.player and last.title and
          type(d.name)=="string" and last.title==label(d.name) then
        local category=(d.type=="InvokeUltSkill" and "big") or (fxTypes[d.skill_type] and d.skill_type)
        if category then last.animation=category end
      end
      return
    end
    -- Match both the exact public judge card and the very same Judge event.
    -- "judgebad" is also used by the engine for unrelated nullified cards.
    local pending=view.judge
    if not pending then return end
    local event=H.room.logic:getCurrentEvent()
    if not event or event.event~=GameEvent.Judge or event.id~=pending.event then view.judge=nil return end
    if d.type=="Emotion" and d.is_card and d.player==pending.card and
       (d.emotion=="judgegood" or d.emotion=="judgebad") then
      local matched=d.emotion=="judgegood"
      local item=view.decision
      local same=item and item.event==event.id
      local rule=same and delayed[item.key]
      local good=matched
      if rule then good=not matched end
      local title=good and "有利" or "不利"
      local result=rule and (matched and "生效 · "..rule[2] or "未生效 · "..rule[3]) or title
      if same then
        item.info.result=result
        item.info.good=good
        item.info.seq=view.seq+1
      end
      cue(view,{kind="verdict",actor=pending.actor,title=title})
      keep(view.log,shown(id,pending.actor).." 的"..(same and item.info.title or "判定").." · "..result,60)
      view.judge=nil
    end
    return
  end
  local e=cbor.decode(raw)
  local sound=view.voice
  view.voice=nil
  local k=e.type
  if k=="#StartPindianReason" or k=="#ShowPindianCard" or k=="#ShowPindianResult" then
    return pointNotice(view,id,e)
  end
  local kind=kinds[k]
  if not kind then return end
  local actor=seat(e.from)
  if not actor and kind~="start" and kind~="round" then return end
  local targets,names={},{}
  for _,t in ipairs(e.to or {}) do
    local pid=seat(t)
    if pid then
      table.insert(targets,pid)
      table.insert(names,shown(id,pid))
    end
  end
  local data={kind=kind,actor=actor,targets=#targets>0 and targets or nil}
  local cards={}
  if kind=="play" or kind=="response" then
    local event=H.room.logic:getCurrentEvent()
    if event and event.event==GameEvent.UseCard and event.data.responseToEvent then data.kind="response" end
    for _,c in ipairs(e.card or {}) do
      local public=face(c)
      if public then
        table.insert(cards,cardText(public))
        if not data.card then data.card=public end
        local card=H.card(c)
        if card then
          view.playNo=(view.playNo or 0)+1
          card.playNo=view.playNo
          card.playedBy=actor
          card.responded=data.kind=="response"
          keep(view.cards,card,4)
        end
      end
    end
    -- A missing or concealed card does not create a face by inference.
    if not data.card and not k:find("V0Card",1,true) then return end
    if count then
      local key=k:match("^#ResponsePlay") and "responded" or "played"
      H.metrics[key]=H.metrics[key]+1
    end
  elseif kind=="skill" or kind=="judgeStart" or kind=="retrial" then
    local title=label(e.arg)
    if #title>0 and #title<=72 and title~=e.arg then data.title=title end
    if kind=="skill" and data.title and actor and type(e.arg)=="string" then
      local who=H.room:getPlayerById(actor)
      -- Resolve game keys from an actual public equipment activation only.
      local sk=Fk.skills[e.arg]
      local key=sk and (sk.attached_equip or (sk.skeleton and sk.skeleton.attached_equip))
      if not key then key=e.arg:match("^#([%w_]+)_skill$") or e.arg end
      if type(key)=="string" and Fk.all_card_types[key] and key:match("^[%w_]+$") then
        local spec=Fk:cloneCard(key)
        if spec and spec.type==Card.TypeEquip then
          data.gear=key
          data.title=label(key)
        end
      end
      local known=actor==id or H.over or (H.revealed[id] or {})[actor]==who.general
      if known and sound and sound.name==e.arg and sound.general==who.general then
        data.voiceNumber=sound.number
      end
    end
    if kind=="retrial" then data.card=face(e.arg2) end
  elseif kind=="judgeDraw" or kind=="judge" or kind=="nullified" then
    data.card=face(e.arg)
    if kind=="judge" then
      view.judge=nil
      local event=H.room.logic:getCurrentEvent()
      if data.card and event and event.event==GameEvent.Judge and type(e.arg)=="table" and e.arg.getEffectiveId then
        local card=e.arg:getEffectiveId()
        if card then view.judge={actor=actor,card=card,event=event.id} end
      end
    end
  elseif kind=="damage" or kind=="loss" or kind=="recover" or kind=="round" then
    data.amount=tonumber(e.arg)
    if kind=="damage" then data.nature=nature[e.arg2] end
    -- Read only public seat numbers and actual HP change from the active event.
    -- Do not expose the event, its cards, the triggering skill or its private marks.
    if kind=="damage" or kind=="recover" then
      local event=H.room.logic:getCurrentEvent()
      local hp=event and event.event==GameEvent.ChangeHp and event.data
      if hp and seat(hp.who)==actor then
        if kind=="damage" and hp.reason=="damage" then
          local n=tonumber(hp.num)
          if n and n%1==0 and n<=0 and n>=-2147483647 then data.hpChange=n end
        elseif kind=="recover" and hp.recoverEvent then
          local source=hp.recoverEvent.recoverBy
          local giver=seat(source)
          if not source then
            data.recoverBy=0
          elseif giver and (giver==actor or giver==id or H.over or
              (H.revealed[id] or {})[giver]==H.room:getPlayerById(giver).general) then
            data.recoverBy=giver
          end
        end
      end
    end
  end
  if kind=="judgeStart" or kind=="judgeDraw" or kind=="retrial" or kind=="judge" then recordJudge(view,e,data) end
  if count and (kind=="dying" or kind=="damage" or kind=="death") then
    H.metrics[kind]=H.metrics[kind]+1
  end
  cue(view,data)
  local text=label(k)
  if text==k then return end
  text=apply(text,{from=shown(id,actor),to=table.concat(names,"、"),
    arg=param(e.arg),arg2=param(e.arg2),arg3=param(e.arg3),card=table.concat(cards,"、")})
  text=clean(text:gsub("%-%-+",""):gsub("==",""):gsub("，目标是%s*$",""))
  if text~="" then keep(view.log,text,60) end
end
function H.notify(id,cmd,raw,count)
  if cmd=="GameLog" or cmd=="MoveCards" or cmd=="Animate" or cmd=="LogEvent" or
      cmd=="FillAG" or cmd=="TakeAG" or cmd=="CloseAG" then
    local ok,err=pcall(notice,id,cmd,raw,count)
    if not ok then H.note("log",tostring(err)) end
  end
end
-- The native handler can show faces which cannot be clicked. Only these two
-- requests have audited display semantics. Never expose a general pile, the
-- contents of a hidden zone, or the request's unfiltered extra_data.
local function skillPreview(req,me,hand)
  local h=req.handler
  if req.player~=me or not h or type(h.visible_pile)~="table" then return end
  if req.cmd=="PlayCard" and h.skill_name=="ty__zhouxi" then
    local faces={}
    for _,c in ipairs(hand) do
      if table.contains(h.visible_pile,c.id) then
        c.willDiscard=true
        faces[#faces+1]=H.card(c.id)
      end
    end
    if #faces>0 then return {kind="discard",title="骤袭 · 将弃置",cards=faces} end
  elseif req.cmd=="AskForUseActiveSkill" and h.skill_name=="mobile__runwei_active" then
    -- Runwei first calls room:showCards, then rechecks which of those cards
    -- remain. They are still in DrawPile and ordinary cardVisible is false.
    local d=req.data or {}
    local data=d[4]
    if d[1]~=h.skill_name or not data or data.skillName~="mobile__runwei"
        or type(data.expand_pile)~="table" or #data.expand_pile>5 then return end
    local expanded=h.expanded_piles and h.expanded_piles._extra or {}
    local shown={}
    for _,cid in ipairs(data.expand_pile) do
      if type(cid)=="number" and table.contains(h.visible_pile,cid) and
          table.contains(expanded,cid) and H.item(req,"CardItem",cid) and
          H.room:getCardArea(cid)==Card.DrawPile then
        table.insertIfNeed(shown,cid)
      end
    end
    if #shown>0 then return {kind="show",title="润微 · 展示牌",cards=cards(shown)} end
  end
end
local function snapshot(id)
  H.enter(id)
  local room,me=H.room,Self
  local req=H.pending[id]
  local ask=H.requestView(req)
  local hand=me:getCardIds("h")
  local handView=cards(hand,req)
  if ask and not ask.fallback then ask.preview=skillPreview(req,me,handView) end
  local extra={}
  if req and req.handler then
    for cid,item in pairs(req.handler.scene:getAllItems("CardItem")) do
      if type(cid)=="number" and not table.contains(hand,cid) and (item.enabled or item.selected) then
        local area=room:getCardArea(cid)
        if (area~=Card.PlayerHand and area~=Card.PlayerSpecial) or me:cardVisible(cid,nil,true) then table.insert(extra,cid) end
      end
    end
    table.sort(extra)
  end
  local list={}
  local targets=req and req.handler and req.handler.selected_targets
  for i,p in ipairs(room.players) do
    local row=player(p,me,req,i)
    if row.selected and targets then
      local order=table.indexOf(targets,p.id)
      if order>0 then row.targetOrder=order end
    end
    list[i]=row
  end
  local turn=room.current
  local phase=turn and phases[turn.phase] or "选将"
  if (room:getBanner("RoundCount") or 0)==0 then phase="选将" end
  if H.over then phase="结算" end
  local view=stream(id)
  return json.encode({stage=H.over and "over" or "game",turn=turn and turn.id or 0,
    me=id,round=room:getBanner("RoundCount") or 0,phase=phase,players=list,
    hand=handView,extraCards=cards(extra,req),deck=#room.draw_pile,discard=#room.discard_pile,
    log=view.log,cues=view.cues,request=ask,offer=offered(view,req),
    judgment=judgeView(view),discardRevision=view.pileVersion or 0,
    winners=H.winners,["table"]=view.cards})
end
function H.snapshot(id)
  local ok,result=pcall(snapshot,id)
  H.leave()
  if not ok then error(result) end
  return result
end
