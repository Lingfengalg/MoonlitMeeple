
local zhujing = fk.CreateSkill {
  name = "zhujing",
}

Fk:loadTranslationTable{
  ["zhujing"] = "注经",
  [":zhujing"] = "每轮开始时或你的回合开始时，你可以令至多两名角色获得一项效果直到本轮结束：<br>"..
  "1.使用【杀】须指定所有可指定的目标；<br>"..
  "2.手牌中的【闪】可以当【无懈可击】使用；<br>"..
  "3.处于濒死状态时才可使用【桃】或【酒】，且使用后本回合下次受到伤害+1；<br>"..
  "4.使用锦囊牌只能指定攻击范围内的其他角色为目标。",

  ["#zhujing-choose"] = "注经：令至多两名角色获得一项效果直到本轮结束",
  ["zhujing_slash"] = "使用【杀】须指定所有可指定的目标",
  ["zhujing_jink"] = "可以将【闪】当【无懈可击】使用",
  ["zhujing_peach"] = "濒死状态才可使用【桃】【酒】",
  ["zhujing_trick"] = "锦囊牌只能指定攻击范围内的其他角色为目标",
  ["@@zhujing_slash"] = "注经 杀",
  ["@@zhujing_jink"] = "注经 闪",
  ["@@zhujing_peach"] = "注经 桃",
  ["@@zhujing_trick"] = "注经 锦囊",
  ["@@zhujing_slash-round"] = "注经 杀",
  ["@@zhujing_jink-round"] = "注经 闪",
  ["@@zhujing_peach-round"] = "注经 桃",
  ["@@zhujing_trick-round"] = "注经 锦囊",
  ["#zhujing_slash_skill"] = "注经：对所有可指定目标使用【杀】",
  ["@zhujing_damage-turn"] = "受到伤害+",

  ["$zhujing1"] = "",
  ["$zhujing2"] = "",
}

zhujing:addAuxActiveSkill("#zhujing_active", {
  card_num = 0,
  min_target_num = 1,
  max_target_num = function (self, player)
    return self.target_n
  end,
  interaction = function (self, player)
    return UI.CheckBox {
      choices = { "zhujing_slash", "zhujing_jink", "zhujing_peach", "zhujing_trick" },
      min_num = self.choice_n,
      max_num = self.choice_n,
    }
  end,
  card_filter = Util.FalseFunc,
  target_filter = function (self, player, to_select, selected, selected_cards)
    return #selected < self.target_n
  end,
  feasible = function (self, player, selected, selected_cards, card)
    return #(self.interaction.data or {}) == self.choice_n and #selected >= 1 and #selected <= self.target_n
  end,
})

local spec = {
  on_cost = function(self, event, target, player, data)
    local room = player.room
    local success, dat = room:askToUseActiveSkill(player, {
      skill_name = "#zhujing_active",
      prompt = "#zhujing-choose",
      extra_data = {
        target_n = 2,
        choice_n = 1,
      },
    })
    if success and dat then
      room:sortByAction(dat.targets)
      event:setCostData(self, { tos = dat.targets, choice = dat.interaction[1] })
      return true
    end
  end,
  on_use = function(self, event, target, player, data)
    local room = player.room
    local tos = event:getCostData(self).tos or {}
    local choice = event:getCostData(self).choice
    for _, p in ipairs(tos) do
      if choice == "zhujing_jink" then
        if not p:hasMark("@@zhujing_jink") then
          room:setPlayerMark(p, "@@zhujing_jink-round", 1)
          room:handleAddLoseSkills(p, "zhujing_viewas&", nil, false, true)
        end
      else
        room:setPlayerMark(p, "@@"..choice.."-round", 1)
      end
    end
    room:addTableMarkIfNeed(player, "fujiao", choice)
  end,
}

zhujing:addEffect(fk.RoundStart, {
  anim_type = "control",
  can_trigger = function(self, event, target, player, data)
    return player:hasSkill(zhujing.name)
  end,
  on_cost = spec.on_cost,
  on_use = spec.on_use,
})

zhujing:addEffect(fk.TurnStart, {
  anim_type = "control",
  can_trigger = function(self, event, target, player, data)
    return target == player and player:hasSkill(zhujing.name)
  end,
  on_cost = spec.on_cost,
  on_use = spec.on_use,
})

zhujing:addEffect("filter", {
  card_skill_filter = function (self, card, player)
    if player:hasMark("@@zhujing_slash") and card.trueName == "slash" then
      return "#zhujing__slash_skill"
    end
  end,
})

zhujing:addEffect(fk.AfterCardTargetDeclared, {
  can_refresh = function(self, event, target, player, data)
    return target == player and player:hasMark("@@zhujing_slash") and
      data.card.trueName == "slash"
  end,
  on_refresh = function(self, event, target, player, data)
    local room = player.room
    for _, p in ipairs(room:getAlivePlayers()) do
      if not table.contains(data.tos, p) and
        data.card.skill:modTargetFilter(player, p, {}, data.card,
          { bypass_distances = data.extra_data and data.extra_data.bypass_distances }) then
        room:doIndicate(player, { p })
        data:addTarget(p)
      end
    end
  end,
})

zhujing:addEffect(fk.CardUseFinished, {
  can_refresh = function(self, event, target, player, data)
    return target == player and player:hasMark("@@zhujing_peach") and
      table.contains({ "peach", "analeptic" }, data.card.trueName)
  end,
  on_refresh = function(self, event, target, player, data)
    player.room:addPlayerMark(player, "@zhujing_damage-turn", 1)
  end,
})

zhujing:addEffect("prohibit", {
  prohibit_use = function(self, player, card)
    if not player.dying and player:hasMark("@@zhujing_peach") and card and
      table.contains({ "peach", "analeptic" }, card.trueName) then
      return true
    end
  end,
  is_prohibited = function (self, from, to, card)
    return from and from:hasMark("@@zhujing_trick") and to and card and
      card.type == Card.TypeTrick and not from:inMyAttackRange(to)
  end,
})

zhujing:addEffect(fk.RoundEnd, {
  mute = true,
  is_delay_effect = true,
  can_trigger = function (self, event, target, player, data)
    return player:hasMark("@@zhujing_jink")
  end,
  on_use = function (self, event, target, player, data)
    local room = player.room
    room:setPlayerMark(player, "@@zhujing_jink-round", 0)
    if not player:hasMark("@@zhujing_jink") then
      room:handleAddLoseSkills(player, "-zhujing_viewas&", nil, false, true)
    end
  end,
})

zhujing:addEffect(fk.DamageInflicted, {
  mute = true,
  is_delay_effect = true,
  can_trigger = function (self, event, target, player, data)
    return target == player and player:getMark("@zhujing_damage-turn") > 0
  end,
  on_use = function (self, event, target, player, data)
    data:changeDamage(player:getMark("@zhujing_damage-turn"))
    player.room:setPlayerMark(player, "@zhujing_damage-turn", 0)
  end,
})

return zhujing
