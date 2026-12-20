import AppKit
import CryptoKit
import Foundation
import Security

struct HelperError: LocalizedError {
    let message: String
    let reconnect: Bool

    init(_ message: String, reconnect: Bool = false) {
        self.message = message
        self.reconnect = reconnect
    }

    var errorDescription: String? { message }
}

private struct Credentials: Codable {
    let client_id: String
    let client_secret: String
}

private struct DesktopClientFile: Decodable { let installed: Credentials }

private struct GoogleGrant: Codable {
    let accountId: String
    let email: String
    var refreshToken: String
}

private struct Tokens: Decodable {
    let access_token: String
    let refresh_token: String?
    let token_type: String
    let scope: String?
}

private struct UserInfo: Decodable {
    let sub: String
    let email: String
    let email_verified: Bool
}

private struct GoogleError: Decodable { let error: String }

private struct Request: Decodable {
    let action: String
    let accountId: String?
}

private struct Reply: Encodable {
    var ok = true
    var configured: Bool?
    var accountId: String?
    var email: String?
    var accessToken: String?
    var error: String?
    var reconnect: Bool?
}

private enum Keychain {
    private static let service = "io.downlink.gmail"

    private static func query(_ name: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
         kSecAttrAccount as String: name, kSecAttrSynchronizable as String: false]
    }

    static func read<Value: Decodable>(_ name: String) throws -> Value? {
        var options = query(name)
        options[kSecReturnData as String] = true
        options[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        let status = SecItemCopyMatching(options as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = result as? Data else { throw failure(status) }
        return try JSONDecoder().decode(Value.self, from: data)
    }

    static func save<Value: Encodable>(_ value: Value, as name: String) throws {
        let data = try JSONEncoder().encode(value)
        let attributes = query(name)
        let payload = [kSecValueData as String: data]
        let status = SecItemUpdate(attributes as CFDictionary, payload as CFDictionary)
        if status == errSecItemNotFound {
            let added = SecItemAdd(attributes.merging(payload) { _, value in value } as CFDictionary, nil)
            guard added == errSecSuccess else { throw failure(added) }
        } else if status != errSecSuccess {
            throw failure(status)
        }
    }

    static func remove(_ name: String) throws {
        let status = SecItemDelete(query(name) as CFDictionary)
        if status != errSecSuccess && status != errSecItemNotFound { throw failure(status) }
    }

    static func change<T>(_ update: () throws -> T) throws -> T {
        let directory = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/Downlink")
        let lock = open(directory.appendingPathComponent("gmail.lock").path, O_WRONLY | O_CREAT | O_NOFOLLOW, S_IRUSR | S_IWUSR)
        guard lock >= 0 else { throw HelperError("Could not lock the Downlink Gmail configuration.") }
        defer { close(lock) }
        guard flock(lock, LOCK_EX) == 0 else { throw HelperError("Could not lock the Downlink Gmail configuration.") }
        return try update()
    }

    private static func failure(_ status: OSStatus) -> HelperError {
        HelperError("Downlink could not access the macOS Keychain (\(status)). Unlock the login keychain and try again.")
    }
}

private final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

private let gmailScope = "https://www.googleapis.com/auth/gmail.readonly"
private let calendarScope = "https://www.googleapis.com/auth/calendar.readonly"
private let scopes = ["openid", "email", gmailScope, calendarScope].joined(separator: " ")
private let session = URLSession(configuration: .ephemeral, delegate: NoRedirect(), delegateQueue: nil)

private func form(_ fields: [URLQueryItem]) -> Data {
    var components = URLComponents()
    components.queryItems = fields
    return Data((components.percentEncodedQuery ?? "").replacingOccurrences(of: "+", with: "%2B").utf8)
}

private func send(_ request: URLRequest) async throws -> Data {
    let (data, response): (Data, URLResponse)
    do { (data, response) = try await session.data(for: request) } catch {
        throw HelperError("Could not reach Google. Check your connection and try again.")
    }
    guard let http = response as? HTTPURLResponse, http.statusCode == 200 else {
        let category = (try? JSONDecoder().decode(GoogleError.self, from: data))?.error
        if category == "invalid_grant" {
            throw HelperError("Google revoked or expired the authorization. Reconnect Gmail in Downlink.", reconnect: true)
        }
        if category == "invalid_client" {
            throw HelperError("Google rejected the configured client. Import a current Desktop app credential on this Mac.")
        }
        throw HelperError("Google returned HTTP \((response as? HTTPURLResponse)?.statusCode ?? 0). Check the OAuth setup.")
    }
    return data
}

private func exchange(_ credentials: Credentials, _ fields: [String: String]) async throws -> Tokens {
    var request = URLRequest(url: URL(string: "https://oauth2.googleapis.com/token")!, timeoutInterval: 12)
    request.httpMethod = "POST"
    request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
    let values = fields.merging(["client_id": credentials.client_id, "client_secret": credentials.client_secret]) { _, new in new }
    request.httpBody = form(values.map { URLQueryItem(name: $0.key, value: $0.value) })
    let tokens = try JSONDecoder().decode(Tokens.self, from: await send(request))
    guard tokens.token_type.lowercased() == "bearer", !tokens.access_token.isEmpty else {
        throw HelperError("Google did not return a valid access token.")
    }
    return tokens
}

private func requireReadOnlyScopes(_ tokens: Tokens) throws {
    let allowed = Set(["openid", "email", "https://www.googleapis.com/auth/userinfo.email", gmailScope, calendarScope])
    let granted = Set((tokens.scope ?? "").split(separator: " ").map(String.init))
    guard granted.contains(gmailScope), granted.contains(calendarScope), granted.isSubset(of: allowed) else {
        throw HelperError("Reconnect Google and grant Downlink read-only access to Gmail and Google Calendar.", reconnect: true)
    }
}

private func base64URL(_ value: Data) -> String {
    value.base64EncodedString().replacingOccurrences(of: "+", with: "-")
        .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
}

private func randomValue() -> String {
    base64URL(Data((0..<32).map { _ in UInt8.random(in: .min ... .max) }))
}

private func connect(_ credentials: Credentials, expected: String?) async throws -> GoogleGrant {
    let callback = try Loopback()
    let verifier = randomValue()
    let state = randomValue()
    var authorization = URLComponents(string: "https://accounts.google.com/o/oauth2/v2/auth")!
    authorization.queryItems = [
        URLQueryItem(name: "client_id", value: credentials.client_id),
        URLQueryItem(name: "redirect_uri", value: callback.redirect.absoluteString),
        URLQueryItem(name: "response_type", value: "code"), URLQueryItem(name: "scope", value: scopes),
        URLQueryItem(name: "access_type", value: "offline"), URLQueryItem(name: "prompt", value: "consent select_account"),
        URLQueryItem(name: "state", value: state), URLQueryItem(name: "code_challenge_method", value: "S256"),
        URLQueryItem(name: "code_challenge", value: base64URL(Data(SHA256.hash(data: Data(verifier.utf8))))),
    ]
    let url = authorization.url!
    guard await MainActor.run(body: { NSWorkspace.shared.open(url) }) else {
        throw HelperError("Could not open the Google sign-in page.")
    }
    let code = try callback.waitForCode(state: state)
    let tokens = try await exchange(credentials, ["grant_type": "authorization_code", "code": code,
                                    "redirect_uri": callback.redirect.absoluteString, "code_verifier": verifier])
    try requireReadOnlyScopes(tokens)
    guard let refresh = tokens.refresh_token, !refresh.isEmpty else {
        throw HelperError("Google did not grant offline access. Reconnect and allow Gmail access.")
    }
    var userRequest = URLRequest(url: URL(string: "https://openidconnect.googleapis.com/v1/userinfo")!, timeoutInterval: 12)
    userRequest.setValue("Bearer \(tokens.access_token)", forHTTPHeaderField: "Authorization")
    let user = try JSONDecoder().decode(UserInfo.self, from: await send(userRequest))
    guard user.email_verified, !user.email.isEmpty, user.sub.range(of: #"^[0-9]{1,80}$"#, options: .regularExpression) != nil else {
        throw HelperError("Google did not confirm the Gmail account identity.")
    }
    let accountId = "google:\(user.sub)"
    let grant = GoogleGrant(accountId: accountId, email: user.email, refreshToken: refresh)
    try Keychain.change {
        let activeClient: Credentials? = try Keychain.read("desktop-client")
        guard activeClient?.client_id == credentials.client_id, activeClient?.client_secret == credentials.client_secret else {
            throw HelperError("The Google client changed during sign-in. Try again.")
        }
        let existing: GoogleGrant? = try Keychain.read("account")
        if [expected, existing?.accountId].compactMap({ $0 }).contains(where: { $0 != accountId }) {
            throw HelperError("Choose the original Gmail account, or disconnect it before switching accounts.")
        }
        try Keychain.save(grant, as: "account")
    }
    return grant
}

private func execute(_ request: Request) async throws -> Reply {
    let credentials: Credentials? = try Keychain.read("desktop-client")
    if request.action == "status" { return Reply(configured: credentials != nil) }
    if request.action == "disconnect" {
        try Keychain.change {
            let account: GoogleGrant? = try Keychain.read("account")
            if let account, account.accountId == request.accountId { try Keychain.remove("account") }
        }
        return Reply()
    }
    guard let credentials else { throw HelperError("Import a Google Desktop app credential in the Downlink helper first.") }
    if request.action == "connect" {
        let account = try await connect(credentials, expected: request.accountId)
        return Reply(accountId: account.accountId, email: account.email)
    }
    if request.action == "token" {
        guard let grant: GoogleGrant = try Keychain.read("account"), grant.accountId == request.accountId else {
            throw HelperError("Connect Gmail in Downlink Settings.", reconnect: true)
        }
        var refresh = grant.refreshToken
        var tokens = try await exchange(credentials, ["grant_type": "refresh_token", "refresh_token": refresh])
        if tokens.scope == nil {
            if let rotated = tokens.refresh_token, !rotated.isEmpty { refresh = rotated }
            tokens = try await exchange(credentials, ["grant_type": "refresh_token", "refresh_token": refresh])
        }
        try requireReadOnlyScopes(tokens)
        if let rotated = tokens.refresh_token, !rotated.isEmpty { refresh = rotated }
        try Keychain.change {
            guard var active: GoogleGrant = try Keychain.read("account"), active.accountId == grant.accountId else {
                throw HelperError("Gmail was disconnected. Reconnect in Downlink Settings.", reconnect: true)
            }
            if refresh != grant.refreshToken, active.refreshToken == grant.refreshToken {
                active.refreshToken = refresh
                try Keychain.save(active, as: "account")
            }
        }
        return Reply(accessToken: tokens.access_token)
    }
    throw HelperError("Unrecognized Downlink helper command.")
}

private func readExact(_ count: Int) throws -> Data {
    var data = Data()
    while data.count < count {
        guard let chunk = try FileHandle.standardInput.read(upToCount: count - data.count), !chunk.isEmpty else {
            throw HelperError("Incomplete native message.")
        }
        data.append(chunk)
    }
    return data
}

private func writeReply(_ response: Reply) throws {
    let body = try JSONEncoder().encode(response)
    var size = UInt32(body.count).littleEndian
    try FileHandle.standardOutput.write(contentsOf: withUnsafeBytes(of: &size) { Data($0) } + body)
}

@main struct Helper {
    static func main() async {
        let arguments = CommandLine.arguments
        if arguments.count == 3, arguments[1] == "--import" {
            do {
                let path = URL(fileURLWithPath: arguments[2])
                let data = try Data(contentsOf: path)
                let credentials = try JSONDecoder().decode(DesktopClientFile.self, from: data).installed
                guard credentials.client_id.hasSuffix(".apps.googleusercontent.com"), !credentials.client_secret.isEmpty else {
                    throw HelperError("Choose the JSON file for a Google Desktop app OAuth client.")
                }
                try Keychain.change {
                    let previous: Credentials? = try Keychain.read("desktop-client")
                    if let previous, previous.client_id != credentials.client_id {
                        try Keychain.remove("account")
                    }
                    try Keychain.save(credentials, as: "desktop-client")
                }
                print("Google Desktop app credential saved in the macOS Keychain.")
                return
            } catch {
                fputs("\((error as? HelperError)?.message ?? "Could not import a Google Desktop app OAuth JSON file.")\n", stderr)
                exit(1)
            }
        }
        do {
            let length = try readExact(4).withUnsafeBytes { UInt32(littleEndian: $0.loadUnaligned(as: UInt32.self)) }
            guard length > 0, length <= 4096 else { throw HelperError("Invalid native message size.") }
            let request = try JSONDecoder().decode(Request.self, from: readExact(Int(length)))
            let response = try await execute(request)
            try writeReply(response)
        } catch {
            let problem = error as? HelperError
            try? writeReply(Reply(ok: false, error: problem?.message ?? "Unexpected Gmail helper response.", reconnect: problem?.reconnect))
        }
    }
}
