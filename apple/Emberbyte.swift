import UIKit
import WebKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ app: UIApplication, configurationForConnecting session: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Forum", sessionRole: session.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let view = UIWindow(windowScene: scene)
        view.rootViewController = ForumController()
        window = view
        view.makeKeyAndVisible()
    }
    func sceneDidEnterBackground(_ scene: UIScene) {
        (window?.rootViewController as? ForumController)?.suspendRadio()
    }
    func sceneDidDisconnect(_ scene: UIScene) {
        (window?.rootViewController as? ForumController)?.suspendRadio()
    }
}

private final class LocalBridge: NSObject, WKScriptMessageHandler {
    weak var controller: ForumController?
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.name == "emberbyte", let controller,
              message.webView === controller.page, let body = message.body as? String,
              body.utf8.count <= 11_200_000,
              let request = try? JSONDecoder().decode([String:String].self, from: Data(body.utf8)),
              let cmd = request["cmd"], let run = request["run"], let payload = request["data"] else { return }
        controller.handle(cmd, run, payload)
    }
}

final class ForumController: UIViewController, WKUIDelegate, WKNavigationDelegate {
    // A stable, reserved synthetic origin keeps WebKit storage across app updates.
    // Only the HTML packaged in this app is allowed to run in the privileged view.
    private let origin = URL(string:"https://app.emberbyte.invalid/Emberbyte/")!
    fileprivate var page: WKWebView!
    private var radio: Radio?
    private var loadingBundle = false

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .white
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        let bridge = LocalBridge()
        bridge.controller = self
        config.userContentController.add(bridge, name: "emberbyte")
        page = WKWebView(frame: .zero, configuration: config)
        page.uiDelegate = self
        page.navigationDelegate = self
        page.translatesAutoresizingMaskIntoConstraints = false
        page.scrollView.contentInsetAdjustmentBehavior = .never
        view.addSubview(page)
        let area = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            page.leadingAnchor.constraint(equalTo: area.leadingAnchor),
            page.trailingAnchor.constraint(equalTo: area.trailingAnchor),
            page.topAnchor.constraint(equalTo: area.topAnchor),
            page.bottomAnchor.constraint(equalTo: area.bottomAnchor)
        ])
        loadBundle()
    }

    private func loadBundle() {
        guard let file = Bundle.main.url(forResource: "index", withExtension: "html"),
              let html = try? String(contentsOf: file, encoding: .utf8) else {
            let label = UILabel()
            label.text = "应用文件缺失 · Missing application files"
            label.frame = view.bounds
            label.textAlignment = .center
            view.addSubview(label)
            return
        }
        loadingBundle = true
        page.loadHTMLString(html, baseURL: origin)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        suspendRadio()
        loadBundle()
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        if loadingBundle, action.navigationType == .other, action.targetFrame?.isMainFrame == true,
           url == origin || url.absoluteString == "about:blank" {
            loadingBundle = false
            return decisionHandler(.allow)
        }
        if action.targetFrame?.isMainFrame == true, url.absoluteString.hasPrefix(origin.absoluteString+"#"),
           url.fragment != nil { return decisionHandler(.allow) }
        if action.navigationType == .linkActivated, url.scheme == "https", url.host == "github.com",
           (url.path == "/EmberbyteLabs/Emberbyte" || url.path.hasPrefix("/EmberbyteLabs/Emberbyte/")) {
            UIApplication.shared.open(url)
        }
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard frame.isMainFrame, presentedViewController == nil else { return completionHandler(false) }
        let alert = UIAlertController(title:"Emberbyte",message:message,preferredStyle:.alert)
        let zh = Locale.preferredLanguages.first?.hasPrefix("zh") ?? true
        alert.addAction(UIAlertAction(title:zh ? "取消" : "Cancel",style:.cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title:zh ? "继续" : "Continue",style:.default) { _ in completionHandler(true) })
        present(alert,animated:true)
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String,
                 defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        guard frame.isMainFrame, presentedViewController == nil else { return completionHandler(nil) }
        let alert = UIAlertController(title:prompt,message:nil,preferredStyle:.alert)
        alert.addTextField { $0.text = defaultText }
        alert.addAction(UIAlertAction(title:"OK",style:.default) { _ in completionHandler(nil) })
        present(alert,animated:true)
    }

    private func export(_ name: String, _ encoded: String) {
        guard presentedViewController == nil, name.range(of: #"^[A-Za-z0-9-]{1,60}\.(json|png)$"#, options:.regularExpression) != nil,
              let bytes = Data(base64Encoded:encoded), bytes.count <= 8*1024*1024 else { return }
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let file = folder.appendingPathComponent(name)
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try bytes.write(to: file, options: [.atomic,.completeFileProtection])
        } catch { return }
        let share = UIActivityViewController(activityItems:[file], applicationActivities:nil)
        share.popoverPresentationController?.sourceView = view
        share.popoverPresentationController?.sourceRect = CGRect(x:view.bounds.midX,y:view.bounds.midY,width:1,height:1)
        share.completionWithItemsHandler = { _,_,_,_ in try? FileManager.default.removeItem(at:folder) }
        present(share,animated:true)
    }

    func suspendRadio() {
        radio?.stop()
        radio = nil
    }

    fileprivate func handle(_ command: String, _ token: String, _ value: String) {
        if command == "save" { return export(token,value) }
        guard UUID(uuidString: token) != nil else { return }
        if command == "stop" {
            if radio?.token == token { suspendRadio() }
            return
        }
        guard view.window?.windowScene?.activationState != .background else { return }
        if command == "advertise" || command == "scan" {
            suspendRadio()
            let adapter = Radio(token:token) { [weak self] kind, data in
                guard let self, self.radio?.token == token else { return }
                let event = ["run":token,"type":kind,"data":data]
                guard let bytes = try? JSONEncoder().encode(event),
                      let detail = String(data: bytes, encoding: .utf8) else { return }
                self.page.evaluateJavaScript("window.dispatchEvent(new CustomEvent('emberbyte-radio',{detail:\(detail)}))",
                                             completionHandler: nil)
            }
            radio = adapter
            adapter.start(scan:command == "scan")
        } else if command == "write", radio?.token == token, value.count <= 240, let bytes = Data(base64Encoded:value) {
            radio?.write(bytes)
        }
    }
}
