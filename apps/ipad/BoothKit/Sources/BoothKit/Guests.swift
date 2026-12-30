import Foundation

/// The scanned text if it could be a guest's code: a link to the event's
/// own site. Anything else held up (a ticket, a Wi-Fi password) is neither
/// remarked on nor sent anywhere. The code is the guest's credential on
/// that site, so it is never shown or logged.
public func guestCode(_ text: String, host: String) -> String? {
  let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
  guard !trimmed.isEmpty, trimmed.utf16.count <= 512,
    let parts = URLComponents(string: trimmed),
    let scheme = parts.scheme?.lowercased(), let usual = ["https": 443, "http": 80][scheme],
    let name = parts.host?.lowercased()
  else { return nil }
  let port = parts.port.flatMap { $0 == usual ? nil : ":\($0)" } ?? ""
  return name + port == host.lowercased() ? trimmed : nil
}

/// The code a guest held up, and what is known about it so far.
public struct GuestTag: Equatable, Sendable {
  public enum Status: Equatable, Sendable {
    case none, checking
    case known(String)
    /// The site did not answer: the code goes with the photos and is settled there.
    case unavailable
    /// From the event's site, but nobody's.
    case unknown
  }

  public private(set) var status: Status = .none
  public private(set) var code: String?
  /// The code last acted on, so one held still is asked about once.
  private var handled: String?
  /// Taken off by the guest: ignored until a frame comes without it.
  private var dropped = false

  public init() {}

  /// What a frame showed. Returns the code when it is a new one to ask about.
  public mutating func saw(_ seen: String?) -> String? {
    guard let seen else {
      if dropped {
        dropped = false
        handled = nil
      }
      return nil
    }
    if seen == handled { return nil }
    handled = seen
    dropped = false
    status = .checking
    code = seen
    return seen
  }

  /// The answer for a code, ignored if another has been held up since.
  public mutating func settle(_ asked: String, _ answer: Status) {
    if status == .checking, code == asked { status = answer }
  }

  public mutating func clear() {
    dropped = true
    status = .none
    code = nil
  }

  public var isTagged: Bool {
    switch status {
    case .known, .unavailable: true
    case .none, .checking, .unknown: false
    }
  }

  /// What the session starts with, unless the code is nobody's.
  public var forSession: (code: String, name: String?)? {
    guard let code, status != .unknown else { return nil }
    if case .known(let name) = status { return (code, name) }
    return (code, nil)
  }
}
