# 邀请制会馆

江月默认在本机启动。朋友在其他设备使用时，维护者可另外配置一个有有效证书的独立 HTTPS 入口。游戏网络服务仍只接受本地连接。公开源码不附带在线地址、邀请码、账号、证书或私人资源包。

## 坐下来玩

1. 用维护者发来的 HTTPS 地址进入「账号」。选「注册」，填写 2 至 16 个字符的名字、至少 8 个字符的密码及 8 位数字邀请码。保留邀请码最前面的零。
2. 每人用自己的账号。注册成功后可以进入大厅，选一款游戏，填写本桌昵称。房主在房间内复制房号。新月杀在新月杀页面用六位数字加入，其他游戏在大厅用 J 开头的六位房号加入。
3. 坐下后点「聊天」。消息只发给同桌已订阅的座位，最多保留最近 48 条。新来的人只能看自己入座后发出的内容。离开房间后不能再用旧凭据重连。
4. 同一标签页意外断线可恢复，新月杀有约 45 秒，普通桌游约 120 秒。若有两台设备，请给每位玩家分别开一个座位。重连需要原座位凭据和同一账号。刷新后可继续响应，主动退出会结束这个座位。
5. 在大厅点「账号」可退出登录。使用共享设备时结束后请关闭独立浏览器配置或隐私窗口，避免其他人看到本地缓存。游戏内昵称允许自选。

## 服务边界

- 游戏和账号进程可以使用两份互相独立的源码目录与系统身份。账号服务只依赖 Python 3.11 及以上标准库，使用 SQLite。私有数据目录只允许所有者访问。Web 根目录只提供已审核的静态文件。
- 在新的账号服务目录，用将要运行服务的身份执行下列初始化命令。只会创建新的 `.local/accounts/invite.json`，已有同名文件时停止。将显示的一次性初始化输出保存在安全位置，文件只存随机盐和派生值。8 位码可以重复使用，默认没有到期时间。分享时请用私密渠道。
- 密码和邀请码均使用各自随机盐与 600,000 轮 PBKDF2-HMAC-SHA256。Cookie 使用 Secure、HttpOnly、SameSite=Lax 和全站路径，数据库只存会话摘要。每账号最多 8 个会话，有效期 30 天。注销会撤销当前会话。
- 注册、登录、登出使用服务端滚动限速，每个源地址每分钟分别 12、24、36 次。服务限制排队数量，登录校验与既有会话查询分开处理。短邀请码只适合熟人圈。泄漏时应轮换邀请码并检查已注册账号。切勿将其当作私有资料的唯一保护。
- 聊天为单行纯文字，最多 160 个字符。每 6 秒每席 4 条，全桌 20 条。消息不写入对局快照、牌局存档、日志或浏览器持久化。聊天独立于游戏的请求编号和回合版本。其他卷入同源网页的脚本仍有能力读取页面内容，请审查代码贡献。
- 跑团密语、私骰和恢复码仍然使用原有各自的权限。普通聊天对同房玩家可见。邀请注册不会自动授权资产的再分发。

```sh
python3 -B -m tools.issue_invite
python3 -B -m server.account_service --folder .local/accounts \
  --socket .local/edge/account.sock --verify-socket .local/watch/session.sock \
  --origin https://games.example.org
```

这里和下文的域名与路径均为示例。若使用非默认端口，在 origin 和 account-host 中都带上端口。套接字必须在项目内的独立私有目录，父目录归服务用户所有，权限 0750 或更严格。两个套接字都是 0660。不同进程可用各自的专属组和设置了 setgid 的目录获得访问权，只有账号进程可访问账号数据库。不要让 Web 工作进程或游戏进程取得数据库的读写权限。

```sh
.venv/bin/python -B -E -s start.py --ssh-only --port 18877 \
  --account-socket /srv/example-accounts/.local/watch/session.sock \
  --account-host games.example.org
```

`--ssh-only` 沿用旧名称并隐含轻量模式，只生成当次进程私有的 Unix 套接字。可用同身份的本地套接字代理衔接 HTTPS 入口。每次重新启动都要使用新套接字。配置账号复查后，默认没有直通身份。可选的 `--tunnel-until` 只给受另一个独立认证保护的本机隧道使用，参数为最多 24 小时内的 Unix 到期秒数。绝不能将未标记的直通请求暴露于外部。

### 反向代理必须处理的事项

1. 对外只提供 HTTPS。拒绝意外的 Host 和非本站 Origin，WebSocket 必须提供精确 Origin。启用 TLS、内容安全策略、请求限频和大小限制。不要直接发布项目根目录。
2. 未登录只公开登录页及其必需静态资源。将 `/account` 映射到 `web/account.html`，只允许 GET 访问 `account.css`、`account.js`、`rivers.jpg`、`moon.svg`。登录页、账号接口禁止缓存。禁止公开 `/_account/check` 和 `/_account/active`。
3. 账号套接字只公开 GET `/_account/status` 和 POST `/_account/register`、`/_account/login`、`/_account/logout`。覆盖 Host 和 `X-Moonlit-Client`，后者取代理所见真实源地址，忽略外部转发头。精确传递 Origin、Cookie、Content-Type、Content-Length 与 `X-Moonlit-Account`。POST 只接受本站来源、标头值 1、4 KiB 内的 JSON 对象。禁止传递客户端提供的身份摘要。
4. 每个游戏请求，包括图片、字体、音频、清单和两个 WebSocket 握手，都先通过内部 GET `/_account/check` 校验。子请求没有正文和 Content-Length，带正确 Host、源地址、Cookie。仅 204 代表通过。检查失败时关闭访问，只有大厅和新月杀文档可转入登录页。使用固定返回路径。
5. 只从内部检查响应取得 `X-Moonlit-Subject` 与 `X-Moonlit-Session`。转发游戏请求时总是覆盖这两个头并设置 `X-Moonlit-Gateway: 1`。清除 Authorization、Cookie、转发头、扫描请求和客户端的同名身份头。确认外部来源合法后，内部按本地监听参数重写 Host 与 Origin。局内 WebSocket 支持 HTTP/1.1 Upgrade，入口保留 `moonlit.v1` 子协议。
6. 游戏只通过第二个套接字查询当前会话是否撤销，每 12 秒核对一次。会话失效或身份不符时关闭连接。不要将内部证明头和 Cookie 回传给游戏网页。避免记录账号请求正文、凭据、聊天、私有素材地址及对局内容。
7. 隔离端口、PID、配置、临时目录和服务单元。证书更新后先校验专属配置，再平滑重载该入口。部署前检查在线用户，保存跑团数据。源码升级保留私有目录和原有账号，回退时只回退程序。备份目录不能被公网读取。

## 复测

```sh
python3 -B -m unittest discover -s tests -p 'test_account*.py'
python3 -B -m unittest discover -s tests -p 'test_room_chat.py'
```

启动独立本地常规模式 `python -B start.py --port 8766 --seed 1234 --pace 0.15`，在另一个终端使用现有 Playwright 运行以下脚本。脚本只接受数字形式的本机端口，截图只保存在忽略目录。没有私有素材也可运行前三种交互及整局操作。带 `--portraits` 需要已核对的两位同人物异版图。

```sh
node tests/room_chat.mjs 8766
node tests/equipment.mjs 8766
node tests/skill_actions.mjs 8766
node tests/player_path.mjs 8766
```

部署后还需在真实 TLS 入口确认无登录的 HTTP 与 WebSocket 被拒绝，注册限速，两个独立账号同桌及重连，其他账号不能接管座位或读取聊天，注销后新旧连接都失效。完整素材解码只在本机运行。
