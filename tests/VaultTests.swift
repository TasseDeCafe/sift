import Foundation

// Compiled without the production entry point. This test never uses the production
// service name, the user's key, a browser session, or a network transport.
@main
struct KeychainTest {
  static func main() throws {
    if CommandLine.arguments.count == 2, let id = UUID(uuidString: CommandLine.arguments[1]) {
      let reopened = Vault(service: "app.sift.test." + id.uuidString)
      let value = try reopened.read()
      precondition(UUID(uuidString: value) != nil)
      return
    }
    let id = UUID().uuidString
    let vault = Vault(service: "app.sift.test." + id)
    let empty = try vault.exists()
    precondition(!empty)
    let token = UUID().uuidString
    try vault.save("test-first")
    defer { try? vault.remove() }
    let first = try vault.read()
    precondition(first == "test-first")
    try vault.save(token)
    let second = try vault.read()
    precondition(second == token)
    let child = Process()
    child.executableURL = URL(fileURLWithPath: CommandLine.arguments[0])
    child.arguments = [id]
    try child.run()
    child.waitUntilExit()
    precondition(child.terminationStatus == 0)
    print("Disposable Keychain item saved, replaced and read across host launches.")

    let command = Command(operation: .classify, texts: ["One", "Two"], system: "Instructions")
    let request = try makeRequest(command, vault: vault)
    precondition(request.url?.absoluteString == "https://api.anthropic.com/v1/messages")
    precondition(request.httpMethod == "POST")
    precondition(request.value(forHTTPHeaderField: "x-api-key") == token)
    let body = try JSONSerialization.jsonObject(with: request.httpBody!) as! [String: Any]
    precondition(body["model"] as? String == "claude-haiku-5-5")
    precondition(!String(decoding: request.httpBody!, as: UTF8.self).contains(token))
    let provider: [String: Any] = [
      "stop_reason": "end_turn",
      "content": [
        ["type": "thinking", "text": token],
        ["type": "text", "text": "{\"decisions\":[\"keep\",\"thin\"]}"],
      ],
    ]
    let data = try JSONSerialization.data(withJSONObject: provider)
    let reply = try parseResponse(data: data, status: 200, count: 2)
    precondition(reply.decisions == [.keep, .thin])
    precondition((try? parseResponse(data: data, status: 200, count: 1)) == nil)
    let failure = try parseResponse(data: data, status: 401, count: 2)
    precondition(failure.httpStatus == 401 && failure.decisions == nil)
    let invalid = Command(
      operation: .classify, texts: Array(repeating: "A", count: 9), system: "Instructions")
    precondition((try? makeRequest(invalid, vault: vault)) == nil)
    let io = Pipe()
    try writeReply(reply, to: io.fileHandleForWriting)
    try io.fileHandleForWriting.close()
    let bytes = io.fileHandleForReading.readDataToEndOfFile()
    precondition(bytes.withUnsafeBytes { $0.loadUnaligned(as: UInt32.self) } == bytes.count - 4)
    precondition(!String(decoding: bytes, as: UTF8.self).contains(token))
    print("Request destination, authentication, validation and response framing passed.")

    try vault.remove()
    let gone = try vault.exists()
    precondition(!gone)
    print("Disposable Keychain item removed.")
  }
}
