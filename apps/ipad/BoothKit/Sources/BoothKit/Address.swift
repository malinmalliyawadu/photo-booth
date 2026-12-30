import Foundation

/// The booth's address from what the attendant typed: a bare name gets
/// https, which every booth address has but a developer's own machine, and
/// a page's path is dropped, since they may paste the kiosk's or admin's.
public func boothAddress(_ typed: String) -> URL? {
  let text = typed.trimmingCharacters(in: .whitespacesAndNewlines)
  guard !text.isEmpty, !text.contains(where: \.isWhitespace) else { return nil }
  let full = text.contains("://") ? text : "https://\(text)"
  guard let parts = URLComponents(string: full), let scheme = parts.scheme?.lowercased(),
    scheme == "https" || scheme == "http", let host = parts.host, !host.isEmpty
  else { return nil }
  var root = URLComponents()
  root.scheme = scheme
  root.host = host
  root.port = parts.port
  return root.url
}
