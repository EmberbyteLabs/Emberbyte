# Emberbyte · Android

Android 12 及以上。使用设备自带的 WebView、本地数据库与系统蓝牙，不需要在线网页主机、电脑账号或定位权限。应用启动时进入同一个公共广场，与系统浏览器及其他安装分别保存身份。

## 构建

使用 JDK 17、Node.js 22.12+、zip、Android SDK Platform 36 与 Build Tools 36.0.0，设置 `ANDROID_HOME`。可用 `ANDROID_BUILD_TOOLS` 指向其他兼容的构建工具目录。项目根目录运行以下命令。

```sh
npm ci
npm run build:node
sh android/build.sh --offline
```

输出为 `build/android-offline/Emberbyte-unsigned.apk`。去掉 `--offline` 后生成带公共中继的 `build/android/Emberbyte-unsigned.apk`。两者共享同一包名。避免将含测试内容的安装切换到联网同步。自建版请单独保存签名密钥。以下示例使用 SDK 工具和本地测试签名，密码由工具交互询问。

```sh
keytool -genkeypair -keystore "$HOME/emberbyte-test.p12" -alias test -storetype PKCS12 -keyalg RSA -keysize 3072 -validity 3650 -dname "CN=Emberbyte local test"
"$ANDROID_HOME/build-tools/36.0.0/apksigner" sign --ks "$HOME/emberbyte-test.p12" --out build/android-offline/test.apk build/android-offline/Emberbyte-unsigned.apk
"$ANDROID_HOME/build-tools/36.0.0/apksigner" verify --verbose --print-certs build/android-offline/test.apk
"$ANDROID_HOME/platform-tools/adb" install -r build/android-offline/test.apk
```

- 在两个隔离安装中验证。先在一台离线发帖并回复，关闭应用，重新打开，核对作者和内容。两台都下拉刷新，同意附近交换并授予附近设备权限。让另一台收到讨论并点赞，回到第一台核对。退到后台应停止蓝牙，重新打开后恢复查找。可在「节点与同步」关闭。
- 应用只广播服务编号。搜索按服务过滤，不要求在系统里手动配对。开启后附近设备可以接收、保存和转发未屏蔽的公开记录，包含待发内容。服务广播可被观察。签名验证内容与作者，接收者可以阅读正文。设备须支持相应 BLE 功能，只有扫描能力的设备需要遇到可广播的同伴。
- 系统相机可拍摄帖子码，文件选择器用于导入导出。应用不申请相册、通讯录、后台位置或麦克风权限。浏览器数据与应用数据各自保存，卸载、清除数据或切换安装签名可能导致身份和记录丢失。
- [通信协议](../protocol/spec.md) · [网页节点](../web/) · [iPhone](../apple/)

## English

Android 12+ with the system WebView and Bluetooth. The shared public forum runs from local assets, independently of the site and desktop. It has its own identity and queue. Use JDK 17, Node.js 22.12+, zip, Android SDK Platform 36 and Build Tools 36.0.0. Set `ANDROID_HOME` and run the commands above at the repo root. `ANDROID_BUILD_TOOLS` can point to a compatible tool directory. Keep your signing keys private. Reuse the same certificate for upgrades.

The offline APK blocks relay connections. Omit the flag for a network build in `build/android/`. Both use the same application ID. Never enable online sync on an installation containing sensitive tests. On two isolated devices, post offline, restart and reply. Pull to refresh on both, opt in to nearby exchange and grant Nearby devices. Check that the second receives the thread and its like reaches the first. Backgrounding stops Bluetooth. Reopening resumes discovery. Disable it under Node & sync.

The app advertises the service ID without a device name and scans by service. A scan-only device needs a peer with peripheral support. No manual system pairing is required. Peers can observe the service and read, save and forward unmuted public records, including queued records. Use the system camera for QR codes and the system picker for file transfers. Removing app data or uninstalling can lose the identity and local posts.
