# MoonlitMeeple · 江月桌游会馆

**friends.3-rc.3 · 大局将棋双机擂台**　[大局将棋 AI 接口与自测](docs/taikyoku-arena.md) · [象棋、将棋策略赛](docs/strategy-arena.md) · [跑团、百分骰与 AI 主持助理](docs/campaign.md) · [交互与素材记录](docs/experience-review.md) · [版本说明](CHANGELOG.md)

在一台电脑上开桌，用浏览器打牌、下棋，或主持一场有迷雾地图的冒险。本版有 **21 个入口**，包括 15 款 BGG 榜内传统桌游、尼姆、[大局将棋](docs/taikyoku.md)、两款原创桌游、一个跑团工作台和新月杀。

**一个人下大局将棋：** 大厅 → 对弈 → 大局将棋 → 人机对战，选棋力和先后手即可开局。约朋友请选旁边的「双人联机」，不会自动补电脑。

**两台电脑各跑自己的 AI：** 选「双机擂台 · AI 对 AI」，一方建房，另一方凭房间码加入。两边各自绑定本机策略后，由房主开赛。只需要让策略读入 JSON 并返回一个合法走法的编号。[接入教程和示例](docs/taikyoku-arena.md)

**[邀请制会馆与房间聊天](docs/invited-hosting.md) · [按需加载与缓存](docs/media-cache.md) · [私有实例试运行](docs/private-trial.md)**

**[加入一款游戏](CONTRIBUTING.md) · [完整覆盖与限制](docs/coverage.md) · [小型主机与带宽](docs/hosting.md) · [版本记录](CHANGELOG.md)**

![旧版轻量模式大厅，预览版以实际入口为准](docs/showcase.png)

## 先开一桌

### Windows x64

