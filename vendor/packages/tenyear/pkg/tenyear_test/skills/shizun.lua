
local shizun = fk.CreateSkill {
  name = "shizun",
}

Fk:loadTranslationTable{
  ["shizun"] = "事尊",
  [":shizun"] = "每回合限一次，其他角色使用基本或普通锦囊牌结算后，若此牌仅指定除你以外的角色为目标，你可以选择一项执行："..
  "1.弃置一张装备牌，令此牌额外结算一次；2.失去1点体力，你视为使用此牌；3.回复1点体力，令此牌目标视为对你使用此牌。",

  ["#shizun-invoke"] = "事尊：%arg 结算完毕，你可以执行一项",
  ["shizun_discard"] = "弃一张装备牌，此牌额外结算一次",
  ["shizun_losehp"] = "失去1点体力，你视为使用此牌",
  ["shizun_recover"] = "回复1点体力，此牌目标视为对你使用此牌",
  ["#shizun-use"] = "事尊：请视为使用【%arg】",

  ["$hizun1"] = "",
  ["$shizun2"] = "",
}

shizun:addAuxActiveSkill("#shizun_active", {
  min_card_num = 0,
  max_card_num = 1,
  target_num = 0,
  interaction = function (self, player)
    local all_choices = { "shizun_discard", "shizun_losehp", "shizun_recover" }
    local choices = { "shizun_discard", "shizun_losehp", "shizun_recover" }
    return UI.OptionBox { options = choices, all_options = all_choices, direct_send = true }
  end,
  refresh_interaction = function (self, player, selected_cards, selected_targets, extra_data)
    if #selected_cards > 0 then
      return { "shizun_discard" }
    else
      return { "shizun_losehp", "shizun_recover" }
    end
  end,
  card_filter = function (self, player, to_select, selected, selected_targets)
    return #selected == 0 and Fk:getCardById(to_select).type == Card.TypeEquip and not player:prohibitDiscard(to_select)
  end,
})

shizun:addEffect(fk.CardUseFinished, {
  anim_type = "control",
  can_trigger = function(self, event, target, player, data)
    return target ~= player and player:hasSkill(shizun.name) and
      (data.card.type == Card.TypeBasic or data.card:isCommonTrick()) and
      #data.tos > 0 and not table.contains(data.tos, player) and
      player:usedSkillTimes(shizun.name, Player.HistoryTurn) == 0
  end,
  on_cost = function(self, event, target, player, data)
    local room = player.room
    local success, dat = room:askToUseActiveSkill(player, {
      skill_name = "#shizun_active",
      prompt = "#shizun-invoke:::"..data.card:toLogString(),
    })
    if success and dat then
      event:setCostData(self, { cards = dat.cards, choice = dat.interaction })
      return true
    end
  end,
  on_use = function(self, event, target, player, data)
    local room = player.room
    local choice = event:getCostData(self).choice
    if choice == "shizun_discard" then
      room:throwCard(event:getCostData(self).cards, shizun.name, player, player)
      room:useVirtualCard(data.card.name, nil, target, data.tos, shizun.name, true)
    elseif choice == "shizun_losehp" then
      room:loseHp(player, 1, shizun.name, player)
      if player.dead then return end
      room:askToUseVirtualCard(player, {
        name = data.card.name,
        skill_name = shizun.name,
        prompt = "#shizun-use:::"..data.card.name,
        cancelable = false,
      })
    elseif choice == "shizun_recover" then
      room:recover{
        who = player,
        num = 1,
        recoverBy = player,
        skillName = shizun.name,
      }
      if player.dead then return end
      for _, p in ipairs(room:getOtherPlayers(player, false)) do
        if table.contains(data.tos, p) and not p.dead then
          room:useVirtualCard(data.card.name, nil, p, player, shizun.name, true)
        end
      end
    end
  end,
})

return shizun
