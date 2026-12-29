# Security and private tables

By default the process binds only to IPv4 loopback. On Linux the optional `--ssh-only` mode uses an owner-only Unix socket with no TCP listener. See [private trials](docs/private-trial.md). Room codes, manual invite links, display names and browser storage do not establish a verified user identity. Anyone with local access to a seat token or a campaign restore code may be able to resume its capabilities. Keep the profile, local files and forwarded ports private.

Do not put private hands, archives, machine paths, access tokens, raw traces or live room codes in issues, commits or screenshots. Report a security concern through a private channel agreed with the maintainer. If private reporting is unavailable, request a contact method in an issue without providing sensitive details.

Review contributed Python, Lua and JavaScript before use. The game registry is a list of trusted code, not a sandbox. The local resource panel accepts supported images and short sounds. Manually chosen music stays in its browser. File caches on shared devices may retain previously loaded content. Private transfer archives are unencrypted and must stay out of Git, logs and public storage. It never executes imported scripts. See [local safety notes](docs/safety.md) and [server operation](docs/hosting.md).

## Invited hosting

Use the [invited hosting guide](docs/invited-hosting.md) for the optional two-socket account service. Always overwrite identity headers, check the expected origin and protect static resources as well as WebSocket handshakes. Do not reuse an account name as proof of an in-game nickname. Keep the eight-digit shared registration code private, rotate it if disclosed, and never put account folders in the game web root. Authenticated seat tokens cannot resume across different accounts. A short-lived direct SSH transport, if enabled, requires its own independent authentication.

## 本机使用

默认只接受当前电脑上的连接。房间码用于找桌，恢复码和未过期的座位凭据应当保密。不要提交存档或真实对局日志。修改游戏前先检查服务端发给每一席的状态。发现安全或隐私问题时，请私下通知维护者，避免向公开问题区提交敏感信息。
