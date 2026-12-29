# 手杀规则包与依赖审计

复核于 2026-12-29（UTC）。这里只核验新月杀的 Lua 规则。一个子包出现在上游目录、完整取到源码、通过引擎注册、实战覆盖全部技能是四个不同结论。实际可选人数与对局记录以本版引擎和测试报告为准。

## 第一轮接入的三组

原有 618 将基线保留。首三组共登记 94 个将 ID，5 个为变身或隐藏形态，可选 89 将。工程接入后已确认注册 707 将。已用 `--vendor` 只读复核这三组及其必要依赖共 205 份 Lua 文件，均与原始 Git 对象及当前锁文件一致。这个数字包含已存在的同一路径 `zongshij.lua`，不代表新增文件数。

| 上游目录 | 注册名 | 登记 / 隐藏 / 可选 | 入口所列不同技能名 | 技能文件 | 关键依赖 |
|---|---|---:|---:|---:|---|
| mobile_lxxh | mobile_lxxh | 11 / 2 / 9 | 21 | 25 | utility、gamemode 的 derived_cards |
| mobile_bingshi | mobile_bingshi | 43 / 3 / 40 | 86 | 92 | utility、derived_cards、奇策、看破、困奋 |
| yj_ex | m_yj_ex | 40 / 0 / 40 | 72 | 58 | yj、SP、standard_ex、utility |

### 需要保留的上游行为

- 龙血玄黄要保留 `mobile2__caomao` 与 `mobile2__simazhao` 两个隐藏变体。曹髦通过 `@mobile__qianlong_daoxin` 依次获得清正、酒诗、放逐、决进，司马昭有切换形态的逻辑。清正依赖 `U.askForChooseCardList`。原客户端的 `qianlong.qml` 仅是标记的显示入口，Web 应读取实际标记值。
- 司马昭的挟征会使用 `mobile__enemy_at_the_gates`。它由 `gamemode/pkg/derived_cards/init.lua` 注册，对应技能会设置 `useByEnemyAtGate`。同一包也给势董昭的妙略提供 `underhanding`。同名的普通版兵临城下有另一份技能脚本。只装 `mobile_derived` 无法补齐这些调用。
- 兵势篇保留 `m_shi2__weiyan`、`m_shi3__weiyan`、`m_shi2__zhouyu`。势桓阶的共谋动态授予 `qice` 和 `kanpo`，势魏延的 `zhongao` 会获得 `kunfen`。势辛宪英、势贺齐等用到辅助技能，须让包原有注册代码执行。客户端还需覆盖充能、私有标记、联合选牌、数值选择、`askToPoxi` 与 `#choose_path`。
- 界一将成名的文件夹叫 `yj_ex`，开关与引擎内包名为 `m_yj_ex`。界钟会的自立会取得 `paiyi`，矫诏使用附属技 `m_ex__jiaozhao&`。界一将成名依赖 12 个一将成名基础技能、另外一个觉醒后技能、SP 的自守和界标准的趫猛。原工程另有 `luoying`、`qianju`、`zhaofu` 等定义。
- `mobile/pkg/yj_ex/skills/zongshij.lua` 的原单文件依赖与整包内文件 Git blob 同为 `b5c2ff180c7550619c9ba1f8fbcadaabcbaa97b2`。整包加载后只能注册一次。始终以包名与原始 ID 区分版本。核心的 `General:initialize` 另取 ID 的末段作为同将名，`Engine:addGeneral` 对重复完整 ID 报错，`Engine:addSkill` 的重名告警也应排查。
- 三包入口的字面将 ID 与接入前 vendor 中按 `General:new` 提取的完整同名 ID 无交集。静态检索包括不可选将及依赖文件，所以不能从扫描命中数推出 618 人名录。Lua 的动态技能、变身和多人交互仍需走实局验证。

### 载入范围

在现有 FreeKill Lua 宿主中，通过既有包加载和安装流程显式选择下面的模块。要先保证标准包、utility 和跨包技能已就绪。这里仅列出模块路径，不是能独立运行的脚本。

```lua
local cards = require "packages.gamemode.pkg.derived_cards"
local lxxh = require "packages.mobile.pkg.mobile_lxxh"
local bingshi = require "packages.mobile.pkg.mobile_bingshi"
local yjEx = require "packages.mobile.pkg.yj_ex"
```

