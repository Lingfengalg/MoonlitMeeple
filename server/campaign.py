# SPDX-License-Identifier: GPL-3.0-or-later
"""Tidal Beacon. Original, seat-scoped tabletop adventure and GM workspace.

The public API takes transport player IDs. Saved data only uses the GM-first
seating order, never room credentials or socket identifiers.
"""
from copy import deepcopy
import hashlib
import hmac
import json
from pathlib import Path
import random
import re
import secrets
import unicodedata


ROOT = Path(__file__).resolve().parents[1]
SAVES = ROOT / ".local" / "saves"
MAX_BYTES = 384 * 1024
VERSION = "jiangyue.beacon.1"
WIDTH, HEIGHT = 12, 9
TERRAIN = (  # ~ sea, . grass, f grove, ^ mountains, + road, = bridge, s sand
    "~~~~~~~ss~~~",
    "~~~s..^^^.s~",
    "~~s.ff^f.+s~",
    "~s...f.+++.s",
    "~~sf..++f.s~",
    "~ss.++=sf..s",
    "s..++s~s.ff~",
    "s++..s~~ss~~",
    "~ss.s~~~~~~~",
)
STARTS = ((1, 7), (2, 7), (1, 6), (2, 6), (3, 7), (2, 8), (3, 8), (1, 8))
ROLES = ("引航人", "潜水匠", "测潮师", "信使", "船医", "守夜人", "抄图师", "渡客")
STATS = ((1, 1, 1), (2, 1, 0), (0, 2, 1), (1, 0, 2))
SCENES = (
    dict(name="缆桥的断索", x=3, y=6, stat=0,
         text="最后一班渡船搁浅在南岸。扯断的缆绳沉入潮沟，捞起绳尾才能过桥。",
         hint="缆绳上有一串铜铃。可以让船医借一根鱼钩，或让船员结成人链。",
         result="湿绳绷紧，铜铃从海沟里响起来。桥那头亮着一盏青灯。"),
    dict(name="失声的钟亭", x=7, y=4, stat=1,
         text="亭中吊着三口无舌钟。潮汐表上有人写着，月缺时要听最轻的那口。",
         hint="铜铃是缺失的钟舌。让队员描述怎样复原钟声，也可直接裁定通过。",
         result="钟声在岩壁上折返三次，照出一道通往塔顶的石阶。"),
    dict(name="回光台", x=9, y=2, stat=2,
         text="灯芯只剩一点火星。风正从碎窗灌进来，海平面上是等待归航的船。",
         hint="问队员愿意舍弃哪件随身物品来挡风。仪式成功后让每人说一句归航祝词。",
         result="一道金光穿过夜潮。远处的桅灯一盏盏回应，渡船循着光驶回港湾。"),
)
RULES = dict(title="潮汐灯塔", stats=["身手", "学识", "意志"], dice="2d6",
             difficulty=7, limit=5, free=False, trial="off", dc=15,
             brief="在潮水淹没灯塔前找回火光，接引最后一班渡船。",
             notes="靠近目标后检定，掷骰加对应能力达到难度即成功。失败时潮位升一，检定者失去一点体力。")
DICE = re.compile(r"([0-9]{0,2})d([0-9]{1,4})([+-][0-9]{1,4})?", re.ASCII | re.I)
CODE = re.compile(r"[a-f0-9]{32}", re.ASCII)


def require(condition, message="请检查输入内容"):
    if not condition:
        raise ValueError(message)


def integer(value, low, high):
    require(type(value) is int and low <= value <= high, f"请输入 {low} 至 {high} 的整数")
    return value


def flag(value):
    require(type(value) is bool)
    return value


def clean(value, limit, optional=False, multiline=False):
    require(type(value) is str)
    value = unicodedata.normalize("NFC", value.strip())
    require((value or optional) and len(value) <= limit, f"内容长度应在 {1-int(optional)} 至 {limit} 字之间")
    require(all(unicodedata.category(c)[0] != "C" or (multiline and c == "\n") for c in value),
            "文字中含不可见字符")
    return value


