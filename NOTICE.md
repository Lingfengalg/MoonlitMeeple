# 版权、依赖与素材说明

## MoonlitMeeple · 江月桌游会馆

江月桌游会馆 0.3.0 的原创宿主、网页界面、图形、文档和测试以 GPL-3.0-or-later 提供。许可全文见 [LICENSE](LICENSE)。开发快照日期为 2026-12-29。项目独立制作，不代表任何上游团队或商业游戏发行商。

本项目包含可供修改、核验和重新生成图鉴的源码。打包未附带 Python 安装程序、虚拟环境、Git 工作对象、浏览器或平台二进制。如传递给他人，请同时保留对应的完整源码、许可证、第三方声明、修改说明和构建步骤。

## 上游代码

新月杀项目及其贡献者保留原始版权。具体作者、对象 ID 和许可以各文件头、各包的 `LICENSE` 与 [上游审计](docs/upstream.md) 为准。新月杀主程序用于接口、资源路径和通用图标核对。独立 Asio 服务器与无名杀仅作架构调查。实际纳入的代码来自下列锁定仓库。

| 仓库 | 交付内容 | 授权文件 |
|---|---|---|
| freekill-core | Lua 调度、规则、AI、基础牌和标准武将 | [GPLv3](vendor/packages/freekill-core/LICENSE) |
| tenyear | 扩展 Lua 与说明 | [GPLv3](vendor/packages/tenyear/LICENSE) |
| utility | 扩展共用逻辑 | [GPLv3](vendor/packages/utility/LICENSE) |
| gamemode | 三种额外模式的指定文件 | [GPLv3](vendor/packages/gamemode/LICENSE) |
| yj | 特定技能和换将声明 | [GPLv3](vendor/packages/yj/LICENSE) |
| SP | 技能依赖 | [GPLv3](vendor/packages/SP/LICENSE) |
| shzl | 技能依赖 | [GPLv3](vendor/packages/shzl/LICENSE) |
| mobile | 四组手杀将包、衍生牌与技能依赖 | [GPLv3](vendor/packages/mobile/LICENSE) |
| ol | 技能依赖 | [GPLv3](vendor/packages/ol/LICENSE) |
| standard_ex | 技能依赖 | [GPLv3](vendor/packages/standard_ex/LICENSE) |

原件保留在 `vendor/packages`。Lua 内第三方库的署名和许可保留在源码及[上游审计](docs/upstream.md)中。对上游实施的宿主适配见[运行架构](docs/architecture.md)，两处受版本约束的内存变更见 [patches.py](server/patches.py)。

### 国际象棋

