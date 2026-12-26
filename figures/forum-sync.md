# 公开记录如何跨节点传播

中继可以先转发再回执。这里画出一种成功顺序。不同中继分别确认，浏览器收到本机回执时，其他设备可能还没有副本。

```mermaid
sequenceDiagram
    participant Author as 发帖设备
    participant Origin as 本地节点
    participant Relay as 开放中继
    participant Peer as 远端节点
    participant Reader as 阅读设备
    Peer->>Relay: REQ 订阅 8077
    Relay-->>Peer: EOSE 历史批次结束
    Author->>Origin: GET info 确认广场
    Note over Author: 用设备密钥签名
    Author->>Origin: POST events
    Note over Origin: 验签、去重、限流<br/>记录与发件箱一起写入
    Origin-->>Author: 200 本机已接收
    Origin->>Relay: EVENT 外层签名
    Relay-->>Origin: OK 确认外层 ID
    Relay-->>Peer: EVENT 转发原封装
    Note over Peer: 两层验签<br/>按内层 ID 去重
    Reader->>Peer: GET events?after=N
    Peer-->>Reader: 记录、游标、是否还有
    Note over Reader: 验签并保存游标<br/>合并讨论、计算热度
```

[Mermaid](./forum-sync.mmd) · [PNG](./forum-sync.png)