def dice_parts(value):
    spec = clean(value, 24).lower().replace(" ", "")
    match = DICE.fullmatch(spec)
    require(match, "示例为 2d6+1，支持 1–20 枚、2–1000 面的骰子")
    count, sides, mod = (int(match[1] or 1), int(match[2]), int(match[3] or 0))
    require(1 <= count <= 20 and 2 <= sides <= 1000 and abs(mod) <= 1000,
            "限 1–20 枚、2–1000 面，修正绝对值不超过 1000")
    return count, sides, mod, f"{count}d{sides}" + (f"{mod:+}" if mod else "")


def point(action):
    return integer(action.get("x"), 0, WIDTH - 1), integer(action.get("y"), 0, HEIGHT - 1)


def cell(x, y):
    return y * WIDTH + x


def choices(value, check):
    require(type(value) is list and len(value) == 3, "填写三项能力")
    return [check(item) for item in value]


def make_sheet(data):
    top = integer(data.get("maxHp"), 1, 99)
    a = data.get("abilities", [10]*6)
    require(type(a) is list and len(a) == 6, "请填写六项属性")
    return dict(abilities=[integer(v,1,30) for v in a],
                percent=choices(data.get("percent",[50]*3), lambda v: integer(v,1,100)),
                name=clean(data.get("name"), 16), role=clean(data.get("role"), 20),
                hp=integer(data.get("hp"), 0, top), maxHp=top,
                stats=choices(data.get("stats"), lambda val: integer(val, -5, 10)),
                gear=clean(data.get("gear", ""), 160, True, True),
                notes=clean(data.get("notes", ""), 320, True, True),
                private=clean(data.get("private", ""), 320, True, True))


def make_rules(data):
    names = choices(data.get("stats"), lambda s: clean(s, 8))
    require(len(set(names)) == 3, "三项能力需要不同的名称")
    trial = data.get("trial","off")
    require(trial in ("off","1d20","1d100"))
    return dict(title=clean(data.get("title"), 24), stats=names,
                trial=trial, dc=integer(data.get("dc",15),1,99),
                dice=dice_parts(data.get("dice"))[3],
                difficulty=integer(data.get("difficulty"), -1000, 21010),
                limit=integer(data.get("limit"), 1, 20), free=flag(data.get("free")),
                brief=clean(data.get("brief"), 240, True, True),
                notes=clean(data.get("notes"), 480, True, True))


def save_dir(create=False):
    """Never follow redirects out of this project's private save folder."""
    parent = SAVES.parent
    if create:
        parent.mkdir(exist_ok=True)
    require(parent.resolve() == parent and SAVES.resolve() == SAVES, "请使用项目本地存档目录")
    if create:
        SAVES.mkdir(mode=0o700, exist_ok=True)
    require(SAVES.is_dir() and SAVES.resolve() == SAVES, "尚无本地存档")
    return SAVES


def save_path(key, create=False):
    require(type(key) is str and CODE.fullmatch(key), "恢复码须为 32 位小写十六进制字符")
    # The file name is not itself a restore credential.
    path = save_dir(create) / ("beacon-" + hashlib.sha256(key.encode("ascii")).hexdigest() + ".json")
    require(not path.is_symlink() and path.resolve() == path, "存档位置无效")
    return path


def save_data(key, data):
    """Bound total storage, authenticate bytes and commit by atomic rename."""
    try:
        path = save_path(key, True)
        if not path.exists():
            for index, _ in enumerate(path.parent.glob("beacon-*.json"), 1):
                require(index < 256, "本地存档已达 256 份，请先由管理员备份整理")
        raw = json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf8")
        require(len(raw) <= MAX_BYTES, "本次团记超出存档大小")
        tag = hmac.digest(key.encode("ascii"), raw, "sha256").hex().encode("ascii")
        tmp = path.with_suffix("." + secrets.token_hex(8) + ".tmp")
        # One JSON string plus its integrity tag. No executable deserialization.
        fp = tmp.open("xb")
        try:
            with fp:
                fp.write(b'{"integrity":"' + tag + b'","state":' + raw + b'}')
            tmp.replace(path)
        finally:
            tmp.unlink(missing_ok=True)
        return path.name, tag
    except OSError:
        raise ValueError("无法写入本机存档，原有进度未改动") from None


