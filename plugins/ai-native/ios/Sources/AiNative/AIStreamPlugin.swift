import Foundation
import Capacitor

// 只负责把响应字节分段送给网页，不解析模型协议
@objc(AIStreamPlugin)
public class AIStreamPlugin: CAPPlugin, CAPBridgedPlugin, URLSessionDataDelegate {
    public let identifier = "AIStreamPlugin"
    public let jsName = "AIStream"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancel", returnType: CAPPluginReturnPromise)
    ]

    private let lock = NSLock()
    private var tasks: [String: URLSessionDataTask] = [:]

    private lazy var session: URLSession = {
        let queue = OperationQueue()
        queue.maxConcurrentOperationCount = 1   // 保证数据块按顺序送达
        return URLSession(configuration: .ephemeral, delegate: self, delegateQueue: queue)
    }()

    @objc func start(_ call: CAPPluginCall) {
        guard let id = call.getString("streamId"),
              let text = call.getString("url"), let url = URL(string: text),
              url.scheme == "https",
              let body = call.getString("body") else {
            call.reject("参数错误（只允许 https）"); return
        }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.httpBody = Data(body.utf8)
        request.timeoutInterval = (call.getDouble("timeoutMs") ?? 120000) / 1000
        for (name, value) in call.getObject("headers") ?? [:] {
            if let v = value as? String { request.setValue(v, forHTTPHeaderField: name) }
        }
        let task = session.dataTask(with: request)
        task.taskDescription = id
        lock.lock(); tasks[id] = task; lock.unlock()
        task.resume()
        call.resolve()
    }

    @objc func cancel(_ call: CAPPluginCall) {
        let id = call.getString("streamId") ?? ""
        lock.lock(); let task = tasks[id]; lock.unlock()
        task?.cancel()
        call.resolve()
    }

    public func urlSession(_ session: URLSession, dataTask: URLSessionDataTask,
                           didReceive response: URLResponse,
                           completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        notifyListeners("response", data: ["streamId": dataTask.taskDescription ?? "", "status": status])
        completionHandler(.allow)
    }

    public func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        notifyListeners("chunk", data: ["streamId": dataTask.taskDescription ?? "",
                                        "base64": data.base64EncodedString()])
    }

    public func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        let id = task.taskDescription ?? ""
        lock.lock(); tasks[id] = nil; lock.unlock()
        if let error = error {
            notifyListeners("error", data: ["streamId": id, "message": error.localizedDescription])
        } else {
            notifyListeners("complete", data: ["streamId": id])
        }
    }
}
