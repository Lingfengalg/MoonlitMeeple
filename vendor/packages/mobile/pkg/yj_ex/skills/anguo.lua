
local anguo = fk.CreateSkill{
  name = "m_ex__anguo",
}

Fk:loadTranslationTable{
  ["m_ex__anguo"] = "安国",
  [":m_ex__anguo"] = "出牌阶段限一次，你可以选择一名角色和以下一项：<br>"..
  "1.其可以使用一张【杀】（有次数限制且计入次数），然后若其手牌中没有【杀】，其随机获得一张【杀】。<br>"..
  "2.将随机一张弃牌堆中的装备牌置入其空置装备栏。<br>"..
  "3.若其手牌中没有【闪】，其随机获得一张【闪】；你摸一张牌。<br>"..
  "4.其获得1点护甲。<br>"..
  "其执行后，若其此阶段因〖安国〗获得牌数小于等于1，其继续执行下一项。",

  ["#m_ex__anguo"] = "安国：选择一名角色，令其执行一项",
  ["m_ex__anguo_slash"] = "使用【杀】，将【杀】补至1",
  ["m_ex__anguo_equip"] = "置入装备",
  ["m_ex__anguo_jink"] = "将【闪】补至1，你摸一张牌",
  ["m_ex__anguo_shield"] = "获得1点护甲",
  ["#m_ex__anguo-slash"] = "安国：你可以使用一张【杀】，然后将手牌中【杀】数补至1",

  ["$m_ex__anguo1"] = "感文台知遇，自当鞠躬尽瘁，扶其身后之业。",
  ["$m_ex__anguo2"] = "安国定邦，克成东南一统！",
  ["$m_ex__anguo3"] = "孙氏为危难之际，吾当尽力辅之！",
}

anguo:addEffect("active", {
  anim_type = "support",
  card_num = 0,
  target_num = 1,
  prompt = "#m_ex__anguo",
  interaction = UI.OptionBox { options = {
    "m_ex__anguo_slash",
    "m_ex__anguo_equip",
    "m_ex__anguo_jink",
    "m_ex__anguo_shield",
  }, direct_send = true },
  can_use = function(self, player)
    return player:usedSkillTimes(anguo.name, Player.HistoryPhase) == 0
  end,
  card_filter = Util.FalseFunc,
  target_filter = function(self, player, to_select, selected)
    return #selected == 0
  end,
  on_use = function(self, room, effect)
    local player = effect.from
    local target = effect.tos[1]
    local choice = self.interaction.data
    if choice == "m_ex__anguo_slash" then
      local use = room:askToUseCard(target, {
        pattern = "slash",
        skill_name = anguo.name,
        prompt = "#m_ex__anguo-slash",
        extra_data = {
          bypass_times = true,
        }
      })
      if use then
        room:useCard(use)
        if target.dead then return end
        if not table.find(target:getCardIds("h"), function (id)
          return Fk:getCardById(id).trueName == "slash"
        end) then
          local card = room:getCardsFromPileByRule("slash")
          if #card == 0 then
            card = room:getCardsFromPileByRule("slash", 1, "discardPile")
          end
          if #card > 0 then
            room:addPlayerMark(target, "m_ex__anguo-phase", 1)
            room:moveCardTo(card, Card.PlayerHand, target, fk.ReasonJustMove, anguo.name, nil, false, target)
            if target.dead then return end
          end
        end
      end
      if target:getMark("m_ex__anguo-phase") <= 1 then
        choice = "m_ex__anguo_equip"
      end
    end
    if choice == "m_ex__anguo_equip" then
      local cards = table.filter(room.discard_pile, function (id)
        return Fk:getCardById(id).type == Card.TypeEquip and target:canMoveCardIntoEquip(id, false)
      end)
      local card = room:tableRandomPick(cards, 1)
      if #card > 0 then
        room:addPlayerMark(target, "m_ex__anguo-phase", 1)
        room:moveCardIntoEquip(target, card, anguo.name, false, player)
        if target.dead then return end
      end
      if target:getMark("m_ex__anguo-phase") <= 1 then
        choice = "m_ex__anguo_jink"
      end
    end
    if choice == "m_ex__anguo_jink" then
      if not table.find(target:getCardIds("h"), function (id)
        return Fk:getCardById(id).trueName == "jink"
      end) then
        local card = room:getCardsFromPileByRule("jink")
        if #card == 0 then
          card = room:getCardsFromPileByRule("jink", 1, "discardPile")
        end
        if #card > 0 then
          room:addPlayerMark(target, "m_ex__anguo-phase", 1)
          room:moveCardTo(card, Card.PlayerHand, target, fk.ReasonJustMove, anguo.name, nil, false, target)
        end
      end
      if not player.dead then
        room:addPlayerMark(player, "m_ex__anguo-phase", 1)
        player:drawCards(1, anguo.name)
      end
      if target.dead then return end
      if target:getMark("m_ex__anguo-phase") <= 1 then
        choice = "m_ex__anguo_shield"
      end
    end
    if choice == "m_ex__anguo_shield" then
      room:changeShield(target, 1)
    end
  end,
})

return anguo
