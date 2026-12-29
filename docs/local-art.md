# 把已有的新月杀图片接到江月

本机资源补丁 2 · 2026-12-29 · 用于 0.3.0

要同时安装图片、短音效与可选字体，请使用 [import-pack.cmd 与缓存设置](media-cache.md)。本页介绍仅图片的入口和固定索引下的缺项。

**先检查实际文件。** 进入 [新月杀](http://127.0.0.1:8765/freekill)，打开「本机资源 → 画面」。左侧分别显示合并、十周年、手杀、标准四个池子的主图覆盖。点击某个池子再点「仅看缺图」，可按武将名或完整内部名搜索。选将及详情优先使用匹配的主图。点图鉴、详情或资源列表里的本机图片可以放大，核对内部名、来源、宽和高。

## 选一种载入方式

- **同一台电脑上的多个浏览器共用。** 先运行一次 `start.cmd`。把有权使用的新月杀原包文件夹拖到项目根的 `import-art.cmd`。也可以直接把文件夹放进项目的 `.local/resource_pak/`。回到「本机资源」点「重新检查」。同一浏览器配置下的同源其他标签页会同步，其他浏览器刷新后也能看见。启动时会重新扫描这个目录。默认目录可以为空。
- **从原文件夹只读加载。** 停止原实例后，在项目目录执行 `.\.venv\Scripts\python.exe -B -E -s start.py --art-dir "D:\FreeKill-release\resource_pak"`。将示例路径换成自己的图片包、扩展、`packages` 或包含这些目录的客户端根。只选择可信的本机普通目录。此选项仅对本次启动有效。
- **只在一个浏览器配置里使用。** 点击「选择原包目录」或「选择 ZIP」。浏览器通过 IndexedDB 保存自己的副本。上方已启用的包先匹配，然后才使用共享目录。浏览器导入的图片不会上传给服务器。清空浏览器副本后，共享目录仍然有效。不同端口及 `localhost` 与 `127.0.0.1` 的浏览器存储彼此独立。ZIP 可使用网页按钮或拖至 `import-pack.cmd`。
- **声音。** `--art-dir` 只替换图片目录。`--pack-dir` 可以同时指定图片、语音和字体。已有获准的短音效也可用[声音面板](pack.md)叠加。

Windows 原生客户端的[资源包指南](https://fkbook-all-in-one.readthedocs.io/zh-cn/latest/for-players/resource.html)说明了 `resource_pak/<包名>/` 的布局。根部的 `icon.png` 仅用于辨认包，不计入武将图。原始游戏目录里的个人配置、账号数据、脚本、可执行文件和音乐均无需放入江月。

```text
.local/resource_pak/
  我的包/
    packages/
      standard/image/generals/liubei.jpg
      tenyear/image/generals/ty_ex__guohuai.jpg
      mobile/image/generals/m_ex__bulianshi.jpg
      standard_cards/image/card/slash.png
    image/
      generals/avatar/liubei.png
      skill/m_ex__anxu.png
      anim/damage/0.png
```

上面是可识别的相对路径示例，不表示这些图已随软件分发。只用你有权使用的文件。若要从已安装的客户端中筛选图片，优先用导入脚本，避免把整个客户端拷入项目。脚本跨次导入按匹配键和内容去重，保留原目录。冲突时优先原生覆盖包、无语言目录、简体中文目录、所属扩展，最后按规范化相对路径选取。给不同的目录加 `01-`、`02-` 可安排同等条件下的顺序。需要手动调整优先级时可在浏览器导入并上下移动。

## 怎样核对

```powershell
.\.venv\Scripts\python.exe -B -m tools.local_art --check "D:\FreeKill-release\resource_pak"
.\.venv\Scripts\python.exe -B -m tools.local_art --copy-from "D:\FreeKill-release\resource_pak" --report
.\.venv\Scripts\python.exe -B -m tools.local_art --report
```

第一条只检查指定目录。第二条将匹配的静态图按内容分组，复制到独立的 `.local/resource_pak/pack-…/`，同名已有文件不会被覆盖。第三条检查项目的日常目录，写入 `.local/private-art-reports/` 下带时间的 JSON。报告记录了文件结构检查、同键冲突、重复、缺图、语言目录、中文名称与子包、各个上游版本和逐文件比对结果。无法从单张图推断整个本机包的版本。浏览器的「逐张解码」按顺序检查当前启用的所有图片，进房时不会执行。无效的本机目录图片会失效，修正源文件后点「重新检查」。

| 口径 | 如何理解 |
|---|---|
| 主图 | `general:<完整内部名>` 有实际可读文件。已发现解码失败的条目从画面面板剔除。 |
| 仅头像 | 没有主图，另有 `avatar:` 文件。双将图在图鉴单独展示。 |
| 回退 | 没有相应文件，使用江月原有分层剪影或通用标识。 |
| 原包已核对 | 本机目录内的文件与固定目录下同键 Git 文件对象一致。匹配本身不能证明授权。 |
| 本机目录或浏览器导入 | 当前实际有图，未宣称其来自某个特定版本。 |
| 原包索引 | 上游路径与标识。没有文件内容，不计入覆盖。 |

### 固定上游目录的差距

| 武将池 | 可选武将 | 索引存在主图路径 | 空包安装有主图 |
|---|---:|---:|---:|
| 标准 | 25 | 25 | 0 |
| 十周年（含标准） | 618 | 606 | 0 |
| 手杀（含标准） | 152 | 143 | 0 |
| 合并去重 | 745 | 724 | 0 |

十周年 `8a881b9e` 缺少下列 12 个可选内部名的主图路径。

```text
dengwantang  tymou__kongrong  tymou__liubiao  tymou__menghuo
tymou__panzhang  tymou__weiguan  tymou__wutugu  tystar__dianwei
tystar__liru  tystar__wangyun  ty_wei__zhurong  ty_ex__zhangliang
```

手杀 `2f21f423` 缺少下列 9 个可选内部名的主图路径。

```text
m_shi__chenjiao  m_shi__gaoxiang  m_shi__lvyi  m_shi__wenchou
m_shi__yanliang  m_shi__zhangren  m_battlefield__lukang
m_battlefield__wangjun  m_battlefield__yanghu
```

对照 FreeKill v0.5.27 的 [SkinBank.qml](https://github.com/Qsgs-Fans/FreeKill/blob/v0.5.27/Fk/Base/SkinBank.qml#L51-L162)，主图保留双下划线前的版本前缀。不会把其他武将版本的图片借给这些缺图条目。隐藏形态可以在局内按完整键匹配，不进入选将分母。43 个基础牌面键均有对应路径。1,468 个技能键没有同名独立技能图标的上游清单，事件帧、状态图和语音均单独计算。

## 隐私与性能

- 所有图片目录属于本机私有输入。在项目中只放在 `.local/` 下。该目录被 Git 与打包脚本排除，不能把包、路径清单、玩家数据或含私人素材的截图提交到公开仓库。
- 每张最多 12 MiB、8192 像素边长、16777216 像素面积。支持静态 JPEG、PNG、WebP。每个挂载目录树最多检视 50,000 个文件名，最多检查 6,000 张候选图、合计 384 MiB。分离的动画帧按原有事件播放。拒绝符号链接、重解析文件和硬链接文件。
- 浏览器只从同源回环服务请求校验码对应的图片，实际文件路径不会进入 HTTP 清单和房间协议。使用浏览器私有缓存及 ETag。默认服务只绑定 127.0.0.1。同机其他进程也可能访问回环服务，请勿放入私密照片或经代理转发这些接口。需要严格按浏览器隔离时，保留空目录并使用浏览器手动导入。
- 用户刷新资源不会改变任何合法行动、出牌顺序或技能判定。仅在已公开来源的技能选择中补充 `ownerKey` 用于区分同名武将，回复仍使用服务器提供的行动键。
