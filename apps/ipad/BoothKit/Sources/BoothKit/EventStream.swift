import Foundation

/// Server-Sent Events from raw bytes, however the network cuts them up.
/// Only what the booth sends: `event` and `data`; comments are keepalives.
public struct EventParser: Sendable {
  public struct Event: Equatable, Sendable {
    public var name: String
    public var data: Data
  }

  private var buffer = Data()
  private var name = ""
  private var data: Data?

  public init() {}

  public mutating func feed(_ chunk: Data) -> [Event] {
    buffer.append(chunk)
    var events: [Event] = []
    var start = buffer.startIndex
    while let end = buffer[start...].firstIndex(of: UInt8(ascii: "\n")) {
      var line = buffer[start..<end]
      if line.last == UInt8(ascii: "\r") { line = line.dropLast() }
      start = buffer.index(after: end)
      if let event = take(line) { events.append(event) }
    }
    buffer = Data(buffer[start...])
    return events
  }

  private mutating func take(_ line: Data) -> Event? {
    if line.isEmpty {
      defer {
        name = ""
        data = nil
      }
      return data.map { Event(name: name.isEmpty ? "message" : name, data: $0) }
    }
    guard let colon = line.firstIndex(of: UInt8(ascii: ":")), colon > line.startIndex else { return nil }
    var value = line[line.index(after: colon)...]
    if value.first == UInt8(ascii: " ") { value = value.dropFirst() }
    switch String(decoding: line[..<colon], as: UTF8.self) {
    case "event": name = String(decoding: value, as: UTF8.self)
    case "data":
      if data != nil {
        data?.append(UInt8(ascii: "\n"))
        data?.append(value)
      } else {
        data = Data(value)
      }
    default: break
    }
    return nil
  }
}
