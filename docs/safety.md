# 本地复验与安全边界

0.3.0 的验收平台为 Windows x64、CPython 3.14.7、Lupa 2.9 内的 Lua 5.4、websockets 17.1。浏览器实测采用 Node.js 24.19、Playwright 1.62.1、Chromium 151.0.7922.34。触屏由独立浏览器上下文模拟，没有使用实体手机、异地电脑、外部账号或公网房间。Linux x86-64 的 CPython 3.12 至 3.14 锁文件参照 PyPI 发行包哈希，Windows 的本机测试不覆盖 Linux 运行结果。

## 本机图片复验

[本机资源](local-art.md)的脚本和测试均不读取账号数据。自愿挂载的目录内不能放敏感文件。建议依次执行以下命令，最后一条使用已启动的日常实例和两个临时 Chromium 上下文。两局按顺序选择十周年界郭淮与手杀界步练师，另一席选刘备，后续在 UI 点击「代我选择」。需要现有 Node 与 Playwright 环境，截图始终保存在 `.local/`，不得提交带私人图片的报告和截图。

```powershell
.\.venv\Scripts\python.exe -B -m tools.local_art --report
node tests/local_art.mjs 8765
```

下面的测试使用独立目录里的几何色块，只证明图片链路通过。不要把测试目录放进日常资源包。第一次运行时执行生成命令。第二行在单独窗口中运行，启动后在原窗口执行第三、四行。

```powershell
.\.venv\Scripts\python.exe -B -c "from pathlib import Path; from runpy import run_path; p=Path('.local/art-fixture-only'); p.mkdir(parents=True,exist_ok=False); run_path('tests/test_local_art.py')['fixture'](p)"
.\.venv\Scripts\python.exe -B start.py --port 8766 --seed 1234 --pace 0.12 --art-dir .local/art-fixture-only
node tests/local_art.mjs 8766 --fixture
.\.venv\Scripts\python.exe -B start.py --port 8766 --stop
```

浏览器核验独立配置刷新、初始请求量、60 项解码、身份局选将和结算、真实 HTTP 响应与自然尺寸，最后隔离模拟一张无效图像并重新检查。日常实例若已加载个人图片，在测试前应先确认截图可以保留在本机。空目录下的浏览器独立导入回归可用 `node tests/pack.mjs 8765 --private` 运行。

## 可选的私有素材验收

`tests/media_decode.mjs` 做逐文件摘要与浏览器解码核对。`tests/media_ui.mjs` 和 `tests/local_art.mjs --media` 需要有对应武将、真实字体及音效的匹配包。它们与通用回归的合成样本不同。报告与截屏含私有内容，只保存在项目的 `.local/`，不要公开上传。音频测试保持 Chromium 静音，不检查物理扬声器。

```sh
node tests/media_performance.mjs 8765 --private
node tests/media_ui.mjs 8765
node tests/local_art.mjs 8765 --media --skills
node tests/media_decode.mjs 8765
```

[加载策略](media-cache.md)列出网络统计口径和内存回收。新增加的 `tests/test_private_pack.py` 用合成样本检查去重、路径、篡改和旧版本保护。Linux 运行 `python -B -E -s -m tests.ssh_probe` 复验私有 Unix 套接字，Windows 离线测试只覆盖传输选择、相同来源限制、平台拒绝和不同停止标记。

## 先做离线检查

按 [README](../README.md) 准备虚拟环境。以下 `python` 均指项目的 `.venv` 解释器。在 Windows PowerShell 可直接使用 `.\.venv\Scripts\python.exe`，无需修改执行策略。下列命令从项目根目录运行。不使用 `-O`，测试依赖断言。

```sh
python -I -B tests/bundle.py
python -B -m tools.offline
python -B -m tools.regression
python -B -m tools.check_game all --play --report
```

- `bundle.py` 校验十个上游仓库的版本、文件清单、Git 对象、许可文本、已审核图片、图标、运行锁与隐私边界。可传入本项目 ZIP 验证路径、大小、CRC、来源清单及 SHA-256。哈希一致只能证明字节未变化。
- `tools.offline` 发现 `tests/test_*.py`。`tools.regression` 串行跑原引擎行为、技能交互、可见性、大乱斗、将池开局和许可审计。`tools.check_game` 逐一运行已注册桌游，检查单席视图预算、陪练和结算。跑团只查初始化，完整故事由 GM 与玩家在浏览器中完成。
- 额外的将池长测可依次运行 `python -B -m tools.roster_sweep --steps 1200 --report roster-sweep-full.json`、`python -B -m tools.long_games`、`python -B -m tools.mobile_sweep --steps 3200`。它们需要比日常验证更长的时间，一次只运行一个。不要与私人对局共用测试环境。

