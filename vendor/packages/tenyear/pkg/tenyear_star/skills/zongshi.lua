local zongshiy = fk.CreateSkill {
  name = "zongshiy",
}

Fk:loadTranslationTable {
  ["zongshiy"] = "纵势",
  [":zongshiy"] = "出牌阶段，你可以展示一张基本牌或普通锦囊牌，然后将此花色的所有其他手牌当这张牌使用（此牌可指定的目标数改为以此法使用的牌数）。",

  ["#zongshiy"] = "纵势：展示一张基本牌或普通锦囊牌，将所有此花色的其他手牌当此牌使用",
  ["#zongshiy-use"] = "纵势：将所有其他同花色手牌当【%arg】使用，并可指定至多%arg2个目标",
  ["#zongshiy-choose"] = "纵势：为此【%arg】指定至多%arg2个目标（无距离限制）",

  ["$zongshiy1"] = "四世三公之家，当为天下之望。",
  ["$zongshiy2"] = "大势在我，可怀问鼎之心。",
}

-- 展示牌只提供牌名，禁用和目标限制应检查由其他同花色手牌组成的转化牌。
local function getUseCard(player, id)
  local shown = Fk:getCardById(id)
  local cards = table.filter(player:getCardIds("h"), function(cid)
    return cid ~= id and Fk:getCardById(cid):compareSuitWith(shown)
  end)
  if #cards == 0 then return end
  local card = Fk:cloneCard(shown.name, nil, nil, zongshiy.name, cards)
  if player:canUse(card, { bypass_distances = true, bypass_times = false }) then
    return card
  end
end

local function canShow(player, id)
  if not table.contains(player:getCardIds("h"), id) then return false end
  local shown = Fk:getCardById(id)
  if (shown.type ~= Card.TypeBasic and not shown:isCommonTrick()) or
    shown.suit == Card.NoSuit or shown.skill:getMinTargetNum(player) > 1 then return false end
  local card = getUseCard(player, id)
  return card ~= nil and table.find(Fk:currentRoom().alive_players, function(p)
    return player:canUseTo(card, p, { bypass_distances = true, bypass_times = false })
  end) ~= nil
end

zongshiy:addEffect("active", {
  prompt = function(self, player, selected_cards)
    if #selected_cards == 0 then
      return "#zongshiy"
    else
      local card = Fk:getCardById(selected_cards[1])
      local n = #table.filter(player:getCardIds("h"), function(id)
        return id ~= selected_cards[1] and Fk:getCardById(id).suit == card.suit
      end)
      return "#zongshiy-use:::" .. card.name .. ":" .. n
    end
  end,
  card_num = 1,
  target_num = 0,
  card_filter = function(self, player, to_select, selected)
    return #selected == 0 and canShow(player, to_select)
  end,
  on_use = function(self, room, effect)
    local player = effect.from
    local id = effect.cards[1]
    if not canShow(player, id) then return end
    player:showCards(effect.cards)
    if player.dead then return end
    -- 展示可能触发其他技能，按展示后的手牌重新结算。
    local card = getUseCard(player, id)
    if not card then return end

    local targets = table.filter(room.alive_players, function(p)
      return player:canUseTo(card, p, { bypass_distances = true, bypass_times = false })
    end)
    if #targets == 0 then return end
    targets = room:askToChoosePlayers(player, {
      targets = targets,
      min_num = 1,
      max_num = #card.subcards,
      prompt = "#zongshiy-choose:::" .. card.name .. ":" .. #card.subcards,
      skill_name = zongshiy.name,
      cancelable = false,
    })
    room:useCard {
      from = player,
      tos = targets,
      card = card,
      extraUse = player.phase ~= Player.Play,
    }
  end,
})

return zongshiy
