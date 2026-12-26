# Emberbyte 公共论坛通信协议

[开发者入口](README.md) · [English](spec.en.md) · [OpenAPI 3.1](openapi.json) · [记录结构](event.schema.json) · [签名样例](vectors.json)

本文描述 Emberbyte 0.3.0 已实现的协议。公共记录与 0.2.0 互通。**要写一个只读客户端，先实现第 1 至 3 节。要发言，再加上本地签名和提交队列。** 收发公开帖子无需发布者授权、全局账号、中央目录或区块链共识。不同副本可以暂时不同，只有拿到相同记录的节点才能合并出相同讨论。

![从发帖设备到另一台阅读设备的成功路径](../figures/forum-sync.png)

[查看可编辑的时序图](../figures/forum-sync.md)。本机写入确认、某个中继接收确认、其他节点取得副本是三件独立的事。图中为一种可能的成功顺序。

## 1. 选择网络和身份

| 层 | 值 | 用途 |
| --- | --- | --- |
| 节点 HTTP | `/api/v1`，`info.version = 1` | 查询、分页、提交和可选的管理操作 |
| 公共广场 | `emberbyte-main-v1` | 范围随每个 v2 动作一起签名 |
| 旧版本地广场 | `local-v1` | 只接受 v1，禁止自动转为公共记录 |
| 文件 / 配对 | `emberbyte-public-v1` / `EMBERBYTE-PAIR-1 ` | 外层格式版本，内部仍需逐条判定广场 |
| 开放中继 | `8077` / `8078` | 论坛记录 / 软件公告，两者的信任规则不同 |

每个作者在设备上生成 Ed25519 密钥对，公开原始 32 字节公钥。服务端没有注册、找回、密码或硬件标识接口。长期身份按浏览器来源及广场隔离，临时扫码身份还按房间和标签页会话隔离。节点的 `nodeId` 仅用于区分分页进度。作者、传输封装、数据库加密和软件发布各用不同密钥。

程序先读取 `GET /api/v1/info`，确认 `forum` 和版本，再打开对应的身份与待发队列。旧实现可能省略 `forum`，按本地模式处理。断网时可以读取已确认的缓存，重连后必须重新确认。遇到陌生范围或版本应停止同步。切勿为旧记录补签或改写版本后自动公开。

[范围](../shared/forum.ts) · [浏览器数据库](../web/local.ts) · [设备身份](../shared/events.ts) · [临时签名实现](../shared/portable.ts)

## 2. 签名记录

每条记录是一个 JSON 对象。键的顺序任意，字段集合必须精确匹配。发送方不得产生重复键。未知的展示字段也必须拒绝。JSON 使用 UTF-8。涉及时间和计数的整数最大为 `9007199254740991`。

| 共同字段 | 约束 |
| --- | --- |
| `version` | 数字 `2` |
| `author` | 原始 Ed25519 公钥，32 字节，编码后 43 个字符 |
| `alias` | 随本次动作签名的昵称，1 至 28 个 UTF-16 码元 |
| `created` | Unix 毫秒，正整数，最多比接收方快 300000 毫秒 |
| `kind` | 下表中四个字符串之一 |
| `id` | 待签名字节的 SHA-256，32 字节，编码后 43 个字符 |
| `signature` | Ed25519 签名，64 字节，编码后 86 个字符 |

| 动作 | 必需的附加字段，依签名顺序列出 |
| --- | --- |
| `post` | `topic` 取 `general`、`community`、`tech`、`help`、`ideas`。`title` 长 1–120，`body` 长 1–6000 |
| `reply` | `target` 为原帖 ID，`body` 长 1–2000 |
| `like` | `target` 为原帖 ID |
| `unlike` | `target` 为原帖 ID |