1. 安装常规版 CPython 3.14 x64，或使用已经安装的版本。把源码解压到自己可写的独立目录。请勿在压缩包预览窗口内启动。
2. 双击 `start.cmd`，或在 PowerShell 中运行 `.\start.cmd`。首次启动会在当前目录创建 `.venv`，只从 PyPI 安装 [哈希锁](requirements-win.lock) 固定的 Lupa 2.9 和 websockets 17.1。已有符合版本要求的环境可离线启动。
3. 保持窗口打开。浏览器进入 **[游戏大厅](http://127.0.0.1:8765/)** 或 **[新月杀](http://127.0.0.1:8765/freekill)**。退出时在原窗口按 Ctrl+C 或运行 `.\stop.cmd`。

轻量模式先停止普通实例，再运行 `.\.venv\Scripts\python.exe -B -E -s start.py --light`。普通模式也可以直接进入[省流大厅](http://127.0.0.1:8765/?lite=1)。若端口已被其他应用占用，追加 `--port 8877`，按新端口访问和退出。

### 牌桌与原包音效预览（friends.3-preview.3）

已解压的新月杀客户端可直接给本机牌桌提供卡图、短音和字体。先按上文准备项目环境。正常实例可以继续留在 8765，以下示例将预览放在另一端口。将目录替换为本机已授权的客户端根目录，其中应有 `packages`。只提供经格式校验和白名单识别的资源。

```powershell
.\.venv\Scripts\python.exe -B -E -s start.py --client-dir "D:\Games\FreeKill-release" --port 8769 --light
```

进入 [本机预览](http://127.0.0.1:8769/freekill)。新月杀只从已挂载的素材包播放音效，切换回合静音，摸牌音量为原包播放增益的 48%。在「设置 → 语音与音效 → 摸牌声」选择全桌、只听自己或关闭。迟到的短音不会打断语音。桌布可在局内「设置」切换。目录扫描在启动时进行，换包后需重启预览。首次操作启用对局音效，不向服务器同步素材。若要恢复旧界面，只需关闭预览窗口，回到原来的地址。该选项不能与 `--ssh-only`、`--pack-dir`、`--art-dir` 组合。

运行 `.\.venv\Scripts\python.exe -B -E -s -m unittest discover -s tests -p test_effects.py` 检查事件与可见性。装有 Node.js 的环境可运行 `node tests/decision.mjs`，使用真实 Lua 快照与内存 DOM 检查交互。此项不验证浏览器排版。双人对局回归用 `python -B -m unittest tests.test_native_duel`。使用 `node tests/sound-policy.mjs` 检查不发声的播放事件，`node tests/connector-flow.mjs` 检查地图导入、AI 旁白审核和策略赛回看。

### Linux x86-64

面向装有 venv 的 glibc 系统与 CPython 3.11–3.14。按平台安装固定哈希的 wheel，无需管理员权限。安装失败时先核对架构和解释器，保留哈希检查。

```sh
python3 -m venv .venv
.venv/bin/python -I -m pip --isolated install --disable-pip-version-check --no-cache-dir --only-binary=:all: --no-deps --require-hashes --index-url https://pypi.org/simple -r requirements-linux.lock
.venv/bin/python -B -E -s start.py --light
```

按 Ctrl+C 正常停止。0.3.0 在 Windows x64 上完成验收。Linux 锁文件已核对发行包元数据，实测平台和后续变化见[测试说明](docs/safety.md)。

### 两位玩家

在同一台电脑上开两个独立浏览器配置或一个普通窗口和一个隐私窗口。在第一边选游戏、填昵称、创建房间。第二边用「加入房间」输入房号。两个席位都入座后再开局，剩余空位由陪练补齐。房主也可以独自练习。跑团没有陪练，GM 可独自预演。

- 普通桌游房号以 `J` 开头。可以选「在会馆公开房间列表展示」，其余房间只用房号加入。
- 新月杀在自己的页面创建和加入六位数字房号。想指定武将，先选择身份局和对应将池，再开启自由点将。
- [潮汐灯塔](docs/campaign.md) 支持短团与自由团。GM 可以编辑地图、规则和角色，管理私骰、密语与可见范围。离开前主动保存并妥善保管恢复码。普通牌局在关服后结束。

默认程序只监听 `127.0.0.1`。Linux 可选 [SSH 私有模式](docs/private-trial.md)，不占用服务器 TCP 端口。公开仓库提供源码，不会创建线上房间。其他设备不能直接通过这个地址加入。维护者可另配带 HTTPS、邀请码注册及账号绑定重连的[朋友会馆](docs/invited-hosting.md)。入座后可以打开「聊天」，只在本桌交流。项目不提供收费、充值和交易功能。请先阅读[安全说明](SECURITY.md)。

## 选一款玩法

| 类别 | 本版可玩 |
|---|---|
| 新月杀 | 原版 Lua 驱动身份局、欢乐斗地主、欢乐成双和 1v2 大乱斗。标准 25 将、十周年 618 将、手杀 152 将、合并 745 将，数字有重叠。 |
| 对弈和弹棋 | 加拿大弹棋、围棋、国际象棋、[双陆棋](docs/backgammon.md)、[日本将棋](docs/shogi.md)、[印度弹棋](docs/carrom.md)、[中国象棋](docs/xiangqi.md)、[拾星 · 尼姆](docs/nim.md) |
| 牌桌与聚会 | [克里比奇](docs/cribbage.md)、吹牛骰、[麻将](docs/mahjong.md)、[定约桥牌](docs/bridge.md)、[德州扑克](docs/poker.md)（仅虚拟分）、[尤克牌](docs/euchre.md)、[红心大战](docs/hearts.md)、[黑桃牌](docs/spades.md) |
| 原创与跑团 | [江港行商](docs/harbor.md)、[鹭洲](docs/wetland.md)、[潮汐灯塔](docs/campaign.md) |

[桌游榜与来源](docs/rankings.md) 使用 2026-12-29 的 BGG 综合榜日期快照。前 121 名连续收录，另选 104 项。仅实际接入的条目可开桌，210 项仍待评估或实现。

## 新月杀和本地素材

**[安装自己的原包](docs/media-cache.md)** · Windows 将有权使用的文件夹或 ZIP 拖到 `import-pack.cmd`，在「本机资源 → 画面」点「重新检查」。本机其他浏览器刷新即可使用。保留仅导入图片的 `import-art.cmd`，也可指定只读的 `--pack-dir`。在[主图覆盖说明](docs/local-art.md)查看四个武将池的统计口径和原包缺项。

原版规则、技能、请求处理和 AI 来自固定版本的 FreeKill Lua 源码。网页在本机承载这些代码，采用自己的房间和浏览器协议，不连接官方账号或原生大厅。没有把无名杀引擎混入项目。

本版提供原创牌桌、触屏操作和跟随真实事件的出牌、技能、判定、伤害、响应、濒死等反馈。界面可跳过或关闭动效。`7,744` 条原包索引仅列文件路径和标识，**不含商业原画、配音、音乐和专有特效文件**。已有合法素材时，可使用[本机资源面板](docs/pack.md)管理图片、短音效、字体与特效。音乐仅在玩家自己的浏览器里手动载入和播放。武将主图缺失时可显示明确标记的[同人物其他版本](docs/portrait-variants.md)。右上角的声音键默认开启，首次操作后播放。关闭后会记住选择。素材不随房间消息上传。新月杀代码和素材的许可分别核对，见[十周年](docs/tenyear.md)、[手杀](docs/mobile-audit.md)与[素材审计](docs/materials.md)。

## 开发和投稿

原生 JavaScript、CSS 和 Canvas，无需 npm 构建。浏览器按游戏加载资源。服务端只接收操作，按座位过滤结果。`web/games.json` 与 `server/registry.py` 共同管理游戏入口。要新增游戏，请从可直接跑通的 [Nim 示例](docs/nim.md) 和 [PR 指南](CONTRIBUTING.md) 开始。

```powershell
.\.venv\Scripts\python.exe -I -B tests\bundle.py
.\.venv\Scripts\python.exe -B -m tools.check_game nim --play --seed 1234
.\.venv\Scripts\python.exe -B -m tools.offline
.\.venv\Scripts\python.exe -B -m tools.regression
```

投稿前可用 `python -B -m tools.pr_check` 一次完成本地规则、体积和脚本语法检查。它需要 Node.js，浏览器实战另行运行。进一步阅读[复验步骤](docs/safety.md)、[架构](docs/architecture.md)和[网络协议](docs/protocol.md)。公开目录不附本机对局记录。`proof/`、`evidence/` 等路径指在本地复验时生成的材料。

## 许可证

原创代码依 [GPL-3.0-or-later](LICENSE) 发布，各上游文件保留自己的许可和署名。向他人提供副本时请保留相应源码、许可和[第三方声明](NOTICE.md)。本项目独立开发，与上游团队及游戏发行商无隶属关系。
