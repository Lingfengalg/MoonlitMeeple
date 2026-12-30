# 本机资源包与原包索引

已有原生新月杀文件夹时，先看[本机目录、拖入脚本和覆盖报告](local-art.md)。本页说明浏览器内的独立导入及上游索引。

2026-12-29 · 索引版本 `free-resources/2026-12-29.2`

打开「原包索引」，可查看十周年、手杀、新月杀界面、标准武将、标准卡牌、军争篇六组**文件名目录**。共 7,744 项，其中 2,098 条图片路径含 779 条动画资源路径，另有 5,646 条非音乐声音候选路径。每条记录只含原相对路径、内部名和 Git 对象标识。江月没有附带这些第三方原画、音频或动画文件，也不会获取它们。当本机目录和浏览器存储都为空时，主图计数为 0。牌局在首次操作后可播放原创短音效，右上角可以关闭。

## 在浏览器中使用

按 [README](../README.md) 启动后，进入新月杀，点「本机资源」。只选择自己有权使用且来源可靠的包。短音效导入器会跳过音乐路径。完整曲目在独立「音乐」页从本地选择。不需要改系统设置，也不需要把文件放在服务器目录。

1. **画面**　点「选择原包目录」或「选择 ZIP」。可选 `resource_pak`、单个资源包、含 `packages/<扩展>/image` 的目录，或扩展的 `image` 目录。浏览器没有目录选择按钮时可用 ZIP。新包在上方，排在前面的已启用包优先。可上移、下移、停用或移除。
2. **音效**　勾选非音乐语音及短音效使用权确认，点「选择音效目录」或「选择音效 ZIP」。若刚从画面页成功选择了同时含音效的文件夹，可点「使用刚选的包」。ZIP 也可以复用。画面导入不会自动播放音频。
3. **试听与对局**　搜索技能中文名、武将内部名或文件键，点「试听」。首次在牌桌操作时启用对局音效，可点右上角关闭。音量只影响此页面，首次为 40%。「停止」会截断当前声音，关闭开关可停止后续自动播放。默认记住开关和音量。取消记住后，下次按默认值启用。页面加载时不自动出声。详见[内存与原文件缓存](media-cache.md)。
4. **核对缺项**　在「原包索引」选择来源，按种类和文件名筛选，再点「仅看缺项」。种类列表随所选来源变化，切换后原种类不可用时自动回到「全部种类」。例如在「新月杀界面」选「技能发动帧」，输入 `skillInvoke/offensive/0.png` 查第一张进攻帧。含动画的目录按数字顺序展示帧号。匹配仅按本机已启用包的内部名计算。不同包可能覆盖同键，界面不校验内容与上游字节相同，也不据此新增武将或技能。
5. **清理**　图片和声音分别管理。移除单包或清空时需在对应面板再次确认。操作仅移除浏览器副本，不改动磁盘原文件。

浏览器把图片和声音分别存入 IndexedDB 的 `jiangyue-local-art` 与 `jiangyue-chosen-voice-v1`。同一来源的页面可通过 BroadcastChannel 同步包变更。切换浏览器配置、域名或端口会进入不同存储区，例如 `127.0.0.1` 与 `localhost` 互相独立。存储被禁用时可能仅本页有效，空间不足时面板会报告写入失败。其他座位看不到浏览器导入的文件。实例共用目录则供有权访问该服务的客户端按需读取。原包索引按需读取同源静态文件，不请求上游服务。

## 路径与触发方式

索引中以 `packages/standard/`、`packages/standard_cards/` 或 `packages/maneuvering/` 起始的路径保留原仓库层级。导入时也能从对应扩展的 `image` 或 `audio` 目录开始。以下例子均为文件命名约定。保留 `image` 或 `audio` 这一级名称，文件名使用新月杀的内部名。可用自己的授权图片和非音乐声音替换。

