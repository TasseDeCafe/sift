import Foundation
import SQLite3

// Keep credentials and the choice to use a paid classifier out of the database.
// Decoding the explicit fields also drops any extra browser-only properties.
struct SharedRules: Codable, Equatable {
  let modes: [String: String]
  let limit: Int
  let separate: Bool
  let limits: [String: Int]
  let include, exclude, instructions: String
  let quiet, deduplicate, bait, russian, history: Bool

  func validate() throws {
    let sites = Set(["x", "reddit", "hn", "linkedin"])
    guard Set(limits.keys) == sites, Set(modes.keys) == sites.union(["instagram"]),
      modes.values.allSatisfy({ ["limit", "block", "off"].contains($0) }),
      modes["instagram"] != "limit",
      ([limit] + Array(limits.values)).allSatisfy({ (1...200).contains($0) }),
      include.utf16.count <= 5000, exclude.utf16.count <= 5000, instructions.utf16.count <= 3000
    else { throw Failure.invalid }
  }
}

struct PostID: Codable {
  let site: String
  let id: String
  let link: String?
}
struct DailyLedger: Codable {
  let day: String
  var seen: [PostID]
}
struct HiddenPost: Codable {
  let site, id, reason, text: String
  let url, term: String?
}
struct Article: Codable {
  let url, title, note: String
  let savedAt: Int64
  let openedAt, readAt, snoozedUntil: Int64?

  func validate() throws {
    guard url.utf16.count <= 4096, let address = URL(string: url),
      ["https", "http"].contains(address.scheme), address.host != nil,
      address.user == nil, address.password == nil, !title.isEmpty,
      title.utf16.count <= 300, note.utf16.count <= 1000, savedAt > 0
    else { throw Failure.invalid }
  }
}

struct SyncInput: Decodable {
  enum Action: String, Decodable {
    case join, read, update, admit, hide, review, clear, claim, finish, release, library
  }
  let action: Action
  let rules: SharedRules?
  let version: String?
  let ledger: DailyLedger?
  let batch: [PostID]?
  let redditThrough: Int?
  let items: [HiddenPost]?
  let day: String?
  let keys: [String]?
  let owner: String?
  let results: [Decision]?
  let articles: [Article]?
}

struct SyncResult: Encodable {
  var rules: SharedRules?
  var version: String?
  var ledger: DailyLedger?
  var conflict: Bool?
  var verdicts: [String]?
  var items: [HiddenPost]?
  var hits: [String: Decision]?
  var waiting: Bool?
  var readingVersion: String?
  var articles: [Article]?
}

private struct Summary: Codable, Equatable {
  var rules: SharedRules
  var version: String = UUID().uuidString
  var ledger: DailyLedger
  var readingVersion: String?
}

extension DailyLedger: Equatable {}
extension PostID: Equatable {}

// A short reservation covers an in-flight model request. No database lock is
// held while waiting for the network. A crashed worker's reservation expires.
private struct Cached: Codable {
  let key: String
  let value: Decision?
  let owner: String?
  let expires: TimeInterval?
}

private func validDigest(_ s: String) -> Bool {
  s.utf8.count == 32 && s.utf8.allSatisfy { (48...57).contains($0) || (97...102).contains($0) }
}

final class SyncStore {
  private let db: OpaquePointer

  init(file: URL) throws {
    var connection: OpaquePointer?
    let flags = SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_NOFOLLOW
    guard sqlite3_open_v2(file.path, &connection, flags, nil) == SQLITE_OK, let connection else {
      sqlite3_close(connection)
      throw Failure.storage
    }
    db = connection
    sqlite3_busy_timeout(db, 4000)
    try exec("PRAGMA secure_delete=ON")
    try exec("CREATE TABLE IF NOT EXISTS records (name TEXT PRIMARY KEY, payload BLOB NOT NULL)")
  }
  deinit { sqlite3_close(db) }

  private func exec(_ sql: String) throws {
    guard sqlite3_exec(db, sql, nil, nil, nil) == SQLITE_OK else { throw Failure.storage }
  }

