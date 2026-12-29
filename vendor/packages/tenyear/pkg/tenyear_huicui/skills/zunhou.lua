
local zunhou = fk.CreateSkill {
  name = "zunhou",
  tags = { Skill.Compulsory },
  derived_piles = "zunhou",
}

Fk:loadTranslationTable{
  ["zunhou"] = "尊后",
  [":zunhou"] = "锁定技，你成为牌的目标时，若你武将牌上没有此点数的牌，从牌堆将一张此点数的牌置于你武将牌上。"..
  "你的回合结束或受到伤害时，你将武将牌上的所有牌交给一名角色。",

  ["#zunhou-choose"] = "尊后：将所有“尊后”牌交给一名角色",

  ["$zunhou1"] = "身登长乐，母临天下，当以仁静镇安宗社。",
  ["$zunhou2"] = "位居慈极，亦荣亦忧，不敢怠也。",
}

zunhou:addEffect(fk.TargetConfirming, {
  anim_type = "defensive",
  can_trigger = function(self, event, target, player, data)
    if data.to == player and player:hasSkill(zunhou.name) and not data.cancelled then
      local n = data.card.number
      return n ~= 0 and table.every(player:getPile(zunhou.name), function(id)
        return n ~= Fk:getCardById(id).number
      end)
    end
  end,
  on_use = function(self, event, target, player, data)
    local room = player.room
    local n = data.card.number
    local drawPile = room.draw_pile
    for i = #drawPile, 1, -1 do
      local id = drawPile[i]
      if Fk:getCardById(id).number == n then
        player:addToPile(zunhou.name, id, true, zunhou.name, player)
        break
      end
    end
  end,
})

---@type TrigSkelSpec<TrigFunc>
local spec = {
  anim_type = "support",
  can_trigger = function(self, event, target, player, data)
    return target == player and player:hasSkill(zunhou.name) and #player:getPile(zunhou.name) > 0
  end,
  on_use = function(self, event, target, player, data)
    local room = player.room
    local skillName = zunhou.name
    local cards = player:getPile(zunhou.name)
    if #cards == 0 then return end
    local tos = room:askToChoosePlayers(player, {
      min_num = 1,
      max_num = 1,
      targets = room.alive_players,
      skill_name = skillName,
      prompt = "#zunhou-choose",
      cancelable = false,
    })
    if #tos == 0 then return end
    room:obtainCard(tos[1], cards, true, fk.ReasonGive, player, skillName)
  end,
}

zunhou:addEffect(fk.DetermineDamageInflicted, spec)
zunhou:addEffect(fk.TurnEnd, spec)

return zunhou
