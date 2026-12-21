import Foundation

enum Failure: String, Error {
  case invalid, cancelled, keychain, missing, network, response, denied, storage
}

enum Operation: String, Decodable {
  case status, setup, replace, delete, classify, sync
}

struct Command: Decodable {
  let operation: Operation
  let texts: [String]?
  let system: String?
  var sync: SyncInput? = nil
}

enum Decision: String, Codable, CaseIterable {
  case keep, unrelated, thin, tone, unwanted
}

// Classification replies contain only decisions or fixed errors. The sync
// operation returns shared rules and, on request, bounded excerpts or articles.
struct Reply: Encodable {
  var present: Bool?
  var decisions: [Decision]?
  var error: String?
  var httpStatus: Int?
  var sync: SyncResult?
}

func readCommand(_ input: FileHandle) throws -> Command {
  func exact(_ count: Int) throws -> Data {
    var bytes = Data()
    while bytes.count < count {
      guard let next = try input.read(upToCount: count - bytes.count), !next.isEmpty
      else { throw Failure.invalid }
      bytes.append(next)
    }
    return bytes
  }
  let size = try exact(4).withUnsafeBytes { $0.loadUnaligned(as: UInt32.self) }
  guard size > 0 && size <= 896 * 1024 else { throw Failure.invalid }
  return try JSONDecoder().decode(Command.self, from: exact(Int(size)))
}

func writeReply(_ reply: Reply, to output: FileHandle) throws {
  let encoder = JSONEncoder()
  encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
  let bytes = try encoder.encode(reply)
  var size = UInt32(bytes.count)
  try withUnsafeBytes(of: &size) { try output.write(contentsOf: Data($0)) }
  try output.write(contentsOf: bytes)
}

private struct Message: Decodable {
  struct Block: Decodable {
    let type: String
    let text: String?
  }
  let stop_reason: String
  let content: [Block]
}

private struct Verdicts: Decodable { let decisions: [Decision] }

func parseResponse(data: Data, status: Int, count: Int) throws -> Reply {
  guard status == 200 else { return Reply(error: "http", httpStatus: status) }
  guard data.count <= 256 * 1024,
    let message = try? JSONDecoder().decode(Message.self, from: data),
    message.stop_reason == "end_turn",
    let text = message.content.first(where: { $0.type == "text" })?.text,
    let result = try? JSONDecoder().decode(Verdicts.self, from: Data(text.utf8)),
    result.decisions.count == count
  else { throw Failure.response }
  return Reply(decisions: result.decisions)
}

func makeRequest(_ command: Command, vault: Vault) throws -> URLRequest {
  guard command.operation == .classify,
    let texts = command.texts, (1...8).contains(texts.count),
    texts.allSatisfy({ !$0.isEmpty && $0.utf16.count <= 2000 }),
    let system = command.system, !system.isEmpty, system.utf16.count <= 4096
  else { throw Failure.invalid }

  let schema: [String: Any] = [
    "type": "object", "additionalProperties": false, "required": ["decisions"],
    "properties": [
      "decisions": [
        "type": "array",
        "items": ["type": "string", "enum": Decision.allCases.map { $0.rawValue }],
      ]
    ],
  ]
  let body: [String: Any] = [
    "model": "claude-haiku-5-5", "max_tokens": 256, "thinking": ["type": "disabled"],
    "output_config": ["effort": "low", "format": ["type": "json_schema", "schema": schema]],
    "system": system,
    "messages": [
      ["role": "user", "content": String(decoding: try JSONEncoder().encode(texts), as: UTF8.self)]
    ],
  ]
  var request = URLRequest(url: URL(string: "https://api.anthropic.com/v1/messages")!)
  request.httpMethod = "POST"
  request.httpBody = try JSONSerialization.data(withJSONObject: body)
  request.setValue("application/json", forHTTPHeaderField: "Content-Type")
  request.setValue("2026-10-21", forHTTPHeaderField: "anthropic-version")
  request.setValue(try vault.read(), forHTTPHeaderField: "x-api-key")
  return request
}

private final class NoRedirect: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest,
    completionHandler: @escaping @Sendable (URLRequest?) -> Void
  ) {
    completionHandler(nil)
  }
}

func classify(_ command: Command, vault: Vault) async throws -> Reply {
  guard let count = command.texts?.count else { throw Failure.invalid }
  let request = try makeRequest(command, vault: vault)
  let config = URLSessionConfiguration.ephemeral
  config.urlCache = nil
  config.httpCookieStorage = nil
  config.urlCredentialStorage = nil
  config.timeoutIntervalForResource = 15
  let session = URLSession(configuration: config, delegate: NoRedirect(), delegateQueue: nil)
  defer { session.invalidateAndCancel() }
  let (data, response) = try await session.data(for: request)
  guard let http = response as? HTTPURLResponse else { throw Failure.network }
  return try parseResponse(data: data, status: http.statusCode, count: count)
}