  // Values are bound data. Only these fixed record identifiers enter SQL.
  private enum Record: String { case summary, review, cache, library }
  private func load<T: Decodable>(_ name: Record) throws -> T? {
    var statement: OpaquePointer?
    defer { sqlite3_finalize(statement) }
    guard
      sqlite3_prepare_v2(
        db, "SELECT payload FROM records WHERE name='\(name.rawValue)'", -1, &statement, nil)
        == SQLITE_OK
    else { throw Failure.storage }
    let status = sqlite3_step(statement)
    if status == SQLITE_DONE { return nil }
    guard status == SQLITE_ROW, let bytes = sqlite3_column_blob(statement, 0) else {
      throw Failure.storage
    }
    let data = Data(bytes: bytes, count: Int(sqlite3_column_bytes(statement, 0)))
    return try JSONDecoder().decode(T.self, from: data)
  }

  private func save<T: Encodable>(_ name: Record, _ value: T) throws {
    let data = try JSONEncoder().encode(value)
    var statement: OpaquePointer?
    defer { sqlite3_finalize(statement) }
    guard
      sqlite3_prepare_v2(
        db, "INSERT OR REPLACE INTO records VALUES ('\(name.rawValue)',?)", -1, &statement, nil)
        == SQLITE_OK
    else { throw Failure.storage }
    try data.withUnsafeBytes { bytes in
      guard
        sqlite3_bind_blob(statement, 1, bytes.baseAddress, Int32(bytes.count), nil) == SQLITE_OK,
        sqlite3_step(statement) == SQLITE_DONE
      else { throw Failure.storage }
    }
  }

  // The helper runs once per message, possibly concurrently in several browsers.
  // Read the day, check the last available slot and persist its use in one transaction.
  func run(_ input: SyncInput, now: Date = Date()) throws -> SyncResult {
    try exec("BEGIN IMMEDIATE")
    do {
      let date = Calendar(identifier: .gregorian).dateComponents([.year, .month, .day], from: now)
      let day = "\(date.year!)-\(date.month!)-\(date.day!)"
      let result = try apply(input, day: day, now: now.timeIntervalSince1970)
      try exec("COMMIT")
      return result
    } catch {
      try? exec("ROLLBACK")
      throw error
    }
  }

  private func apply(_ input: SyncInput, day: String, now: TimeInterval) throws -> SyncResult {
    let before: Summary? = try load(.summary)
    var state: Summary
    if let before {
      state = before
    } else {
      guard input.action == .join, let rules = input.rules else { throw Failure.storage }
      try rules.validate()
      state = Summary(rules: rules, ledger: DailyLedger(day: day, seen: []))
    }
    if state.ledger.day != day {
      state.ledger = DailyLedger(day: day, seen: [])
      try exec("DELETE FROM records WHERE name IN ('review','cache')")
    }
    var reply = SyncResult()
    let rules = state.rules
    switch input.action {
    case .join:
      // The first browser supplies rules. Imports from other browsers never
      // replace them, refund past usage or count the same post twice.
      if let ledger = input.ledger, ledger.day == day {
        var known = Set(state.ledger.seen.map { $0.site + $0.id })
        for entry in ledger.seen {
          try validate(entry, rules)
          if known.insert(entry.site + entry.id).inserted { state.ledger.seen.append(entry) }
        }
      }
      if rules.history && input.day == day { try appendReview(input.items ?? [], rules) }
    case .read: break
    case .library:
      // Article edits have their own version so they never invalidate feed decisions.
      if let articles = input.articles {
        if input.version == (state.readingVersion ?? "0") {
          for item in articles { try item.validate() }
          let encoder = JSONEncoder()
          encoder.outputFormatting = [.withoutEscapingSlashes]
          guard try encoder.encode(articles).count <= 512 * 1024 else { throw Failure.invalid }
          try save(.library, articles)
          state.readingVersion = UUID().uuidString
          break
        }
        reply.conflict = true
      }
      reply.articles = try load(.library) ?? []
    case .update:
      guard input.version == state.version else {
        reply.conflict = true
        break
      }
      guard let newRules = input.rules else { throw Failure.invalid }
      try newRules.validate()
      if newRules != rules {
        state.rules = newRules
        state.version = UUID().uuidString
        if !newRules.history { try exec("DELETE FROM records WHERE name='review'") }
        if newRules.instructions != rules.instructions {
          try exec("DELETE FROM records WHERE name='cache'")
        }
      }
    case .admit:
      guard state.version == input.version, input.day == day else {
        reply.conflict = true
        break
      }
      guard let batch = input.batch, batch.count <= 8 else { throw Failure.invalid }
      var verdicts: [String] = []
      var paused = false
      for entry in batch {
        try validate(entry, rules)
        guard rules.modes[entry.site] == "limit" else { throw Failure.invalid }
        if paused && entry.site == "reddit" {
          verdicts.append("pause")
          continue
        }
        let seen = state.ledger.seen
        if seen.contains(where: { $0.site == entry.site && $0.id == entry.id }) {
          verdicts.append("show")
          continue
        }
        if rules.deduplicate, let link = entry.link, seen.contains(where: { $0.link == link }) {
          verdicts.append("duplicate")
          continue
        }
        let used = rules.separate ? seen.filter { $0.site == entry.site }.count : seen.count
        let limit = rules.separate ? rules.limits[entry.site]! : rules.limit
        if used >= limit {
          verdicts.append("end")
          continue
        }
        // A second browser may have used part of the same Reddit group.
        if entry.site == "reddit", let through = input.redditThrough,
          seen.filter({ $0.site == "reddit" }).count >= through
        {
          paused = true
          verdicts.append("pause")
          continue
        }
        state.ledger.seen.append(entry)
        verdicts.append("show")
      }
      reply.verdicts = verdicts
    case .hide:
      if rules.history && input.day == day && input.version == state.version {
        try appendReview(input.items ?? [], rules)
      }
    case .review: reply.items = rules.history ? try load(.review) ?? [] : []
    case .clear: try exec("DELETE FROM records WHERE name='review'")
    case .claim, .finish, .release:
      if input.day == day && input.version == state.version {
        try cache(input, now: now, reply: &reply)
      } else {
        reply.conflict = true
      }
    }
    if state != before { try save(.summary, state) }
    if input.action == .read || input.action == .join || input.action == .library {
      reply.readingVersion = state.readingVersion ?? "0"
    }
    reply.version = state.version
    reply.ledger = state.ledger
    reply.rules = state.rules
    return reply
  }

