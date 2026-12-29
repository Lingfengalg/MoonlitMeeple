
local fangtong = fk.CreateSkill {
  name = "ty_ex__fangtong",
}

Fk:loadTranslationTable{
  ["ty_ex__fangtong"] = "方统",
  [":ty_ex__fangtong"] = "结束阶段，你可以将一张牌置为“方”。若如此做，你可以移去任意张“方”，然后对一名其他角色造成1点雷电伤害，"..
  "若移去的“方”点数之和大于等于36，则改为造成3点雷电伤害。",

  ["#ty_ex__fangtong-ask"] = "方统：你可以将一张牌置为“方”",
  ["#ty_ex__fangtong-choose"] = "方统：移去任意张“方”，对一名角色造成1点雷电伤害，若点数之和大于等于36则改为造成3点伤害！",

  ["$ty_ex__fangtong1"] = "",
  ["$ty_ex__fangtong2"] = "",
}

fangtong:addEffect(fk.EventPhaseStart, {
  anim_type = "offensive",
  can_trigger = function(self, event, target, player, data)
    return target == player and player:hasSkill(fangtong.name) and player.phase == Player.Finish and
      not player:isNude()
  end,
  on_cost = function(self, event, target, player, data)
    local room = player.room
    local card = room:askToCards(player, {
      min_num = 1,
      max_num = 1,
      include_equip = true,
      skill_name = fangtong.name,
      prompt = "#ty_ex__fangtong-ask",
      cancelable = true,
    })
    if #card > 0 then
      event:setCostData(self, { cards = card })
      return true
    end
  end,
  on_use = function(self, event, target, player, data)
    local room = player.room
    local card = event:getCostData(self).cards or {}
    player:addToPile("zhangliang_fang", card, true, fangtong.name, player)
    if #player:getPile("zhangliang_fang") == 0 then return end
    local to, cards = room:askToChooseCardsAndPlayers(player, {
      min_card_num = 1,
      max_card_num = #player:getPile("zhangliang_fang"),
      min_num = 1,
      max_num = 1,
      targets = room:getOtherPlayers(player, false),
      pattern = ".|.|.|zhangliang_fang",
      skill_name = fangtong.name,
      prompt = "#ty_ex__fangtong-choose",
      cancelable = true,
      expand_pile = "zhangliang_fang",
    })
    if #to > 0 and #cards > 0 then
      to = to[1]
      local n = 0
      for _, id in ipairs(cards) do
        n = n + Fk:getCardById(id).number
      end
      room:moveCardTo(cards, Card.DiscardPile, nil, fk.ReasonPutIntoDiscardPile, fangtong.name, nil, true, player)
      if not to.dead then
        room:damage {
          from = player,
          to = to,
          damage = n >= 36 and 3 or 1,
          damageType = fk.ThunderDamage,
          skillName = fangtong.name,
        }
      end
    end
  end,
})

return fangtong
