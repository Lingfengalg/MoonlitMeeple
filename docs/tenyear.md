# 十周年将池与小桌模式

> 本文保留 0.2.0 十周年基线的审计记录。0.3.0 后续收录的手杀包和依赖见[手杀审计](mobile-audit.md)，现行版本以[覆盖表](coverage.md)和[授权声明](../NOTICE.md)为准。

审计基线为 2026-12-27，十周年源包固定在 [8a881b9](https://gitee.com/qsgs-fans/tenyear/commit/8a881b9ee3c622170be4c1b98fd511731ebc21a1)。读者可从 [版本与许可](upstream.md)、[十周年文件清单](../vendor/tenyear.json)、[运行时武将检查](../tests/roster.py) 与最新运行结果（`evidence/roster-test.json`）交叉核对。本文列出上游内容和接入风险。某个技能已随源码交付、能注册进引擎、能在指定将池选到，以及通过了网页实战测试，是四种不同的结论。

## 将池规模

[主入口](../vendor/packages/tenyear/init.lua)装入 11 个子包。以下按本次固定源码清点。文件数只计 `pkg/<子包>` 下 Lua，另有根入口和英文翻译各一份。注册数取实际 Lua 引擎的 `Fk.generals`。AI 列按含 `:addAI(` 的技能文件数计，包含复用其他技能已有策略的情况。辅助库列按直接引用 `packages.utility.utility` 的技能文件数计，未将间接依赖混入。

| 子包 | 内容 | Lua 文件 | 武将注册 | 显式 AI | 直接引用辅助库 |
|---|---|---:|---:|---:|---:|
| [tenyear_ex](../vendor/packages/tenyear/pkg/tenyear_ex/init.lua) | 界一将成名 | 85 | 54 | 9 | 0 |
| [tenyear_huicui](../vendor/packages/tenyear/pkg/tenyear_huicui/init.lua) | 群英荟萃 | 683 | 337 | 44 | 10 |
| [tenyear_mou](../vendor/packages/tenyear/pkg/tenyear_mou/init.lua) | 谋 | 123 | 63 | 9 | 13 |
| [tenyear_other](../vendor/packages/tenyear/pkg/tenyear_other/init.lua) | 其他 | 51 | 29 | 2 | 3 |
| [tenyear_sp](../vendor/packages/tenyear/pkg/tenyear_sp/init.lua) | 限定专属 | 102 | 39 | 19 | 2 |
| [tenyear_star](../vendor/packages/tenyear/pkg/tenyear_star/init.lua) | 星河璀璨 | 56 | 24 | 1 | 1 |
| [tenyear_test](../vendor/packages/tenyear/pkg/tenyear_test/init.lua) | 测试服 | 32 | 13 | 1 | 1 |
| [tenyear_token](../vendor/packages/tenyear/pkg/tenyear_token/init.lua) | 衍生牌 | 11 | 0 | 0 | 0 |
| [tenyear_wei](../vendor/packages/tenyear/pkg/tenyear_wei/init.lua) | 威 | 40 | 16 | 5 | 0 |
| [tenyear_xinghuo](../vendor/packages/tenyear/pkg/tenyear_xinghuo/init.lua) | 星火燎原 | 45 | 25 | 4 | 1 |
| [tenyear_yj](../vendor/packages/tenyear/pkg/tenyear_yj/init.lua) | 一将成名 | 45 | 24 | 7 | 1 |
| 合计 | 11 个子包 | 1,273 | 624 | 101 | 32 |

合并身份局注册 **651 个条目，可选 618 个**。其中标准注册 26、可选 25，十周年注册 624、可选 593，另有 1 个仅供变将的徐氏。十周年中 13 个测试条目、10 个谋包条目，以及[宿主](../server/host.lua)从初选排除的 8 个联动条目不可选。按 最新运行结果（`evidence/roster-test.json`），可选池去重的非主公技能 ID 为 1,197，直接声明与两层关联技能的未解析项均为 0。基础卡牌注册数为 160，合并后为 172，含衍生牌，实际牌堆张数由模式和牌堆规则确定。

## 首批推荐体验与复测重点

以下按是否需要额外交互、AI 以及规则边界挑选，可用于确定优先试玩和补测顺序。技能名链接指向真实的固定 Lua 源文件。单个技能文件没有声明策略时，响应仍可能由通用处理器、默认答复或上游强制效果完成。表中“建议检查”未承诺对应场景已逐项通过。

| 武将及键名 | 规则入口 | 建议检查 |
|---|---|---|
| 孙礼 `sunli` | [伉厉](../vendor/packages/tenyear/pkg/tenyear_yj/skills/kangli.lua) | 复用枭姬的发动策略。受伤及造成伤害可触发，后续弃牌只处理仍在手里的标记牌。 |
| 界郭淮 `ty_ex__guohuai` | [精策](../vendor/packages/tenyear/pkg/tenyear_ex/skills/jingce.lua) | 自带发动策略。检查用牌数量与花色的两个门槛，以及额外摸牌和出牌阶段的顺序。 |
| 段煨 `duanwei` | [狼灭](../vendor/packages/tenyear/pkg/tenyear_huicui/skills/langmie.lua) | 复用闭月的发动策略。检验其他角色出牌与结束两阶段，各自的摸牌、弃牌和伤害时机。 |
| 沙摩柯 `shamoke` | [蒺藜](../vendor/packages/tenyear/pkg/tenyear_huicui/skills/jilis.lua) | 计算使用和打出牌的累计序号，换武器后重新按当前攻击范围判断。 |
| 王双 `wangshuang` | [追猎](../vendor/packages/tenyear/pkg/tenyear_huicui/skills/zhuilie.lua) | 锁定技。检查攻击范围外的目标、判定结果、额外伤害、失去体力与杀次数。 |
| 樊稠 `fanchou` | [兴乱](../vendor/packages/tenyear/pkg/tenyear_huicui/skills/xingluan.lua) | 单目标牌结算后发动，每阶段一次。检查牌堆中无六点牌时的分支和他人视野。 |
| 李傕郭汜 `ty__lijueguosi` | [凶算](../vendor/packages/tenyear/pkg/tenyear_huicui/skills/xiongsuan.lua) | 主动技。只能选择一张可弃手牌和一个目标，分开检查自选与选他人、结算中死亡和每阶段限次。 |
| 臧霸 `ty__zangba` | [横江](../vendor/packages/tenyear/pkg/tenyear_huicui/skills/hengjiang.lua) | 多点伤害的重复触发、当前回合手牌上限变化及回合结束时补牌。 |
| 乐进 `ty__yuejin` | [骁果](../vendor/packages/tenyear/pkg/tenyear_huicui/skills/xiaoguo.lua) | 两人依次响应，第一步弃手牌，第二步检查装备牌或伤害分支。 |
| 界朱然 `ty_ex__zhuran` | [胆守](../vendor/packages/tenyear/pkg/tenyear_ex/skills/danshou.lua) | 回合内成为目标的次数、是否已摸牌、对方零手牌时的伤害询问。 |
| 忙牙长 `mangyachang` | [截刀](../vendor/packages/tenyear/pkg/tenyear_huicui/skills/jiedao.lua) | 选择加伤数，只有受伤角色存活才执行对应弃牌。 |
| 乐就 `ty__yuejiu` | [催进](../vendor/packages/tenyear/pkg/tenyear_huicui/skills/cuijin.lua) | 其他角色使用杀或决斗时响应，检查弃牌、伤害基数及未造成伤害的后续结算。 |

下一批可优先处理[界马岱的潜袭](../vendor/packages/tenyear/pkg/tenyear_ex/skills/qianxi.lua)、[界徐盛的破军](../vendor/packages/tenyear/pkg/tenyear_ex/skills/pojun.lua)、[界于禁的镇军](../vendor/packages/tenyear/pkg/tenyear_ex/skills/zhenjun.lua)、[界曹彰的将驰](../vendor/packages/tenyear/pkg/tenyear_ex/skills/jiangchi.lua)。需分别检查颜色禁用、私有牌堆与回合末返还、多人暗牌选择，以及带下拉选项的主动技能与弃牌要求。对他人的未知手牌，仅允许使用不泄露牌 ID、点数和花色的选择控件。

## 已发现的跨包依赖

首轮使用标准、十周年、utility 和选定模式文件时，身份局名义可选 626 个。检查原始 `other_skills` 和 `all_skills` 后，发现其中 28 位存在 31 个不同的直接技能缺项。原因是仅调用 `getSkillNameList(false)` 可能静默忽略未注册字符串。在先排除这 28 位后，进一步检查关联与附加技能，仍发现 14 位可选将有未解析引用。这是早期诊断记录，修复后是否还有遗漏以最新报告（`evidence/roster-test.json`）为准。

[声明依赖清单](tenyear-dependencies.json)记录六个 Qsgs-Fans 仓库的提交、根许可证 Git blob、预期技能键、文件字节数及关联武将。首轮 31 个直接键与 24 个关联键有 2 个重叠，得到 53 项。再补入 [英魂](../vendor/packages/shzl/pkg/forest/skills/yinghun.lua)后，清单实载 54 份原生技能 Lua，合计 101,041 字节。下表仅统计这 54 份，运行中另行取得的技能见下节。

| 来源仓库 | 固定提交 | 实载数 | 主要内容 |
|---|---|---:|---|
| [yj](https://gitee.com/qsgs-fans/yj/commit/f704d22aea70558d247ad57bf28e96bb33dcf8ce) | `f704d22aea70558d247ad57bf28e96bb33dcf8ce` | 20 | 一将成名 2011 至 2016 的直接技能，含落英、伤逝、奇策、仁心等。 |
| [SP](https://gitee.com/qsgs-fans/SP/commit/197491d683712336444cd5b76c8f09865e6934c9) | `197491d683712336444cd5b76c8f09865e6934c9` | 3 | 笔伐、缜略与神威。 |
| [standard_ex](https://gitee.com/qsgs-fans/standard_ex/commit/23220132669228bc6a42d8b9ecc1753e3671d42e) | `23220132669228bc6a42d8b9ecc1753e3671d42e` | 11 | 界限突破的武圣、咆哮等及恂恂。 |
| [shzl](https://gitee.com/qsgs-fans/shzl/commit/20e0628108ab1a4f17f8f8b7694b5e36e8a01af5) | `20e0628108ab1a4f17f8f8b7694b5e36e8a01af5` | 8 | 八阵、崩坏、英魂、攻心、固政、挑衅、直谏、从谏。 |
| [ol](https://gitee.com/qsgs-fans/ol/commit/619c63889cae7033ef752e4c95e356da16f439f9) | `619c63889cae7033ef752e4c95e356da16f439f9` | 6 | 星河与 OL 界限突破的相关技能。 |
| [mobile](https://gitee.com/qsgs-fans/mobile/commit/2f21f423486d155b83ab0dcc1de2e6400f1ff6da) | `2f21f423486d155b83ab0dcc1de2e6400f1ff6da` | 6 | 手杀 SP 及神话再临界限突破相关技能。 |

六个仓库的根目录都提供 GPLv3。`standard_ex` 许可文件的 Git blob 为 `818433ecc0e094a4db1023c68b33f24344643ad8`，和其余五个仓库的 `94a9ed024d3859793618152ea559a168bbcbb5e2` 不同，经逐行比较内容相同，差别在换行。清单的 `alternatives` 另列 4 份仅供比对的 Lua。实查其声明名分别为 `mobile__jingong`、`ol_ex__leiji`、`congjianx` 和 `m_ex__zongshij`，均与所需技能键不相同。宿主只装载 `repositories` 中逐项核对的文件。

## 动态获得与变更武将

[动态清单](dynamic-deps.json)另含 6 份技能 Lua 和 1 份原生武将声明来源。两份清单共实载 60 个补充技能。对照 [加载器](../server/engine.py)和[注册入口](../server/host.lua)可见，宿主从固定文件中提取指定声明，技能仍由原生事件栈处理。

| 触发情形 | 新增依赖与验证点 |
|---|---|
| [界张春华](../vendor/packages/tenyear/pkg/tenyear_ex/skills/jueqing.lua)首次加倍伤害 | 伤害结算完毕时，移除界版技能并获得 [绝情](../vendor/packages/yj/pkg/yj2011/skills/jueqing.lua)。需对比后续伤害与失去体力事件。 |
| [威曹丕](../vendor/packages/tenyear/pkg/tenyear_wei/skills/sugang.lua)选择相应分支 | 临时获得 [行殇](../vendor/packages/shzl/pkg/forest/skills/xingshang.lua)，需核查技能到期移除与原已持有的情况。 |
| [孙翊](../vendor/packages/tenyear/pkg/tenyear_huicui/skills/xiongyis.lua)濒死且场上没有徐氏 | 从 [yj2017 入口第 54 行](../vendor/packages/yj/pkg/yj2017/init.lua#L54)注册隐藏徐氏，接入 [问卦](../vendor/packages/yj/pkg/yj2017/skills/wengua.lua)、[问卦附技](../vendor/packages/yj/pkg/yj2017/skills/wengua_active.lua)和 [伏诛](../vendor/packages/yj/pkg/yj2017/skills/fuzhu.lua)。若已有徐氏则走另一分支，涉及魂姿。 |

另一个缺口来自[界曹冲的称象](../vendor/packages/tenyear/pkg/tenyear_ex/skills/chengxiang.lua)。它在排牌时指定 `poxi_type="chengxiang"`，相应过滤器由[原版称象](../vendor/packages/yj/pkg/yj2013/skills/chengxiang.lua)注册。获得牌的点数之和不大于 13，十周年版在和为 13 时还有后续效果。

[将池测试](../tests/roster.py)核验六个技能、称象的 Poxi 方法及隐藏徐氏的注册、技能列表和初选状态。上述三条完整触发链仍需针对性对局验证。动态技能池也受已安装扩展影响。例如[评荐](../vendor/packages/tenyear/pkg/tenyear_huicui/skills/pingjian.lua)会过滤未注册候选。扩展变化会影响实际出现的技能组合。

## 网页控件实测

- [常用控件](../server/widgets.lua)支持单选、数值、复选、带目标的直接分支、看牌后选择和同时选牌与操作。9 个请求用例及两局实战（`evidence/widgets-test.json`）覆盖席位间选择隔离、过期点击、数量和返回格式。两局先按玩家点击触发技能，再交给原生托管完成。
- [自定义弹窗](../server/dialogs.lua)将 `ChooseSkillBox`、`ChooseGeneralSkillsBox`、`ChooseCardNamesBox`、`ChooseCardListBox`、`ChooseGeneralsAndChoiceBox` 的已知常规参数映射到网页选项。已测的场景包括扶汉、谟猷、十计、邃识、离宫、挈挟与会玩。重复选择同名牌及多个确认分支等未适配形式仍交给托管。
- [神邓艾的拓域](../vendor/packages/tenyear/pkg/tenyear_sp/skills/tuoyu.lua)复用[分牌界面](../server/arrange.lua)。只显示手牌和已开发区域，每区最多五张，返回值保留丰田、清渠、峻山三个位置，未开发的区域返回空数组。7 个请求用例及八局实战（`evidence/dialogs-test.json`）包含未开发区、超限、重复牌和非本席牌校验。实际对局通过网页同一操作入口提交本局首次特殊询问，后续交给引擎托管。

在工程根目录运行以下命令可复查控件。加 `--games` 会额外运行进程内对局。报告中的步数可能随原生 AI 的选择变化，检验重点包括可选项、答复格式和最终结算。这些检查没有启动浏览器。

```powershell
.\.venv\Scripts\python.exe -I -B tests\widgets.py --games
.\.venv\Scripts\python.exe -I -B tests\dialogs.py --games
.\.venv\Scripts\python.exe -I -B tests\brawl.py
```

## 仍需单独覆盖的交互

- [张昌蒲的严教](../vendor/packages/tenyear/pkg/tenyear_huicui/skills/yanjiao.lua)与[屈原的离骚](../vendor/packages/tenyear/pkg/tenyear_other/skills/lisao.lua)使用不同小游戏。要核对多席独立选择、超时默认值、乱序答复和结束后清理。
- [靖谋](../vendor/packages/tenyear/pkg/tenyear_mou/skills/jingmou.lua)、[割圆](../vendor/packages/tenyear/pkg/tenyear_sp/skills/geyuan.lua)、[堪舆](../vendor/packages/tenyear/pkg/tenyear_sp/skills/kanyu.lua)和 [显略](../vendor/packages/tenyear/pkg/tenyear_sp/skills/xianlue.lua)带有 QML 标记查看器引用。标记展示和需要玩家作答的弹窗须区分处理。堪舆还注册了自定义 `Poxi` 选牌方法。上述 QML 和对应媒体没有引入本项目。

## 小桌玩法与 AI

本表依据 [gamemode 固定版](https://gitee.com/qsgs-fans/gamemode/tree/e1fcc5570973d81077576591046858758fbb7b65/pkg/gamemodes)及 core 的模式声明。人数指上游支持的席位或操作者人数，不能代替当前网页菜单。核心 [SmartAI](../vendor/packages/freekill-core/ltk/server/ai/smart_ai.lua)会处理出牌、主动技、部分询问、选牌及选项，[TrustAI](../vendor/packages/freekill-core/ltk/server/ai/trust_ai.lua)处理使用与响应。上游很多模式只复用这些能力，并通过默认选项解决专用请求。未发现足以将整套模式宣称为拥有专门战术 AI 的证据。

| 模式 | 上游可用人数 | 依赖、直接约束及验证重点 |
|---|---|---|
| [身份](../vendor/packages/freekill-core/standard/pkg/init.lua) | 2–8 | 复用标准主忠反内规则。二人为主反，三人加入内奸，四人再加忠臣。选将采用单独请求，常规操作由核心 AI 接手。 |
| [欢乐斗地主](../vendor/packages/gamemode/pkg/gamemodes/1v2.lua) | 3 | 复用标准包的飞扬、跋扈。地主多两个候选、体力与上限各加一。`noRebelReward` 控制阵亡补偿，`buddyRebel` 控制队友信息。按实装设置描述。 |
| [2v2](../vendor/packages/gamemode/pkg/gamemodes/2v2.lua) | 4 席，另有两人一控二 | [单独规则技能](../vendor/packages/gamemode/pkg/gamemodes/rule_skills/2v2.lua)让四号位起手多一张、首回合少摸一张。普通四席分 1/4 与 2/3 两队。机器人选将可走缺省选择。禁将、备选、双方锁将和一人控制两将需要单独支持。 |
| [专用 1v1](https://gitee.com/qsgs-fans/gamemode/blob/e1fcc5570973d81077576591046858758fbb7b65/pkg/gamemodes/1v1.lua) | 2 | 有专用武将、牌包、换将规则和轮选对话框。专用赛制尚未接入。 |
| [虎牢关](https://gitee.com/qsgs-fans/gamemode/blob/e1fcc5570973d81077576591046858758fbb7b65/pkg/gamemodes/1v3.lua) | 4 | 需要成对的虎牢形态和专门规则。神吕布开局会检查四件特定衍生装备，缺项可能直接结束。 |
| [克隆大作战](https://gitee.com/qsgs-fans/gamemode/blob/e1fcc5570973d81077576591046858758fbb7b65/pkg/gamemodes/clone.lua)与 [3v3](https://gitee.com/qsgs-fans/gamemode/blob/e1fcc5570973d81077576591046858758fbb7b65/pkg/gamemodes/3v3.lua) | 前者 4、6、8，后者 2 或 6 | 克隆需要投票小游戏，上游通过正数玩家 ID 识别有效票。本工程的机器人也使用正数 ID，接入前需单独适配。3v3 的双人版本仍要控制六席，额外涉及轮选和指挥。 |
| [应变](https://gitee.com/qsgs-fans/gamemode/blob/e1fcc5570973d81077576591046858758fbb7b65/pkg/gamemodes/variation.lua)与[用间](https://gitee.com/qsgs-fans/gamemode/blob/e1fcc5570973d81077576591046858758fbb7b65/pkg/gamemodes/espionage.lua) | 2–8 | 都借用身份逻辑，但替换牌堆和附加响应会改变可操作牌、结算与 AI 判断。 |
| [文和乱武](https://gitee.com/qsgs-fans/gamemode/blob/e1fcc5570973d81077576591046858758fbb7b65/pkg/gamemodes/chaos_mode.lua) | 4–10 | 需单独规则技能、特殊牌和随机事件。应覆盖首轮事件与牌库替换。 |
| [1v2 大乱斗](../vendor/packages/gamemode/pkg/gamemodes/1v2_brawl.lua) | 3 | 使用辅助库的联合选技和[获取技能规则](../vendor/packages/gamemode/pkg/gamemodes/rule_skills/1v2_brawl.lua)，实测见下文。 |
| [国战](https://gitee.com/qsgs-fans/hegemony/blob/c02fa71089f8440b86c274c33157fb74817312b6/pkg/gamemodes/new_hegemony_mode.lua) | 2–10 | 另一个 [GPLv3 仓库](https://gitee.com/qsgs-fans/hegemony/blob/c02fa71089f8440b86c274c33157fb74817312b6/LICENSE)，仅调研。依赖同势力双将、暗将、亮将、专用技能及牌包。上游选将流程中仍留有设置 AI 的待办。 |

### 三人 1v2 大乱斗

[模式正文](../vendor/packages/gamemode/pkg/gamemodes/1v2_brawl.lua)固定在 Git blob `271c4c9df723e7a8de1393147fe4a2f9cc36395a`，[规则技能](../vendor/packages/gamemode/pkg/gamemodes/rule_skills/1v2_brawl.lua)固定在 `ad881814cc11690b9aeb1ba6c8eec07511058420`。与欢乐斗地主同属上游 `1v2_mode` 系列，实际模式 ID 为 `brawl_mode`。两套将池均需 [utility](../vendor/packages/utility/utility.lua) 和核心的 [preferences](../vendor/packages/freekill-core/lua/ui_emu/preferences.lua)。

角色随机分配，地主体力 5、两位农民各 4。当前 `generalNum=3`，因而地主从 4 个候选技能中选 3 个，农民各从 3 个候选技能中选 2 个。随机技能池按原生条件过滤，抽取失败有上游提前结束保护。开启 `addLordSkill` 后，地主另有飞扬、跋扈。三席直接使用曹操、孙权、刘备的历史人物编号作为身份图标，无头像选择请求，也无需真实头像图片。实际技能来自各席的联合选技，网页按玩家当前技能显示。

农民阵亡时，另一位农民可选择摸两张，受伤时还可选择回复。**该固定版本的 `Cancel` 也会进入回复分支**，见[第 194–207 行](../vendor/packages/gamemode/pkg/gamemodes/1v2_brawl.lua#L194)。本地沿用这一处理，不另行改变补偿规则。实际回复量受体力上限约束。

六局回归（`evidence/brawl-test.json`）分别使用标准、十周年将池，每种运行一个、两个、三个受控席位，其余为原生机器人。脚本逐席比对全部候选、交错点选、验证技能数量与真实挂载，然后以原生托管完成对局。辅助库为机器人提供随机缺省选择，不能保证组合强度。

### 后续模式评估

专用 1v1 要增加 [登场事件](https://gitee.com/qsgs-fans/gamemode/blob/e1fcc5570973d81077576591046858758fbb7b65/pkg/1v1_generals/1v1_util.lua)、[专用牌包](https://gitee.com/qsgs-fans/gamemode/blob/e1fcc5570973d81077576591046858758fbb7b65/pkg/1v1_cards/init.lua)和[替换武将规则](https://gitee.com/qsgs-fans/gamemode/blob/e1fcc5570973d81077576591046858758fbb7b65/pkg/gamemodes/rule_skills/1v1.lua)，还需轮选、后备将信息和切换后的状态恢复。克隆大作战的 `clone_sel` 需要按队投票、同票裁决和队友信息隔离。该版本模式中引用 `#m_clone_rule&`，规则目录中未找到同名独立模块，需核验实际加载结果。文和乱武需[模式牌组](https://gitee.com/qsgs-fans/gamemode/blob/e1fcc5570973d81077576591046858758fbb7b65/pkg/chaos_mode_cards/init.lua)和[事件规则](https://gitee.com/qsgs-fans/gamemode/blob/e1fcc5570973d81077576591046858758fbb7b65/pkg/gamemodes/rule_skills/chaos.lua)，且部分规则涉及 `wansha` 与 `poison`。这些候选模式仅作静态审计。

后续优先顺序建议先为当前四种玩法补齐特殊询问与独立回归，再处理四席禁选、备选和锁将，最后评估新 1v1 与虎牢关的专属依赖。引入每个模块时先比对许可证、文件标识和技能键，再检查新关联和模式白名单，并以真实浏览器分别核对本人、队友、对手能看到的信息。