完整上游 `mobile/init.lua` 会同时导入翻译和所有 11 个子包。隔离目录把这份入口存为 `reference/init.lua` 供授权核验，不能把它当作本版的包加载器。原版核心 `ltk/core/package.lua` 的 `loadSkillSkelsByPath` 会扫描对应 skills 目录，缺失模块或脚本加载失败时，仅完成开局无法证明全部技能可用。衍生卡按上游包注册，同时验证普通摸牌堆和实体牌编号。


### 第四组稀有专属

`mobile_rare` 完整入口与 97 份技能脚本已核验。入口有 41 条直接写明 ID 的记录和循环构造的 10 位隐藏常侍。崔芙另两种形态与施绩也设置了 `total_hidden`，共登记 51 个 ID，隐藏 13 个，通常可选 38 位。四包合计 127 个非隐藏 ID，与原有 618 人合并后，运行时融合池共 745 个可选 ID。手杀池含 25 位标准将，共 152 个可选 ID。127 个新增 ID 已在两个池分别走到结算。

- 该包还要引入 `packages.mobile.pkg.mobile_derived`、`packages.mobile.mobile_util`、`packages.mobile.pkg.mobile_rare`。明置辅助模块是手杀仓库根目录的 `mobile_util.lua`，与 utility 仓库中的同名文件分属两个模块。
- 神吕布使用神将包的 `kuangbao`、`shenfen`。神司马懿的极略会动态获得 `fangzhu`、`wansha` 以及已有的 `guicai`、`jizhi`、`zhiheng`。四份额外依赖来自锁定的 shzl 仓库，不需要新增仓库。
- 张奋的渠冲、魔曹植的黍离等脚本会准备衍生牌，`quchong.lua`、`shuli.lua`、`xiaxing.lua` 使用手杀衍生牌，`tianshu.lua` 还依赖 gamemode 的 `js__peace_spell`。卡牌来源和真实牌堆应分别校验。
- 南华老仙的御风向 `MiniGame` 发送请求。网页端提供六步纸鸢路线，服务器按每次选择结算 0–3 星，最后交还锁定的技能 Lua。浏览器已验证中途刷新与三星路径，离线测试拒绝伪造分数。交互是本版独立设计。未获取原小游戏 QML、音乐和图像。
- 十常侍的党锢发送 `CustomDialog`，其中 `skill_name` 为 `jiedang`。按 `component.prop.mainGeneral`、`deputyGenerals`、`disabledGeneral` 显示主将和可选副将，提交 `{general: id}`，服务端须复核候选清单、禁用项、受询席位与当前请求。空回复由上游随机选取。本版已验证可选副将、禁用项、换形与正常完整对局。只剩两名候选和所有超时路径仍需分支覆盖。

## 请求与可见性

四包及对应衍生卡和依赖中静态识别到 26 个不同的 `askTo*` 调用。已在锁定的 `freekill-core/ltk/server/room.lua` 中逐项核对定义。下表按上游委托关系归类，省略方法名前缀 `askTo`。函数存在只能证明 API 可解析，无法替代真实浏览器应答测试。

| 上游方法 | 最终请求或委托 |
|---|---|
| Cards、ChoosePlayers、Discard、UseVirtualCard、ChooseCardsAndPlayers、ChooseToMoveCardInBoard、JointCards、Number、UseActiveSkill、UseRealCard、Yiji | AskForUseActiveSkill。联合选牌分别向相关席位询问 |
| Choice、Choices | AskForChoices |
| ChooseCard、ChooseCards、Poxi | AskForCardChosen 或 AskForPoxi，视选择数量和区域而定 |
| SkillInvoke | AskForSkillInvoke |
| MoveCardInBoard | AskForMoveCardInBoard |
| ViewCardsAndChoice | 通过 ChooseCardsAndChoice 转为 AskForCardsAndChoice |
| ArrangeCards、Guanxing | AskForArrangeCards，观星调用排列接口 |
| UseCard、Response | AskForUseCard、AskForResponseCard |
| ChooseSkills、CustomDialog | CustomDialog，前者使用 ChooseSkillBox |
| MiniGame | MiniGame |

另有 11 个直接引用的 utility 名称，均在 `utility/utility.lua` 或 `utility/mobile_util.lua` 找到定义。清正的 `askForChooseCardList`、矫诏的 `askForChooseCardNames` 走自定义弹窗，`askForCardByMultiPatterns` 走主动技，`doStrategy` 走双人选项。其余包括 `ConvertSuit`、`getLostCardsFromMove`、`SkillChargeChanged`、`skillCharged` 和三个私有标记接口。

