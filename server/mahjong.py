# SPDX-License-Identifier: GPL-3.0-or-later
"""Four-seat traditional mahjong, one dealer rotation and local point scoring.

Only act() mutates play. A claim is not committed until higher priorities clear.
The same legal actions and seat-local recommendation drive people and companions.
"""
from collections import Counter
from copy import deepcopy
from functools import lru_cache
import random


PLAYERS = (1, 2, 3, 4)
FACES = tuple(range(34))
TERMINALS = frozenset((0, 8, 9, 17, 18, 26, *range(27, 34)))
SUITS = ((0, 9), (9, 18), (18, 27), (27, 34))
LABELS = tuple(n + suit for suit in "万筒条" for n in "一二三四五六七八九") + tuple("东南西北中发白")
WIN_VALUES = {"平和": 1, "七对": 2, "十三幺": 4}
PRIORITY = {"hu": 3, "peng": 2, "gang": 2, "chi": 1}
KONG_NAMES = {"gang": "明杠", "an": "暗杠", "add": "加杠"}


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def after(pid, steps=1):
    return (pid - 1 + steps) % 4 + 1


def counts(tiles):
    result = [0] * 34
    for t in tiles:
        result[t] += 1
    return result


@lru_cache(maxsize=8192)
def _groups(row, suits):
    """Exact cover of a single suit without a pair. Honors cannot run."""
    i = next((n for n, v in enumerate(row) if v), None)
    if i is None:
        return True
    work = list(row)
    if work[i] >= 3:
        work[i] -= 3
        if _groups(tuple(work), suits):
            return True
        work[i] += 3
    if suits and i + 2 < len(work) and work[i + 1] and work[i + 2]:
        for n in range(i, i + 3):
            work[n] -= 1
        return _groups(tuple(work), suits)
    return False


@lru_cache(maxsize=8192)
def _with_pair(row, suits):
    for i, v in enumerate(row):
        if v >= 2 and _groups(row[:i] + (v - 2,) + row[i + 1:], suits):
            return True
    return False


def _shape(row, exposed):
    if not exposed:
        if row.count(2) == 7:
            return "七对"
        if all(row[i] for i in TERMINALS) and sum(row[i] for i in TERMINALS) == 14:
            return "十三幺"
    pair = False
    for a, b in SUITS:
        ranks = tuple(row[a:b])
        mod = sum(ranks) % 3
        if mod == 2 and not pair:
            if not _with_pair(ranks, a != 27):
                return None
            pair = True
        elif mod or not _groups(ranks, a != 27):
            return None
    return "平和" if pair else None


def winning(tiles, exposed=0):
    """Return the scoring pattern for a complete concealed part, or None."""
    if (type(exposed) is not int or not 0 <= exposed <= 4 or len(tiles) != 14 - 3 * exposed
            or any(type(t) is not int or not 0 <= t < 34 for t in tiles)):
        return None
    row = counts(tiles)
    return _shape(row, exposed) if max(row) <= 4 else None


@lru_cache(maxsize=4096)
def listening(tiles, meld_tiles=()):
    """Matching faces, ignoring other players' unknown hands and wall order.

    Include own melds in the four-copy bound, even if a kong hides all four.
    Visible discards can make a structurally valid wait unavailable in play.
    """
    if not 0 <= len(tiles) <= 13 or len(tiles) % 3 != 1:
        return ()
    exposed = (13 - len(tiles)) // 3
    row = counts(tiles)
    taken = counts(tiles + meld_tiles)
    waits = []
    for t in FACES:
        if taken[t] == 4:
            continue
        row[t] += 1
        if _shape(row, exposed):
            waits.append(t)
        row[t] -= 1
    return tuple(waits)


@lru_cache(maxsize=8192)
def _progress(row, suits):
    """Small, deterministic shape heuristic. It never inspects an opponent."""
    i = next((n for n, v in enumerate(row) if v), None)
    if i is None:
        return 0
    work = list(row)

    def use(*indices):
        for idx in indices:
            work[idx] -= 1
        result = _progress(tuple(work), suits)
        for idx in indices:
            work[idx] += 1
        return result

    score = use(i)
    if row[i] >= 3:
        score = max(score, 16 + use(i, i, i))
    if row[i] >= 2:
        score = max(score, 8 + use(i, i))
    if suits and i + 1 < 9 and row[i+1]:
        score = max(score, (5 if i in (0, 7) else 7) + use(i, i+1))
        if i + 2 < 9 and row[i+2]:
            score = max(score, 16 + use(i, i+1, i+2))
    if suits and i + 2 < 9 and row[i+2]:
        score = max(score, 5 + use(i, i+2))
    return score


