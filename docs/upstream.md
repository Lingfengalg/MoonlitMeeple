# 江月 · 上游、许可与接口审计

> 本文保留 0.2.0 十周年基线的审计记录。0.3.0 后续收录的手杀包和依赖见[手杀审计](mobile-audit.md)，现行版本以[覆盖表](coverage.md)和[授权声明](../NOTICE.md)为准。

核查日期为 2026-12-27。本地规则来自 Qsgs-Fans 维护的新月杀 Lua 源码。网页由本项目实现，网页会话只和本地宿主通信。这里区分了代码来源、可运行的引擎接口与尚需专项适配的功能。版本覆盖和实测结论请同时查看项目 README、测试证据及[十周年审计](tenyear.md)。

## 版本证据

| 上游 | 此次核查的快照 | 许可与用途 |
|---|---|---|
| [FreeKill](https://github.com/Qsgs-Fans/FreeKill) | [v0.5.27](https://github.com/Qsgs-Fans/FreeKill/releases/tag/v0.5.27)，2026-12-22，`90a199780781b774025c07bf9446c6a127375f71` | [GPLv3](https://github.com/Qsgs-Fans/FreeKill/blob/v0.5.27/LICENSE)。查阅 Qt 客户端、单机支持与测试宿主的分工。未打包该客户端。 |
| [freekill-core](https://github.com/Qsgs-Fans/freekill-core) | [Gitee master 固定提交](https://gitee.com/qsgs-fans/freekill-core/commit/61969e9ea932a208682e722b042190176641ef7d)，`61969e9ea932a208682e722b042190176641ef7d` | [GPLv3](../vendor/packages/freekill-core/LICENSE)。此版复用基础规则、身份、事件栈、请求处理、AI、标准武将、标准牌与军争牌。 |
| [freekill-asio](https://github.com/Qsgs-Fans/freekill-asio) | [0.1.17](https://github.com/Qsgs-Fans/freekill-asio/releases/tag/0.1.17)，2026-08-30，`b8a2ad48305aea7b55ccca325fcbeb100cb8a01a` | [GPLv3](https://github.com/Qsgs-Fans/freekill-asio/blob/0.1.17/LICENSE)。查阅原生网络协议和 Linux 依赖，没有启动或打包原生服务器。 |
| [tenyear](https://gitee.com/qsgs-fans/tenyear) | [Gitee master 固定提交](https://gitee.com/qsgs-fans/tenyear/commit/8a881b9ee3c622170be4c1b98fd511731ebc21a1)，`8a881b9ee3c622170be4c1b98fd511731ebc21a1` | [GPLv3](../vendor/packages/tenyear/LICENSE)。武将扩展，仅取源码和配套说明。与组织里的 `tenyear_mini` 分开。未查到版本标签，用提交号识别。 |
| [utility](https://gitee.com/qsgs-fans/utility) | [固定提交](https://gitee.com/qsgs-fans/utility/commit/eb79e51e5c597d37f1650de5b3ef78aa11ddf888)，`eb79e51e5c597d37f1650de5b3ef78aa11ddf888` | [GPLv3](../vendor/packages/utility/LICENSE)。提供扩展共享的技能、事件和辅助方法。 |
| [gamemode](https://gitee.com/qsgs-fans/gamemode) | [固定提交](https://gitee.com/qsgs-fans/gamemode/commit/e1fcc5570973d81077576591046858758fbb7b65)，`e1fcc5570973d81077576591046858758fbb7b65` | [GPLv3](../vendor/packages/gamemode/LICENSE)。取欢乐斗地主、三人 1v2 大乱斗、四席 2v2 及对应规则技能，共五份 Lua，未载入整套扩展。 |
| [无名杀](https://github.com/libnoname/noname) | [v1.11.7](https://github.com/libnoname/noname/releases/tag/v1.11.7) | 仓库标明 GPL-3.0。仅看网页架构与交互背景。无引擎、扩展、界面代码或素材混入。 |

[FreeKill 主仓说明](https://github.com/Qsgs-Fans/FreeKill#readme)将独立脚本维护指向 core，并将扩展指向 [Qsgs-Fans 的 Gitee 项目](https://gitee.com/organizations/qsgs-fans/projects)。[core 说明](../vendor/packages/freekill-core/README.md)将 GitHub `main` 定义为与 Gitee `master` 同步的稳定线，GitHub `master` 为开发线。这是分支用途说明，未假设两个托管站同时同步。实际装载的每个文件以 Gitee 固定提交和清单为准。扩展各自独立发布，不能仅凭版本日期推定兼容。

## 依赖与传输边界

- 桌面版的 [CMake 配置](https://github.com/Qsgs-Fans/FreeKill/blob/v0.5.27/CMakeLists.txt)指定 CMake 3.22 起、C++20 和 Qt 6。主仓 Linux 指南还列出 SWIG、Lua 5.4、SQLite、OpenSSL 和 libgit2 等。运行网页不要求编译 Qt。
- 独立 Asio 的 [README](https://github.com/Qsgs-Fans/freekill-asio/blob/0.1.17/README.md)面向 Linux，提及 Debian 13 和 WSL2，子进程依赖 Lua 5.4、LuaSocket、LuaFileSystem。该发布标签的 [CMake 文件](https://github.com/Qsgs-Fans/freekill-asio/blob/0.1.17/CMakeLists.txt)内嵌版本仍为 `0.1.16`，要求 C++26，和旧文档所述标准有差异。源码还使用 [Boost.Asio、Beast 和 libcbor](https://github.com/Qsgs-Fans/freekill-asio/blob/0.1.17/src/pch.h)，链接 OpenSSL、SQLite、spdlog、nlohmann_json、zlib、libgit2、readline 等。这里按标签及提交号审计，没有验证本机 WSL 编译。
- [原生入口](https://github.com/Qsgs-Fans/freekill-asio/blob/0.1.17/src/main.cpp)把默认 9527 传给 IPv6 通配 TCP、UDP 端点。[服务端初始化](https://github.com/Qsgs-Fans/freekill-asio/blob/0.1.17/src/server/server.cpp)还创建 IPv4 通配的 9000 管理 HTTP 端点。单改游戏端口不能满足仅回环约束。本项目不启用这些服务，不做 NAT、局域网监听或端口映射。
- 本地宿主见 [engine.py](../server/engine.py) 和 [host.lua](../server/host.lua)。项目的 [Windows 依赖锁](../requirements-win.lock)选用 Lupa 2.9 的 Lua 5.4 运行时和 websockets 17.1，安装包元数据分别注明 MIT 与 BSD-3-Clause。两者有各自许可。Lupa 内含的 Lua 等组件以其随包 `LICENSE.txt` 为准。第三方包在项目环境内使用，不需要系统级 Lua、Qt 或原生 Asio。
- 原生 [网络协议文档](https://fkbook-all-in-one.readthedocs.io/zh-cn/latest/for-devs/protocol.html)与 [Router 实现](https://github.com/Qsgs-Fans/freekill-asio/blob/0.1.17/src/network/router.cpp)显示，游戏客户端和服务器在 TCP 字节流上连续传 CBOR 数组。普通包四项依次为请求编号、类型位、命令字节和数据字节。请求包另有超时秒数和时间戳。回复须匹配请求编号。通知在这版实现中用 `-2`，不可把编号一概作为无符号数。[类型常量](https://github.com/Qsgs-Fans/freekill-asio/blob/0.1.17/src/network/router.h)还区分来源、目的和压缩位。
- 另一层是 [Asio 与 Lua 子进程之间的 RPC](https://fkbook-all-in-one.readthedocs.io/zh-cn/latest/for-devs/asio/index.html)。[entry.lua](../vendor/packages/freekill-core/lua/server/rpc/entry.lua)也保留了逐行 JSON 分支。实际游戏数据包含二进制 CBOR，不能把原生 TCP 包直接当浏览器 JSON 发出去。本项目的 [WebSocket 消息](protocol.md)只表示用户的有限输入和按座位生成的局面，没有接入官方账户、登录流程、数据库或公共匹配服务。

## 规则复用与测试接口

1. [freekill.lua](../vendor/packages/freekill-core/lua/freekill.lua)创建引擎，使用 [ModManager](../vendor/packages/freekill-core/lua/core/mod_manager.lua)加载基础包。宿主从已校验清单构造只读 Lua 文件视图。上游固定加载的测试包在这里使用空占位，避免带入测试指令。本地注册入口装载欢乐斗地主、2v2 和 2v2 规则技能。三人大乱斗额外装载该模式与规则技能的两个原生文件。
2. [fk.lua](../vendor/packages/freekill-core/lua/server/rpc/fk.lua)定义了房间、玩家和状态接口。宿主保留 Lua 数据结构，本地实现计时、通知、输入队列和房间生命周期。由 [scheduler.lua](../vendor/packages/freekill-core/lua/server/scheduler.lua)创建、挂起、恢复房间。没有运行标准输入输出 RPC 进程。
3. [标准模式](../vendor/packages/freekill-core/standard/pkg/init.lua)注册 `aaa_role_mode`，人数范围 2 至 8。选将使用 `CustomDialog` 的 `ChooseInitialGeneralBox`，数据在 `component.model.prop`。单将答复为两个字符串组成的数组，例如 `["guanyu","kingdom,"]`。欢乐斗地主的 `AskForGeneral` 只需 `["guanyu"]`。三人大乱斗的 `CustomDialog` 使用 `ChooseSkillBox`，每席答复为本席所选技能名数组。四席普通 2v2 的 `MiniGame` 类型是 `2v2_sel`，从本人 `data.me` 中选一个武将，答复为单个字符串。不同请求须分开校验。
4. [Request](../vendor/packages/freekill-core/lua/server/request.lua)在没有回复时使用 `__notready`，取消使用 `__cancel`，其他回答通常由 CBOR 编码。延时到期用 `delay_done`，计时器到期用 `request_timer`。真人与机器人共同被询问时，通常在真人完成后才让 AI 计算。上游 [SmartAI](../vendor/packages/freekill-core/ltk/server/ai/smart_ai.lua)和 [AI 基类](../vendor/packages/freekill-core/lua/server/ai.lua)依赖请求处理器，遇到无处理器或空结果时可能取消或使用默认值。自动选将不能据此算作战术 AI 已经覆盖。
5. [对局流程](../vendor/packages/freekill-core/ltk/server/gamelogic.lua)可能发送完整身份及牌堆顺序。网页必须按观察座位重新筛选公开身份、他人手牌数量、本人手牌、公共区域和当前合法操作。调试输出、原始通知及房间序列化不得直接给浏览器。最终胜者由 [Room](../vendor/packages/freekill-core/ltk/server/room.lua)和 [ServerRoomBase](../vendor/packages/freekill-core/lua/server/roombase.lua)确定，`GameOver` 里的赢家编号用 `+` 连接，空串表示和局。
6. 原生项目有 [fake_backend.lua](https://github.com/Qsgs-Fans/FreeKill/blob/v0.5.27/test/lua/lib/fake_backend.lua) 和 [testmode.lua](https://github.com/Qsgs-Fans/FreeKill/blob/v0.5.27/test/lua/testmode.lua)，可参考其假玩家队列与断点机制。测试模式预设座次和武将，并替换正常行动。`_test_disable_delay` 还会改变真人超时行为。真实浏览器回归应使用正常模式，不能用上述测试模式代替整局。

## 人机与真人共用的询问

[当事席位视图](../server/view.lua)和[点击适配](../server/choices.lua)将浏览器操作限制在本人当前询问的有效键上。[额外控件](../server/widgets.lua)读取 [UI 说明](../vendor/packages/freekill-core/lua/ui-util.lua)与 [ReqActiveSkill](../vendor/packages/freekill-core/ltk/core/request_type/active_skill.lua) 产生的选项。普通选择、牌名转换、数值、复选和分支使用原生 `Interaction`。直接发送的分支还要保留已选牌与目标，并重新调用处理器的 `feasible()`。多人同时收到相同问题时，各席的选择应独立保存。

`AskForCardsAndChoice` 由 [Room](../vendor/packages/freekill-core/ltk/server/room.lua)明确发给特定席位，允许该席查看给定卡牌。禁选牌仍可查看。结果为 `{cards, choice}`，其中空列表加取消选项是有效答案。它与一般的 `__cancel` 超时回退语义不同。未公开的对手手牌须经普通暗选流程处理，不能借这个界面向其他人泄露。可用 [widgets.py](../tests/widgets.py) 重放独立请求。脚本使用临时内存房间和真实请求处理器，拦截测试房间内的最终答复，检查点击和返回结构。另有[弹窗测试](../tests/dialogs.py)和[三人混选技能测试](../tests/brawl.py)。[十周年复查说明](tenyear.md)区分内存对局、契约测试和未覆盖情形。

### 按席位检查明暗信息

[宿主](../server/host.lua)分别记下各席实际收到的 `PropertyUpdate`。私下更换武将、选择神将势力时，其他席须等到公告后才取得相符的武将信息。身份局通过 [Player:roleVisible](../vendor/packages/freekill-core/ltk/core/player.lua#L1684) 判断非本人的身份，阵亡与结算时另行公开。特殊牌堆和部分可见手牌按 [Player:cardVisible](../vendor/packages/freekill-core/ltk/core/player.lua#L1601)逐张计算。普通游戏日志来自上游公开通知，只取指定事件和必要字段。

[选牌校验](../server/visibility.lua)按当前席位与该次询问中列出的牌逐项检查。检查顺序如下。

1. 若 `visible_data` 明示为假，则即使牌本来可见或技能允许看牌也必须遮挡。明示为真、上游直接判定可见的牌，仅在指定请求内显示。
2. `AskForPoxi` 的 `data` 是按来源分组的牌 ID 列表，`extra_data` 可含 `to`、`skillName` 与 `prompt`。例如[疑阵](../vendor/packages/tenyear/pkg/tenyear_mou/skills/yizhen.lua#L38)和[娴辅](../vendor/packages/tenyear/pkg/tenyear_huicui/skills/xianfu.lua#L52)都使用通用 `AskForCardsChosen`，核对实际持有者和具体询问后才允许看对手手牌。其他通用请求继续遮挡。
3. [单张选牌](../vendor/packages/freekill-core/ltk/server/room.lua#L1547)通常只传目标、选牌范围和提示，缺少可靠技能标识时，不根据相似牌组名称猜测授权。例如[谛听](../vendor/packages/tenyear/pkg/tenyear_huicui/skills/diting.lua)或[贿生](../vendor/packages/yj/pkg/yj2016/skills/huisheng.lua)落入通用 `$ChooseCard` 路径后，可能看到暗牌占位。已明确识别的[破军](../vendor/packages/tenyear/pkg/tenyear_ex/skills/pojun.lua#L50)仅允许查看指定暂存区域中的装备，不能由其他请求复用。
4. 运行 `.\.venv\Scripts\python.exe -I -B tests\visibility.py`，检查授权、遮挡、私堆、空手、换将与身份变化。见 11 组本地验证（`evidence/visibility-test.json`）。测试从真实开局进入一次性内存房间，再注入各类询问与牌堆，覆盖投影和原生判定函数，不能据此认定所有相关技能均已端到端触发。

## 运行时兼容改动

[patches.py](../server/patches.py)记录 2026-12-27 的局部兼容处理。宿主按固定 Git blob 和原文上下文核验后在内存中调整两处上游逻辑，`vendor` 保留原文件及版权声明。

- [孙和的谗黜](../vendor/packages/tenyear/pkg/tenyear_huicui/skills/chanchu.lua)在全员没有手牌时跳过空目标询问，保留平票时失去体力的原始后续结算。各席独立保存可否取消的数据。
- [恢拓](../vendor/packages/yj/pkg/yj2015/skills/huituo.lua)被其他技能借用时，AI 读取包围当前事件的伤害数据，缺少伤害上下文时放弃该次 AI 评价，原生技能效果保持不变。

## 文件来源与许可保留

[源码获取工具](../tools/sources.py)按固定提交部分抓取 Lua、授权文本和少量说明文件。基础项目的每个交付文件都有 Git blob 标识，详见 [core](../vendor/freekill-core.json)、[tenyear](../vendor/tenyear.json)、[utility](../vendor/utility.json)、[gamemode](../vendor/gamemode.json)。另有六个扩展仓库提供单独核对过的依赖。可以逐项查阅 [yj](../vendor/yj.json)、[SP](../vendor/SP.json)、[standard_ex](../vendor/standard_ex.json)、[shzl](../vendor/shzl.json)、[ol](../vendor/ol.json) 和 [mobile](../vendor/mobile.json)。[声明依赖](tenyear-dependencies.json)与[动态依赖](dynamic-deps.json)定义哪些条目实际进入运行时。其余完整扩展无需下载。

十份根许可证都是 GPLv3。九份使用相同 Git blob `94a9ed024d3859793618152ea559a168bbcbb5e2`，[standard_ex](../vendor/packages/standard_ex/LICENSE) 的 CRLF 版本使用 `818433ecc0e094a4db1023c68b33f24344643ad8`，统一换行后内容一致。使用 [bundle.py](../tests/bundle.py) 可离线核查清单、Git blob 与授权文件。此项校验只判断字节是否与清单相符，签名验证、逐文件审查和执行测试仍需单独处理。

上游许可文件、原作者署名、源码内的 SPDX 标记和免责条款须随源码保留。项目改动由本地宿主、网页和测试文件承载。部分上游文件声明 `GPL-3.0-or-later`，部分只有根目录 GPLv3 声明，另有下列 MIT 组件。各文件的原始授权仍然有效。传递修改版时应保留原始通知，注明改动、日期和授权，并按 [GPLv3 第 4 至 6 节](../vendor/packages/freekill-core/LICENSE)随附许可证和适用的对应源码。私下发送代码副本给他人时也应保留这些材料。

只把仓库授权用于所选源码。没有把目录中的音乐、配音、插画、皮肤、字体、应用图标或商标当作已获授权的素材，也没有提取客户端资源。上游 Lua 中仍有多语言台词、画师署名、声音路径及客户端图标 URL 等原始代码数据。这些字符串不代表随包带有媒体，网页应只显示必要的规则文字，不加载相应本地或外部资源。

### Lua 内含第三方声明

- [middleclass v4.1.1](../vendor/packages/freekill-core/lua/lib/middleclass.lua) 与 [inspect.lua 3.1.0](../vendor/packages/freekill-core/lua/lib/inspect.lua) 保留 Enrique García Cota 的 MIT 声明。
- [json.lua 0.1.2](../vendor/packages/freekill-core/lua/lib/json.lua) 保留 rxi 2020 年 MIT 声明。[debugger.lua](../vendor/packages/freekill-core/lua/lib/debugger.lua) 保留 Scott Lembcke 与 Howling Moon Software 2023 年许可，本地宿主不加载调试器。
- [core 的 CBOR 实现](../vendor/packages/freekill-core/lua/server/rpc/cbor.lua)注明 MIT 与 Zash/lua-cbor 来源。为补充其仅有的短标记，以下保留作者发布的许可。以 [LuaRocks 官方源包页](https://luarocks.org/modules/zash/lua-cbor/1.0.0-1)标出的 SHA-256 `3f964b37770dcbc0b2622cd194f9485b6f3327ea65234126e03ce992f8d6b1e8` 校验后，从 `lua-cbor-1.0.0/COPYING` 读取。此处的版本号只标识许可文本来源，没有声称 core 的改写版和该源包字节相同。

```text
Copyright (c) 2014-2015 Kim Alvefur

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```
