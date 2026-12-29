# 江月的私有服务器试运行

适合已有 SSH 登录的少数可信玩家。Linux 端的 `--ssh-only` 只创建当前用户可访问的 Unix 套接字，隐含 `--light`。前端仍访问自己电脑上的回环地址。云主机上的其他站点、反向代理、安全组、系统服务和 DNS 不需要改动。不要共享主机登录凭据。这个方式没有为不可信访客提供账号或媒体授权系统。

## 一、先区分三类文件

| 文件 | 保留位置 | 内容 |
|---|---|---|
| 公开源码 ZIP | 本机、代码仓和独立运行目录 | GPL 源码、上游声明、测试和已审查的公共美术 |
| `.local/private-transfer/media-<SHA256>.zip` | 只在有权使用素材的私有机器间传递 | 已安装并校验的图片、短音效、可选字体及对应关系，按内容去重 |
| 浏览器里的音乐、本地选择的覆盖包、已有存档和会话 | 原浏览器或原实例 | 不参与下列打包流程 |

素材导出只接受由 `import-pack.cmd` 或 `tools.local_media` 建立的受支持目录。请先核实使用范围覆盖服务器、字体嵌入和允许访问的玩家。素材 ZIP 没有额外加密，务必保存在私有目录并使用已验证的 SSH 连接。不要通过公开代码仓、公开对象存储或未经授权的下载入口分发。已有身份验证的朋友会馆另见[部署边界](invited-hosting.md)。

## 二、本机制作及检查

在 Windows 项目根目录执行。已有源码 ZIP 可以直接运行第二条检查。源码打包器拒绝覆盖同名文件。

```powershell
.\.venv\Scripts\python.exe -B -E -s -m tools.release --source MoonlitMeeple-0.3.0-media.2-source
.\.venv\Scripts\python.exe -I -B tests\bundle.py dist\MoonlitMeeple-0.3.0-media.2-source.zip
.\.venv\Scripts\python.exe -B -E -s -X utf8 -m tools.private_pack build
```

第三条输出归档相对路径、SHA-256、去重文件数及解包体积。不要从目标端未验证的 ZIP 或同目录的文件名推断预期摘要。没有私有包也能先用干净源码试运行。

## 三、只读检查目标

先确认已配置的 SSH 别名确实指向自己的试验主机，并使用已有的普通用户。保持主机密钥检查开启。若主机身份不明、要求未知凭据、繁忙、空间不足或缺少受支持的运行时，先停止试部署。不要借用其他服务的目录、端口或解释器环境。

```sh
ssh -o BatchMode=yes -o StrictHostKeyChecking=yes YOUR_SSH_ALIAS
uname -m
getconf GNU_LIBC_VERSION
python3 -V
python3 -c "import venv, ssl, socket; print(hasattr(socket, 'AF_UNIX'))"
df -h "$HOME"
free -m
uptime
```

锁文件适用 Linux glibc x86-64 与 CPython 3.11 至 3.14。预留空间至少应覆盖源码、虚拟环境、媒体包、恢复副本和现有服务的安全余量。若已有服务监控，记录其试验前后的可用性、内存与延迟。实际开桌的资源开销高于空闲时。避免在繁忙时跑完整回归。

## 四、使用独立目录

在云主机新开短路径，保持同一个 shell。记录输出的目录绝对路径。不要复用之前的运行目录。

```sh
umask 077
trial=$(mktemp -d "$HOME/mm-XXXXXXXX") || exit 1
cd "$trial" || exit 1
pwd
```

先从本机用 `scp -l 4096 -o BatchMode=yes -o StrictHostKeyChecking=yes` 把审查过的源码 ZIP 放到刚创建的目录，命名为 `source.zip`。限速单位为 Kbit/s，可按照机器空闲带宽下调。将下面的摘要变量替换为本机核验过的值。只在源码文件摘要相等后解压。后续命令在新目录中执行。

```sh
SOURCE_SHA='REPLACE_WITH_LOCAL_SOURCE_SHA256'
printf '%s  source.zip\n' "$SOURCE_SHA" | sha256sum -c - || exit 1
python3 -m zipfile -e source.zip . || exit 1
cd MoonlitMeeple || exit 1
python3 -m venv .venv || exit 1
.venv/bin/python -I -m pip --isolated install --disable-pip-version-check --no-cache-dir --only-binary=:all: --no-deps --require-hashes --index-url https://pypi.org/simple -r requirements-linux.lock || exit 1
.venv/bin/python -I -B tests/bundle.py || exit 1
.venv/bin/python -B -E -s -m tests.ssh_probe || exit 1
mkdir -p .local/private-transfer
```

握手检查在新建的临时套接字上验证私有权限、HTTP Host、两个 WebSocket 通道及退出清理。失败时不改用 TCP。现有 OpenSSH 服务需允许远端 Unix 套接字转发，客户端也要支持 OpenSSH 的 `-L [bind_address:]port:remote_socket`。不要为试验去更改 SSH 守护进程。

## 五、恢复私有包并启动

再次从本机用相同限速与身份验证，把唯一的媒体 ZIP 发到新副本的 `.local/private-transfer/` 下，保留文件名。项目没有浏览器上传接口。把下方变量替换成制作时的媒体包完整摘要。

```sh
MEDIA_SHA='REPLACE_WITH_LOCAL_MEDIA_SHA256'
nice -n 10 .venv/bin/python -B -E -s -X utf8 -m tools.private_pack restore "$MEDIA_SHA" || exit 1
nice -n 10 .venv/bin/python -B -E -s -X utf8 start.py --ssh-only --port 18877 --pack-dir ".local/private-packs/$MEDIA_SHA"
```

服务在前台输出一条 `-L` 参数。若测试干净代码，省略媒体恢复和 `--pack-dir`。服务会拒绝不安全或过长的套接字路径。每次启动都有独立的目录。云端的 18877 是校验浏览器 Host 与 Origin 的逻辑端口，云机不监听这个端口。

在本机另开终端，将下面整段 `-L` 参数替换成当前运行实例输出的值。先确认本机 18877 端口空闲。

```sh
ssh -NT -o BatchMode=yes -o StrictHostKeyChecking=yes -o ExitOnForwardFailure=yes -L 127.0.0.1:18877:/ABSOLUTE/PRIVATE/room.sock YOUR_SSH_ALIAS
```

打开 [试验大厅](http://127.0.0.1:18877/) 和 [试验牌局](http://127.0.0.1:18877/freekill)，用两个独立浏览器配置登录同一房号，在本机资源面板核对覆盖、试听与断线重连。端口两侧要一致。存档、试验目录、日志和密钥都不属于 Web 目录。SSH 连接是访问边界，同一浏览器主机上的其他进程也可能访问该本机转发。

## 六、退出和回退

让玩家先保存跑团进度并离桌。先在本机转发窗口按 Ctrl+C，再在云端启动窗口按 Ctrl+C。也可在同一个运行副本执行以下命令。

```sh
.venv/bin/python -B -E -s start.py --ssh-only --port 18877 --stop
```

这只写当前副本的 `.local/stop-ssh-18877`。正常退出会移除本次套接字。不会修改旧版本、普通回环实例或已有站点。复查试验前记录的现有服务状态。切回旧版本时使用其独立目录和原有命令，运行中的存档不跨实例共用。