def potential(tiles):
    row = counts(tiles)
    return sum(_progress(tuple(row[a:b]), a != 27) for a, b in SUITS)


def without(tiles, items):
    rest = list(tiles)
    for t in items:
        rest.remove(t)
    return rest


def takes(action, tile):
    if action["op"] == "chi":
        return [v for v in range(action["start"], action["start"] + 3) if v != tile]
    return [tile] * (3 if action["op"] == "gang" else 2)


class Mahjong:
    def __init__(self, players, host, options, seed=None):
        require(type(players) is list and all(type(p) is dict and type(p.get("id")) is int for p in players)
                and [p["id"] for p in players] == list(PLAYERS), "四人麻将需要四席")
        require(type(host) is int and host in PLAYERS and options == {}, "请使用默认四人规则")
        self.host = host
        self.rng = random.Random(seed) if seed is not None else random.SystemRandom()
        self.over, self.winner, self.winners = False, 0, []
        self.scores, self.settlements = [0] * 4, []
        self.round, self.ply = 0, 0
        self._deal()
        self._prepare()

    def _note(self, text):
        self.log.append(text)
        self.log = self.log[-32:]

    def _deal(self):
        self.round += 1
        self.dealer = after(self.host, self.round - 1)
        self.start_scores = self.scores.copy()
        self.wall = list(FACES) * 4
        self.rng.shuffle(self.wall)
        self.hands = {i: [] for i in PLAYERS}
        self.melds = {i: [] for i in PLAYERS}
        self.rivers = {i: [] for i in PLAYERS}
        self.ready, self.kongs = set(), []
        self.pending, self._best, self._todo = None, None, []
        self.drawn = self.last = None
        self.log = [f"第 {self.round} 局 · {self.dealer} 号坐庄"]
        for size in (4, 4, 4, 1):
            for n in range(4):
                self.hands[after(self.dealer, n)].extend(self.wall.pop() for _ in range(size))
        for tiles in self.hands.values():
            tiles.sort()
        self._draw(self.dealer)

    def _draw(self, pid, supplement=False):
        if not self.wall:
            self._finish("draw")
            return
        self.drawn = self.wall.pop(0 if supplement else -1)
        self.hands[pid].append(self.drawn)
        self.hands[pid].sort()
        self.phase, self.turn = "discard", pid

    def _own_melds(self, pid):
        return tuple(t for group in self.melds[pid] for t in group["tiles"])

    def _waits(self, pid):
        return listening(tuple(self.hands[pid]), self._own_melds(pid))

    def _discard_options(self, pid):
        hand = self.hands[pid]
        choices = []
        if self.drawn is not None and winning(hand, len(self.melds[pid])):
            choices.append(dict(op="hu"))
        if pid in self.ready:
            return choices + [dict(op="discard", tile=self.drawn)]
        if self.drawn is not None and self.wall:
            for t, n in Counter(hand).items():
                if n == 4:
                    choices.append(dict(op="an", tile=t))
            for meld in self.melds[pid]:
                if meld["kind"] == "peng" and meld["tile"] in hand:
                    choices.append(dict(op="add", tile=meld["tile"]))
        attached = self._own_melds(pid)
        for t in sorted(set(hand)):
            choices.append(dict(op="discard", tile=t))
            waits = listening(tuple(without(hand, [t])), attached)
            if waits:
                self.listen[str(t)] = list(waits)
                if self.wall:
                    choices.append(dict(op="ting", tile=t))
        return choices

    def _prepare(self):
        self.listen = {}
        if self.phase == "discard":
            self.legal = self._discard_options(self.turn)
        elif self.phase in ("claim", "rob"):
            self.legal = self._claims
        elif self.phase == "summary":
            self.legal = [dict(op="next")]
        else:
            self.legal = []
        self.suggested = self._recommend() if self.legal else None

    def _responses(self, pid, owner, tile, rob):
        options = []
        hand = self.hands[pid]
        if winning([*hand, tile], len(self.melds[pid])):
            options.append(dict(op="hu"))
        if not rob and pid not in self.ready and self.wall:
            if hand.count(tile) == 3:
                options.append(dict(op="gang"))
            if hand.count(tile) >= 2:
                options.append(dict(op="peng"))
            if pid == after(owner) and tile < 27:
                for start in range(tile - 2, tile + 1):
                    if start // 9 != tile // 9 or (start + 2) // 9 != tile // 9:
                        continue
                    if all(t == tile or t in hand for t in range(start, start + 3)):
                        options.append(dict(op="chi", start=start))
        return options

    def _offer(self, owner, tile, rob=False):
        self.drawn = None
        self.pending = dict(by=owner, tile=tile, rob=rob)
        self.last = dict(kind="add" if rob else "discard", by=owner, tile=tile)
        self._best, self._todo = None, []
        for distance in (1, 2, 3):
            pid = after(owner, distance)
            choices = self._responses(pid, owner, tile, rob)
            if choices:
                self._todo.append((pid, choices))
        # Stable order retains distance from discarder when priorities tie.
        self._todo.sort(key=lambda pair: -PRIORITY[pair[1][0]["op"]])
        self._resolve()

    def _rank(self, pid, option):
        return PRIORITY[option["op"]], -((pid - self.pending["by"]) % 4)

    def _resolve(self):
        req = self.pending
        while self._todo:
            pid, choices = self._todo.pop(0)
            if self._best:
                floor = self._rank(*self._best)
                choices = [a for a in choices if self._rank(pid, a) > floor]
            if choices:
                self.turn = pid
                self.phase = "rob" if req["rob"] else "claim"
                self._claims = [*choices, dict(op="pass")]
                return
        owner, tile = req["by"], req["tile"]
        self.pending = None
        if self._best:
            pid, action = self._best
            self._best = None
            if action["op"] == "hu":
                if req["rob"]:
                    # The original pung stays intact. The robbed tile now
                    # belongs to the source's public discards, counted once.
                    self.hands[owner].remove(tile)
                    self.rivers[owner].append(tile)
                self._finish("rob" if req["rob"] else "ron", pid, owner, tile)
            else:
                self._meld(pid, action, owner, tile)
        elif req["rob"]:
            self._complete_add(owner, tile)
        else:
            self._draw(after(owner))

    def _meld(self, pid, action, owner, tile):
        kind = action["op"]
        use = takes(action, tile)
        self.hands[pid] = without(self.hands[pid], use)
        self.rivers[owner].pop()
        self.melds[pid].append(dict(kind=kind, tiles=sorted([*use, tile]), source=owner, tile=tile))
        self.last = dict(kind=kind, by=pid, tile=tile, source=owner)
        if kind == "gang":
            self._kong(pid, owner, tile, kind)
        else:
            label = "吃" if kind == "chi" else "碰"
            self._note(f"{pid} 号{label} {owner} 号的{LABELS[tile]}")
            self.turn, self.phase, self.drawn = pid, "discard", None

    def _complete_add(self, pid, tile):
        self.hands[pid].remove(tile)
        group = next(g for g in self.melds[pid] if g["kind"] == "peng" and g["tile"] == tile)
        group["kind"] = "add"
        group["tiles"].append(tile)
        self._kong(pid, 0, tile, "add")

    def _pay(self, winner, source, amount):
        for p in PLAYERS:
            if p != winner and (p == source or not source):
                self.scores[p - 1] -= amount
                self.scores[winner - 1] += amount

    def _kong(self, pid, source, tile, kind):
        value = {"gang": 3, "an": 2, "add": 1}[kind]
        self._pay(pid, source, value)
        amount = value if source else value * 3
        event = dict(kind=kind, by=pid, source=source, amount=amount)
        if kind != "an":
            event["tile"] = tile
        self.kongs.append(event)
        self.last = event.copy()
        label = KONG_NAMES[kind] + (LABELS[tile] if kind != "an" else "")
        self._note(f"{pid} 号{label} · +{amount} 分 · 补牌")
        self._draw(pid, supplement=True)

    def _finish(self, kind, pid=0, source=0, tile=None):
        title = {"draw": "荒牌流局", "self": "自摸", "ron": "点和", "rob": "抢杠和"}[kind]
        value, shape = 0, ""
        if pid:
            tiles = list(self.hands[pid])
            if source:
                tiles.append(tile)
            shape = winning(tiles, len(self.melds[pid]))
            value = WIN_VALUES[shape]
            self._pay(pid, source, value)
            self._note(f"{pid} 号{title} · {LABELS[tile]} · {shape}")
            self.last = dict(kind=kind, by=pid, tile=tile, source=source)
        else:
            self._note("牌墙已空，荒牌流局。保留本局杠分。")
        result = dict(round=self.round, dealer=self.dealer, kind=kind, title=title, winner=pid,
                      source=source, tile=tile, shape=shape, base=value, scores=self.scores.copy(),
                      delta=[x - y for x, y in zip(self.scores, self.start_scores)],
                      kongs=deepcopy(self.kongs))
        self.settlements.append(result)
        self.drawn = None
        if self.round == 4:
            self.over, self.phase, self.turn = True, "over", 0
            self.winners = [p for p in PLAYERS if self.scores[p-1] == max(self.scores)]
            self.winner = self.winners[0] if len(self.winners) == 1 else 0
        else:
            self.phase, self.turn = "summary", self.host

    def _recommend(self):
        """Use only legal commands, public tiles and this seat's private hand."""
        pid = self.turn
        choices = self.legal
        if len(choices) == 1 or choices[0]["op"] == "hu":
            return choices[0]
        hand = self.hands[pid]
        if self.phase in ("claim", "rob"):
            best, quality = choices[-1], potential(hand) + 1
            if self._waits(pid):
                return best
            for option in choices[:-1]:
                if option["op"] == "gang":
                    return option
                rest = without(hand, takes(option, self.pending["tile"]))
                score = 16 + max(potential(without(rest, [v])) for v in set(rest))
                if score > quality:
                    quality, best = score, option
            return best
        other_visible = Counter(t for river in self.rivers.values() for t in river)
        for who, groups in self.melds.items():
            for group in groups:
                if who == pid or group["kind"] != "an":
                    other_visible.update(group["tiles"])
        other_visible.update(hand)
        if self.listen:
            def outs(action):
                return sum(4 - other_visible[t] for t in self.listen.get(str(action["tile"]), []))
            waiting = [a for a in choices if a["op"] == "ting" and outs(a)]
            if waiting:
                return max(waiting, key=outs)
        for a in choices:
            if a["op"] in ("an", "add"):
                return a

        def weight(action):
            t = action["tile"]
            edge = 5 if t >= 27 else abs(4 - (t % 9))
            return potential(without(hand, [t])), edge, other_visible[t], t
        return max((a for a in choices if a["op"] == "discard"), key=weight)

    def act(self, pid, action):
        require(not self.over, "本圈已结束")
        require(type(pid) is int and pid == self.turn, "请等待自己的回合或应答")
        require(type(action) is dict and type(action.get("op")) is str and
                all(type(v) in (int, str) for v in action.values()) and action in self.legal,
                "此时不能这样操作，请按当前牌面选择")
        op = action["op"]
        if self.phase in ("claim", "rob"):
            if op != "pass":
                self._best = (pid, action.copy())
            self._resolve()
        elif op in ("discard", "ting"):
            tile = action["tile"]
            if op == "ting":
                self.ready.add(pid)
            self.hands[pid].remove(tile)
            self.rivers[pid].append(tile)
            label = "报听 · 打" if op == "ting" else "打"
            self._note(f"{pid} 号{label}出{LABELS[tile]}")
            self._offer(pid, tile)
        elif op == "hu":
            self._finish("self", pid, 0, self.drawn)
        elif op == "an":
            tile = action["tile"]
            self.hands[pid] = without(self.hands[pid], [tile] * 4)
            self.melds[pid].append(dict(kind="an", tiles=[tile] * 4, source=0, tile=tile))
            self._kong(pid, 0, tile, "an")
        elif op == "add":
            self._offer(pid, action["tile"], rob=True)
        elif op == "next":
            self._deal()
        self.ply += 1
        self._prepare()

    def bot_action(self):
        require(not self.over, "本圈已结束")
        return self.suggested.copy()

    def view(self, pid):
        require(type(pid) is int and pid in PLAYERS, "席位无效")
        seats = []
        for p in PLAYERS:
            groups = [{ "kind": "an" } if p != pid and g["kind"] == "an" else g
                      for g in self.melds[p]]
            seats.append(dict(id=p, wind="东南西北"[(p-self.dealer) % 4],
                              score=self.scores[p-1], count=len(self.hands[p]), ready=p in self.ready,
                              river=self.rivers[p], melds=groups))
        active = self.turn == pid
        hand = self.hands[pid]
        drawn = self.drawn if active and self.phase == "discard" else None
        waits = []
        if self.phase not in ("summary", "over"):
            if len(hand) % 3 == 1:
                waits = list(self._waits(pid))
            elif drawn is not None:
                waits = list(listening(tuple(without(hand, [drawn])), self._own_melds(pid)))
        return deepcopy(dict(
            turn=self.turn, round=self.round, dealer=self.dealer, phase=self.phase, ply=self.ply,
            wallLeft=len(self.wall), over=self.over, winner=self.winner, winners=self.winners,
            seats=seats, scores=self.scores, settlements=self.settlements, history=self.log[-20:],
            hand=hand, drawn=drawn, last=self.last, waits=waits, listen=self.listen if active else {},
            legal=self.legal if active else [], suggested=self.suggested if active else None,
        ))
