import Foundation
import Security

// Use the login keychain accessible to a standalone macOS tool, with its default
// creator ACL. The service and account never come from the browser.
struct Vault {
  let service: String
  private var item: [String: Any] {
    [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: "Anthropic API key",
    ]
  }

  func exists() throws -> Bool {
    var query = item
    query[kSecReturnAttributes as String] = true
    var attributes: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &attributes)
    if status == errSecItemNotFound { return false }
    guard status == errSecSuccess else { throw Failure.keychain }
    return true
  }

  func save(_ value: String) throws {
    let data = Data(value.utf8)
    var record = item
    record[kSecAttrLabel as String] = "Sift — Anthropic API key"
    record[kSecValueData as String] = data
    let status = SecItemAdd(record as CFDictionary, nil)
    if status == errSecDuplicateItem {
      guard
        SecItemUpdate(item as CFDictionary, [kSecValueData as String: data] as CFDictionary)
          == errSecSuccess
      else { throw Failure.keychain }
    } else if status != errSecSuccess {
      throw Failure.keychain
    }
  }

  func read() throws -> String {
    var query = item
    query[kSecReturnData as String] = true
    var result: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &result)
    if status == errSecItemNotFound { throw Failure.missing }
    guard status == errSecSuccess, let bytes = result as? Data,
      let value = String(data: bytes, encoding: .utf8), !value.isEmpty
    else {
      throw Failure.keychain
    }
    return value
  }

  func remove() throws {
    let status = SecItemDelete(item as CFDictionary)
    guard status == errSecSuccess || status == errSecItemNotFound else { throw Failure.keychain }
  }
}
