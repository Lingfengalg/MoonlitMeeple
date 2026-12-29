
local fangzheng = fk.CreateSkill{
  name = "fangzheng",
}

Fk:loadTranslationTable{
  ["fangzheng"] = "方整",
  [":fangzheng"] = "准备阶段，若你手牌的花色数为偶数，你可以观看牌堆顶四张牌，并以任意顺序将这些牌置于牌堆顶或牌堆底；"..
  "出牌阶段每个数字限一次，若你的手牌数为偶数，你使用下一张牌时可以令至多两名角色各摸两张牌，且因此摸的牌本回合不计入手牌上限。"..
  "结束阶段，若你手牌的花色数为偶数，你随机获得弃牌堆中点数最大和最小的各一张牌。",

  ["#fangzheng-choose"] = "方整：你可以令至多两名角色各摸两张牌",
  ["@@fangzheng-inhand-turn"] = "不计上限",

  ["$fangzheng1"] = "己身不端，何以正人？",
  ["$fangzheng2"] = "一身系众望，不敢以私动公。",
}

fangzheng:addEffect(fk.EventPhaseStart, {
  anim_type = "control",
  can_trigger = function(self, event, target, player, data)
    if target == player and player:hasSkill(fangzheng.name) and player.phase == Player.Start then
      local suits = {}
      for _, id in ipairs(player:getCardIds("h")) do
        table.insertIfNeed(suits, Fk:getCardById(id).suit)
      end
      table.removeOne(suits, Card.NoSuit)
      return #suits % 2 == 0
    end
  end,
  on_use = function(self, event, target, player, data)
    local room = player.room
    room:askToGuanxing(player, { cards = room:getNCards(4) })
  end,
})

fangzheng:addEffect(fk.EventPhaseStart, {
  anim_type = "drawcard",
  can_trigger = function(self, event, target, player, data)
    if target == player and player:hasSkill(fangzheng.name) and player.phase == Player.Finish then
      local suits = {}
      for _, id in ipairs(player:getCardIds("h")) do
        table.insertIfNeed(suits, Fk:getCardById(id).suit)
      end
      table.removeOne(suits, Card.NoSuit)
      return #suits % 2 == 0
    end
  end,
  on_cost = Util.TrueFunc,
  on_use = function(self, event, target, player, data)
    local room = player.room
    local min, max = 100, 0
    for _, id in ipairs(room.discard_pile) do
      local num = Fk:getCardById(id).number
      min = math.min(min, num)
      max = math.max(max, num)
    end
    local nums, cards = { min, max }, {}

    for _, num in ipairs(nums) do
      local cardIds = room:getCardsFromPileByRule(".|" .. num, 1, "discardPile")
      if #cardIds > 0 then
        table.insertTable(cards, cardIds)
      end
    end
    if #cards > 0 then
      room:moveCardTo(cards, Card.PlayerHand, player, fk.ReasonPrey, fangzheng.name, nil, false, player)
    end
  end,
})

fangzheng:addEffect(fk.CardUsing, {
  anim_type = "support",
  can_trigger = function (self, event, target, player, data)
    if not (target == player and player.phase == Player.Play and player:hasSkill(fangzheng.name)) then
      return false
    end

    local fromHandCount = #table.filter(data.subcardsFromInfo or {}, function (info)
      return info.from == player and info.fromArea == Card.PlayerHand
    end)

    local sum = player:getHandcardNum() + fromHandCount
    if sum % 2 == 0 and not table.contains(player:getTableMark("fangzheng-phase"), sum) then
      event:setCostData(self, { number = sum })
      return true
    end
  end,
  on_cost = function(self, event, target, player, data)
    local room = player.room
    local tos = room:askToChoosePlayers(player, {
      min_num = 1,
      max_num = 2,
      targets = room.alive_players,
      skill_name = fangzheng.name,
      prompt = "#fangzheng-choose",
      cancelable = true,
    })
    if #tos > 0 then
      room:addTableMark(player, "fangzheng-phase", event:getCostData(self).number)
      room:sortByAction(tos)
      event:setCostData(self, { tos = tos })
      return true
    end
  end,
  on_use = function (self, event, target, player, data)
    for _, p in ipairs(event:getCostData(self).tos) do
      if p:isAlive() then
        p:drawCards(2, fangzheng.name, nil, "@@fangzheng-inhand-turn")
      end
    end
  end,
})

fangzheng:addEffect("maxcards", {
  exclude_from = function (self, player, card)
    return card:getMark("@@fangzheng-inhand-turn") > 0
  end,
})

return fangzheng