| 路径示例 | 应用条件 |
|---|---|
| `image/generals/caocao.jpg`、`image/generals/avatar/caocao.png` | 武将牌面、头像按内部名匹配。两者单独计数。 |
| `image/card/jink.png`、`image/card/equipIcon/crossbow.png` | 牌面和装备图标各有独立的键。 |
| `image/skill/jianxiong.png` | 技能图标，技能演出优先选对应的专属图片。 |
| `image/anim/damage/01.png` | 按自然序播放静态序列帧。另支持 `playing`、`skillInvoke/special`、`judgegood`、`judgebad`。每次最多 50 帧。 |
| `image/anim/skillInvoke/offensive/0.png` | 技能发动帧。按子目录和文件名识别，内部名为 `anim:skillinvoke/offensive/0`。 |
| `packages/standard_cards/image/anim/slash/0.png`、`packages/maneuvering/image/anim/fire__slash/0.png` | 标准杀与火杀的独立帧组。索引和本机是否启用素材分别记录。 |
| `audio/skill/jianxiong1.wav`、`audio/skill/jianxiong2.wav` | 公开发动者与技能名能够唯一确定技能时播放。优先匹配已知的武将专属键，其次通用键。缺少无编号文件时，编号变体依序轮换。 |
| `audio/card/jink.wav` | 使用、打出或响应的牌面已公开时播放。若客户端确知性别，可优先使用 `card/male` 或 `card/female` 下的同名文件。 |
| `audio/death/caocao.wav`、`audio/win/caocao.wav` | 阵亡需有已确认的阵亡状态。胜利只在本人属于结算胜者时触发。 |
| `audio/card/common/weapon.wav` | 通用装备短音效仅接受 `weapon`、`armor` 和 `horse` 三个键，可以本机试听。 |
| `audio/system/fire_damage2.wav` | 公开伤害事件有明确属性时，按普通、火、雷、冰与伤害量尝试匹配对应键，未命中时回退到同属性基础声和通用伤害声。 |
| `audio/system/damage.wav` | 支持伤害、摸牌、回合、濒死、失去体力、回复与明确的判定好坏。分别使用 `damage`、`draw`、`turn`、`dying`、`losehp`、`recover`、`judgegood`、`judgebad`。 |

[演出层](../web/effects.js) 只为本席收到的公开事件调用 [声音模块](../web/voice.js)。同名技能存在歧义、武将未公开、事件被合并或声音缺失时，可能没有播报。新月杀切换回合保持安静，未命中语音也不补放其他音效。原包摸牌音量为当前效果音量的 48%，两次至少间隔 1.6 秒，语音仍在播或刚开始的 650 毫秒内不插入。其他新声音会替换正在播放的上一条，跳过演出、切到后台或关闭演出会停止相应播放。音效不改变游戏规则、行动时限或出牌判定。测试中的音频播放走 Web Audio 的 `decodeAudioData` 和 `AudioBufferSourceNode`，新月杀页面的 `media-src blob:` 只允许本机选取的音乐对象，其他页面保持 `media-src 'none'`。

图鉴还可独立查看 `image/generals/dual` 的双将图与小头像。`image/personalMark/qianlong` 等目录可识别、导入和查缺。部分键尚无对应模式或渲染位置。仅导入图片不能运行皮肤脚本、原生插件或骨骼动画。

## 支持范围与限制

| 项目 | 文件类型和上限 |
|---|---|
| 图片 | 静态 PNG、JPEG、WebP。单张最多 12 MiB、16,777,216 像素。总计最多 40 包、6,000 张、384 MiB。 |
| 短音效 | WAV、MP3、Ogg Vorbis、Ogg Opus，实际可用格式取决于浏览器解码器。单条最多 2 MiB、15 秒、双声道。总计最多 40 包、8,000 条、512 MiB。 |
| ZIP | 普通单卷 ZIP，建议小于 2 GiB。中央目录最多 16 MiB、50,000 项。仅支持 Stored 和 Deflate 成员并校验 CRC。跳过加密、符号链接和不支持的成员。 |

