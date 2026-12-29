# 给江月加一桌游戏

欢迎通过 Pull Request 投稿。第一个 PR 建议只接入一款能从开桌玩到结算的游戏。可以是原创、传统玩法的自主实现，或有明确许可的扩展。请写清版本、人数、胜负条件、没有覆盖的变体与来源。

## 从最小的例子开始

先读 [尼姆规则](docs/nim.md)，依次看 [服务端](server/nim.py)、[浏览器](web/nim.js)、[样式](web/nim.css)、[单测](tests/test_nim.py) 和 [两人实战](tests/nim.mjs)。有暗牌可参考[黑桃牌](server/spades.py)。自选开局参数可参考 `web/games.json` 中的 `nim` 和 `spades`。

1. 新建 `server/<id>.py`，实现 [Adapter](server/registry.py)。在同一注册表显式导入类并将它加入 `ENGINES`。不需要改消息循环。只有经维护者合并的代码才能运行。该机制不会沙箱隔离 Python。
2. 在 [游戏目录](web/games.json) 的 `games` 下添加同名键。ID 以小写字母开头，仅使用小写字母、数字和下划线，最长 32 位。目录版本为 1。服务启动时校验注册项与元数据一一对应。
3. 新建 `web/<id>.js`、`web/<id>.css`。大厅在进入房间并开局后才装载。可在 [atelier.js](web/atelier.js) 增加少量 Canvas 封面绘制代码，未指定时有通用封面。不同游戏共用页面，CSS 选择器必须限定在游戏根节点或独有前缀内。
4. 在 `tests/test_<id>.py` 写规则与异常测试，在 `tests/<id>.mjs` 用 [tablekit](tests/tablekit.mjs) 跑两位独立玩家。补充 `docs/<id>.md`，列出操作步骤、验收命令和素材依据。新增的原创代码可采用 `SPDX-License-Identifier: GPL-3.0-or-later`。
5. 对应到榜单的已验收游戏，才填写目录中的 `rank` 与 [榜单](web/rankings.json) 中的 `game`、`reason`。保持原 BGG ID 和名次并更新目录版本。原创或未上榜游戏直接进入大厅，省略 `rank`。

## 目录字段

| 键 | 约定 |
|---|---|
| `title`、`description`、`category`、`tag` | 各 1–100 个字符。分类自动加入筛选栏。描述要让新玩家看懂目标。 |
| `seats`、`suggested` | 最小和最大人数，范围 1–8。建议人数可选，默认为最小人数。 |
| `help` | 1–8 段原创短说明，每段最多 360 字。 |
| `delay` | 可选的陪练展示间隔，单位秒，范围 0.1–5。 |
| `client` | 共享渲染模块时才需要，默认为游戏 ID。不得填路径或 URL。 |
| `options` | 最多 6 个具名设置。每项有 `label`、按钮测试名 `control`、`default` 和 `choices`。每个选择为值和文字组成的两元素数组。所有值与默认值同类型，布尔、整数、短字符串三选一。 |

## 服务端和客户端如何分工

`Game(players, host, options, *, seed=None)` 收到从 1 开始的座位、房主编号、已校验选项和可选测试种子。每名玩家仅公开 `id/name/bot/online`。按房间创建状态，禁止全局手牌、共享随机状态或阻塞网络操作。普通对局应让 `seed=None` 产生新开局。

- `view(pid)` 返回可序列化的独立字典。先按席位过滤暗牌、私聊、未揭示区域、操作候选，再交给房间。不得把全量信息发给浏览器后用 CSS 隐藏。
- `act(pid, action)` 只接收服务端认定的操作者。验证阶段、回合、字段集合、类型、数值范围及规则。恢复旧界面、重复点击或非法操作应拒绝，且状态不变。拒绝用 `ValueError`，消息只包含可公开的反馈。
- `turn` 是当前操作者的数字席位，`over` 标记终局。`bot_action()` 用当前席获准知道的信息提出一个合法动作。陪练和真人经过同一个 `act`，房间统一负责计时、重连、离席接替和再来一局。跑团有独立的 GM 权限与中途加入逻辑。
- 客户端导出 `render(root, state, send)`。`state.position` 是本人局面，`state.me`、`state.players` 和 `state.stage` 提供上下文。以 `send({op:'take',pile:0,count:1})` 这类意图提交操作，宿主附加版本号。等下一次渲染确认结果。文本用 `textContent`，不得拼接用户 HTML。动画应可跳过并尊重减少动态效果设置。
- 展示模块不得自行开 WebSocket、请求外站、载入远程模块或执行导入的脚本。避免常驻计时器和重复的全局监听器。服务器本地执行规则。对局过程中无需上报动画帧、指针位置或整份存档。

## 一次可复核的 PR

按 [README](README.md) 准备虚拟环境。下面以项目环境中的 `python` 和已安装 Playwright 的 `node` 为例。先在没有真实存档和私人会话的独立工作副本检查贡献。

```sh
python -I -B tests/bundle.py
python -B -m tools.check_game nim --play --seed 1234
python -B -m tools.check_game all
python -B -m tools.offline
python -B -m tools.regression
python -B -E -s start.py --port 8766 --seed 1234 --pace 0.15
```

另开终端运行 `node tests/nim.mjs 8766`，把命令里的 `nim` 换成所加游戏。再运行 `node tests/tables_protocol.mjs 8766` 及 `node tests/bandwidth.mjs 8766 --opening`。使用 `python -B start.py --port 8766 --stop` 平稳停止测试实例。

自检输出的 `jsCss` 和 `gzip` 包含同目录的静态导入。`first`、`peak` 按单席 JSON 字节计。`bytesAcrossViews` 是所有席位观察到的未压缩局面字节之和，未含传输封装。命令仅打印汇总。`--play` 让默认玩法的陪练打到自然结束，默认 3,000 步上限可用 `--limit` 指定。跑团需要真人主持，请用 `node tests/fullrooms.mjs 8766 campaign`。

**投稿预算**　单游戏入口及其本地依赖 JS 与 CSS 原始合计不超过 128 KiB，开局单席局面不超过 16 KiB，首个动作后不超过 32 KiB，客户端单条消息上限 4 KiB。将历史记录、轨迹点和聊天记录限定长度。静态计量用于发现体积回退，真实传输另以浏览器测量。首屏与重访标准见[小型主机说明](docs/hosting.md)。

在 PR 中附上完整一局结果、越权或失败边界、匿名桌面与窄屏截图、固定种子、运行环境和体积数据。新增运行依赖需说明必要性、许可、精确版本和受支持平台的包哈希。请在本地运行 `python -B -m tools.pr_check`，它会依次检查来源、资源预算、离线规则、原版兼容性和所有 JS 语法，需安装 Node.js。浏览器实战仍须单独验证。仓库提供[示例检查配置](docs/ci-example.yml)，没有启用云端 Actions。

保留第三方文件原始声明，在 [NOTICE](NOTICE.md) 记录出处、版本、授权范围和修改。不要提交来历不明的书页、商业画作、商标、配乐、配音、访问密钥、真实玩家信息、恢复码或私人测试材料。若有歧义，先提交一份只包含来源和拟接入范围的 issue 讨论。安全问题请参照 [SECURITY](SECURITY.md)。
