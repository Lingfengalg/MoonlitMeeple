# SPDX-License-Identifier: GPL-3.0-or-later
"""Reviewed server adapters. No class names, file names or code come from a player."""
from __future__ import annotations

from dataclasses import dataclass
import json
from pathlib import Path
import re
from types import MappingProxyType
from typing import Protocol

from .carrom import Carrom
from .hearts import Hearts
from .xiangqi import Xiangqi
from .spades import Spades
from .backgammon import Backgammon
from .shogi import Shogi
from .taikyoku import Taikyoku
from .euchre import Euchre
from .boards import Chess, Go
from .bridge import Bridge
from .campaign import Campaign
from .cribbage import Cribbage
from .crokinole import Crokinole
from .harbor import Harbor
from .liarsdice import LiarsDice
from .mahjong import Mahjong
from .nim import Nim
from .poker import Poker
from .wetland import Wetland

# A PR adds an explicit import and one entry here. All metadata is shared with
# the browser. Changes to the game directory need no edits to the socket loop.
ENGINES = {
    "campaign": Campaign, "crokinole": Crokinole, "go": Go, "chess": Chess,
    "cribbage": Cribbage, "liarsdice": LiarsDice, "mahjong": Mahjong,
    "bridge": Bridge, "poker": Poker, "wetland": Wetland, "harbor": Harbor,
    "backgammon": Backgammon,
    "shogi": Shogi,
    "taikyoku": Taikyoku,
    "euchre": Euchre,
    "carrom": Carrom,
    "hearts": Hearts,
    "xiangqi": Xiangqi,
    "spades": Spades,
    "nim": Nim,
}
WEB = Path(__file__).resolve().parents[1] / "web"
ID = re.compile(r"[a-z][a-z0-9_]{0,31}")
RESERVED = {"constructor", "prototype", "__proto__"}


class Adapter(Protocol):
    """Turn-based games. Only the host service creates and advances games."""
    turn: int
    over: bool

    def __init__(self, players: list[dict], host: int, options: dict, *, seed=None): ...
    def act(self, player: int, action: dict) -> None: ...
    def view(self, player: int) -> dict: ...
    def bot_action(self) -> dict: ...


@dataclass(frozen=True, slots=True)
class Spec:
    engine: type
    name: str
    low: int
    high: int
    delay: float
    options: tuple
    bot: bool = True  # 是否提供陪练（空位由 bot_action 补齐）；目录中可用 "bot": false 关闭


def require(condition, message):
    if not condition:
        raise ValueError(message)


def same_value(a, b):
    return type(a) is type(b) and a == b


def unique(rows):
    out = {}
    for key, value in rows:
        require(key not in out, "重复的配置键 " + key)
        out[key] = value
    return out


def parse(raw, engines=ENGINES):
    root = json.loads(raw, object_pairs_hook=unique)
    require(root.get("version")==1 and type(root.get("games")) is dict, "游戏目录版本不支持")
    games = root["games"]
    require(set(games)==set(engines) | {"freekill"}, "游戏目录与服务端注册不一致")
    result = {}
    for slug, game in games.items():
        require(ID.fullmatch(slug) and slug not in RESERVED, "游戏 ID 不合法")
        require(all(isinstance(game.get(k), str) and 1<=len(game[k])<=100
                    for k in ("title","category","description","tag")), slug+" 缺少展示信息")
        lo, hi = game["seats"]
        require(type(lo) is type(hi) is int and 1<=lo<=hi<=8, slug+" 人数错误")
        require(type(game.get("suggested",lo)) is int and lo<=game.get("suggested",lo)<=hi, slug+" 默认人数错误")
        if slug=="freekill":
            continue  # FreeKill has a separate, existing server protocol.
        client = game.get("client",slug)
        require(type(client) is str and ID.fullmatch(client) and client not in RESERVED, "客户端标识错误")
        require(type(game.get("help")) is list and 1<=len(game["help"])<=8 and all(
            type(p) is str and 0<len(p)<=360 for p in game["help"]), slug+" 需要简明玩法")
        delay = game.get("delay",.56)
        require(type(delay) in (float,int) and .1<=delay<=5, slug+" 陪练间隔错误")
        bot = game.get("bot", True)
        require(type(bot) is bool, slug+" 陪练设置错误")
        rules = game.get("options",{})
        require(type(rules) is dict and len(rules)<=6, slug+" 选项数量错误")
        schema = []
        for key, rule in rules.items():
            require(ID.fullmatch(key) and key not in RESERVED and
                    re.fullmatch(r"[a-z0-9-]{1,30}",rule["control"]) and 1<=len(rule["label"])<=24,
                    slug+" 选项标识错误")
            choices = rule["choices"]
            require(type(choices) is list and 1<=len(choices)<=16, slug+" 选项缺少取值")
            values = []
            for value,label in choices:
                require(type(value) in (int,str,bool) and type(value) is type(rule["default"]) and
                        len(str(value))<=32 and type(label) is str and 1<=len(label)<=48 and value not in values,
                        slug+" 选项值或类型错误")
                values.append(value)
            require(any(same_value(rule["default"],x) for x in values),slug+" 默认选项不匹配")
            schema.append((key,tuple(values),rule["default"]))
        result[slug] = Spec(engines[slug],game["title"],lo,hi,delay,tuple(schema),bot)
    return MappingProxyType(result)


GAMES = parse((WEB/"games.json").read_text("utf8"))


def validate_options(key, options):
    require(key in GAMES and type(options) is dict,"需要游戏设置")
    out = {}
    for name, values, default in GAMES[key].options:
        val = options.get(name,default)
        require(any(same_value(val,v) for v in values),"请选择有效的游戏设置")
        out[name] = val
    require(not set(options)-set(out),"当前游戏没有此设置")
    if key == "taikyoku":
        require(not (out["solo"] and out["arena"]), "人机对战与双机擂台不能同时开启")
    return out