def _read_snapshot(key):
    """Read and authenticate once. The receipt is kept out of room views."""
    try:
        path = save_path(key)
        require(path.is_file(), "找不到相应存档，请核对恢复码")
        with path.open("rb") as fp:
            blob = fp.read(MAX_BYTES + 128)
        match = re.fullmatch(rb'\{"integrity":"([a-f0-9]{64})","state":(.+)\}', blob, re.S)
        require(match and len(match[2]) <= MAX_BYTES, "存档格式无效")
        digest = hmac.digest(key.encode("ascii"), match[2], "sha256").hex().encode("ascii")
        require(hmac.compare_digest(digest, match[1]), "存档已损坏或恢复码不正确")
        return json.loads(match[2]), path.name, match[1]
    except (OSError, RecursionError, json.JSONDecodeError, UnicodeError):
        raise ValueError("本机存档不可读") from None


def load_data(key):
    return _read_snapshot(key)[0]


def validate_state(data):
    """A malformed file must never occupy a live room, even with a valid tag."""
    require(type(data) is dict and data.get("schema") == VERSION, "存档版本不兼容")
    try:
        names = data["roster"]
        require(type(names) is list and 1 <= len(names) <= 8)
        for name in names:
            clean(name, 16)
        require(type(data["rules"]) is dict)
        data["rules"].setdefault("trial","off")
        data["rules"].setdefault("dc",15)
        rules = make_rules(data["rules"])
        require(rules == data["rules"])
        clean(data["notes"], 760, True, True)
        board = data["board"]
        require(type(board) is list and len(board) == HEIGHT)
        require(all(type(row) is str and len(row) == WIDTH and set(row) <= set("~.f^+=s") for row in board))
        require(type(data["fog"]) is list and len(data["fog"]) <= WIDTH * HEIGHT)
        hidden = {integer(v, 0, WIDTH * HEIGHT - 1) for v in data["fog"]}
        sheets = data["sheets"]
        require(type(sheets) is list and len(sheets) == len(names))
        for sheet in sheets:
            require(type(sheet) is dict)
            sheet.setdefault("abilities",[10]*6)
            sheet.setdefault("percent",[50]*3)
            x, y = point(sheet)
            require(cell(x, y) not in hidden and sheet == dict(make_sheet(sheet), x=x, y=y))
        if not rules["free"]:
            require(not any(cell(s["x"], s["y"]) in hidden for s in SCENES))
        pieces = data["pieces"]
        require(type(pieces) is list and len(pieces) <= 32)
        ids = set()
        for marker in pieces:
            require(type(marker) is dict and set(marker) == {"id", "x", "y", "label", "kind", "hidden"})
            point(marker)
            clean(marker["label"], 16)
            flag(marker["hidden"])
            require(marker["kind"] in ("npc", "place", "hazard", "item"))
            pid = clean(marker["id"], 16)
            require(pid not in ids and re.fullmatch(r"watch|quay|[a-f0-9]{16}", pid))
            ids.add(pid)
        stage = integer(data["stage"], 0, len(SCENES))
        tide = integer(data["tide"], 0, 20)
        if data["ending"] is None:
            require(stage < len(SCENES) and (rules["free"] or tide < rules["limit"]))
        else:
            require(type(data["ending"]) is dict and set(data["ending"]) == {"text", "success"})
            flag(data["ending"]["success"])
            clean(data["ending"]["text"], 240, multiline=True)
        history = data["history"]
        require(type(history) is list and len(history) <= 100 + 24 * len(names))
        for event in history:
            require(type(event) is dict)
            kind = event["kind"]
            require(kind in ("system", "scene", "chat", "roll", "check", "ending"))
            require(set(event) == ({"kind", "text", "by", "audience", "roll"}
                                   if kind in ("roll", "check") else {"kind", "text", "by", "audience"}))
            integer(event["audience"], -1, len(names) - 1)
            clean(event["by"], 16)
            clean(event["text"], 256, multiline=True)
            if kind in ("roll", "check"):
                roll = event["roll"]
                require(type(roll) is dict)
                count, sides, mod, _ = dice_parts(roll["formula"])
                require(type(roll["faces"]) is list and len(roll["faces"]) == count)
                total = sum(integer(v, 1, sides) for v in roll["faces"]) + mod
                require(roll["total"] == total and roll["mod"] == mod)
                if kind == "check":
                    bonus = integer(roll["bonus"], -5, 10)
                    target = integer(roll["target"], -1000, 21010)
                    mode = roll.get("trial")
                    if "trial" in roll:
                        require(mode in ("1d20","1d100") and roll["formula"] == mode)
                        require(1 <= target <= (100 if mode=="1d100" else 99))
                        require(mode != "1d100" or bonus == 0)
                    score = total + bonus
                    passed = score <= target if mode == "1d100" else score >= target
                    require(type(roll["score"]) is int and roll["score"] == score and flag(roll["success"]) == passed)
    except (ValueError, KeyError, TypeError, AttributeError, OverflowError, RecursionError):
        raise ValueError("存档内容无效，当前进度未改动") from None


