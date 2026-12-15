import AppKit
import Foundation

final class Loopback {
    private let listener: Int32
    let redirect: URL

    init() throws {
        let fd = socket(AF_INET, SOCK_STREAM, 0)
        guard fd >= 0 else { throw HelperError("Could not start the Gmail sign-in listener.") }
        var address = sockaddr_in()
        address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        address.sin_family = sa_family_t(AF_INET)
        address.sin_addr.s_addr = inet_addr("127.0.0.1")
        var size = socklen_t(MemoryLayout<sockaddr_in>.size)
        let bound = withUnsafePointer(to: &address) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(fd, $0, size) }
        }
        let named = withUnsafeMutablePointer(to: &address) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { getsockname(fd, $0, &size) }
        }
        guard bound == 0, listen(fd, 4) == 0, named == 0,
              let url = URL(string: "http://127.0.0.1:\(UInt16(bigEndian: address.sin_port))/oauth2/callback") else {
            close(fd)
            throw HelperError("Could not bind the Gmail sign-in listener to localhost.")
        }
        listener = fd
        redirect = url
    }

    deinit { close(listener) }

    func waitForCode(state: String, timeout: TimeInterval = 180) throws -> String {
        let deadline = ProcessInfo.processInfo.systemUptime + timeout
        while ProcessInfo.processInfo.systemUptime < deadline {
            let remaining = deadline - ProcessInfo.processInfo.systemUptime
            var ready = pollfd(fd: listener, events: Int16(POLLIN), revents: 0)
            let polled = poll(&ready, 1, Int32(max(0, remaining) * 1000))
            if polled < 0 && errno == EINTR { continue }
            guard polled > 0 else { break }
            let connection = accept(listener, nil, nil)
            guard connection >= 0 else { continue }
            defer { close(connection) }
            var readTimeout = timeval(tv_sec: 1, tv_usec: 0)
            setsockopt(connection, SOL_SOCKET, SO_RCVTIMEO, &readTimeout, socklen_t(MemoryLayout<timeval>.size))
            var noSigpipe: Int32 = 1
            setsockopt(connection, SOL_SOCKET, SO_NOSIGPIPE, &noSigpipe, socklen_t(MemoryLayout<Int32>.size))

            let parameters = readCallback(connection)
            let states = parameters.filter { $0.name == "state" }
            guard states.count == 1, states.first?.value == state else {
                reply(connection, status: "400 Bad Request", text: "This request does not match the Downlink sign-in session.")
                continue
            }
            let codes = parameters.filter { $0.name == "code" }
            guard codes.count == 1, let code = codes.first?.value, !code.isEmpty,
                  !parameters.contains(where: { $0.name == "error" }) else {
                reply(connection, status: "400 Bad Request", text: "Google sign-in was not completed. Return to Downlink to retry.")
                throw HelperError("Google did not authorize Gmail. Check the consent screen and test account.")
            }
            reply(connection, status: "200 OK", text: "Google returned to Downlink. You can close this tab and check the connection there.")
            return code
        }
        throw HelperError("Google sign-in timed out. Return to Downlink and try again.")
    }

    private func readCallback(_ connection: Int32) -> [URLQueryItem] {
        var request = Data()
        var buffer = [UInt8](repeating: 0, count: 1024)
        let deadline = ProcessInfo.processInfo.systemUptime + 2
        while request.count < 8192, ProcessInfo.processInfo.systemUptime < deadline {
            let size = recv(connection, &buffer, buffer.count, 0)
            guard size > 0 else { break }
            request.append(contentsOf: buffer.prefix(size))
            if request.range(of: Data("\r\n\r\n".utf8)) != nil { break }
        }
        guard request.range(of: Data("\r\n\r\n".utf8)) != nil,
              let raw = String(data: request, encoding: .utf8) else { return [] }
        let lines = raw.components(separatedBy: "\r\n")
        guard let line = lines.first,
              let port = redirect.port,
              lines.contains(where: { $0.lowercased() == "host: 127.0.0.1:\(port)" }) else { return [] }
        let fields = line.split(separator: " ")
        guard fields.count == 3, fields[0] == "GET", fields[1].hasPrefix("/oauth2/callback?"),
              let url = URLComponents(string: String(fields[1])), url.percentEncodedPath == redirect.path else { return [] }
        return url.queryItems ?? []
    }

    private func reply(_ connection: Int32, status: String, text: String) {
        let body = "<!doctype html><meta charset=utf-8><title>Downlink</title><p>\(text)</p>"
        let response = "HTTP/1.1 \(status)\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: \(body.utf8.count)\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n\(body)"
        _ = response.withCString { send(connection, $0, response.utf8.count, 0) }
    }
}
