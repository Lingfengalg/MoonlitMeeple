# 江月桌游榜单与候选记录

`bgg-2026-12-29.5`　｜　核对于 2026 年 12 月 29 日 UTC　｜　225 项　｜　15 项可玩　｜　210 项待接入

## 榜单口径与证据

- 采用 [BoardGameGeek 综合榜](https://boardgamegeek.com/browse/boardgame?sort=rank) 的 **Board Game Rank / Overall**。不混入热门榜、玩家个人榜、分类榜、年度新作榜或平均分排序。
- 统一使用 [beefsack 的 2026-12-29 按日快照](https://github.com/beefsack/bgg-ranking-historicals/blob/29e89688bb46082110e2ff7fff02097d6b88a50a/2026-12-29.csv) 中的 `Rank`、`ID`、`Name`。这是公开的第三方日期快照。核对时直接打开 BGG 综合榜全文受限，通过 BGG 已索引结果、游戏条目和独立周榜交叉检查。页面随时会变动，不能将某一时刻的搜索摘要当作完整日榜。
- [12 月 26 日 09:00 UTC 周榜](https://t.me/bggtop100/408) 与日榜的前十顺序一致。前百有 8 个名次的作品发生变化，分别是第 42、43、48、50、92、93、98、99。另对照 12 月 28 日的日榜，围棋由第 242 升至第 241。[加拿大弹棋](https://boardgamegeek.com/boardgame/521/crokinole)、[围棋](https://boardgamegeek.com/boardgame/188/go)、[国际象棋](https://boardgamegeek.com/boardgame/171/chess) 各自指向独立的官方条目。日期冲突时本版取 29 日日榜值。
- `web/rankings.json` 连续收录第 1 至 121 名，其后精选 104 项，含常见中文桌游及传统棋、牌、骰游戏。未收录的名次留空，不重新编号。中文名是检索辅助用译名，区分作品以 BGG ID 和原文标题为准。
- 本地只留少量事实字段、自拟中文名、来源链接与审查意见。没有打包原始 CSV、简介、评分明细、图片或任何游戏组件。没有运行时联网查榜。上游文件公开可读不能说明获得数据库的再分发权或游戏授权。若改用 API，须另核对 [BGG XML API 使用条款](https://boardgamegeek.com/wiki/page/XML%20API%20Terms%20of%20Use)。

### 原始快照复核

固定提交 `29e89688bb46082110e2ff7fff02097d6b88a50a` 的 CSV 为 7,304,484 字节，SHA-256 为 `de910387a1d402d0c383ebcc3ec6f4aa8a7ac3458846174d4d03e96aa6d691c1`。用 ID 关联全文件，225 项原文标题和名次逐一相符。文件物理行序可能与名次不同。可使用 `python -m tools.verify_rankings 本地快照.csv` 复核已有副本。

## 首批排查

本表记录已查到的发行方资料和仍缺的许可。官网提供商品说明、规则下载或同人创作指引，不代表允许移植整个作品。暂未核实许可的作品只显示条目，不提供同名复刻、下载或游玩按钮。

| 综排 | 游戏与证据 | 暂缓理由 |
| --- | --- | --- |
| 1 | [Brass: Birmingham · Roxley](https://roxley.com/products/brass-birmingham) | 尚未取得地图、专属牌组和数字版授权。 |
| 2 | [Ark Nova · Feuerland](https://www.feuerland-spiele.de/en/games/arche-nova/) | 尚未核实动物卡、版图、图像及数字改编权限。 |
| 3 | [Pandemic Legacy: Season 1 · Z-Man 政策](https://www.zmangames.com/ip-policy/) | 政策明确限制软件使用，另有专属剧情包与隐藏内容。 |
| 4、6 | [Dune: Imperium 系列 · Dire Wolf 授权列记](https://www.direwolfdigital.com/assets/dune/DUNE_IMPERIUM_UPRISING_Main_Rulebook_23-10-12.pdf#page=19) | 沙丘世界观及游戏授权链涉及多方，未获本项目的数字授权。 |
| 5 | [Gloomhaven · Cephalofair](https://cephalofair.com/pages/gloomhaven) | 角色、卡牌和战役场景涉及受保护表达，发布的辅助工具与社区资料不能替代整作授权。 |
| 7、10 | [Twilight Imperium 第四版](https://www.fantasyflightgames.com/productline/twilight-imperium-fourth-edition/) 与 [Star Wars: Rebellion](https://www.fantasyflightgames.com/product/star-wars-rebellion/) | [FFG 知识产权指引](https://images-cdn.fantasyflightgames.com/filer_public/51/c8/51c8035b-240e-4a12-8ab6-a7b34b97c819/ip_policy_2024_aug20.pdf#page=2) 对软件使用有限制。星战另涉及卢卡斯影业。 |
| 8 | [War of the Ring 第二版 · Ares](https://www.aresgames.eu/games/war-of-the-ring-line) | 出版方列明中洲世界相关内容依授权使用，未获独立数字授权。 |
| 9 | [Terraforming Mars · FryxGames](https://fryxgames.se/product/terraforming-mars/) | [社区代码项目](https://github.com/terraforming-mars/terraforming-mars) 明示与发行方无隶属关系。代码开源无法证明能随附全部卡牌、美术与商业版内容。 |
| 11 | [Spirit Island · Greater Than Games](https://shop.greaterthangames.com/products/spirit-island) | 官方产品资料涉及精灵、能力与岛屿地图。未核实整套数字改编授权。 |
| 34 | [Root · Leder Games](https://ledergames.com/pages/leder-games-policy-on-fan-art-and-merchandise) | 同人商品政策限制原图像和组件，未核实可移植整作。 |
| 40 | [Wingspan · Stonemaier](https://store.stonemaiergames.com/products/wingspan-digital-bundle) | 出版方列明数字版由 Monster Couch 发行，未确认本项目另有复用许可。 |
| 56 | [Pax Pamir 第二版 · Wehrlegig](https://wehrlegig.com/collections/main-items/products/pax-pamir-second-edition) | 有官网指定打印版和线上版入口，未核实允许再次分发移植版。 |
| 69 | [Blood on the Clocktower · 官方使用条款](https://bloodontheclocktower.com/pages/terms-of-use) | 对游戏相关电子工具仅允许本人自用，明示不得分享或分发。 |
| 272 | [Secret Hitler · 官方声明](https://www.secrethitler.com/assets/Secret_Hitler_Rules.pdf#page=7) | 文件声明 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)，存在署名、非商业、相同方式共享等条件。未将其内容并入 GPL 项目。 |

其他商业条目按“尚未核实”处理，没有把未找到授权推断成发行方一律禁止。后续应逐项查明版本、授权主体、数字改编条件、第三方素材例外和分发边界。复杂作品还要独立验收隐藏信息、模拟器与完整结算。

## 传统游戏的接入顺序

本批已按原榜名次接入第 46、241、468、766、878、1035、1187、1437、1668、1889、2162、2196、2276、2324、2365 项。各桌具体变体和结算记录见[版本覆盖](coverage.md)。其余候选继续保留待接入状态。

| 综排 | 候选 | 可独立实现的范围与验收重点 |
| --- | --- | --- |
| 46 | 加拿大弹棋 | [1876 年棋盘记录](https://crokinole.ca/pages/the-history-of-crokinole)。独立计算碰撞及计分，绘制几何棋盘。 |
| 241 | 围棋 | [围棋规则差异](https://www.britgo.org/general/itd/7.html)。选择明确的贴目、禁入、劫争及终局计分规则。 |
| 468 | 国际象棋 | [FIDE 竞赛规则](https://handbook.fide.com/chapter/e012023)。覆盖王安全、特殊走法、升变、将死、和棋。 |
| 766、878 | 克里比奇牌、吹牛骰 | 分开处理暗牌、计点和隐藏骰盅。采用传统玩法和自绘图案，避免商业版附加内容。 |
| 1035、1187 | 麻将、桥牌 | 分别固定地区规则和定约计分，校验各席手牌隔离。 |
| 1437 | 德州扑克 | 验证多人全下、边池、摊牌与筹码守恒。无现金或交易。 |
| 1668、1889、2162 | 双陆棋、将棋、尤克牌 | 验证单局计分、持驹与升变、叫主及单打。 |
| 2196、2276、2324、2365 | 印度弹棋、红心大战、中国象棋、黑桃牌 | 验证红后掩护、传牌与破心、长将、叫零及积袋。 |
| 2380 | 日本立直麻将（候选） | 与普通麻将分项处理，待验证振听、立直、役与计点。 |

历史规则可作事实参考，现代规则书的措辞、插画、特定版面和商标均另行审计。后续候选不代表已实现。未将中文玩家偏好混入 BGG 原排名。

### 加拿大弹棋的规则与物理边界

核对 [NCA 竞赛规则](https://nationalcrokinoleassociation.com/resources/NCA%20Rules%20Feb%209%2C%202011.pdf)、[单打棋子数量](https://traceyboards.com/nca-rules/)、[NCA 赛桌尺寸](https://nationalcrokinoleassociation.com/wp-content/uploads/2026/05/Tournament-Tips-and-Standards.pdf#page=13) 和 [比赛棋子规格](https://crokinole.ca/blogs/news/crokinole-discs-faq)。只采用规则事实与尺寸，所有逻辑和说明独立编写。

- 双人，4 轮，每轮每人 8 击，逐轮轮换先手。轮内计入洞 20 分，盘面由内向外为 15、10、5 分，压线取低。每轮胜方得 2 个赛点，打平各 1，四轮后比较累计赛点，可平局。
- 有对方棋子时须由己方直接或经己方传递撞到对方。没有对方棋子时，本击涉及的棋子须至少有一枚入洞，或在静止时触及或进入内圈。违规击球仍消耗一次机会，并移除本击涉及的棋子。
- 采用英寸坐标，盘心为原点，计分圈半径 4、8、12，盘面半径 13，洞直径 1⅜，棋子直径 1¼。二维模型采用恒定减速与近弹性碰撞。发射位置位于本方四分之一圆弧线上。整条弧线的整数角位置都被挡住时，允许贴线外切发射。落洞采用低速中心通过判定，未计算指法、旋转、翘起、蜡粉、实体挡边反弹及赛场礼仪。服务端结算先行，轨迹仅供视觉反馈。

## 数据与维护

`version` 为本地编目版本，`asOf` 为快照日期。每项的 `source` 对应 BGG 条目，实际排名日期记录在 `date`。非空 `game` 是与模块注册表匹配的候选 ID。**是否可开桌由已验收模块注册表决定**，仅有排名或 ID 不能开局。

更新时应先核实当日总榜及独立交叉来源，再按稳定的 BGG ID 更新名次、保留译名和审查意见。检查名次和 ID 各自唯一、按名次严格递增、连续区无缺口，确认未授权作品没有开局入口。核验模块时应运行多客户端整局、异常输入、错误回合、游戏结束后操作等测试。