[python-chess v1.11.2](https://github.com/niklasf/python-chess/tree/v1.11.2) © Niklas Fiekas 及贡献者，GPL-3.0-or-later。仅使用其 [chess 核心模块](server/_chess/__init__.py)，保持原始字节、版权头和[许可全文](server/_chess/LICENSE.txt)。上游版本树 `3516d7c6c0879af724c2855fac5a304a4ef40949`。模块 Git 对象 `128609e2b8895ceb19877d856866dc80b830dfb2`，许可对象 `94a9ed024d3859793618152ea559a168bbcbb5e2`。本地仅将模块路径改为 `server._chess`，未附带引擎可执行文件或棋谱库。

## 运行和测试依赖

- 本机采用 64 位 CPython 3.14，下载或安装由使用者选择。应用运行依赖固定为 [Lupa 2.9](https://pypi.org/project/lupa/2.9/) 和 [websockets 17.1](https://pypi.org/project/websockets/17.1/)。前者使用 Lua 5.4 模块，后者承载本机 HTTP 与 WebSocket。Windows 与 Linux x86_64 wheel 的 SHA-256 分见 [Windows 锁](requirements-win.lock)和 [Linux 锁](requirements-linux.lock)。
- 虚拟环境中随包提供的授权文本副本见 [Lupa 及 Lua 的许可](docs/lupa-license.txt) 和 [websockets 的 BSD 三条款许可](docs/websockets-license.txt)。源码包不含上述二进制。
- 可选测试使用本机已有的 Node.js、Playwright 和 Chromium。测试工具不随项目再分发，也不参与正常游戏。

## 美术和声音

| 内容 | 来源、许可和修改记录 |
|---|---|
| [千里江山图局部](web/rivers.jpg) | 北宋王希孟（1096–1119）原画。采用 Wikimedia Commons [文件页](https://commons.wikimedia.org/wiki/File:Wang_Ximeng_-_A_Thousand_Li_of_River1.jpg)所列公共领域二维作品复制品 [2011-01-08 版本](https://upload.wikimedia.org/wikipedia/commons/archive/b/b8/20110108002035%21Wang_Ximeng_-_A_Thousand_Li_of_River1.jpg)。原 JPEG 3093 × 630，302,992 字节，原文件无改动。页面以 CSS 裁切、着色并叠加原创船只。 |
| [古董弹棋盘](web/crokinole.jpg) | Fgingras47 拍摄，2010 年，[Vintage Crokinole](https://commons.wikimedia.org/wiki/File:Vintage_Crokinole.jpg)，[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)。原件 2,037,550 字节，未改动。只在加拿大弹棋的玩法页主动点击时载入。 |
| `web/*-symbolic.svg` | 十六枚通用界面图标由 [GNOME Project](https://www.gnome.org/) 创作。来自 Adwaita 46.0，逐件对照新月杀 v0.5.27，文件完全相同。按 LGPL-3.0-only 使用，保留原 SVG、[许可](docs/adwaita-COPYING_LGPL.txt)、[作者表](docs/adwaita-AUTHORS.txt)和[逐件核对记录](docs/icons.md)。 |
| `web/landscape.svg`、`cloud-seal.svg`、`moon.svg`、`warriors.svg`、`symbols.svg`、`art.js`、`atelier.js` | 本项目原创纹样、剪影、器物、棋子、船和牌桌。武将共用可组合造型，字体使用系统回退。页面和事件演出由原创 CSS、Canvas 和 Web Animations 生成。 |
| `web/roster.js`、`mobile-roster.js` | 从固定的 GPL 规则文件生成武将、牌型、名称与说明。保留原包来源。 |
| `web/free-resources.json` | 六组上游仓库目录的 7,744 条文件定位信息。清单不包含图像或声音字节。详见[素材核查](docs/materials.md)及[路径说明](docs/pack.md)。 |
| `web/rankings.json` | 2026 年 12 月 29 日的少量榜单事实、项目自拟中文检索名与审查记录。来源见[榜单说明](docs/rankings.md)。游戏名称和商标归各自权利人。 |
| 截图 | 使用本项目在回环地址、测试昵称和独立浏览器环境生成。移动版本是 Chromium 触控视口。开发验收资料与公开源码分包。 |

外部依赖和原件的固定摘要由 [完整性测试](tests/bundle.py) 逐项核对。两个 JPEG 文件 SHA-256 依次为 `de36bf6b21dae745a27d927eac9b1445b1c3338333ddfb0d28d7b07c49424c63` 和 `d1a0a613c97cc2019b55b168ca9a9edc9b24aafcc884d6d1ecd2a918d65901a0`。

普通桌游与跑团附带 `web/table-foley.mp3`，为本项目用 Sound 生成并剪辑的非音乐短音效。18,240 字节，SHA-256 为 `928c2f8764a1c6cff25fdcbd5ab38857fee257e151cd5a53e040a50403430a8e`。仅允许这一份经过检查的音效文件进入发布包。启声需要玩家首次操作，背景音乐需另行选择。新月杀不请求这份音效，使用玩家导入的素材。客户端的牌桌按钮、框线和装备图层仅按授权本机目录映射，不进入发行包。

发行物不含商业原画、皮肤、配音、第三方游戏音效样本、音乐、官方商标或客户端私有资源。使用者自行提供授权素材，可选私有安装目录或浏览器独立导入。背景音乐仅在用户选择的浏览器内保存。公开仓库与源码归档均不携带这些文件。自有私有实例之间如需同步，操作者须确认具体使用权限并另行保护传输和存放。公开代码、脚本署名或路径不授予对应美术、字体、录音或音乐作品的再分发权。

## 可选互操作

[Dungeon Revealer v1.17.1](https://github.com/dungeon-revealer/dungeon-revealer/tree/v1.17.1) 使用 [ISC 许可](https://github.com/dungeon-revealer/dungeon-revealer/blob/v1.17.1/LICENSE)。本项目仅依照其公开 HTTP 接口和网格字段独立实现数据导入，不附带其服务端、地图、图像或用户数据。外部 AI 模型和运算平台由用户直接配置并管理，不在源码包内。

## 大局将棋

此版保留由用户提供、贡献者标为 GPL-3.0-or-later 的双人扩展。贡献资料引用 jh85 的 MIT 项目与 El-Gabo-45 的 GPL-3.0-or-later 项目。保留 [原 MIT 许可与两组版权头](docs/taikyoku-notices.txt)、[GPLv3 全文](LICENSE)、[核对版本和改动](docs/taikyoku.md)。不含外部训练数据、棋谱、引擎二进制或权重文件。