  private func validate(_ post: PostID, _ rules: SharedRules) throws {
    guard rules.limits[post.site] != nil, validDigest(post.id), post.link.map(validDigest) ?? true
    else { throw Failure.invalid }
  }

  private func appendReview(_ batch: [HiddenPost], _ rules: SharedRules) throws {
    if batch.isEmpty { return }
    var history: [HiddenPost] = try load(.review) ?? []
    for item in batch {
      guard validDigest(item.id), rules.limits[item.site] != nil, item.text.utf16.count <= 480,
        item.reason.utf16.count <= 32, (item.url?.utf16.count ?? 0) <= 512,
        (item.term?.utf16.count ?? 0) <= 480
      else { throw Failure.invalid }
      if let url = item.url, URL(string: url)?.scheme != "https" { throw Failure.invalid }
      if let index = history.firstIndex(where: { $0.site == item.site && $0.id == item.id }) {
        history[index] = item
      } else {
        history.append(item)
      }
    }
    try save(.review, Array(history.suffix(100)))
  }

  private func cache(_ input: SyncInput, now: TimeInterval, reply: inout SyncResult) throws {
    guard let keys = input.keys, keys.count <= 8, keys.allSatisfy(validDigest),
      let owner = input.owner, UUID(uuidString: owner) != nil
    else { throw Failure.invalid }
    var entries: [Cached] = try load(.cache) ?? []
    entries.removeAll { ($0.expires ?? .infinity) <= now }
    if input.action == .claim {
      var hits = [String: Decision]()
      var pending = [String]()
      for key in Set(keys) {
        if let entry = entries.first(where: { $0.key == key }) {
          if let value = entry.value {
            hits[key] = value
          } else if entry.owner != owner {
            reply.waiting = true
            return
          }
        } else {
          pending.append(key)
        }
      }
      reply.hits = hits
      if pending.isEmpty { return }
      for key in pending {
        entries.append(Cached(key: key, value: nil, owner: owner, expires: now + 23))
      }
    } else {
      if input.action == .finish && input.results?.count != keys.count { throw Failure.invalid }
      for (i, key) in keys.enumerated() {
        guard let index = entries.firstIndex(where: { $0.key == key && $0.owner == owner }) else {
          continue
        }
        entries.remove(at: index)
        if input.action == .finish, let value = input.results?[i] {
          entries.append(Cached(key: key, value: value, owner: nil, expires: nil))
        }
      }
    }
    while entries.count > 400 {
      guard let first = entries.firstIndex(where: { $0.value != nil }) else {
        throw Failure.storage
      }
      entries.remove(at: first)
    }
    try save(.cache, entries)
  }
}
