# 江月 Web 协议 v0.3

两个端点共用本机 HTTP 端口，要求 `Host` 与 `Origin` 完全匹配。客户端发 UTF-8 JSON 文本，每条不超过 4 KiB，每秒最多 32 条。页面声明 `moonlit.v1` 子协议并允许握手时协商 permessage-deflate，禁用跨消息压缩上下文。旧客户端可省略子协议，继续接收未压缩 JSON。服务端不向外提供远程身份认证。

## 桌游与跑团 /tables

打开 <http://127.0.0.1:8765/>，进入 `state.stage=hall` 时收到 `games` 和可加入的 `rooms`。`rooms` 消息只更新选择在本机展示的房间。房号为字母 J 加五个字母或数字。局内消息只传给对应连接。

| 用户操作 | 字段 |
|---|---|
| 创建 | `{"type":"create","name":"青山","game":"nim","size":2,"options":{"misere":false},"listed":false}` |
| 加入 | `{"type":"join","name":"夜舟","code":"JABCDE"}` |
| 开始或重开 | `{"type":"start","revision":2}` 或 `{"type":"rematch","revision":12}`，只有房主可用 |
| 提交动作 | `{"type":"act","revision":3,"action":{"op":"take","pile":0,"count":1}}` |
| 主动离开 | `{"type":"leave"}` |
| 重连 | `resume` 消息带本标签页收到的 `token`，不可同时在两处使用 |

例中的房号与修订号仅示意。新入座后单独收到 `session`，然后进入 `waiting`、`play` 或 `over`。`state` 里有 `me`、`host`、`game`、`code`、`players`、`match`、`revision` 和经 `view(me)` 过滤的 `position`。动作必须带最新整数修订号，错误、过期或未获准的操作会收到 `error`。断线约 120 秒内可尝试恢复座位。开局后跑团允许中途加入，存档恢复由主持人在房间里发起，授权条件详见[手册](campaign.md)。所有恢复凭据均不应写入日志。

## 新月杀 /ws

新月杀浏览器界面连接同主机的 `/ws`。入口为 <http://127.0.0.1:8765/freekill>。HTTP 页面、静态资源和 WebSocket 共用一个 IPv4 回环监听。每个文本帧包含一个 JSON 对象，客户端帧上限为 4 KiB。浏览器不接触原生大厅、CBOR 会话或 Lua 解释器。

## 连接和房间

连接后收到 `state.stage=lobby`，其中 `modes` 给出可选模式与固定人数，`packs` 给出将池。创建和加入时昵称去空白并按 NFC 归一，长度为 1–12 个可见字符。同一房间不可重名。

| 客户端消息 | 用途与条件 |
|---|---|
| `{"type":"create","name":"江舟","size":5,"mode":"role","pack":"tenyear","free":true}` | 创建房间。`free` 默认关闭，只能在身份局开启。 |
| `{"type":"join","name":"临川","code":"123456"}` | 加入尚未开始且有空位的六位房号。房号是字符串。 |
| `{"type":"start"}` | 仅房主可开局。在线真人保留座位，空位补原版 AI。 |
| `{"type":"leave"}` | 放弃座位。局中由 AI 接替。最后一名真人离开后释放房间。 |
| `{"type":"rematch"}` | 结算后由房主发起，保留真人和房间设置，重新发牌。 |
| `{"type":"resume","token":"<当前标签页的凭证>"}` | 恢复断线座位。一次只允许一个已连接的持有者。 |

新入座时，服务端先对该连接发送 `{"type":"session","token":"…"}`，再发送座位视图。浏览器只将凭证放在本标签页的 `sessionStorage`。重连失败退回大厅，主动退出清除凭证。离线保座约 45 秒，房主主动离开或超时会让位给其余真人。本地不写入对局数据库。

| mode | 人数 | 原版模式 | 入口 |
|---|---:|---|---|
| `role` | 2–8 | `aaa_role_mode` | 标准、十周年、手杀或合并，可选自由点将 |
| `landlord` | 3 | `m_1v2_mode` | 欢乐斗地主 |
| `duo` | 4 | `m_2v2_mode` | 欢乐成双 |
| `brawl` | 3 | `brawl_mode` | 选技大乱斗 |

## 座位视图

`{"type":"state","state":{…}}` 是单人快照。客户端只按最后收到的快照显示。`{"type":"error","message":"…"}` 给出可读原因。非法操作不会切换到下一条询问。

- `stage` 取 `lobby`、`room`、`game` 或 `over`。房间含 `code`、`host`、`me`、`size`、`pack`、`mode`、`free`。
- `turn` 是当前回合的玩家 ID。`round`、`phase`、`deck` 和 `discard` 是轮次、阶段与两个牌堆的数量。`table` 为近四张公开使用或响应的牌，`log` 为按时间排列的最多 60 条公开战报，不是可复播录像。
- `players` 含角色 ID、座次、昵称、在线及人机状态、可见身份、已公开的武将、当前技能、体力与上限、护甲、手牌数量、装备、判定区和体力状态。身份局未明身份显示“未知”。可见标记和牌堆放在 `marks` 和 `piles`，不发原始标记表或未获授权的牌 ID。结算进入 `over` 后提供 `winners` 和 `stats`。
- `hand` 只含本人手牌。`extraCards` 包括询问所需且可见的额外选牌。明看效果受当前询问、目标、区域和原生可见性限制。详情见 [visibility.lua](../server/visibility.lua)。
- `request` 为本人待处理的询问，为空时只需等待。`id` 在每次合法局部修改后变化，`windowId` 在同一条询问内不变。`remainingMs` 是发出视图时的剩余时间，界面按单调时钟倒数，服务端保留最终裁定权。`command` 和 `prompt` 给出类别与提示，`ok`、`cancel` 是可用动作。`choices`、`inline`、`kingdoms`、`arrange` 是可选项目、技能控件、势力及分区。若 `fallback` 为真，需委托上游完成该询问。

## 每次只提交一个操作

```json
{"type":"act","requestId":42,"kind":"card","value":14}
```

这里的 `42` 和 `14` 只用于说明字段，调用时必须使用本席最新回包的值。服务端从连接推导席位。不得提交原始 Lua 回复、其他玩家 ID 作为操作者、任意目标数组、牌组或伤害数值。

| kind | value | 含义 |
|---|---|---|
| `card` | 手牌或允许的额外牌 ID | 选择或撤销一张牌 |
| `target` | 可选目标的玩家 ID | 选择或撤销一名目标 |
| `skill` | 技能 key | 点击当前合法技能 |
| `choice` | 当前选项 key | 候选将、选项、分区、当前可选势力及技能控件共用 |
| `pick` | 武将 key | 当前询问允许自由点将且将池实际可用时选择该武将 |
| `ok` | 省略 | 按引擎的合法性与可行性结果确认 |
| `cancel` | 省略 | 取消当前选择或放弃允许取消的询问 |
| `end` | 省略 | 只在 `PlayCard` 结束出牌阶段 |
| `auto` | 省略 | 将当前询问交给原版 AI 或该询问的默认处理 |

鼠标拖牌先送 `card`，收到同一 `windowId` 的新视图并确认目标可选后才送 `target`，最后仍由使用者确认。多区排牌先发目的区 key，再按顺序发当前可见选项 key。上游要求的数组仅在服务端组装。

服务端区分重赛代次，拒绝旧询问重放。同一秒第 33 条消息触发断开。普通配置最多 4 个新月杀房间和 24 个共用连接，轻量配置分别为 1 和 12。回环、同源和限流只适合可信本机开发。原生客户端和本接口之间没有线协议兼容承诺。
