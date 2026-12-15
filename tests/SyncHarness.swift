import Foundation

// Test-only executable. It uses a caller-supplied scratch database and cannot
// invoke Keychain operations or access the network.
@main
struct SyncHarness {
  static func main() throws {
    let path = URL(fileURLWithPath: CommandLine.arguments[1])
    let now = Date(timeIntervalSince1970: Double(CommandLine.arguments[2])!)
    do {
      let db = try SyncStore(file: path)
      let command = try readCommand(.standardInput)
      guard let input = command.sync else { throw Failure.invalid }
      try writeReply(Reply(sync: try db.run(input, now: now)), to: .standardOutput)
    } catch { try writeReply(Reply(error: "invalid"), to: .standardOutput) }
  }
}
