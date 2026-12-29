# 新月杀画面、素材与事件审计

2026-12-29 复核。本文覆盖原牌桌、图鉴和新增演出。安装包内的原创图片来源与许可见 [项目声明](../NOTICE.md)，规则源码版本见 [上游审计](upstream.md)。许可结论针对这次查到的材料，未推定其他版本或作者的权利。

## 先看实际可用的资源

[新月杀资源包说明](https://fkbook-all-in-one.readthedocs.io/zh-cn/latest/for-players/resource.html)描述了原生客户端在本机替换武将图、手牌图的方式及资源包的优先顺序。文档没有提供这些美术作品可被网页客户端再分发的授权清单。社区美化包未提供可核对的逐项来源和授权，未从网盘、群文件或已安装客户端提取。江月本机服务只读取[项目私有图片目录或明确指定的文件夹](local-art.md)，浏览器也支持手动选取。两者均不自动从远端拉取资源。

主仓基准为 [FreeKill v0.5.27](https://github.com/Qsgs-Fans/FreeKill/tree/v0.5.27)，对象 `90a199780781b774025c07bf9446c6a127375f71`。[README](https://github.com/Qsgs-Fans/FreeKill/blob/v0.5.27/README.md) 与 [LICENSE](https://github.com/Qsgs-Fans/FreeKill/blob/v0.5.27/LICENSE) 对仓库声明 GPLv3。首轮查看公开目录页，表格的数量指当层条目。第二轮在本机按固定 Git 树逐项读取路径和对象 ID，形成[目录索引](pack.md)。对十六个通用图标另从 GNOME 核验源文件与许可，详见[图标清单](icons.md)。

| 目录 | 确认的内容 | 本次处理 |
|---|---|---|
| [标准将](https://github.com/Qsgs-Fans/FreeKill/tree/v0.5.27/packages/standard/image/generals) | 27 项，含头像子目录、暗将和武将图 | 保留 GPL 代码中的标识、技能与原始署名。未取得原画再授权证明，不导入。 |
| [标准牌](https://github.com/Qsgs-Fans/FreeKill/tree/v0.5.27/packages/standard_cards/image/card) | 34 项，含装备图标、延时锦囊子目录 | 未取得画作来源与再授权证明，不导入。 |
| [军争牌](https://github.com/Qsgs-Fans/FreeKill/tree/v0.5.27/packages/maneuvering/image/card) | 13 项，含两类子目录 | 同上。 |
| [框图与牌背](https://github.com/Qsgs-Fans/FreeKill/tree/v0.5.27/image/card/general) | 30 项 | 使用本地排版、纹样与配色。 |
| [动画](https://github.com/Qsgs-Fans/FreeKill/tree/v0.5.27/image/anim) | 11 个子目录，含伤害、技能、判定等 | 用原生网页动画绘制光迹、牌背和印记。未复制帧图。 |
| [界面图](https://github.com/Qsgs-Fans/FreeKill/tree/v0.5.27/image) | 另查 `image/photo`、`lobby`、`mark`、`misc`、`button`、`symbolic` 等目录 | 采用十六个可溯源的 GNOME 通用操作图标。未采用官方徽记、启动图片和整套图标包。 |
| [字体](https://github.com/Qsgs-Fans/FreeKill/tree/v0.5.27/fonts) | 三个 TTF 文件 | 无单独的网页嵌入和分发许可凭据，使用系统字体回退。 |

## 扩展逐包检查

用项目本地的固定提交做只读 `git --no-lazy-fetch ls-tree --name-only -r`。没有拉取缺失对象。图片数按路径扩展名 PNG、JPG、JPEG、GIF、WebP、SVG、BMP、DDS、AVIF 统计。它们是上游条目，江月的 `vendor` 中没有这些图像。完整提交号和文件对象可通过表中的清单及 `tests/bundle.py` 核对。

| 清单 | 固定提交 | 目录树文件数 | 图片数 | 根许可及素材检查 |
|---|---|---:|---:|---|
| [freekill-core](../vendor/freekill-core.json) | `61969e9` | 560 | 3 | [GPLv3](../vendor/packages/freekill-core/LICENSE)。图片位于测试目录，不用于游戏。 |
| [tenyear](../vendor/tenyear.json) | `8a881b9` | 4930 | 651 | [GPLv3](../vendor/packages/tenyear/LICENSE)。627 张武将类、21 张卡牌类、3 张势力类，图像目录未见单独许可。 |
| [gamemode](../vendor/gamemode.json) | `e1fcc55` | 506 | 171 | [GPLv3](../vendor/packages/gamemode/LICENSE)。59 张武将类、99 张卡牌类、13 张其他，图像目录未见单独许可。 |
| [utility](../vendor/utility.json) | `eb79e51` | 44 | 0 | [GPLv3](../vendor/packages/utility/LICENSE)。未见上述图片。 |
| [mobile](../vendor/mobile.json) | `2f21f42` | 3725 | 439 | [GPLv3](../vendor/packages/mobile/LICENSE)。411 张武将类、26 张卡牌类、2 张标记类，图像目录未见单独许可。 |
| [ol](../vendor/ol.json) | `619c638` | 4244 | 603 | [GPLv3](../vendor/packages/ol/LICENSE)。477 张武将类、114 张卡牌类、12 张势力和标记类，图像目录未见单独许可。 |
| [shzl](../vendor/shzl.json) | `20e0628` | 571 | 74 | [GPLv3](../vendor/packages/shzl/LICENSE)。74 张武将类，图像目录未见单独许可。 |
| [SP](../vendor/SP.json) | `197491d` | 397 | 67 | [GPLv3](../vendor/packages/SP/LICENSE)。66 张武将类、1 张卡牌类，图像目录未见单独许可。 |
| [standard_ex](../vendor/standard_ex.json) | `2322013` | 243 | 36 | [GPLv3](../vendor/packages/standard_ex/LICENSE)。34 张武将类、2 张卡牌类，图像目录未见单独许可。 |
| [yj](../vendor/yj.json) | `f704d22` | 679 | 95 | [GPLv3](../vendor/packages/yj/LICENSE)。95 张武将类，图像目录未见单独许可。 |

数量依据文件路径中的分类统计，同一人物可能有多份图，未将图片数作为可用武将数。

核对的独立说明类文件名包括 LICENSE、LICENCE、COPYING、COPYRIGHT、NOTICE、README、AUTHORS、CREDIT、ATTRIBUTION 和中文版权、授权、声明等前缀。根目录的程序许可不能证明贡献者有权为第三方作品再授权。例见 [十周年署名键](../vendor/packages/tenyear/i18n/en_US.lua) 中单独列出的画师、配音人员和皮肤说明，以及 [标准包署名键](../vendor/packages/freekill-core/standard/i18n/vi_VN.lua)。这些文本随原始源码保留。本版不含这些录音、音乐、视频或商业皮肤。默认静音，仅在手动导入有权使用的非音乐声音并开启时匹配事件。自动化测试用自制的短时噪声样本并在静音环境验证。

核心仓库有一项可定位的第三方例外。在 [SkinInspector 的第三方声明](https://gitee.com/qsgs-fans/freekill-core/blob/61969e9ea932a208682e722b042190176641ef7d/Fk/Tools/SkinDebugger/native/SkinInspector/THIRD-PARTY-NOTICES.txt) 中，除根 GPLv3 外，还列有 Esoteric Software 的多份 Spine Runtimes 条款。不同版本涉及修改、集成、编辑器许可或再分发要求。这些条款不构成武将卡面或皮肤的再分发许可。江月未集成该工具、运行时、骨骼数据和贴图。

今后若加入其他作者的内容，需记录作品与版本、可追溯来源、权利人、许可范围、归属文字、修改项和文件校验值。图片、字体及音频需分别确认。程序标识与商标也要分开核对。

## 动效如何跟随原规则

[宿主](../server/host.lua)按原生客户端实际收到的通知逐席分发。[视图](../server/view.lua)只接受白名单事件，按席位维护最近 60 行文字、4 张已使用牌和 16 条演出提示。各席位单独计序。角色在选择势力前私下换将时，其他座位的战报继续使用公开昵称。首次进入、重连和新局时建立基线，已看过的事件不会因选择目标、切换面板或重发快照重复演出。提示携带事件种类、序号和需要的座位、数值、标题或已公开牌面，未传输原始 CBOR、技能参数、视为牌的子牌列表、动画文件路径、隐私标记或隐藏手牌。

| 引擎来源 | 呈现与限制 |
|---|---|
| [牌与响应](../vendor/packages/freekill-core/ltk/server/events/usecard.lua) | 依据公开的使用、打出与响应目标信息播放牌面飞出和连线。只在本人画面尝试从选中的手牌位置起飞。不会从另一席的背牌中推断牌面。 |
| [发动技能](../vendor/packages/freekill-core/ltk/server/events/skill.lua) | 只展示引擎已宣告的技能与明确目标。静默内部技能没有额外弹窗。 |
| [判定](../vendor/packages/freekill-core/ltk/server/events/judge.lua) | 分清初判、改判、最终判定。只有原引擎对当前判定实例和同一张牌发出好坏标识时，才显示有利或不利。其他无效牌不会被误作判定。 |
| [伤害与回复](../vendor/packages/freekill-core/ltk/server/events/hp.lua) | 伤害日志的 `from` 是受伤者，`to` 是伤害来源。伤害、失去体力和回复分开显示，原有正负数表示两次画面之间体力净变化。护甲抵消等情形不会把伤害量直接写成扣血量。 |
| [濒死与阵亡](../vendor/packages/freekill-core/ltk/server/events/death.lua) | 濒死、阵亡各有独立标记，结算按原宿主的胜者列表展示。 |
| [回合](../vendor/packages/freekill-core/ltk/server/events/gameflow.lua)及[摸牌](../vendor/packages/freekill-core/ltk/server/events/movecard.lua) | 轮次、回合、阶段与本人的响应窗口各自对应真实状态。摸牌提示只包含席位与张数。 |

[演出层](../web/effects.js) 和 [样式](../web/effects.css) 使用浏览器原生 Web Animations API，未加运行依赖。演出层不接受点击，没有网络接口，也不参与合法性或超时判定。连续事件优先保留最新关键提示，同批最多四段，同时最多七组，超过时由战报保留过程。选将、轮选、独立选择面板和后台页面以处理当前询问为先。连续合并或快速结算时可能只看见最后的印记或直接进入结果页。

在牌桌顶部可选择标准、快速或关闭，浏览器只保存该偏好。系统开启减少动态效果或浏览器不支持相关接口时自动停用演出。点击「跳过」或按 Esc 可即时清除当前演出。上述操作不会发出游戏指令。

## 复核

在项目根目录使用现有隔离环境执行命令。浏览器脚本只允许回环地址，请勿用于他人房间。

```powershell
.\.venv\Scripts\python.exe -B tests\test_effects.py
.\.venv\Scripts\python.exe -B tests\engine_test.py
.\.venv\Scripts\python.exe -B tests\visibility.py
```

`test_effects.py` 通过原引擎从自由选将走完一局，并另测首席转人机后的结算。私发、暗将、视为牌、改判和来源缺失等边界由隔离房间注入定向通知验证。完整人机对局与这些定向夹具分开统计。

独立浏览器验收使用现有 Node.js 和 Playwright 环境。先按项目说明启动带 `--seed 1234` 的回环服务，再运行 `node tests/effects.mjs 8766`，端口需与测试服务一致。脚本使用两个独立上下文，以真实网页操作进入身份局、自由点将，随后逐项点击「代我选择」。首局结算后再开一局，手动选仁德、两张手牌和目标，确认后验证两侧的技能提示，再正常离开该短局。它监测事件序号和动效层，核对跳过、重连、偏好隔离、系统减少动态效果、八种视口、胜者一致性与离开房间。记录保存在 `proof/freekill-effects.json`。截图保留正在运行的动画，具体可见帧随设备时序变化。