- 明置只对当前可见的牌生效。手杀的 `cardIsVisible` 将装备区、判定区和带 `@@mobile_visible_card-inarea` 的牌视为可见。对其他玩家的手牌只应公开满足这一条件的牌。换区、失去标记、换主、重连时重新计算，不能沿用旧客户端缓存或直接下发整手牌。
- `yance`、`fangqiu`、`sifeng` 会使用 `setPrivateMark`、`getPrivateMark` 或 `showPrivateMark`。对 `@[private]` 字段须按观察者过滤，直到上游明确公开。未公开的协商选择、预览牌、私密标记不应出现在其他座位收到的消息、战报、浏览器日志或截图中。
- 换将后保留主副将身份、相关技能、旧技能移除和合法标记，不能让隐藏形态直接进入选将池。重复技能、动态技能缺失、过期答复和未处理请求应分别记录。机器人走完一局不能证明人类操作已覆盖。

## 暂未接入的六个将包

固定树共有 11 个子包，其中 10 个将包、1 个纯衍生牌包。四个正式将包和衍生牌已取得。其余六个中没有已证明能完整接入的包。下表的将数来自已验入口的字面记录，不是可选数量，脚本数只统计 `skills/*.lua`。文件名相似不能代替技能 ID 一致的证据。

| 包目录 | 入口记录 / 技能脚本 | 核验结论 |
|---|---:|---|
| mobile_jsrg | 3 / 4 | 起刘备缺 `zhenqiao`，起孙坚缺 `pingtao`。锁定 ol 包的孙坚使用 `ol__pingtao`，技能 ID 不同。起王允的两个技能调用现有 utility 议事，但单独一将不能算完整包 |
| mobile_shiji | 48 / 116 | 费祎需要 `os__shengxi`，本次基线无此定义。五灵、榻谟另需两种自定义交互 |
| mobile_sp | 103 / 206 | 尚缺 `os__duoduan`、`os__juezhu`、`os__qingkou`、`os__zhiming` 的可靠来源，原工程携带的四份 SP 子目录依赖不能替代整包 |
| mobile_mougong | 57 / 121 | 锁定路径 `pkg/mobile_mougong/skills/jianxiong.lua` 返回 HTTP 451，立即停止。先前已核对的 28 份源码移至本机 `.local/mobile-candidate/incomplete-mobile_mougong`，不在 packages 内，也不在工具白名单与交付清单内 |
| shzl_ex | 未核实 / 47 | `pkg/shzl_ex/init.lua` 返回 HTTP 451，停止读取。旧基线中的三份原始技能仍可作为原依赖使用 |
| mobile_test | 29 / 55 | 测试服含非普通武将条目。可能可用同仓库的 `chonglei` 和其他技能，仍缺 `mou__tuxi` 的完整闭包核对，`jinzu` 与文件名 `jingzu` 也不能直接等同。未获取该测试包 |

没有尝试通过镜像、变更地址、替代版本或其他途径获取被拒绝的文件。以上仅就现有十个固定仓库索引与本次获准审计的规则文件作结论，不代表其他仓库没有相应实现。
## 许可证与固定来源

只取下表公开项目已锁定的纯文本。每个仓库都核对 `vendor/<仓库>.json` 的来源、提交和 `LICENSE` 对象，再逐文件核验 Git blob。mobile 根入口的首行与 gamemode 衍生包入口均为 `SPDX-License-Identifier: GPL-3.0-or-later`。其余依赖保留各仓库随附的 GNU GPL v3 正文和文件原有声明。不要从 Lua 的开源许可推断所有图像、音频、台词录音、商标、动画或 QML 有相同授权。本次没有获取上游媒体内容、下载 QML 或安装二进制。核验工具只做文本与哈希检查。上游 Lua 字面翻译和路径按原文保留，不会自动提供或播放媒体。

