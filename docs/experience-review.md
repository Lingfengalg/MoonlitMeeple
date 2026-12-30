# 交互与声音核验记录

## 游戏中看什么

- 在出牌区确认操作人、次序和对应的牌。弃牌堆按进入顺序从早到晚显示，第一张与最近一张有标记。只在查看时请求，牌被取回后从堆里移除。牌库未公开的牌序不下发。
- 拆牌显示目标区域、牌名和花色点数。暗手牌被顺走时，按 FreeKill 的逐席可见性决定能否展示。旁观该动作的无权席位只看到一张暗牌。装备上场、离场和装备技发动来自引擎事件。
- 需要改判时，先看被判定者、原因、当前牌和生效条件，再看改判者、技能和终判。兵粮寸断的非梅花结果会跳过摸牌，乐不思蜀的非红桃结果会跳过出牌。提示只解释现有 Lua 裁定。
- 原创界面参考用户提供的录像中横屏牌桌、操作位置和反馈节奏。按钮随选择状态变化，阶段与剩余时间独立展示。减少动画时保留声音与文字。
- 声音默认开，浏览器在首次有效操作后解锁。开关固定在右侧顶部。页面隐藏或点关闭会停止当前声音。新月杀切换回合和缺少匹配素材时保持安静，原包摸牌降低音量并避让播报。其他桌游使用原创木棋、落石、纸牌、骰子和金属音色。音乐仍需手动载入。声音包 18,240 字节，不随每着重复传送。手杀和十周年私有包始终独立于源码。
- 背景图、卡面与字体沿用既有资源边界。缺失图、同人不同版本和实际原图应分别统计，不能把文件索引算作图片。

## 采用的设计检查

以下资料用于检查可见状态、触控、反馈和异常路径。没有执行第三方安装脚本或把这些仓库作为运行依赖。

- [Anthropic frontend-design](https://github.com/anthropics/skills/blob/719bc4d770751e89b8937629f83a2f87bcdef070/skills/frontend-design/SKILL.md) 的视觉重心与字体层次，用在牌桌与操作区。
- [Impeccable adapt](https://github.com/pbakaus/impeccable/blob/814eac1833422d0d17069e36d81cffcf32acd73e/skill/reference/adapt.md) 和 [harden](https://github.com/pbakaus/impeccable/blob/814eac1833422d0d17069e36d81cffcf32acd73e/skill/reference/harden.md) 的窄屏与异常状态检查，用在触控与重连。
- [Web Design Guidelines](https://github.com/vercel-labs/agent-skills/blob/18e8440f8e9eebe072fe1617bf19af957e942a97/skills/web-design-guidelines/references/command.md) 的焦点、标签与减少动态效果检查。
- [Game UI/UX](https://github.com/gamedev-skills/awesome-gamedev-agent-skills/blob/07bce98d05ba2a91b191a1e5fc543d9ea53dc6d1/skills/disciplines/game-ui-ux/SKILL.md)、[Game Feel](https://github.com/gamedev-skills/awesome-gamedev-agent-skills/blob/07bce98d05ba2a91b191a1e5fc543d9ea53dc6d1/skills/disciplines/game-feel/SKILL.md) 与 [Audio Design](https://github.com/gamedev-skills/awesome-gamedev-agent-skills/blob/07bce98d05ba2a91b191a1e5fc543d9ea53dc6d1/skills/disciplines/audio-design/SKILL.md) 用于牌序、落子、装备、将军和结算反馈。

## 复测

从项目根目录执行，使用已安装项目依赖的 Python。测试不要求真实模型账号或私有素材。

```text
python -B -m unittest discover -s tests -p test_arena.py
python -B -m unittest discover -s tests -p test_local_agent.py
python -B -m unittest discover -s tests -p test_three_tables.py
python -B -m unittest discover -s tests -p test_table_feedback.py
python -B -m unittest discover -s tests -p test_effects.py
node tests/decision.mjs
```

内存 DOM 主要核对交互与状态，仍需在真机测排版、触控和后台计时。邀请制服务需在用新版更新后，分别以两个账号确认跨设备联机。

## 第二次视觉与操作复查

- 对照玩家提供的录屏 01:15、02:23 和 03:48，复查武将详情、四席位置、选牌提示和改判信息。私有录屏、原画和录音不在项目中。云纹桌布由本项目绘制。可选山水背景、按钮和装备框通过本机白名单映射。
- 使用 [Impeccable 排版](https://github.com/pbakaus/impeccable/blob/main/skill/reference/typeset.md) 和 [布局](https://github.com/pbakaus/impeccable/blob/main/skill/reference/layout.md) 复查层次，依据 [MengTo 的界面审查清单](https://github.com/MengTo/Skills/blob/main/agent-skills/ui/audit-ai-design-slop/SKILL.md) 删除重复标题与重复操作，结合 [Vercel 手机与键盘规范](https://github.com/vercel-labs/web-interface-guidelines/blob/main/command.md) 检查触控、可见焦点和降低动态效果。属于设计审查参考，未执行外部脚本。
- `node tests/entry-flow.mjs` 覆盖人数筛选、同页房号交接、无效输入和弃牌确认。 `node tests/sound-policy.mjs` 使用模拟时钟和无输出音频节点核对事件次数、静音和音量变化。两者不替代浏览器截图或实体设备听感验收。

## 第三次复查

- 核对 940×620、1280×720 的底栏几何尺寸，分离详情入口、勾选标记、代选与确认按钮，另为短横屏增加滚动范围。此项为代码与尺寸推演，仍需实测触控。
- 从正常摸牌声出发，默认保留原包 48% 相对增益。切换回合、出牌阶段起始不发声。调度测试覆盖 32 次换手、重复快照、后台、静音、迟到音频、原包重试与慢速技能播报，实际静音测试不输出声音。
- 双机棋局和 GM 工具的测试分别检查可见性、重连、失效回调和人工确认。

```text
python -B -m unittest tests.test_dungeon tests.test_native_duel
node tests/connector-flow.mjs
node tests/sound-policy.mjs
```
