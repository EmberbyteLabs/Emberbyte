# Emberbyte · iPhone

手机直接进入同一个公共广场。界面和签名协议来自 `web/` 与 `shared/`，随包安装。首次打开无需网页主机或电脑。身份、帖子和待发队列保存在此应用自己的 WebKit 数据区。与 Safari 和主屏幕网站的身份分开。卸载或清除应用数据可能丢失身份。

## 构建与试用

使用 macOS、Xcode、Node.js 22.12+，部署目标为 iOS 17+。从项目根目录运行以下命令。

```sh
npm ci
npm run build:node
sh apple/prepare.sh --offline
open apple/Emberbyte.xcodeproj
```

在 Xcode 选一台模拟器，运行 Emberbyte。保留默认本地签名，未签名的模拟器应用可能无法存储 Web Crypto 密钥。先发一帖，关闭应用再打开，核对同一身份能否回复。模拟器可以检查存储，蓝牙互通请在两台支持 BLE 的实体设备上分别测试。实体机需选择自己的开发团队与可用的应用标识，切勿把个人签名设置提交进仓库。

- `--offline` 禁止互联网中继，仍可使用附近交换。正常构建去掉参数，重新准备再构建。两种构建共享同一应用数据，避免用真实身份或含私密内容的测试环境切换。恢复联网同步后，待发记录可公开。
- 只在第一次选择附近同步时申请蓝牙权限。开启后，应用在前台轮流广播服务编号与搜索同伴。下拉或点刷新可请求同步。退到后台停止蓝牙。可在「节点与同步」关闭附近自动同步。
- 与附近设备交换的是公开签名记录，包括待发内容。对方可以保留、转发，或将其另行发布。签名可发现篡改，正文对接收者可读。附近设备可观察服务广播。不要上传隐私信息。
- [通信协议](../protocol/spec.md) · [网页节点](../web/)

## English

The iPhone package embeds the common web UI and protocol. It starts without a computer or website. Its identity, records and queue live in the app’s WebKit data store, independently of Safari and installed web apps. Removing app data can lose the identity.

Run the commands above from the repository root on macOS with Xcode and Node.js 22.12+. Deployment target is iOS 17 or later. Keep local simulator signing enabled so WebKit can store non-exportable keys. Post offline, terminate, reopen and reply using the same identity. Use two physical BLE-capable devices for radio tests. For a physical device select a development team and an available bundle ID locally. Keep personal signing settings out of the repository.

The offline flag blocks Internet relays. Omit it and repeat preparation for a network build. Both builds use the same data for a given app ID. Use only public test content and isolated installations. Queued posts can become public when Internet sync resumes. After consent, foreground Bluetooth alternates service advertising with discovery. Pull or tap refresh to request sync. Backgrounding stops Bluetooth. Turn it off under Node & sync. Nearby peers can observe the service, read, keep and forward signed public records, including pending ones. Signatures provide integrity. They do not hide public text.