class Campaign:
    """Role-independent game state. Slot zero belongs to the GM everywhere."""

    def __init__(self, players, host, options, seed=None):
        require(type(players) is list and 1 <= len(players) <= 8, "跑团支持 1 至 8 席")
        require(type(host) is int and any(p.get("id") == host for p in players), "请选择主持人")
        self.host = host
        self.ids, self.names, self.sheets, self.history = [], [], [], []
        self.rules, self.gm_notes = deepcopy(RULES), ""
        self.board, self.fog = list(TERRAIN), {11, 22, 23, 45, 66, 94, 95}
        self.pieces = [
            dict(id="watch", label="失踪的守灯人", kind="npc", x=10, y=3, hidden=True),
            dict(id="quay", label="靠岸处", kind="place", x=0, y=6, hidden=False),
        ]
        self.stage, self.tide, self.ending, self.key = 0, 0, None, None
        self.restores = 0
        # Only this live campaign has receipts for the exact snapshots it wrote.
        # A new room, rematch or process cannot inherit these through a save file.
        self._receipts = {}
        self.rng = random.Random(seed) if seed is not None else secrets.SystemRandom()
        for player in sorted(players, key=lambda row: row.get("id") != host):
            self._join(player)
        self._log("scene", "海水已漫过码头。点选目标附近的格子，送队员上岸。")
        if options and options.get("free") is True:
            self.rules["free"] = True
            self.history.clear()
            self._log("scene", "自由团已开启。由主持人介绍世界与目标。")

    @property
    def over(self):
        return self.ending is not None

    def _slot(self, pid):
        require(type(pid) is int and pid in self.ids, "没有这个席位")
        return self.ids.index(pid)

    def _join(self, player):
        require(type(player) is dict and len(self.ids) < 8 and not self.over, "此团暂时无法加入")
        pid = integer(player.get("id"), 1, 1_000_000_000)
        name = clean(player.get("name"), 16)
        require(pid not in self.ids and not player.get("bot"), "跑团需要独立真人席位")
        slot = len(self.ids)
        x, y = next((p for p in STARTS[slot:] if cell(*p) not in self.fog), (None, None))
        if x is None:
            x, y = self.sheets[0]["x"], self.sheets[0]["y"]
        self.sheets.append(dict(name=name, role=ROLES[slot], hp=5, maxHp=5, x=x, y=y,
                                abilities=[10]*6, percent=[50]*3,
                                 stats=list(STATS[slot % 4]), gear="风灯、航海绳", notes="", private=""))
        self.names.append(name)
        self.ids.append(pid)

    def add_player(self, player):
        self._join(player)
        self._log("system", "加入远征队。", len(self.ids) - 1)

    def _log(self, kind, text, slot=None, audience=-1, **extra):
        name = self.sheets[slot]["name"] if slot is not None else "团记"
        entry = dict(kind=kind, text=text, by=name, audience=audience, **extra)
        self.history.append(entry)
        # Independent quotas prevent whispered messages from evicting public text.
        quota = 100 if audience == -1 else 24
        bucket = [i for i, item in enumerate(self.history) if item["audience"] == audience]
        if len(bucket) > quota:
            del self.history[bucket[0]]

    def _log_view(self, slot):
        output = []
        for item in self.history:
            target = item["audience"]
            if slot and target not in (-1, slot):
                continue
            row = {k: v for k, v in item.items() if k != "audience"}
            if target != -1:
                row["whisper"] = self.names[target] if target else "仅主持人"
            output.append(row)
        return output

    def view(self, pid):
        slot = self._slot(pid)
        crew = []
        for i, sheet in enumerate(self.sheets):
            item = dict(sheet, id=self.ids[i])
            if slot and slot != i:
                del item["private"]
            crew.append(item)
        scene = None
        if not self.rules["free"] and not self.over:
            scene = {k: v for k, v in SCENES[self.stage].items() if k != "result" and (not slot or k != "hint")}
        if slot:
            board = ["".join("?" if cell(x, y) in self.fog else c for x, c in enumerate(row))
                     for y, row in enumerate(self.board)]
            pieces = [m for m in self.pieces if not m["hidden"] and cell(m["x"], m["y"]) not in self.fog]
        else:
            board, pieces = self.board, self.pieces
        result = dict(rules=self.rules, board=board, pieces=pieces, crew=crew, stage=self.stage,
                      scene=scene, tide=self.tide, ending=self.ending, restores=self.restores,
                      history=self._log_view(slot))
        if not slot:
            result.update(gmNotes=self.gm_notes, fog=sorted(self.fog), saveKey=self.key)
        return deepcopy(result)

    def _roll(self, dice):
        count, sides, mod, formula = dice_parts(dice)
        faces = [self.rng.randint(1, sides) for _ in range(count)]
        return dict(formula=formula, faces=faces, mod=mod, total=sum(faces) + mod)

    def _owner(self, slot, action):
        owner = self._slot(action.get("id", self.ids[slot]))
        require(not slot or slot == owner, "仅能操作自己的角色")
        return owner

    def _end(self, success, text):
        self.ending = dict(success=success, text=text)
        self._log("ending", text)

    def _resolve(self, success, owner):
        if success:
            self._log("scene", SCENES[self.stage]["result"])
            self.stage += 1
            if self.stage == len(SCENES):
                self._end(True, "归航成功。港湾重燃灯火，旅人们在天亮前回到了家。")
            else:
                self._log("scene", "抵达下一幕 · " + SCENES[self.stage]["name"])
        else:
            self.tide += 1
            sheet = self.sheets[owner]
            sheet["hp"] = max(0, sheet["hp"] - 1)
            self._log("system", f"潮位升至 {self.tide}，{sheet['name']} 失去一点体力。")
            if self.tide >= self.rules["limit"] or not any(item["hp"] for item in self.sheets):
                self._end(False, "灯塔沉入潮雾。船只暂退外海，航线需要重新勘测。")

    def _save(self, fresh):
        key = self.key if self.key and not fresh else secrets.token_hex(16)
        data = dict(schema=VERSION, roster=self.names, sheets=self.sheets, rules=self.rules,
                    board=self.board, fog=sorted(self.fog), pieces=self.pieces, stage=self.stage,
                    tide=self.tide, ending=self.ending, notes=self.gm_notes, history=self.history)
        filename, tag = save_data(key, data)
        self._receipts[filename] = tag
        self.key = key
        self._log("system", "已写入本机存档。请妥善保管恢复码。", audience=0)

    def _restore(self, key, approved):
        # Resolve only current transport IDs. A nickname, sheet name or reused
        # numeric ID alone never authorizes release to a player in another room.
        require(type(approved) is list and len(approved) < len(self.ids), "请逐席确认私密资料的接收者")
        selected = {self._slot(pid) for pid in approved}
        require(0 not in selected and len(selected) == len(approved), "请勿选择主持人或重复席位")
        data, filename, tag = _read_snapshot(key)
        validate_state(data)
        names = data["roster"]
        require(len(names) == len(self.ids), "请按存档人数和原座次入团后再恢复")
        old = [name.casefold() for name in names]
        current = [name.casefold() for name in self.names]
        for i in selected:
            require(names[i] == self.names[i] and old.count(old[i]) == current.count(current[i]) == 1,
                    "私密资料仅可交还原座、同昵称且无重名的玩家。请核实或取消勾选。")
        # Live seats are never recycled. The GM keeps GM-only material under
        # the existing recovery-code authority. Drop other players' data before
        # any view is emitted or the restored campaign can create a new save.
        local = self._receipts.get(filename) == tag and names == self.names
        omitted = set() if local else set(range(1, len(self.ids))) - selected
        sheets = data["sheets"]
        for i in omitted:
            sheets[i]["private"] = ""
        history = [row for row in data["history"] if row["audience"] not in omitted]
        board, fog, pieces = data["board"], set(data["fog"]), data["pieces"]
        rules, notes, stage, tide = data["rules"], data["notes"], data["stage"], data["tide"]
        self.sheets, self.history, self.ending = sheets, history, data["ending"]
        self.board, self.fog, self.pieces = board, fog, pieces
        self.rules, self.gm_notes, self.stage, self.tide = rules, notes, stage, tide
        self.restores += 1
        self.key = None  # Future saves should not overwrite the restored source.
        self._log("system", "已按当前座次接续存档。")
        if not local and len(self.ids) > 1:
            self._log("system", f"已向 {len(selected)} 席恢复旧私记、密语和私骰。未确认席的私密资料仅留在原存档。",
                      audience=0)

    def _paint(self, action):
        x, y = point(action)
        paint = action.get("paint")
        if paint == "reveal":
            self.fog.discard(cell(x, y))
        elif paint == "fog":
            require(not any((x, y) == (s["x"], s["y"]) for s in self.sheets),
                    "请先移走角色再遮盖此格")
            if not self.rules["free"]:
                require(not any((x, y) == (s["x"], s["y"]) for s in SCENES), "剧情地点须保持可见")
            self.fog.add(cell(x, y))
        else:
            require(type(paint) is str and len(paint) == 1 and paint in "~.f^+=s", "请选择地形")
            row = self.board[y]
            self.board[y] = row[:x] + paint + row[x+1:]

    def _piece(self, action):
        pid = action.get("piece")
        index = next((i for i, obj in enumerate(self.pieces) if obj["id"] == pid), None)
        require(index is not None or pid is None, "找不到棋子")
        if action["op"] == "remove":
            require(index is not None, "请选择棋子")
            self.pieces.pop(index)
            return
        x, y = point(action)
        kind = action.get("kind")
        require(kind in ("npc", "place", "item", "hazard"), "请选择棋子种类")
        label = clean(action.get("label"), 16)
        hidden = flag(action.get("hidden", False))
        obj = dict(id=pid or secrets.token_hex(8), label=label, x=x, y=y, kind=kind, hidden=hidden)
        if index is None:
            require(len(self.pieces) < 32, "每张地图最多 32 枚场景棋子")
            self.pieces.append(obj)
        else:
            self.pieces[index] = obj

    def _check(self, slot, action):
        owner = self._owner(slot, action)
        sheet = self.sheets[owner]
        challenge = flag(action.get("challenge", False))
        if challenge:
            require(not self.rules["free"], "当前为自由团，请选择能力检定")
            scene = SCENES[self.stage]
            require(sheet["hp"] > 0, "需要先恢复体力")
            require(max(abs(scene["x"] - sheet["x"]), abs(scene["y"] - sheet["y"])) <= 1,
                    "请先将角色移至目标或相邻格")
            stat = scene["stat"]
        else:
            stat = integer(action.get("stat"), 0, 2)
        bonus = sheet["stats"][stat]
        target = self.rules["difficulty"]
        roll = self._roll(self.rules["dice"])
        score = roll["total"] + bonus
        success = score >= target
        label = self.rules["stats"][stat] + (" · 剧情" if challenge else " · 自由检定")
        roll.update(bonus=bonus, score=score, target=target, success=success)
        self._log("check", label, owner, roll=roll)
        if challenge:
            self._resolve(success, owner)

    def act(self, pid, action):
        slot = self._slot(pid)
        require(type(action) is dict and type(action.get("op")) is str)
        op = action["op"]
        if op in ("save", "load", "gm", "rules", "paint", "piece", "remove", "resolve", "finish"):
            require(slot == 0, "仅主持人可执行此操作")
        require(not self.over or op in ("save", "load", "chat", "roll", "gm"), "本次冒险已结团")
        if op in ("chat", "roll"):
            audience = slot if flag(action.get("private", False)) else -1
            if "to" in action:
                require(not slot, "玩家只能私信主持人")
                audience = self._slot(action["to"])
            if op == "chat":
                text = clean(action.get("text"), 256, multiline=True)
                self._log("chat", text, slot, audience)
            else:
                label = clean(action.get("label", "掷骰"), 24)
                result = self._roll(action.get("dice"))
                self._log("roll", label, slot, audience, roll=result)
        elif op == "sheet":
            owner = self._owner(slot, action)
            data = action.get("sheet")
            valid = {"name", "role", "hp", "maxHp", "stats", "gear", "notes", "private", "abilities", "percent"}
            require(type(data) is dict and data and data.keys() <= valid, "请检查角色卡内容")
            new = make_sheet({**self.sheets[owner], **data})
            self.sheets[owner].update(new)
            self._log("system", "更新了角色卡。", owner)
        elif op == "rules":
            data = action.get("rules")
            require(type(data) is dict and data and data.keys() <= RULES.keys(), "请检查规则字段")
            new = make_rules({**self.rules, **data})
            require(new["free"] or new["limit"] > self.tide, "潮位上限必须高于当前潮位")
            if not new["free"]:
                self.fog.difference_update(cell(s["x"], s["y"]) for s in SCENES)
            self.rules = new
            self._log("system", "主持人更新了冒险规则。")
        elif op == "gm":
            self.gm_notes = clean(action.get("notes"), 760, True, True)
            self._log("system", "已更新主持人手记。", audience=0)
        elif op == "move":
            owner = self._owner(slot, action)
            x, y = point(action)
            require(cell(x, y) not in self.fog, "请主持人先揭开此格")
            self.sheets[owner].update(x=x, y=y)
        elif op == "import_tokens":
            require(slot == 0, "仅主持人可导入棋子")
            rows = action.get("tokens")
            require(set(action) == {"op", "tokens"} and type(rows) is list and
                    1 <= len(rows) <= 32 - len(self.pieces), "导入后场景棋子总数应在 1 至 32 之间")
            staged = []
            for row in rows:
                require(type(row) is list and len(row) == 4, "棋子数据无效")
                label, x, y, visible = row
                staged.append(dict(id=secrets.token_hex(8), kind="npc", label=clean(label, 16),
                                   x=integer(x, 0, WIDTH - 1), y=integer(y, 0, HEIGHT - 1),
                                   hidden=not flag(visible)))
            self.pieces.extend(staged)
            self._log("system", f"已追加 {len(staged)} 枚场景棋子。请在存档页保存进度。", audience=0)
        elif op == "paint":
            self._paint(action)
        elif op in ("piece", "remove"):
            self._piece(action)
        elif op == "trial_group":
            require(slot == 0, "仅主持人可导入")
            rows = action.get("crew")
            require(set(action) == {"op","v","crew"} and integer(action["v"],1,1))
            require(type(rows) is list and len(rows) == len(self.names), "团员人数不符")
            require(len({n.casefold() for n in self.names}) == len(rows), "重名时请逐人编辑")
            updates = []
            for name, s, row in zip(self.names,self.sheets,rows):
                require(type(row) is list and len(row)==3 and row[0]==name, "请核对昵称和座次")
                updates.append(make_sheet(dict(s,abilities=row[1],percent=row[2])))
            for s, values in zip(self.sheets,updates):
                s.update(values)
            self._log("system", "主持人已导入全团检定数值。")
        elif op == "trial":
            require(set(action) <= {"op","id","stat","notation","private"})
            owner = self._owner(slot, action)
            sheet, dice = self.sheets[owner], self.rules["trial"]
            require(dice != "off" and action.get("notation") == dice, "检定方式已变更")
            audience = slot if flag(action.get("private", True)) else -1
            under = dice == "1d100"
            i = integer(action.get("stat"), 0, 2 if under else 5)
            target = sheet["percent"][i] if under else self.rules["dc"]
            bonus = 0 if under else (sheet["abilities"][i]-10)//2
            label = self.rules["stats"][i] if under else ("力量","敏捷","体质","智力","感知","魅力")[i]
            roll = self._roll(dice)
            score = roll["total"] + bonus
            roll.update(bonus=bonus, score=score, target=target, trial=dice, success=score <= target if under else score >= target)
            self._log("check", label + (" · 百分检定" if under else " · 属性检定"), owner, audience, roll=roll)
        elif op == "check":
            self._check(slot, action)
        elif op == "resolve":
            require(not self.rules["free"], "自由团由主持人决定结局")
            owner = self._owner(slot, action)
            passed = flag(action.get("success"))
            self._log("system", "主持人裁定本幕" + ("通过。" if passed else "未通过。"))
            self._resolve(passed, owner)
        elif op == "finish":
            self._end(flag(action.get("success")), clean(action.get("text"), 240, multiline=True))
        elif op == "save":
            self._save(flag(action.get("fresh", False)))
        elif op == "load":
            self._restore(action.get("key"), action.get("restorePrivate", []))
        else:
            raise ValueError("未知跑团指令")