| 仓库 | 固定提交 |
|---|---|
| [mobile](https://gitee.com/qsgs-fans/mobile/tree/2f21f423486d155b83ab0dcc1de2e6400f1ff6da) | `2f21f423486d155b83ab0dcc1de2e6400f1ff6da` |
| [gamemode](https://gitee.com/qsgs-fans/gamemode/tree/e1fcc5570973d81077576591046858758fbb7b65) | `e1fcc5570973d81077576591046858758fbb7b65` |
| [shzl](https://gitee.com/qsgs-fans/shzl/tree/20e0628108ab1a4f17f8f8b7694b5e36e8a01af5) | `20e0628108ab1a4f17f8f8b7694b5e36e8a01af5` |
| [SP](https://gitee.com/qsgs-fans/SP/tree/197491d683712336444cd5b76c8f09865e6934c9) | `197491d683712336444cd5b76c8f09865e6934c9` |
| [yj](https://gitee.com/qsgs-fans/yj/tree/f704d22aea70558d247ad57bf28e96bb33dcf8ce) | `f704d22aea70558d247ad57bf28e96bb33dcf8ce` |
| [standard_ex](https://gitee.com/qsgs-fans/standard_ex/tree/23220132669228bc6a42d8b9ecc1753e3671d42e) | `23220132669228bc6a42d8b9ecc1753e3671d42e` |
| [utility](https://gitee.com/qsgs-fans/utility/tree/eb79e51e5c597d37f1650de5b3ef78aa11ddf888) | `eb79e51e5c597d37f1650de5b3ef78aa11ddf888` |
| [freekill-core](https://gitee.com/qsgs-fans/freekill-core/tree/61969e9ea932a208682e722b042190176641ef7d) | `61969e9ea932a208682e722b042190176641ef7d` |
| [tenyear](https://gitee.com/qsgs-fans/tenyear/tree/8a881b9ee3c622170be4c1b98fd511731ebc21a1) | `8a881b9ee3c622170be4c1b98fd511731ebc21a1` |
| [ol](https://gitee.com/qsgs-fans/ol/tree/619c63889cae7033ef752e4c95e356da16f439f9) | `619c63889cae7033ef752e4c95e356da16f439f9` |

mobile 根入口的 Git blob 是 `893a18427d152a71e78a6996330ec4f636ee8266`，其许可文件为 `94a9ed024d3859793618152ea559a168bbcbb5e2`。standard_ex 的许可文件独立核验为 `818433ecc0e094a4db1023c68b33f24344643ad8`。引擎接入使用原始规则模块，保留 `vendor/packages/<仓库>/LICENSE`、顶层许可证、来源清单和完整对应源代码。

## 复核方式

Windows 已有环境中从项目根执行。工具仅依赖 Python 标准库，不需要启动服务。已实测以下 15 组在隔离目录和已接入 vendor 中均通过，涉及 320 份规则 Lua。未把相同仓库的许可证和授权入口重复算为技能。普通验证全程离线。

```powershell
$groups = @(
  'mobile_lxxh', 'mobile_bingshi', 'yj_ex', 'mobile_rare', 'mobile_util',
  'derived_cards', 'mobile_derived', 'kanpo', 'kunfen', 'god_skills',
  'forest_skills', 'yj_ex_skills', 'qiaomeng', 're_zishou', 'paiyi'
)
foreach ($group in $groups) {
  .\.venv\Scripts\python.exe -B tools\mobile_sources.py $group --vendor
  if ($LASTEXITCODE -ne 0) { throw "核对失败 $group" }
}
```

- `--vendor` 仅读取实际文件和已有锁清单，可用于不含 `.local` 的交付包。已安装文件、提交、许可证和 Git blob 必须一致，完整子包还检查目录有无额外文件。
- 省略选项时只读核对本机 `.local/mobile-candidate`。该目录不应打进交付包。工具按现有字节重新生成清单内容并与原文件逐字节比对，拒绝覆盖已有差异。
- 只有明确指定 `--fetch` 才能联网，例如 `.\.venv\Scripts\python.exe -B tools\mobile_sources.py mobile_lxxh --fetch`。只可请求白名单内、指定提交的公开 Gitee 纯文本，串行访问且只允许跳转至同一路径的官方原文主机。拒绝跨域、非文本、超限、非 UTF-8、含空字节或 Git blob 不符的内容。整组取得并核验后才写入隔离目录，失败不尝试替代来源，不修改 vendor。
- 已验证 `--fetch --vendor` 同时出现时命令以参数错误退出。脚本不接受任意 URL、路径、版本或未知包名。实际重新取源码可能受上游网络与访问状态影响。

### 本机候选清单校验值

`tools/mobile_sources.py` 内嵌逐文件 Git blob。下表是本次复核时 `.local/mobile-candidate/<组名>.json` 的 SHA-256。每份清单还包含每个文件独立的 SHA-256，未将整个仓库打包。物理文件路径相对于 `packages/<来源>`。以标准 UTF-8 字节和 LF 换行计算。

| 组名 | 来源 | Lua 数量 | 清单 SHA-256 |
|---|---|---:|---|
| `derived_cards` | gamemode | 10 | `ebd58d6491f25b3eeee72573d202896aa87cd9808eb48bc668c299b079dd8f5b` |
| `forest_skills` | shzl | 2 | `b5f2c7f27502709ed3a5bdce22ca46ccbb891a13cdcf746bd864f5f71dbfca07` |
| `god_skills` | shzl | 2 | `f861f575f2740e2fe2bd4e34b622227efac891cc2dca2d7fbf03a6c7bb2d33fe` |
| `kanpo` | shzl | 1 | `0bf67df14d277c9dfce5677de9abc0d024a4b014edff5c13e010d867762756f8` |
| `kunfen` | SP | 1 | `d5e5759c943366d030e2e0de7f3cb1bab08cf808d1c8aeef9e72a9c2ca5bb93c` |
| `mobile_bingshi` | mobile | 93 | `47c041cb4cdf4e3ae7d36df951d22483dd2d5c841e34d1d9e5df932fc67afc15` |
| `mobile_derived` | mobile | 12 | `311de053de0d852ca72acb673bc0ce738e94e6b67d2171cb535dab9d56ea82bb` |
| `mobile_lxxh` | mobile | 26 | `4a4dd122e1904fcfed40f7fed98da61e1ba72ad67e6ca45531ad4fe1c04b1473` |
| `mobile_rare` | mobile | 98 | `889b2245c42d30eaa67b4b541dba1620ec2330d4735890ec2b0d0220f502e04d` |
| `mobile_util` | mobile | 1 | `2ad8a9b0ca0e8f809adcbf16dd77119b6c98a0b9f3f599d14a9d35d3dca5910c` |
| `paiyi` | yj | 1 | `0ba387666a1e47effff4f9beb8fe67cc54501dc05dddd205ae0a5328982e4c15` |
| `qiaomeng` | standard_ex | 1 | `1328136461114e56a0f005897ddeea9b421c02aa1ec08fd60f22c07af52f9b5a` |
| `re_zishou` | SP | 1 | `7a3d81b66a40838c325eab67943ac92dc131173f80a7661348e0fabcba7a760a` |
| `yj_ex_skills` | yj | 12 | `48e353f6f6c9a88320767de5a7b7cecc37fa19e2fdd608222a0f23b73fde75bf` |
| `yj_ex` | mobile | 59 | `e048ef2c1d2a77e2301c6e5ea7ae55b0af7a94f3e46c1ef7030954dc0f93906f` |

## 四组非隐藏登记名录

以下只按上游入口列出，供核对版本和同将名。独立测试、特殊互动与具体模式的禁将条件仍以上游规则和服务端结果为准。

### mobile_lxxh · 9 个非隐藏 ID

曹髦 `mobile__caomao`、毌丘俭 `m_sp__guanqiujian`、李昭焦伯 `lizhaojiaobo`、成济 `chengjiw`、司马孚 `mobile__simafu`  
文钦 `mobile__wenqin`、司马伷 `mobile__simazhou`、贾充 `mobile__jiachong`、司马昭 `mobile__simazhao`

### mobile_bingshi · 40 个非隐藏 ID

势邓艾 `m_shi__dengai`、势于吉 `m_shi__yuji`、娄圭 `mobile__lougui`、孙韶 `sunshaow`、势夏侯尚 `m_shi__xiahoushang`  
杨弘 `mobile__yanghong`、势贺齐 `m_shi__heqi`、势太史慈 `m_shi__taishici`、势陈到 `m_shi__chendao`、势田丰 `m_shi__tianfeng`  
势国渊 `m_shi__guoyuan`、势王昶 `m_shi__wangchang`、势程普 `m_shi__chengpu`、势陈群 `m_shi__chenqun`、势魏延 `m_shi__weiyan`  
势董昭 `m_shi__dongzhao`、庞羲 `pangxi`、势黄祖 `m_shi__huangzu`、势张燕 `m_shi__zhangyan`、势陈祗 `m_shi__chenzhis`  
势钟会 `m_shi__zhonghui`、势孙峻 `m_shi__sunjun`、势孙綝 `m_shi__sunchen`、势周瑜 `m_shi__zhouyu`、势小乔 `m_shi__xiaoqiao`  
势辛宪英 `m_shi__xinxianying`、势陆郁生 `m_shi__luyusheng`、势鲁肃 `m_shi__lusu`、势桓阶 `m_shi__huanjie`、势曹真 `m_shi__caozhen`  
势赵云 `m_shi__zhaoyun`、势陈矫 `m_shi__chenjiao`、势臧洪 `m_shi__zanghong`、势高翔 `m_shi__gaoxiang`、势张任 `m_shi__zhangren`  
势颜良 `m_shi__yanliang`、势文丑 `m_shi__wenchou`、势吕壹 `m_shi__lvyi`、势黄崇 `m_shi__huangchong`、势黄权 `m_shi__huangquan`

### yj_ex · 40 个非隐藏 ID

界曹植 `m_ex__caozhi`、界于禁 `m_ex__yujin`、界凌统 `m_ex__lingtong`、界吴国太 `m_ex__wuguotai`、界徐盛 `m_ex__xusheng`  
界高顺 `m_ex__gaoshun`、界曹彰 `m_ex__caozhang`、界廖化 `m_ex__liaohua`、界程普 `m_ex__chengpu`、界步练师 `m_ex__bulianshi`  
界韩当 `m_ex__handang`、界刘表 `m_ex__liubiao`、界公孙瓒 `m_ex__gongsunzan`、界钟会 `m_ex__zhonghui`、界郭淮 `m_ex__guohuai`  
界满宠 `m_ex__manchong`、界简雍 `m_ex__jianyong`、界潘璋马忠 `m_ex__panzhangmazhong`、界虞翻 `m_ex__yufan`、界朱然 `m_ex__zhuran`  
界伏皇后 `m_ex__fuhuanghou`、界李儒 `m_ex__liru`、界曹真 `m_ex__caozhen`、界陈群 `m_ex__chenqun`、界周仓 `m_ex__zhoucang`  
界吴懿 `m_ex__wuyi`、界顾雍 `m_ex__guyong`、界孙鲁班 `m_ex__sunluban`、界朱桓 `m_ex__zhuhuan`、界蔡夫人 `m_ex__caifuren`  
界沮授 `m_ex__jvshou`、界曹休 `m_ex__caoxiu`、界张嶷 `m_ex__zhangyi`、界全琮 `m_ex__quancong`、界孙休 `m_ex__sunxiu`  
界朱治 `m_ex__zhuzhi`、界郭皇后 `m_ex__guohuanghou`、钟繇 `mobile__zhongyao`、薛综 `mobile__xuezong`、嵇康 `mobile__jikang`

### mobile_rare · 38 个非隐藏 ID

孙茹 `sunru`、凌操 `lingcao`、留赞 `liuzan`、祢衡 `miheng`、曹纯 `caochun`  
庞德公 `pangdegong`、马钧 `majun`、郑玄 `zhengxuan`、南华老仙 `nanhualaoxian`、十常侍 `shichangshi`  
崔芙 `mobile__cuilingyi`、张奋 `mobile__zhangfen`、朱绩 `zhujic`、彻里吉 `mobile__cheliji`、苏越 `mobile__suyue`  
魔曹植 `m_evil__caozhi`、神吕布 `mobile__godlvbu`、神司马懿 `mobile__godsimayi`、星张辽 `mxing__zhangliao`、星张郃 `mxing__zhanghe`  
星徐晃 `mxing__xuhuang`、星甘宁 `mxing__ganning`、星黄忠 `mxing__huangzhong`、星魏延 `mxing__weiyan`、星周不疑 `mxing__zhoubuyi`  
星董卓 `mxing__dongzhuo`、星法正 `mxing__fazheng`、星王朗 `mxing__wanglang`、星马岱 `mxing__madai`、友诸葛亮 `m_friend__zhugeliang`  
友庞统 `m_friend__pangtong`、友徐庶 `m_friend__xushu`、骥张辽 `m_thoroughbred__zhangliao`、骥李典 `m_thoroughbred__lidian`、骥乐进 `m_thoroughbred__yuejin`  
疆羊祜 `m_battlefield__yanghu`、疆陆抗 `m_battlefield__lukang`、疆王濬 `m_battlefield__wangjun`
