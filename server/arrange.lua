-- SPDX-License-Identifier: GPL-3.0-or-later
-- Click a destination, then a card. Reply in the original per-zone order.
-- Rules, pattern checks and Poxi predicates are supplied by FreeKill.
local H=...
local function setup(req,d)
  local groups,metadata,rank={},{},{}
  local n=0
  local method=d.poxi_type and d.poxi_type~="" and Fk.poxi_methods[d.poxi_type] or nil
  if d.poxi_type and d.poxi_type~="" and not method then req.fallback=true return end
  for zone,cards in ipairs(d.cards) do
    groups[zone]=table.simpleClone(cards)
    for _,id in ipairs(cards) do
      n=n+1
      assert(not rank[id],"duplicate card in arrangement")
      rank[id]=n
    end
    local name=H.label(d.names[zone])
    if name=="" then name="区域 "..zone end
    metadata[zone]={key="row_"..zone,name=name,enabled=true,min=d.limits[zone] or 0,
      max=d.capacities[zone] or n}
  end
  local dest=#groups>1 and not d.is_free and 2 or 1
  local function find(key)
    for zone,ids in ipairs(groups) do
      for order,id in ipairs(ids) do
        if key=="move_"..rank[id] then return zone,order,id end
      end
    end
  end
  local function allowed(zone,order,id)
    if metadata[dest].max==0 then return false end
    if dest==zone and ((zone==1 and not d.is_free) or order==#groups[zone]) then return false end
    if zone==1 and d.pattern and d.pattern~="." and d.pattern~="" then
      if not Fk:getCardById(id):matchPattern(d.pattern) then return false end
    end
    if method and method.card_filter and not method.card_filter(id,{},groups,d.cards) then return false end
    return true
  end
  local function valid()
    local count=0
    for i,ids in ipairs(groups) do
      if #ids<metadata[i].min or #ids>metadata[i].max then return false end
      count=count+#ids
    end
    if count~=n then return false end
    if method and method.feasible then return not not method.feasible({},groups,d.cards) end
    return true
  end
  req.min,req.max=0,0
  req.title=H.prompt(d.prompt,"请分配或调整牌的顺序")
  req.cancel=not not d.cancelable
  req.reply=function() assert(valid()) return groups end
  req.arrangement=function(out)
    out.ok=valid()
    out.arrange=metadata
    for i,ids in ipairs(groups) do
      metadata[i].selected=i==dest
      for position,id in ipairs(ids) do
        local c=H.card(id)
        table.insert(out.choices,{key="move_"..rank[id],name=c.name,card=c,
          desc=metadata[i].name.." · 第 "..position.." 张",zone=i,
          enabled=not not allowed(i,position,id)})
      end
    end
  end
  req.move=function(key)
    for i,m in ipairs(metadata) do
      if key==m.key then dest=i return true end
    end
    local zone,order,id=find(key)
    if not id or not allowed(zone,order,id) then return false end
    table.remove(groups[zone],order)
    table.insert(groups[dest],id)
    if dest==1 and not d.is_free then
      table.sort(groups[1],function(a,b) return rank[a]<rank[b] end)
    end
    return true
  end
end
H.arrangeSetup=setup
