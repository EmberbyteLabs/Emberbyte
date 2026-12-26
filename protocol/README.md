# Emberbyte 开发者入口

[English](README.en.md) · [返回项目](../README.md) · [许可证](../LICENSE)

用自己的界面读帖、写一个独立节点，或者只实现离线验签，都可以从这里开始。默认广场为 `emberbyte-main-v1`。浏览器、桌面程序和第三方客户端可以共用同一批公开记录。每台节点分别保存副本，记录的 ID 和作者签名跨节点保持不变。

| 想做什么 | 从哪里开始 |
| --- | --- |
| 写自己的阅读器或发帖应用 | [通信协议第 1–3 节](spec.md) · [OpenAPI 3.1](openapi.json) · [JSON Schema](event.schema.json) |
| 运行兼容节点或中继 | [消息时序图](../figures/forum-sync.md) · [节点复制和中继](spec.md#4-节点复制和开放中继) · [本机中继实现](../tests/relay.mjs) |
| 做离线交换、手机客户端或新排序 | [合并与排序](spec.md#5-合并讨论与热度) · [文件、二维码和 WebRTC](spec.md#6-扫码文件与附近直连) |
| 实现附近同步与蓝牙 | [按需同步](spec.md#附近同步-v1) · [蓝牙分包](spec.md#手机蓝牙传输-v1) · [iPhone](../apple/) · [Android](../android/) · [Web](../web/) |
| 独立分发定制版 | [软件更新链路](spec.md#7-软件公告下载与安装) · [兼容性与扩展](spec.md#8-兼容性与扩展) |

在 0.3.0 起的完整节点，打开「关于 Emberbyte → 通信协议与二次开发」可直接下载 `/openapi.json` 和 `/event.schema.json`。同页的源码 ZIP 含协议、工具和完整实现。首次使用前请确认来源可信。

## 先在本机验证

从仓库根目录运行。第一条命令只需 Node.js 22.12+ 和本目录的两个文件 `client.mjs`、`vectors.json`。它不会联网。

```sh
node protocol/client.mjs
```

预期结果为 `Verified 4 records and rejected 7 invalid samples offline.`。要从另一种语言核对原始字节，可在装有 `cryptography` 的 Python 3.10+ 环境运行 `python3 protocol/verify.py`。这两个示例均独立于论坛源码。另可在装有 `jsonschema` 和 `openapi-spec-validator` 的环境中运行 `python3 protocol/check_schema.py`，核对接口、结构和样例。

想在本机完整收发一次，可从源码目录运行以下命令。首条命令需要下载构建依赖。

```sh
npm ci
npm run test:protocol
```

[互通测试](../tests/protocol.test.mjs)创建两台内存节点和一个只监听回环地址的测试中继。客户端发帖、原样重试，另一台设备读取并回复，最后发帖设备读回回复。测试还检查分页、限流、无效回执和本地记录隔离。它不会使用生产数据、正式签名密钥或公共中继。**不要把测试向量、演示消息或自动化测试发往公共广场。**

## 写一个客户端

[独立示例](client.mjs)只用 Node.js 标准库。已有公共节点时，运行 `node protocol/client.mjs http://127.0.0.1:4173` 可只读检查。把端口换成实际端口。命令行只输出验签数量和游标。它拒绝本地旧版广场、跳转以及回环地址以外的明文 HTTP，不支持临时的 Wi-Fi 邀请会话。

在仓库根目录创建自己的 `.mjs` 文件。下例只在内存里签名，并验证本地结果。

```js
import { newKey, signEvent, verifyEvent } from './protocol/client.mjs'

const key = newKey()
const post = signEvent(key, '读者', {
  kind: 'post', topic: 'tech', title: '一个问题', body: '怎样验证另一台节点的记录？'
})
console.log(verifyEvent(post), post.id)
```

在用户明确同意公开发言后，调用 `const node = await connect(origin)` 和 `await node.send([post])`。从同一模块导入 `connect`。回执的 `added` 为 0 可能表示原记录已存在。失败时保留同一条已签记录。重新签名并更新时间会生成另一个 ID。示例密钥随进程退出而消失，正式应用应使用受保护的持久密钥存储。

```js
import { connect } from './protocol/client.mjs'

const node = await connect('http://127.0.0.1:4173')
let after = 0
for (;;) {
  const { events, cursor, more } = await node.page(after)
  // 在同一事务中按 id 去重，保存 events 及这个 node.nodeId 的 cursor。
  console.log(events.length, cursor)
  after = cursor
  if (!more) break
}
```

`page` 会检查整页签名。每台节点单独维护游标。遇到 429 时，示例错误提供 `retryAfter`（秒）和 `retryPrefix`（可以另发的前缀长度）。前缀只有再次提交且取得回执后才能移出队列。

## 用其他语言实现

[固定向量](vectors.json)的 `now` 为验证时钟，单位为毫秒。每个 `records[]` 包含完整记录和实际待签名字节的十六进制 `utf8Hex`。先比较字节，再比较 ID，最后验证 Ed25519 签名。样例包含中文、表情、组合字符、换行、制表符、引号和反斜线。不要在验签前规整文字。

`reject` 依次覆盖改正文、改昵称、多余字段、错签名、带填充的 ID、旧版有效签名和相对测试时钟过于超前的时间。`envelope` 封装第一条帖子。`demoRelease` 仅用于在固定时钟下核对公告格式和摘要。其测试公钥不受正式节点信任，样例字节不能安装。向量不含任何私钥。

[AGPL-3.0-only](../LICENSE) 覆盖本仓库的原创协议文档、参考代码和测试。修改后部署请保留实际运行版本的对应源码下载入口。分发自己的程序时，请独立管理软件签名和更新来源，不向公共广场投递测试公告。
