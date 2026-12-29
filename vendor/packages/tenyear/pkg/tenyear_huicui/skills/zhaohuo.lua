
local zhaohuo = fk.CreateSkill{
  name = "ty__zhaohuo",
  tags = { Skill.Compulsory },
}

Fk:loadTranslationTable{
  ["ty__zhaohuo"] = "招祸",
  [":ty__zhaohuo"] = "锁定技，当其他角色进入濒死状态时，你的体力上限减至1点，你每以此法减少1点体力上限，你摸一张牌。",

  ["$ty__zhaohuo1"] = "覆巢之下，安有完卵。",
  ["$ty__zhaohuo2"] = "四战之地，兵连祸结。",
}

zhaohuo:addEffect(fk.EnterDying, {
  anim_type = "negative",
  can_trigger = function(self, event, target, player, data)
    return player:hasSkill(zhaohuo.name) and target ~= player and player.maxHp > 1
  end,
  on_use = function(self, event, target, player, data)
    local room = player.room
    local n = player.maxHp - 1
    room:changeMaxHp(player, -n)
    if not player.dead then
      player:drawCards(n, zhaohuo.name)
    end
  end,
})

return zhaohuo
