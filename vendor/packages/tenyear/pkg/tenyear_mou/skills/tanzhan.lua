
local tanzhan = fk.CreateSkill{
  name = "tanzhan",
}

Fk:loadTranslationTable{
  ["tanzhan"] = "贪战",
  [":tanzhan"] = "出牌阶段限一次，你可以交给一名其他角色一张牌，然后其选择一项："..
  "1.交给你所有手牌，令你此阶段使用【杀】次数+1，且你对已受伤角色造成的伤害+1；"..
  "2.令你回复1点体力并将手牌摸至体力上限（至多摸5张），然后你本回合不可使用伤害牌。",

  ["#tanzhan"] = "贪战：交给一名角色一张牌，令其选择一项",
  ["#tanzhan-choive"] = "贪战：请选择一项",
  ["tanzhan_give"] = "交给%src所有手牌，其本回合使用【杀】次数+1，对已受伤角色造成伤害+1",
  ["tanzhan_recover"] = "%src回复1点体力并摸牌至体力上限，本回合不可使用伤害牌",
  ["@tanzhan_damage-phase"] = "贪战 造成伤害+",
  ["@@tanzhan_prohibit-turn"] = "贪战 禁用伤害牌",

  ["$tanzhan1"] = "",
  ["$tanzhan2"] = "",
}

tanzhan:addEffect("active", {
  anim_type = "offensive",
  card_num = 1,
  target_num = 1,
  prompt = "#tanzhan",
  can_use = function (self, player)
    return player:usedSkillTimes(tanzhan.name, Player.HistoryPhase) == 0
  end,
  card_filter = function (self, player, to_select, selected)
    return #selected == 0
  end,
  target_filter = function(self, player, to_select, selected)
    return #selected == 0 and to_select ~= player
  end,
  on_use = function(self, room, effect)
    local player = effect.from
    local target = effect.tos[1]
    room:moveCardTo(effect.cards, Card.PlayerHand, target, fk.ReasonGive, tanzhan.name, nil, false, player)
    if player.dead or target.dead then return end
    local choice = room:askToChoice(target, {
      choices = { "tanzhan_give:"..player.id, "tanzhan_recover:"..player.id },
      skill_name = tanzhan.name,
      prompt = "#tanzhan-choive",
    })
    if choice:startsWith("tanzhan_give") then
      if not target:isKongcheng() then
        room:moveCardTo(target:getCardIds("h"), Card.PlayerHand, player,fk.ReasonGive, tanzhan.name, nil, false, target)
        if player.dead then return end
      end
      room:addPlayerMark(player, MarkEnum.SlashResidue.."-phase", 1)
      room:addPlayerMark(player, "@tanzhan_damage-phase", 1)
    else
      room:recover{
        who = player,
        num = 1,
        skillName = tanzhan.name,
        recoverBy = player,
      }
      if player.dead then return end
      local n = math.min(player.maxHp - player:getHandcardNum(), 5)
      if n > 0 then
        player:drawCards(n, tanzhan.name)
        if player.dead then return end
      end
      room:setPlayerMark(player, "@@tanzhan_prohibit-turn", 1)
    end
  end,
})

tanzhan:addEffect(fk.DamageCaused, {
  mute = true,
  is_delay_effect = true,
  can_trigger = function (self, event, target, player, data)
    return target == player and player:getMark("@tanzhan_damage-phase") > 0 and
      data.to:isWounded()
  end,
  on_use = function (self, event, target, player, data)
    data:changeDamage(player:getMark("@tanzhan_damage-phase"))
  end,
})

tanzhan:addEffect("prohibit", {
  prohibit_use = function (self, player, card)
    if player:getMark("@@tanzhan_prohibit-turn") > 0 then
      return card.is_damage_card
    end
  end,
})

return tanzhan
