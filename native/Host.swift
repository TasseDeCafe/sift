import AppKit
import Security

// Chrome launches the host with an extension origin. Firefox supplies its
// manifest path and add-on ID. Both browsers enforce the installer allowlist.
private func authorizedCaller() -> Bool {
  let args = CommandLine.arguments
  let firefox =
    args.count == 3 && args[2] == "sift@local.invalid"
    && args[1].hasSuffix("/app.sift.keychain.json")
  let chrome =
    args.count == 2
    && args[1].range(
      of: "^chrome-extension://[a-p]{32}/?$", options: .regularExpression) != nil
  guard chrome || firefox else { return false }

  // Arguments alone can be supplied by any local process. Require a signed
  // browser as the parent before allowing any operation on the login keychain.
  let team = firefox ? "43AQ936H96" : "EQHXZ8M8AV"
  let prefix = firefox ? "org.mozilla.firefox" : "com.google.Chrome"
  let rule =
    "anchor apple generic and certificate leaf[subject.OU] = \"\(team)\" and identifier \"\(prefix)\""
  var requirement: SecRequirement?
  var code: SecCode?
  let attributes = [kSecGuestAttributePid as String: getppid()] as CFDictionary
  guard SecCodeCopyGuestWithAttributes(nil, attributes, [], &code) == errSecSuccess, let code else {
    return false
  }
  let allowed =
    firefox
    ? [rule, rule.replacingOccurrences(of: prefix, with: prefix + "developeredition")] : [rule]
  return allowed.contains { expression in
    SecRequirementCreateWithString(expression as CFString, [], &requirement) == errSecSuccess
      && SecCodeCheckValidity(code, [], requirement) == errSecSuccess
  }
}

@MainActor
private final class SecureField: NSSecureTextField {
  // A native messaging tool has no Edit menu to handle the Paste shortcut.
  override func performKeyEquivalent(with event: NSEvent) -> Bool {
    if event.modifierFlags.contains(.command), event.charactersIgnoringModifiers == "v",
      let editor = currentEditor()
    {
      editor.paste(nil)
      return true
    }
    return super.performKeyEquivalent(with: event)
  }
}

@MainActor
private func confirmChange(_ operation: Operation, vault: Vault) throws -> Reply {
  let deleting = operation == .delete
  let present = try vault.exists()
  if operation == .setup && present { return Reply(present: true) }
  if deleting && !present { return Reply(present: false) }
  let app = NSApplication.shared
  app.setActivationPolicy(.accessory)
  app.activate(ignoringOtherApps: true)
  let alert = NSAlert()
  let field = SecureField(frame: NSRect(x: 0, y: 0, width: 340, height: 26))
  defer { field.stringValue = "" }
  if deleting {
    alert.messageText = "Remove Sift’s API key from this Mac?"
    alert.informativeText =
      "Chrome and Firefox will both lose access. This does not revoke the key at Anthropic."
    alert.alertStyle = .warning
  } else {
    alert.messageText =
      present ? "Replace Sift’s Anthropic key?" : "Save your Anthropic key in Keychain"
    alert.informativeText =
      "Sift uses this key for paid classifications. Chrome and Firefox can share it on this Mac when you enable Keychain in each browser."
    field.placeholderString = "Paste your Anthropic API key"
    alert.accessoryView = field
    alert.window.initialFirstResponder = field
  }
  let action = alert.addButton(withTitle: deleting ? "Remove from Keychain" : "Save in Keychain")
  let cancel = alert.addButton(withTitle: "Cancel")
  if deleting {
    action.keyEquivalent = ""
    cancel.keyEquivalent = "\r"
  }
  guard alert.runModal() == .alertFirstButtonReturn else { throw Failure.cancelled }
  if deleting {
    try vault.remove()
  } else {
    let key = field.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
    guard (12...512).contains(key.utf8.count), key.utf8.allSatisfy({ (33...126).contains($0) })
    else { throw Failure.invalid }
    try vault.save(key)
  }
  return Reply(present: !deleting)
}

@main
struct Host {
  @MainActor static func run() async throws -> Reply {
    guard authorizedCaller() else { throw Failure.denied }
    let command = try readCommand(.standardInput)
    let vault = Vault(service: "app.sift.keychain")
    switch command.operation {
    case .status: return Reply(present: try vault.exists())
    case .setup, .replace, .delete: return try confirmChange(command.operation, vault: vault)
    case .sync:
      guard let input = command.sync else { throw Failure.invalid }
      let directory = FileManager.default.homeDirectoryForCurrentUser
        .appendingPathComponent("Library/Application Support/Sift", isDirectory: true)
      let db = try SyncStore(file: directory.appendingPathComponent("sync.sqlite3"))
      return Reply(sync: try db.run(input))
    case .classify: return try await classify(command, vault: vault)
    }
  }

  static func main() async {
    umask(0o077)
    let reply: Reply
    do { reply = try await run() } catch let failure as Failure {
      reply = Reply(error: failure.rawValue)
    } catch is URLError { reply = Reply(error: Failure.network.rawValue) } catch {
      reply = Reply(error: Failure.invalid.rawValue)
    }
    try? writeReply(reply, to: .standardOutput)
  }
}
