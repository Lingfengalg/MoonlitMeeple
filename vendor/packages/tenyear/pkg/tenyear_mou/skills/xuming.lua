
local xuming = fk.CreateSkill {
  name = "xuming",
}

Fk:loadTranslationTable {
  ["xuming"] = "虚名",
  [":xuming"] = "当你成为非装备牌的唯一目标时，你可以摸已损失体力值张牌（至少为1）；若如此做，此后本回合每次发动〖虚名〗后你须将手牌数调整至体力值。",

  ["#xuming1-invoke"] = "虚名：你可以摸%arg张牌",
  ["#xuming2-invoke"] = "虚名：你可以摸%arg张牌，然后将手牌数调整至体力值",

  ["$xuming1"] = "",
  ["$xuming2"] = "",
}

xuming:addEffect(fk.TargetConfirming, {
  anim_type = "drawcard",
  can_trigger = function(self, event, target, player, data)
    return target == player and player:hasSkill(xuming.name) and
      data:isOnlyTarget(player) and data.card.type ~= Card.TypeEquip
  end,
  on_cost = function(self, event, target, player, data)
    local n = math.max(player:getLostHp(), 1)
    return player.room:askToSkillInvoke(player, {
      skill_name = xuming.name,
      prompt = "#xuming"..(player:usedSkillTimes(xuming.name, Player.HistoryTurn) == 0 and "1" or "2").."-invoke:::"..n,
    })
  end,
  on_use = function(self, event, target, player, data)
    player:drawCards(math.max(player:getLostHp(), 1), xuming.name)
    if player.dead or player:usedSkillTimes(xuming.name, Player.HistoryTurn) == 1 then return end
    local n = player:getHandcardNum() - player.hp
    if n > 0 then
      player.room:askToDiscard(player, {
        min_num = n,
        max_num = n,
        include_equip = false,
        skill_name = xuming.name,
        cancelable = false,
      })
    elseif n < 0 then
      player:drawCards(-n, xuming.name)
    end
  end,
})

xuming:addAI(Fk.Ltk.AI.newInvokeStrategy{
  think = Util.TrueFunc,
})

return xuming