`author`、`id`、`signature` 采用无填充 [base64url](https://www.rfc-editor.org/rfc/rfc4648.html#section-5)，解码后重新编码须与原文相同。`target` 的接收检查为 `^[A-Za-z0-9_-]{43}$`，可以先于父帖到达。引用时应复制真实原帖的完整 ID。

昵称、标题、正文长度均按 UTF-16 码元计，表情符号可能占两个。字符串两端必须满足 ECMAScript `s.trim() === s`，禁止孤立代理码元和 U+0000–0008、U+000B–001F、U+007F、U+202A–202E、U+2066–2069。只有正文可含内部 LF 和 TAB。不得在验签时去空格、替换换行、改变大小写或做 Unicode 规范化。

### 生成和核对字节

从以下数组中选择对应的一行。未加引号的变量代表字段值。`forum` 只出现在签名输入中，记录对象不加此字段。

```text
["emberbyte/forum",2,"emberbyte-main-v1",author,alias,created,"post",topic,title,body]
["emberbyte/forum",2,"emberbyte-main-v1",author,alias,created,"reply",target,body]
["emberbyte/forum",2,"emberbyte-main-v1",author,alias,created,"like",target]
["emberbyte/forum",2,"emberbyte-main-v1",author,alias,created,"unlike",target]
```

1. 使用等同于 ECMAScript `JSON.stringify(array)` 的紧凑 JSON。没有额外空格、BOM 或末尾换行。保留非 ASCII 文字和 `/`，对双引号、反斜线、LF、TAB 分别使用 `\"`、`\\`、`\n`、`\t`。时间用十进制整数。把结果编码为 UTF-8 字节 `M`。
2. `id = base64url(SHA-256(M))`。对 **原始 M** 使用 [Ed25519](https://www.rfc-editor.org/rfc/rfc8032.html#section-5.1)，得到 `signature = base64url(Ed25519.Sign(privateKey, M))`。使用标准库的纯 Ed25519 接口，不要把 ID 或散列传给签名函数。
3. 接收方独立验证范围、字段、时间、公钥、ID 和签名。一个无效项应使该批次整体失败。已知 ID 也须先验签再去重。不要显示未签名的作者、头像、置顶或票数。

仅为了兼容旧库，v1 的数组以 `["emberbyte/forum",1,author,...]` 开始，省略公共广场字符串。公共节点和本文的样例客户端拒绝 v1。结构检查无法保证字节、签名或时间正确。用[样例中的 utf8Hex](vectors.json)逐字节比对第一条帖子，它的 ID 为 `OdpHOFy_yf9FSL6XjV0YXlChF6qu94rrdYM5pft9O_k`。

[正式实现](../shared/events.ts) · [Node.js 独立实现](client.mjs) · [Python 验证](verify.py)

## 3. HTTP 交换

使用受信任的 HTTPS 或本机回环来源。普通读写不要求登录。浏览器按同源设计，节点不提供任意跨域访问。参考客户端禁止跳转，普通 JSON 请求超时 8 秒，最多读 512 KiB，响应以 UTF-8 解析。局域网临时入口还需要第 6 节的 Cookie 和房间头。

### 发现节点

`GET /api/v1/info` 的最小公共响应示例使用虚构节点 ID。

```json
{"version":1,"forum":"emberbyte-main-v1","nodeId":"00000000-0000-4000-8000-000000000001","count":0,"peers":{"configured":0,"online":0}}
```

`nodeId` 由节点生成 UUID，线上校验为 `^[a-f0-9-]{36}$`。`count` 为本机追加进度。`relays` 可报告 `configured`、`online`、`pending` 和 `full`。`pending` 统计尚无任何中继肯定回执的本机提交。`release` 为未独立核对的版本提示。`invite`、`shareKey` 和 `updates` 视监听器与权限出现。不得转发或记录控制密钥和邀请链接。

### 拉取

`GET /api/v1/events?after=0` 从此节点的第一个位置开始。省略 `after` 等同于 0。只接受 1–15 位十进制数字且不超过当前 `count`。返回 `{nodeId,cursor,more,events}`，按此节点追加顺序，每页最多 24 条。

- 必须匹配预期的 `nodeId`，且 `cursor = after + events.length`。`more` 是布尔值。声称有后续的空页、已知有记录却停滞的页或错误签名都不能推进游标。
- 验证全页，在同一事务按内层 `id` 合并并保存该节点的 `cursor`。下一页使用这个值。仅一次同步时看到的 `count` 可能因并发写入过时。
- 新节点从零读。游标超过当前计数时重新从零核对。永远不要把节点 A 的游标用到 B。节点报告的进度不能证明它公开了所有记录。

### 提交

`POST /api/v1/events` 需要 `Content-Type: application/json` 和 `X-Emberbyte-Forum: emberbyte-main-v1`。正文为 `{"events":[...]}`，元素是第 2 节完整对象。每批最多 24 条，编码后不超过 524288 字节。允许空数组作为无操作，正常客户端只提交非空批次。

整批验证并在一个事务写入，返回 HTTP 200 和 `{nodeId,added}`。`added` 为新增数量，范围从 0 到提交数。核对节点 ID 和数量后，可从队列移除已确认的整批。超时或回执不明时重发原对象，已存在的 ID 不会重复写入。用户明确发布的动作应先和待发队列一起保存，读取得到的记录不要自动变成本机新投稿。

| 状态 | 处理 |
| --- | --- |
| 400 | `invalid_cursor` 重新查询进度。`bad_request` 或 `invalid_events` 需检查 JSON、签名和版本 |
| 403 / 405 | 跨站、权限、邀请失效或方法错误。检查来源和会话 |
| 409 | `forum_mismatch` 停止提交，禁止跨广场重试。开启分享时也可能表示网络不可用 |
| 413 / 415 | 缩小请求或改用 JSON |
| 429 | `slow_down` 或 `duplicate_message`。按 `Retry-After` 秒数等待。`Emberbyte-Retry-Prefix` 是可另发的前缀长度，原批次没有被接收。只有前缀再次提交且得到有效回执后才移除该前缀 |
| 500 / 503 / 507 | 内部错误、节点启动中或节点已满。保留未确认记录，退避重试。容量不足时仍可读帖 |

参考节点按收件时间限制新记录。每 60 秒每公钥最多 3 帖、10 回复、30 次赞与撤赞合计。每来源每分钟最多 90 次 HTTP 提交、100 条新记录，其中帖与回复合计最多 36 条。相同公钥或来源在 120 秒内的重复内容也会受限。比较键为 `["post",标题,正文]` 或 `["reply",target,正文]` 的紧凑 JSON。仅用于查重的文字先 NFKC、转小写，再删除空白和 U+200B–200F、U+2060、U+FEFF。节点可采用不同策略，限流不能证明一人一号。

[HTTP 处理](../node/server.ts) · [请求库](../shared/network.ts) · [存储事务](../node/store.ts) · [限流](../node/limits.ts) · [重试](../shared/limits.ts)

## 4. 节点复制和开放中继

### 两台 HTTP 节点

节点可与机主配置的 `EMBER_PEERS` 交换记录。只接受没有凭据、路径、查询或片段的 HTTP(S) 来源。对方的广场必须相同，节点 ID 必须不同。每个来源保存 `{nodeId,received,sent}`，前者游标指向远端序列，后者指向本机序列。节点 ID 改变或任一游标越界时两者归零。每次成功合并或收到提交确认后，按本次处理的记录总数推进对应游标，重复项也占位置。

参考节点每轮最多做 8 次双向分页，默认 10 秒后继续。限流或容量不足可以暂停单向传递。禁止从帖子或非可信对端返回的地址列表自动拨号。

### 记录封装

开放中继使用 [Nostr NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md) 的 WebSocket 文本帧。生产连接用 WSS，测试中继可用数字回环地址的 WS。默认地址为 `wss://relay.primal.net`、`wss://relay.nostr.net` 和 `wss://nos.lol`，可以替换。任一公共节点都可采用其他兼容中继。两个互不连通的中继集合需要额外复制路径才能交换记录。

外层封装只包含下列七个字段。以[样例 envelope](vectors.json)核对。

| 字段 | 约束 |
| --- | --- |
| `kind` | 公开记录 `8077`。软件公告见第 7 节 |
| `pubkey` | 32 字节的 x 坐标公钥，小写十六进制。参考节点为每次新投稿生成临时传输密钥 |
| `created_at` | Unix **秒**，正整数，最多超前 300 秒 |
| `tags` | 严格依序为 `[["t","emberbyte-main-v1"],["alt","Emberbyte public forum record"]]` |
| `content` | 一条完整 v2 记录的 JSON 字符串，最多 32000 个 UTF-16 码元 |
| `id` | `SHA-256(UTF8(JSON.stringify([0,pubkey,created_at,kind,tags,content])))` 的小写十六进制 |
| `sig` | 对 32 字节外层摘要的 BIP-340 Schnorr 签名，64 字节，小写十六进制 |

接收时保留 `content` 的原始字符串，先核对外层 ID 和签名，再解析并验证作者签名和广场。不同封装可能携带同一条记录。按内层 `id` 合并，展示内层 `author`。外层传输公钥不得用于冒充作者。

### 订阅、补传和确认

```json
["REQ","live",{"kinds":[8077],"#t":["emberbyte-main-v1"],"since":0,"limit":100}]
```

- 中继用 `["EVENT",订阅名,封装]` 推送，用 `["EOSE",订阅名]` 标出已有结果的结尾。保留实时订阅。向前翻页使用新订阅名和 `until`，结束后发 `["CLOSE",订阅名]`。参考实现重连时将上次完成的起始时间往前移 300 秒，向过去分页时重叠最早一秒，边界停滞则退一秒。同秒过多记录、中继裁剪或断网都可能造成空缺。
- 新 HTTP 投稿与发件箱同事务写入。每个目标中继分别发送 `["EVENT",封装]`，重试沿用同一封装。只有 `["OK",外层ID,true,说明]` 确认该中继接收。否定回执、断线或超时都保留待发副本。首个肯定回执解除未确认状态，其余目标继续重试。参考实现每个中继同时只等待一条回执，等待上限 15 秒，失败后从 5 秒开始指数退避，上限一小时。
- 中继拉回或主动从 HTTP 对端拉取的记录不重新封装广播。公开中继能够读取内容和节点 IP，可自行拒收、限流、裁剪或停止服务。单条签名不能证明历史完整。

[节点复制](../node/peers.ts) · [封装](../shared/envelope.ts) · [中继连接](../node/relays.ts) · [发件箱](../node/outbox.ts) · [隔离测试中继](../tests/relay.mjs)

## 5. 合并讨论与热度

以通过验证的记录 ID 为键取并集，重复投递不改变结果。先按原帖建立讨论，再附上回复和投票。找不到原帖时保留动作，等原帖到达后重建视图。当前回复指向原帖。按 `(created,id)` 升序展示回复，时间相同时按 ID 的 ASCII 字典序比较。

每个 `(target,author)` 只取 `(created,id)` 最大的投票。最后是 `like` 表示点赞，`unlike` 取消该作者的一票。热度只计其他作者。设 L 为独立有效点赞者数，R 为独立回复者数，h 为 `max(0, nowMs - post.created) / 3600000`。热度为 `(1 + L + 2 * R) / (h + 2)^1.3`。同一作者在同一项最多贡献一次。热门按热度降序，然后按 `(created,id)` 降序。最新直接按后者降序。

这是参考界面的排序规则。其他客户端可以使用自己的排序、屏蔽和搜索策略。不要把本机评价或未验证计数写回签名记录。[参考排序](../shared/threads.ts)

## 6. 扫码、文件与附近直连

### 相机入场码

普通二维码承载可达的 HTTPS 根网址，或 `http://私有IPv4:端口/join/随机串`。随机串取 24 字节随机数的无填充 base64url，共 32 字符。只在可信同一子网使用 HTTP。扫码页面无法自行证明第一次加载的 JavaScript 可信。

局域网入口核对来源子网、Host 和可选 Origin。`GET /join/{secret}` 成功返回 303，设置 `emberbyte_端口=secret` 的会话 Cookie（`Path=/`、`SameSite=Lax`、`HttpOnly`），跳转到 `/?room=房间标识`。房间标识由 12 字节随机数编码为 16 个字符。每次 API 调用同时携带 Cookie 和 `X-Emberbyte-Room`。关闭分享或重启后必须重新扫码，旧队列不能自动投递到新房间。此方式仅限制入口，公开广场发言仍会向外同步。

### 文件快照

交换 UTF-8 JSON `{"format":"emberbyte-public-v1","events":[...]}`。导入文件必须含 1–5000 条记录，整个文件最多 8388608 字节。格式名称相同也须核对每条记录的版本。按最多 24 条分组验证，全部通过后一次写入并对新增记录排队。文件是明文，不能包含私钥、控制密钥或 Cookie。完整导出可能含待发和已屏蔽记录。用户须知道导入后的记录可能继续同步。

### 配对码

配对码由应用内部识别。它与普通网址二维码不同。双方在前台明确选择交换范围，默认过滤已屏蔽和待发记录。使用 [WebRTC](https://www.w3.org/TR/webrtc/)，不设公共信令服务、STUN 或 TURN，`iceServers: []`。

1. 两端创建有序可靠的协商式数据通道，标签 `emberbyte-public-v1`，`negotiated: true`，`id: 0`。发起端创建 offer，接收端读取后生成 answer，发起端再读 answer。参考实现收集 ICE 候选最多等待 6 秒。
2. 文本是 `EMBERBYTE-PAIR-1` 加一个 ASCII 空格和 `{"type":"offer","sdp":"..."}` 或相应的 `answer`。整体最多 8192 个 UTF-16 码元。只允许一行 `m=`，形式为 `m=application 数字 UDP/DTLS/SCTP webrtc-datachannel`。必须含 `a=fingerprint:sha-256 ` 和 `a=candidate:` 行。勿添加音视频轨道。
3. 双方各发一个快照，使用 1–16384 字节的二进制消息，合计最多 512 个分片且不超过 8 MiB。按顺序拼字节后再解码，避免拆断多字节文字。发完用文本 `end`，没有可发内容时直接发 `end`。
4. 收到 `end` 后完成验证和导入，再回文本 `ack`。仅在已发送结束标记后接受一次对端的 `ack`。双方收发均完成后关闭。重复结束标记、错误消息、验证失败或 180 秒超时应中止。对端可能知道网络地址。连接失败可手工交换文件。

[邀请](../shared/invite.ts) · [局域网](../node/lan.ts) · [导入导出](../web/local.ts) · [配对](../web/pair.ts) · [范围选择](../web/nearby.tsx)

## 7. 软件公告、下载与安装

软件维护者只能为自己的发布渠道签名。**实现论坛客户端无需接入自动升级。** 为避免定制程序被官方版本替换，分支应默认关闭官方自动安装，建立独立的项目标识、公钥、构建与分发配置。与同一个公共广场互通只需保留记录格式和范围。

### 发布凭据

使用第 4 节外层算法，`kind = 8078`。标签精确为 `[["t","emberbyte-main-v1"],["alt","Emberbyte software release"]]`。订阅的过滤器为 `{"kinds":[8078],"authors":[发布公钥],"#t":["emberbyte-main-v1"],"limit":4}`。用独立信任渠道核对以下正式公钥，绝不从公告、ZIP 或首次打开的陌生网页学习信任根。

```text
1e18e11e38101ff8b33e338b1b5ef515248a93df4b8baa7a21b4d2ada9a3bdcf
```

`content` 最多 512 个 UTF-16 码元，必须等于按下列顺序生成的紧凑 JSON 文本。禁止附加字段、地址、路径或命令。

```text
{"project":"EmberbyteLabs/Emberbyte","version":version,"bytes":bytes,"sha256":sha256,"expires":expires}
```

- `version` 是三个用点隔开的十进制整数的字符串。每段 0–999999，不得有前导零。按数值逐段比较。`bytes` 为 1–16777216 的整数，`sha256` 为 ZIP 的 64 位小写十六进制摘要。
- `expires` 为 Unix 秒，必须晚于当前时间及 `created_at`，最多比后者晚 15552000 秒。校验依赖本机时钟。记录已知最高有效版本，过期后仍保留版本下限。拒绝比已安装或已知版本低的公告。同版本续期要求大小与摘要相同，发布时间和有效期都更晚。
- 对于没有同一公告的中继，参考节点最多每天主动转发一次该公告原件。中继只承载元数据和签名。不要从公开消息执行命令或下载其中的任意网址。

### 从节点取得安装包

1. `GET /api/v1/release` 取原始公告，参考客户端最多读 4096 字节。独立验签、核对版本和期限。`info.release` 仅用于提示。
2. `GET /api/v1/release/{sha256}.zip` 获取当前匹配的副本，缺少时返回 404。宿主节点可根据已安装文件重新构建，或从同步成功的指定对端取得。只有文件长度和摘要匹配才提供下载。
3. 接收者按签名字节数限制流式读取，拒绝重定向或超限文件，复核完整文件大小、摘要、版本及有效期。参考节点的 GitHub 后备下载只在机主主动请求或已开启自动更新后使用内置的正式发布地址，并限制跳转主机。不要用未签名的校验文本替代公告。
4. 自动安装默认关闭。开启后启动器独立核验更高版本，拒绝危险路径、链接、重复文件或超限解压。先以临时数据试启动，再短暂停止旧进程，保存快照并检查实际监听端口、身份及进度。写入开放前失败恢复旧程序和快照，刚开放写入后的 4 秒内失败仅回退程序。后续启动会验证已安装副本。此机制无法防止恶意签名版本或任意后续故障。[机主指南](../docs/node.zh.md#自动升级)

### 本机管理与网页

以下 POST 仅供本机桌面页面，不能作为公共的远程管理接口。要求 TCP 对端 `127.0.0.1`，Host 是本机 `127.0.0.1` 或 `localhost` 和实际端口，`Origin` 精确匹配本机 HTTP 来源，`X-Emberbyte-Share` 来自本机 `info.shareKey`。拒绝代理转发头，若有 `Sec-Fetch-Site` 则须为 `same-origin`。本地进程仍属于信任边界。

| 路径 | 作用 |
| --- | --- |
| `/api/v1/sharing/start`、`/api/v1/sharing/stop` | 开启或关闭局域网入口，返回本机控制密钥和可选邀请 |
| `/api/v1/release/{sha256}.zip` | 缺少时尝试从正式渠道取得当前签名包，成功后返回 ZIP |
| `/api/v1/updates/enable`、`/api/v1/updates/disable` | 保存该数据目录的自动安装选择，返回 `enabled`、`phase`、`version` 和可选 `failed` |

PWA 由网页来源提供，Service Worker 校验整组静态资源后才激活。节点通过 `/emberbyte-source.zip`、`/license.txt` 和 `/THIRD_PARTY.md` 提供实际构建源码与许可。0.3.0 起完整构建还在 `/openapi.json`、`/event.schema.json` 提供静态接口定义。首次加载仍要信任网页来源。口令、设备私钥、节点数据库密钥和发布私钥都不属于公开协议。

[公告校验](../shared/release.ts) · [发布工具](../scripts/release.mjs) · [中继回读](../scripts/announce.mjs) · [节点缓存](../node/releases.ts) · [浏览器核验](../web/releases.ts) · [桌面权限](../node/desktop.ts) · [启动器](../node/supervisor.ts) · [网页更新](../web/worker.js)

## 8. 兼容性与扩展

- **只读工具**应核对广场、分页和每条签名。**写入工具**还要处理重复、限流、超时和明确的公开同意。**复制节点**应持久化本机进度，保持原始签名并隔离本地记录。只实现其中一部分时，请标明支持的能力。
- 改界面、排序、检索、存储和中继选择不会改变内层签名。新增动作、字段或签名输入需要新版本和明确的兼容策略。不要把未知字段拼到 v2 对象上。未知动作、广场或版本一律拒绝，避免旧读者按错误含义显示。
- 明文的公开协议允许复制。签名只把内容绑定到作者密钥。同一公钥的行为可以关联。传输端点可能看到网络地址。节点的[静态加密](../node/storage-key.ts)只保护磁盘副本。没有全网撤回、抗审查送达保证或永久匿名保证。
- 在隔离环境运行 `npm run test:protocol`。新增格式时同步更新中英文规范、OpenAPI、结构文件、正反例和互通测试。分发修改版沿用仓库的[许可说明](../NOTICE)。任何人实现公开记录、使用自有中继或搭建节点都无需取得官方软件发布密钥。
