
local qinxiong = fk.CreateSkill {
  name = "qinxiong",
}

Fk:loadTranslationTable{
  ["qinxiong"] = "擒雄",
  [":qinxiong"] = "其他角色每轮首次造成伤害时，你可以视为对其使用一张结算X次的任意伤害牌（X为其本次造成的伤害值）。",

  ["#qinxiong-use"] = "擒雄：你可以视为对 %dest 使用一张结算%arg次的伤害牌",

  ["$qinxiong1"] = "",
  ["$qinxiong2"] = "",
}

qinxiong:addEffect(fk.DetermineDamageCaused, {
  anim_type = "offensive",
  can_trigger = function (self, event, target, player, data)
    if target and target ~= player and player:hasSkill(qinxiong.name) and not target.dead then
      local damage_events = player.room.logic:getEventsOfScope(GameEvent.Damage, 1, function (e)
        return e.data.from == target
      end, player.HistoryRound)
      return #damage_events == 1 and damage_events[1].data == data
    end
  end,
  on_cost = function(self, event, target, player, data)
    local room = player.room
    local names = table.filter(Fk:getAllCardNames("bt"), function (name)
      return Fk:cloneCard(name).is_damage_card
    end)
    local use = room:askToUseVirtualCard(player, {
      name = names,
      skill_name = qinxiong.name,
      prompt = "#qinxiong-use::"..target.id..":"..data.damage,
      cancelable = true,
      extra_data = {
        bypass_times = true,
        extraUse = true,
        must_targets = { target.id },
      },
      skip = true,
    })
    if use then
      use.additionalEffect = data.damage - 1
      event:setCostData(self, { extra_data = use })
      return true
    end
  end,
  on_use = function(self, event, target, player, data)
    player.room:useCard(event:getCostData(self).extra_data)
  end,
})

return qinxiong
