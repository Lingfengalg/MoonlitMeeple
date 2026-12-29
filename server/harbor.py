# SPDX-License-Identifier: GPL-3.0-or-later
"""江港行商. A finite, open-information merchant game for 2–4 seats."""
from collections import Counter
from copy import deepcopy
from random import Random


PORTS = ("青浦", "砚溪", "丹津", "东屿", "梅埠", "荻湾", "江陵")
GOODS = ("茶", "瓷", "绢", "花茶", "彩瓷", "锦缎")
SHIPS = ("云帆", "归燕")
CAPACITY = (3, 2)
ROUNDS = 12
HUB = 6
SEASONS = "春夏秋冬"


def check(flag, msg):
    if not flag:
        raise ValueError(msg)


def network(ports):
    return (9 if ports >= 7 else 5 if ports >= 5 else 2 if ports >= 3 else 0)


class Harbor:
    """Orders contain only player choices. All routes, wares and transfers are recomputed."""

    def __init__(self, players, host, options, seed=None):
        n = len(players)
        ids = [p["id"] for p in players]
        check(2 <= n <= 4 and all(type(x) is int for x in ids)
              and set(ids) == set(range(1, n+1)), "江港行商需要 2 至 4 个连续座位")
        check(type(host) is int and host in ids and isinstance(options, dict)
              and not options, "房主或开局设置无效")
        self.n, self.rng = n, Random(seed)
        self.seats = list(range(1, n+1))
        self.traders = {pid: dict(cash=10, fame=0, sales=[], fulfilled=0, retired=False,
                                  boats=[dict(port=HUB, cargo=[0]), dict(port=HUB, cargo=[])])
                        for pid in self.seats}
        self.stock = [3]*HUB
        self.workshops = [0]*HUB
        self.sold = [[0]*3 for _ in PORTS]
        self.round, self.queue, self.turn = 1, self.seats.copy(), 1
        self.over, self.winner = False, 0
        self.counter = 0
        self.orders = []
        for k in range(3):
            self.orders.append(self._request(k))
        self.last = None
        self.message = "春汛开市，首船已载一箱茶"
        self.history = [self.message]

    @property
    def season(self):
        return (self.round-1)//3

    @property
    def tide(self):
        return 1 if self.season in (0, 2) else -1

    def routes(self, source):
        # The capital is a free ferry hub. Upstream travel and the shortcut cost a coin.
        if source == HUB:
            return {i: 0 for i in range(7)}
        return {source: 0, HUB: 0, (source + self.tide) % 6: 0,
                (source - self.tide) % 6: 1, (source + 2*self.tide) % 6: 1}

    def favored(self, p):
        return (p+1+self.season % 2) % 3 if p != HUB else self.season % 3

    def price(self, p, g):
        raw = g % 3
        price = 6 if p == HUB else 5
        if self.favored(p) == raw:
            price += 3
        return max(3, price-2*self.sold[p][raw]) + (3 if g >= 3 else 0)

    def _request(self, kind):
        booked = {o["port"] for o in self.orders}
        possible = [p for p in range(7) if p not in booked]
        if not self.counter:
            possible = [1, 2, 4, 5]
        port = self.rng.choice(possible)
        goods = [i for i in range(3) if port == HUB or i != port % 3]
        if not self.counter:
            need = [0]
        elif kind == 0:
            need = [self.rng.choice(goods)]
        elif kind == 1:
            need = sorted(self.rng.sample(goods, 2))
        else:
            need = [self.rng.choice(goods)]*2
        self.counter += 1
        return dict(id=self.counter, port=port, need=need, born=self.round, kind=kind,
                    cash=7*len(need), fame=(3, 5, 6)[kind])

    def _bounty(self, order):
        return min(2, (self.round-order["born"])//3)

    @staticmethod
    def _load(cargo, need):
        used = []
        for good in need:
            available = next((q for q in (good+3, good) if cargo.count(q) > used.count(q)), None)
            if available is None:
                return None
            used.append(available)
        return used

    def _score(self, pid):
        t = self.traders[pid]
        wealth = t["cash"]//4
        workshops = 3*self.workshops.count(pid)
        trade = network(len(t["sales"]))
        return dict(fame=t["fame"], wealth=wealth, shops=workshops, network=trade,
                    total=t["fame"]+wealth+workshops+trade)

    def _choices(self, pid):
        if self.over or self.turn != pid:
            return []
        t = self.traders[pid]
        choices = []
        for s, boat in enumerate(t["boats"]):
            cargo = boat["cargo"]
            for p, fare in self.routes(boat["port"]).items():
                owner = self.workshops[p] if p != HUB else 0
                toll = int(owner not in (0, pid))

                def add(op, label, cost=0, cash=0, fame=0, **extra):
                    due = 0 if op == "rest" else toll
                    spent = cost+due+fare
                    if spent <= t["cash"]:
                        action = dict(op=op, ship=s, to=p, **extra)
                        choices.append(dict(act=action, label=label, cost=spent, cash=cash,
                                            fame=fame, fare=fare, toll=due))

                if p != HUB:
                    resource = p % 3
                    for qty in range(1, min(2, self.stock[p], CAPACITY[s]-len(cargo))+1):
                        # The last crate in a port costs four, the first two when fully stocked.
                        cost = sum(5-self.stock[p]+i for i in range(qty))
                        add("buy", f"进{GOODS[resource]} ×{qty}", cost=cost, qty=qty)
                    if owner == 0 and self.workshops.count(pid) < 2:
                        add("build", "建工坊", cost=7)
                for good in sorted(set(cargo)):
                    if p == HUB or good % 3 != p % 3:
                        first = int(good % 3 == self.favored(p) and self.sold[p][good % 3] == 0)
                        add("sell", "售"+GOODS[good], cash=self.price(p, good),
                            fame=2*first+3*int(good >= 3), good=good)
                    if good < 3 and (owner or p == HUB):
                        add("craft", "制"+GOODS[good+3], cost=2 if p == HUB else 0, fame=int(owner == pid), good=good)
                for order in self.orders:
                    if p != order["port"]:
                        continue
                    used = self._load(cargo, order["need"])
                    if used is not None:
                        refined = sum(g >= 3 for g in used)
                        add("deliver", "交契 · "+"".join(GOODS[g] for g in used),
                            cash=order["cash"]+3*refined, fame=order["fame"]+self._bounty(order)+2*refined,
                            order=order["id"])
                add("rest", "歇船" if p == boat["port"] else "捎客",
                    cash=2 if p == boat["port"] else 1)
        return choices

    def _advice(self, pid, choices):
        """Deterministic public-information estimate, shared by first-time players and bots."""
        t = self.traders[pid]
        remaining = ROUNDS-self.round

        def value(item):
            a = item["act"]
            p, op = a["to"], a["op"]
            cargo = t["boats"][a["ship"]]["cargo"]
            score = (item["cash"]-item["cost"])*0.28 + item["fame"]
            if op in {"sell", "deliver"}:
                count = len(t["sales"])
                if p not in t["sales"]:
                    score += network(count+1)-network(count)+0.65
                if op == "deliver":
                    score += .8
                elif remaining and item["fame"] == 0 and t["cash"] >= 3:
                    score -= .7
            if op == "build":
                score += 3 + .3*(4-self.season) + .18*remaining*min(3, self.n)
                if t["cash"]-item["cost"] < 3:
                    score -= 1.8
                if self.stock[p]:
                    score += .2
            if op == "craft":
                score += 4.05 if remaining else -3
                if any(a["good"] in o["need"] and o["port"] in self.routes(p) for o in self.orders):
                    score += 1
            if op == "buy":
                if not remaining:
                    return -99
                goods = Counter(g % 3 for g in cargo)
                goods[p % 3] += a["qty"]
                score += 2.8 + min(remaining-1, 1)*(a["qty"]-1)*.95
                bonus = 0
                for o in self.orders:
                    if p % 3 not in o["need"]:
                        continue
                    ready = not (Counter(o["need"]) - goods)
                    direct = o["port"] in self.routes(p)
                    bonus = max(bonus, (2.5 if ready else 1.2) + .5*direct + .4*o["kind"])
                score += bonus
                if cargo and not bonus:
                    score -= 1.6
            if op == "rest" and remaining:
                for o in self.orders:
                    if (o["port"] in self.routes(p) and self._load(cargo, o["need"])
                            and o["port"] not in self.routes(t["boats"][a["ship"]]["port"])):
                        score += 3
                        break
            if remaining == 0:
                score += (t["cash"]+item["cash"]-item["cost"])//4 - t["cash"]//4
            return score

        return max(range(len(choices)), key=lambda i: value(choices[i]))

    def bot_action(self):
        check(not self.over, "已收市")
        choices = self._choices(self.turn)
        return choices[self._advice(self.turn, choices)]["act"]

    def view(self, pid):
        check(type(pid) is int and pid in self.traders, "无此座位")
        choices = self._choices(pid)
        traders = [dict(id=i, **t, score=self._score(i),
                        routes=[sorted(self.routes(b["port"])) for b in t["boats"]])
                   for i, t in self.traders.items()]
        ports = [dict(name=name, stock=self.stock[i] if i != HUB else 0,
                      owner=self.workshops[i] if i != HUB else 0, favored=self.favored(i),
                      prices=[self.price(i, g) if i == HUB or g != i % 3 else 0 for g in range(3)])
                 for i, name in enumerate(PORTS)]
        return deepcopy(dict(turn=self.turn, over=self.over, winner=self.winner, message=self.message,
                             round=self.round, rounds=ROUNDS, season=SEASONS[self.season], tide=self.tide,
                             queue=self.queue, ports=ports, traders=traders, last=self.last,
                             goods=GOODS, ships=SHIPS, capacity=CAPACITY, history=self.history[-50:],
                             orders=[dict(o, bonus=self._bounty(o)) for o in self.orders], choices=choices,
                             suggest=self._advice(pid, choices) if choices else None))

    def _finish(self, unopposed=False):
        self.over = True
        self.queue.clear()
        active = [i for i in self.seats if not self.traders[i]["retired"]]
        high = max(self._score(i)["total"] for i in active)
        best = [i for i in active if self._score(i)["total"] == high]
        self.winner = best[0] if len(best) == 1 else 0
        self.message = ("其余商号已退市" if unopposed else "冬市封账") + (
            f"，{self.winner} 号商号胜出" if self.winner else "，同分商号并列第一")
        self.history.append(self.message)

    def _advance(self):
        if not self.queue:
            if self.round % 3 == 0:
                for owner in self.workshops:
                    if owner:
                        self.traders[owner]["cash"] += 1
                self.history.append(SEASONS[self.season]+"末，每座工坊入账 1 钱")
            if self.round == ROUNDS:
                return self._finish()
            self.round += 1
            if self.round % 3 == 1:
                self.sold = [[0]*3 for _ in PORTS]
                self.history.append(SEASONS[self.season]+"季换潮，港口售价重置")
            self.stock = [min(3, n+1+int(owner != 0)) for n, owner in zip(self.stock, self.workshops)]
            first = (self.round-1) % self.n
            self.queue = [i for i in self.seats[first:]+self.seats[:first]
                          if not self.traders[i]["retired"]]
        self.turn = self.queue[0]

    def act(self, pid, action):
        check(not self.over, "已收市")
        check(type(pid) is int and pid in self.traders and not self.traders[pid]["retired"], "座位无效")
        check(type(action) is dict and type(action.get("op")) is str, "无效船令")
        trader = self.traders[pid]
        if action == {"op": "resign"}:
            trader["retired"] = True
            self.workshops = [0 if owner == pid else owner for owner in self.workshops]
            if pid in self.queue:
                self.queue.remove(pid)
            self.message = f"{pid} 号商号退市"
            self.history.append(self.message)
            if sum(not t["retired"] for t in self.traders.values()) == 1:
                return self._finish(True)
            return self._advance()
        check(self.turn == pid, "还没轮到你下令")
        check(all(type(v) is int for k, v in action.items() if k != "op"), "船令参数应为整数")
        item = next((c for c in self._choices(pid) if c["act"] == action), None)
        check(item is not None, "船令无效，请检查航线、存货、货舱和余钱")
        a = item["act"]
        p, op, s = a["to"], a["op"], a["ship"]
        boat = trader["boats"][s]
        origin, cargo = boat["port"], boat["cargo"]
        boat["port"] = p
        trader["cash"] += item["cash"]-item["cost"]
        trader["fame"] += item["fame"]
        if item["toll"]:
            self.traders[self.workshops[p]]["cash"] += item["toll"]
        if op == "buy":
            self.stock[p] -= a["qty"]
            cargo.extend([p % 3]*a["qty"])
        elif op == "sell":
            cargo.remove(a["good"])
            self.sold[p][a["good"] % 3] += 1
        elif op == "craft":
            cargo[cargo.index(a["good"])] += 3
        elif op == "build":
            self.workshops[p] = pid
        elif op == "deliver":
            order = next(o for o in self.orders if o["id"] == a["order"])
            for good in self._load(cargo, order["need"]):
                cargo.remove(good)
            trader["fulfilled"] += 1
            self.orders[self.orders.index(order)] = self._request(order["kind"])
        if op in ("sell", "deliver") and p not in trader["sales"]:
            trader["sales"].append(p)
        self.last = dict(pid=pid, origin=origin, to=p, op=op, ship=s,
                         balance=item["cash"]-item["cost"], fame=item["fame"], label=item["label"])
        self.message = f"{pid} 号 · {SHIPS[s]}在{PORTS[p]}{item['label']}，{self.last['balance']:+d} 钱"
        if item["fame"]:
            self.message += f"，+{item['fame']} 声望"
        self.history.append(f"{self.round} 轮 · {self.message}")
        self.queue.pop(0)
        self._advance()
