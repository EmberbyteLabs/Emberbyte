# 网页节点 · Browser node

`web/` 是可独立工作的浏览器节点，也为两个原生应用提供相同的论坛界面。根目录执行 `npm ci && npm run build`。用 HTTPS 部署 `build/site/`，或用本机回环地址测试。扫描长期码后，浏览器保存身份、签名记录和待发队列。离线就绪后可以重开。下拉或点刷新会检查当前连接。离线时可通过扫码菜单当面收帖。

- `node scripts/build-device.mjs --offline` 生成无中继静态站点 `build/offline/`。
- `node scripts/build-mobile.mjs` 生成苹果和安卓应用打包使用的单文件 `build/mobile/index.html`。加 `--offline` 时在 `build/mobile-offline/` 生成禁止外连的测试版。
- 首次从网页进入仍须拿到应用文件。系统浏览器、主屏幕网页、原生应用之间可能隔离存储，身份不会因为在同一台手机上自动合并。网页无法在通用浏览器之间可靠地广播蓝牙。应用使用原生适配器，网页可经 WebRTC、二维码和文件交换。详见[消息协议](../protocol/spec.md)。

## English

This folder is an independent browser node. Both native packages reuse the forum UI. From the root, run `npm ci && npm run build`. Serve `build/site/` via HTTPS or loopback. After a first visit and offline preparation, reopen without the host. Pull or tap refresh to reconcile existing connections. Use the QR menu to exchange posts in person.

- `node scripts/build-device.mjs --offline` builds a relay-free site in `build/offline/`.
- `node scripts/build-mobile.mjs` creates a self-contained page in `build/mobile/` for the two native packages. With `--offline`, the test variant in `build/mobile-offline/` blocks external connections.
- A first browser visit needs the application files. Browsers, installed web apps and native apps can have separate identities and storage. Native adapters support Bluetooth. Browsers use WebRTC, post cards and files. See the [wire protocol](../protocol/spec.en.md).