[读取器](../web/pack.js) 在内存中检查并解码选中的文件，拒绝目录穿越及不符格式的文件，不在磁盘解压到指定路径。音频按目录和已知键白名单筛选，排除 `bgm`、`music`、`soundtrack`、`theme`、音乐、原声等路径，再检查容器、解码、时长和声道数。文件名与格式检查无法鉴别录音内容或权利归属。请勿混入音乐或来历不明的文件。大包在低内存设备上建议分开导入。

## 固定来源与许可核查

| 公开项目和固定提交 | 图片 | 技能语音 | 阵亡语音 | 胜利语音 | 卡牌音效 | 事件音效 | 合计 |
|---|---:|---:|---:|---:|---:|---:|---:|
| [十周年](https://gitee.com/qsgs-fans/tenyear/tree/8a881b9ee3c622170be4c1b98fd511731ebc21a1) · [版本清单](../vendor/tenyear.json) | 651 | 2,411 | 584 | 0 | 0 | 0 | 3,646 |
| [手杀](https://gitee.com/qsgs-fans/mobile/tree/2f21f423486d155b83ab0dcc1de2e6400f1ff6da) · [版本清单](../vendor/mobile.json) | 439 | 1,989 | 377 | 58 | 6 | 0 | 2,869 |
| [新月杀界面](https://github.com/Qsgs-Fans/FreeKill/tree/90a199780781b774025c07bf9446c6a127375f71) | 395 | 0 | 0 | 0 | 3 | 13 | 411 |
| [标准武将](https://github.com/Qsgs-Fans/FreeKill/tree/90a199780781b774025c07bf9446c6a127375f71/packages/standard) | 29 | 122 | 25 | 0 | 0 | 0 | 176 |
| [标准卡牌](https://github.com/Qsgs-Fans/FreeKill/tree/90a199780781b774025c07bf9446c6a127375f71/packages/standard_cards) | 382 | 0 | 0 | 0 | 41 | 0 | 423 |
| [军争篇](https://github.com/Qsgs-Fans/FreeKill/tree/90a199780781b774025c07bf9446c6a127375f71/packages/maneuvering) | 202 | 0 | 0 | 0 | 17 | 0 | 219 |
| 合计 | 2,098 | 4,522 | 986 | 58 | 67 | 13 | 7,744 |

后四组来自 FreeKill v0.5.27，固定提交 `90a199780781b774025c07bf9446c6a127375f71`。主仓目录含 257 条动画资源路径，其中 129 条为技能发动帧。另有标准卡牌 336 条与军争篇 186 条。计数包括动画目录内独立图层，不保证每个文件都是可连续播放的数字帧，也不代表所有事件已实现自动触发。

主仓音效只列出装备分类的 3 个通用键与 13 个事件键。事件键为 `chain`、`draw`、`losehp`、`losemaxhp`、`recast` 和 `normal_damage`、`ice_damage`、`fire_damage`、`thunder_damage` 各自带或不带末尾数字 2。索引排除音乐、开局与终局提示、品牌标识、SVG、脚本、字体、QML、测试扩展和读取器未识别的目录。旧包的 `audio/win` 为按武将内名索引的胜利语音，独立于主仓的系统提示。

十周年图片含 599 张武将图、15 张头像、13 张双将图、11 张卡牌图、10 张装备图、3 张势力图。手杀图片含 403 张武将图、4 张头像、4 张双将图、16 张卡牌图、10 张装备图、2 张标记图。计数只针对以上提交与可识别目录。独立美化包与其他版本不在统计范围内。

用当前 [武将名录](../web/rosters.js) 的 **745 将、1,468 个技能内名** 逐项比对。按武将牌面、阵亡语音、技能语音的顺序，十周年命中 581、566、1,081 项，手杀命中 118、112、214 项，标准武将命中 25、25、38 项。技能交叉统计只计技能内名本身或追加数字 1 至 9 的路径，每个技能计一次。这项比较独立于本机导入结果，不能推断已安装的文件数、真实可选武将数或每场能播放多少次。手杀版本的内名和技能不能通过中文同名强行套用到十周年。

[十周年根许可](../vendor/packages/tenyear/LICENSE)、[手杀根许可](../vendor/packages/mobile/LICENSE) 均提供 GPLv3 文本。两个固定目录中未发现针对所列第三方图像及录音的完整逐项转授权说明。对 v0.5.27 主仓及其三个目录的游戏媒体只检查 Git 树元数据。另有[16 枚已核验的 GNOME 操作图标](icons.md)。原仓库代码采用的许可证不能单独证明这些第三方内容可复制。十周年 [翻译与署名](../vendor/packages/tenyear/i18n/en_US.lua) 中另有画师、配音者等署名。上游 [资源包说明](https://fkbook-all-in-one.readthedocs.io/zh-cn/latest/for-players/resource.html) 介绍文件替换和优先级，[图片制作说明](https://fkbook-all-in-one.readthedocs.io/zh-cn/latest/for-creators/anhe/03-makeimage.html) 介绍制作流程。上述材料不能独立证明每项第三方素材的再分发权限。其他包及 Spine 相关情况见 [素材与动效审计](materials.md)。索引只保存路径和 Git 对象标识，不包含上游图像和音频内容。

## 离线复核与测试

固定的 [目录文件](../web/free-resources.json) 由 [索引脚本](../tools/pack_index.py) 生成。此版本大小 948,056 字节，SHA-256 为 `8dcd2ccb4116a8f6fc179c4c843b95daf682334860ce045f62a3b64f513266ce`。原 `free-resources/2026-12-29.1` 的十周年和手杀合计 6,515 项逐字节保持一致，复算旧版目录大小 786,749 字节，SHA-256 为 `a7644840aa94f789526814e5545078f3e059c3c728ee0c665476b3df83d1b3c3`。

以下三条检查不启动浏览器，也不需要连接游戏服务。

```powershell
.\.venv\Scripts\python.exe -B -m tools.pack_index
node tests/pack.mjs 8766 --preflight
node tests/voice.mjs 8766 --preflight
```

保有固定提交本地 Git 树的开发副本可以执行 `.\.venv\Scripts\python.exe -B -m tools.pack_index --verify-git` 逐字节对照。确需重建时使用 `--from-git`，验证固定 SHA-256 后才会改写目录。脚本只对 `.local/tenyear`、`.local/mobile`、`.local/freekill-index` 使用 `git --no-lazy-fetch ls-tree` 读取指定路径及 Git 对象标识，不打开媒体对象或拉取缺失文件。程序内的来源地址用于版本追溯，不会发出来源请求。

本版在 Windows 离线运行目录校验、Git 树对照、画面预检和声音预检。全部 7,744 条在原目录及 `resource_pak` 覆盖目录下均通过实际 `classify` 或 `soundKey` 分类，检查了事件匹配、格式和来源排除。通过这些检查不能推断任何具体的上游素材已获授权或可解码。

本次 Windows 验收运行 Node.js v24.19.0、Playwright 和 Chromium 151.0.7922.34。按 README 在相同端口启动独立回环测试服务后顺序运行下列两条命令。端口只接受回环本机的数字端口。测试会在项目的 `.local` 目录创建临时样例并刷新 `proof` 中的证据。

```powershell
node tests/voice.mjs 8766
node tests/pack.mjs 8766
```

* 音效与目录 10 组检查（`proof/voice-test.json`） · 原包索引桌面截图（`proof/voice-index-desktop.png`） · 技能帧手机宽度截图（`proof/voice-index-frames-mobile.png`） · 音效手机宽度截图（`proof/voice-manager-mobile.png`）。使用程序生成的短暂非周期噪声。浏览器静音运行，检查真实 Web Audio 解码与播放节点启动，事件匹配使用受控样例。这组通用样例不测试扬声器听感、真实第三方录音、整包满容量导入或实体手机。另有私有样本的逐项核验入口。
* 画面实测记录（`proof/pack-test.json`） · 桌面截图（`proof/pack-test-desktop.png`） · 手机宽度截图（`proof/pack-test-mobile.png`）。使用合成色块，通过真实浏览器选将并核验己方牌面、技能和起手牌，还检查跨页清理、优先级、损坏 ZIP、目录穿越和隐私隔离。
