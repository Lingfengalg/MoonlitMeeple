local skill = fk.CreateSkill {
  name = "#mobile__catapult_skill",
  tags = { Skill.Compulsory },
  attached_equip = "mobile__catapult",
}

Fk:loadTranslationTable{
  ["#mobile__catapult_skill"] = "霹雳车",
  ["#mobile__catapult-invoke"] = "霹雳车：你可以弃置 %dest 装备区内的所有牌",
}

skill:addEffect(fk.DamageCaused, {
  can_trigger = function(self, event, target, player, data)
    return target == player and player:hasSkill(skill.name) and
      data.to ~= player and #player:getPile("mobile__catapult") > 0
  end,
  on_use = function (self, event, target, player, data)
    data:changeDamage(#player:getPile("mobile__catapult"))
  end,
})

skill:addEffect(fk.Damage, {
  can_trigger = function(self, event, target, player, data)
    return target == player and player:hasSkill(skill.name) and
      data.to ~= player and #data.to:getCardIds("e") > 0
  end,
  --[[
  on_cost = function(self, event, target, player, data)
    return player.room:askToSkillInvoke(player, {
      skill_name = skill.name,
      prompt = "#mobile__catapult-invoke::"..data.to.id,
    })
  end,]]
  on_use = function(self, event, target, player, data)
    player.room:throwCard(data.to:getCardIds("e"), skill.name, data.to, player)
  end,
})

skill:addEffect(fk.AfterCardsMove, {
  mute = true,
  is_delay_effect = true,
  priority = 5,
  can_trigger = function(self, event, target, player, data)
    if player:getPile("mobile__catapult") == 0 then return false end
    local skip = true
    for _, move in ipairs(data) do
      for _, info in ipairs(move.moveInfo) do
        if info.fromArea == Card.Processing then
          skip = false
        end
        if info.beforeCard.name == "mobile__catapult" then
          if move.moveReason == fk.ReasonExchange then
            if move.from == player and info.fromArea == Card.PlayerEquip and move.toArea ~= Card.Processing then
              event:setCostData(self, nil)
              return true
            end
          elseif move.from == player and info.fromArea == Card.PlayerEquip then
            if move.toArea == Card.PlayerEquip and
              (info.virtualEquip == nil or info.virtualEquip.name == "mobile__catapult") then
              if move.to ~= player then
                event:setCostData(self, { extra_data = move.to })
                return true
              end
            else
              event:setCostData(self, nil)
              return true
            end
          end
        end
      end
    end
    if skip then return false end
    local room = player.room
    local move_event = room.logic:getCurrentEvent():findParent(GameEvent.MoveCards, true)
    if not move_event then return end
    local parent_event = move_event.parent
    local move_events = room.logic:getEventsByRule(GameEvent.MoveCards, 1, function (e)
      if e.id >= move_event.id or e.parent ~= parent_event then return false end
      for _, last_move in ipairs(e.data) do
        if last_move.moveReason == fk.ReasonExchange and last_move.toArea == Card.Processing then
          return true
        end
      end
    end, parent_event.id)
    if #move_events > 0 then
      for _, last_move in ipairs(move_events[1].data) do
        if last_move.moveReason == fk.ReasonExchange then
          for _, last_info in ipairs(last_move.moveInfo) do
            if last_info.beforeCard.name == "mobile__catapult" and
              last_move.from == player and last_info.fromArea == Card.PlayerEquip then
              for _, move in ipairs(data) do
                for _, info in ipairs(move.moveInfo) do
                  if info.cardId == last_info.cardId and info.fromArea == Card.Processing then
                    if move.toArea == Card.PlayerEquip and
                      (info.virtualEquip == nil or info.virtualEquip.name == "mobile__catapult") then
                      if move.to ~= player then
                        event:setCostData(self, { extra_data = move.to })
                        return true
                      end
                    else
                      event:setCostData(self, nil)
                      return true
                    end
                  end
                end
              end
              return false
            end
          end
        end
      end
    end
  end,
  on_use = function(self, event, target, player, data)
    local room = player.room
    local cards = player:getPile("mobile__catapult")
    if event:getCostData(self) ~= nil then
      event:getCostData(self).extra_data:addToPile("mobile__catapult", cards, false, skill.name)
    else
      room:moveCardTo(cards, Card.DiscardPile, nil, fk.ReasonPutIntoDiscardPile, skill.name, nil, true)
    end
  end
})

return skill
