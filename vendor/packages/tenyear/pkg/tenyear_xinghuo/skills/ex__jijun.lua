
local jijun = fk.CreateSkill {
  name = "ty_ex__jijun",
  derived_piles = "zhangliang_fang",
}

Fk:loadTranslationTable{
  ["ty_ex__jijun"] = "集军",
  [":ty_ex__jijun"] = "你使用指定自己为目标的牌后，你可以进行判定，然后获得生效的判定牌或将此牌置于你的武将牌上，称为“方”。",

  ["#ty_ex__jijun-choice"] = "集军：请选择一项",
  ["ty_ex__jijun_prey"] = "获得判定牌",
  ["ty_ex__jijun_put"] = "将判定牌置为“方”",

  ["$ty_ex__jijun1"] = "",
  ["$ty_ex__jijun2"] = "",
}

jijun:addEffect(fk.CardUseFinished, {
  anim_type = "drawcard",
  can_trigger = function(self, event, target, player, data)
    return target == player and player:hasSkill(jijun.name) and
      table.contains(data.tos, player) and data.card.sub_type ~= Card.SubtypeDelayedTrick
  end,
  on_use = function(self, event, target, player, data)
    local room = player.room
    local judge = {
      who = player,
      reason = jijun.name,
    }
    room:judge(judge)
  end,
})

jijun:addEffect(fk.AfterCardsMove, {
  mute = true,
  is_delay_effect = true,
  can_trigger = function(self, event, target, player, data)
    if player.dead then return false end
    local ids = {}
    local room = player.room
    for _, move in ipairs(data) do
      if move.toArea == Card.DiscardPile and move.moveReason == fk.ReasonJudge then
        local judge_event = room.logic:getCurrentEvent():findParent(GameEvent.Judge)
        if judge_event and judge_event.data.who == player and judge_event.data.reason == jijun.name then
          for _, info in ipairs(move.moveInfo) do
            if info.fromArea == Card.Processing and table.contains(room.discard_pile, info.cardId) then
              table.insertIfNeed(ids, info.cardId)
            end
          end
        end
      end
    end
    ids = room.logic:moveCardsHoldingAreaCheck(ids)
    if #ids > 0 then
      event:setCostData(self, { cards = ids })
      return true
    end
  end,
  on_use = function(self, event, target, player, data)
    local room = player.room
    local card = event:getCostData(self).cards or {}
    local choice = room:askToChoice(player, {
      choices = { "ty_ex__jijun_prey", "ty_ex__jijun_put" },
      skill_name = jijun.name,
      prompt = "#ty_ex__jijun-choice",
    })
    if choice == "ty_ex__jijun_prey" then
      room:moveCardTo(card, Card.PlayerHand, player, fk.ReasonJustMove, jijun.name, nil, true, player)
    else
      player:addToPile("zhangliang_fang", card, true, jijun.name)
    end
  end,
})

return jijun