## 从实际大厅复测

使用专用的项目副本和独立端口。浏览器测试需要 Node.js 24 及已验证的 Playwright 和 Chromium 安装，普通游玩不需要这些工具。浏览器和播放器都不随库分发。测试脚本不自动下载依赖或启动服务。确认 `node -p "require('playwright/package.json').version"` 能输出当前版本。若测试依赖位于工作副本外的已知可信目录，可以仅在本次终端设置 `NODE_PATH`。

在第一个终端运行

```sh
python -B -E -s start.py --port 8766 --seed 1234 --pace 0.15
```

在第二个终端逐条执行。所有脚本只接受本机端口。测试会创建自己的房间、退出、重连和写入本地报告，跑团还会产生测试存档。不要把测试种子用于私人对局。

```sh
node tests/tables_protocol.mjs 8766
node tests/protocol.mjs 8766 --repeat --rematch
node tests/boards.mjs 8766
node tests/fullrooms.mjs 8766 campaign cribbage harbor wetland
node tests/mahjong.mjs 8766
node tests/bridge.mjs 8766
node tests/poker.mjs 8766
node tests/backgammon.mjs 8766
node tests/shogi.mjs 8766
node tests/euchre.mjs 8766
node tests/carrom.mjs 8766
node tests/hearts.mjs 8766
node tests/xiangqi.mjs 8766
node tests/spades.mjs 8766
node tests/nim.mjs 8766
node tests/bandwidth.mjs 8766 --opening
python -I -B tests/wire.py 8766
```

### 新月杀页面与专用询问

```sh
node tests/browser.mjs 8766 2 standard
node tests/browser.mjs 8766 2 tenyear
node tests/browser.mjs 8766 2 mobile --free
node tests/browser.mjs 8766 2 fusion --free
node tests/browser.mjs 8766 5 standard
node tests/browser.mjs 8766 3 standard landlord
node tests/browser.mjs 8766 3 standard brawl
node tests/browser.mjs 8766 4 standard duo
node tests/browser.mjs 8766 2 standard --opening --guanxing-desktop
node tests/browser.mjs 8766 2 standard --opening --guanxing-mobile
node tests/browser.mjs 8766 2 tenyear --opening --free
node tests/browser.mjs 8766 2 tenyear --opening --kingdom
node tests/browser.mjs 8766 6 standard --opening
node tests/browser.mjs 8766 6 standard --opening --mobile-host
node tests/browser.mjs 8766 8 standard --opening
node tests/browser.mjs 8766 8 standard --opening --scaled
node tests/effects.mjs 8766
node tests/handheld.mjs 8766
node tests/pack.mjs 8766
node tests/voice.mjs 8766
```

部分询问经界面「代我选择」调用上游 AI。`--repeat` 在相同种子下比较两次初始牌局。`--rematch` 验证休眠席位、房主权限和跨局旧请求。`--opening` 只核验指定的开局场景。`voice.mjs` 在静音浏览器里用合成的短测试音验证解码和节点，未测扬声器听感。用 `python -B start.py --port 8766 --stop` 正常停止。

再以相同的测试参数加 `--light` 重启 8766，执行 `node tests/light.mjs 8766`，确认桌面和手机首次访问的资源、榜单筛选及手动画卷按钮。正常关闭后，从系统日常入口启动 8765，在新的浏览器配置执行 `node tests/browser.mjs 8765 2 standard --opening`。这一步验证普通启动脚本。

## 报告与交付

`proof/` 存放新模块和跨端检查，`evidence/` 存放原版兼容性资料。工具会更新同名结果，保留历史时请换工作副本。`python -B -m tools.validate --all-images` 用于刚完成上述完整矩阵的独立工作目录。含精选截图的验收 ZIP 解压后用 `python -B -m tools.validate`。公开仓库只带复现脚本和一张审阅后的无玩家大厅图片，首次克隆请先做离线检查。`python -B -m tools.release --export` 导出干净的公开目录，目标已存在时会停止，以免覆盖。使用 `python -B -m tools.release --source my-source` 可在 dist 下生成纯源码包。不带 --source 的打包方式用于含本地完整验收结果的工作副本。

对局客户端只访问同一回环地址。仓库不应出现 `.local/`、`.venv/`、持久化浏览器配置、令牌、恢复码、真实玩家日志、抓包或私人媒体。项目按版本锁定源码，任何新增 Python、Lua、前端插件都要先代码审查。真实玩家的存档与测试目录分开管理。具体存档安全条件见[跑团手册](campaign.md)。
