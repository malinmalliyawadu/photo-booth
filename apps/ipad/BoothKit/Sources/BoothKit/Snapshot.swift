import Foundation

/// Everything a screen needs, in one message: the Swift side of `Snapshot`
/// in `packages/db/src/snapshot.ts`, with only the fields the kiosk reads.
/// The looks, props and poses are plain ids, so a booth that knows one this
/// app does not still decodes; `Catalogue` drops what it cannot draw.
public struct Snapshot: Decodable, Equatable, Sendable {
  public var at: Date
  public var booth: Booth
  public var components: [String: Component]
  public var templates: [Template]
  public var session: Session?
  public var recent: [Session]
  public var queue: Queue
  public var qr: GalleryLink
  public var guests: GuestCodes

  public struct Booth: Decodable, Equatable, Sendable {
    public var eventName: String
    public var paused: Bool
    public var cameraMode: String
    public var sounds: Bool
    public var paperLeft: Int
    public var inkLeft: Int
    public var lockedTemplateId: String?
    public var filters: [String]
    public var props: [String]
    public var guestCopyLimit: Int
    public var poseIdeas: Bool

    /// The kiosk's own camera takes the photos.
    public var usesIPadCamera: Bool { cameraMode == "ipad" }
  }

  public struct Component: Decodable, Equatable, Sendable {
    public var status: String
  }

  public struct Queue: Decodable, Equatable, Sendable {
    public var pendingPrints: Int
  }

  /// Where the QR sends a guest: `template` only when it is on.
  public struct GalleryLink: Decodable, Equatable, Sendable {
    public var kind: String
    public var template: String?

    public func link(session id: String) -> String? {
      guard kind == "on", let template else { return nil }
      return sessionLink(template: template, id: id)
    }
  }

  /// Which site's codes tag the photos: `host` only when it is on.
  public struct GuestCodes: Decodable, Equatable, Sendable {
    public var kind: String
    public var host: String?
    public var activeHost: String? { kind == "on" ? host : nil }
  }

  public static func decode(_ data: Data) throws -> Snapshot {
    try JSONDecoder.booth.decode(Snapshot.self, from: data)
  }
}

public struct Slot: Codable, Hashable, Sendable {
  public var x, y, width, height: Double
  /// Which shot fills this slot, from 1. Two slots may share one.
  public var shot: Int
  public var extent: Extent { Extent(width: width, height: height) }
}

public struct Template: Decodable, Equatable, Identifiable, Sendable {
  public var id: String
  public var name: String
  public var width: Double
  public var height: Double
  public var slots: [Slot]
  public var shotCount: Int
  public var active: Bool
  /// The knocked-out overlay at screen size.
  public var screenUrl: String
  public var extent: Extent { Extent(width: width, height: height) }
}

public enum Phase: String, Decodable, Sendable {
  case countdown, capturing, composing, review, delivering, done, abandoned, failed
  /// From a booth newer than this app.
  case unknown

  public init(from decoder: any Decoder) throws {
    self = Phase(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .unknown
  }
}

public struct Session: Decodable, Equatable, Identifiable, Sendable {
  public var id: String
  public var templateId: String
  public var filter: String
  public var prop: String
  /// A deal for each photo when `prop` is a mix.
  public var mix: [[String]]?
  public var mirrored: Bool
  public var poses: [String]?
  public var guestName: String?
  public var phase: Phase
  public var shot: Int
  public var shotCount: Int
  public var takenCount: Int
  public var countdownSeconds: Double
  public var countdownEndsAt: Date?
  public var timeoutAt: Date?
  /// Counting down to redo `shot` alone, from the review.
  public var redo: Bool
  public var print: String?
  public var guestCopies: Int
  public var shots: [Shot]
  public var webUrl: String?
  public var thumbUrl: String?
  public var createdAt: Date
  public var deleted: Bool

  public var props: PropsWorn { PropsWorn(prop, mix: mix) }
}

public struct Shot: Decodable, Equatable, Sendable {
  public var shot: Int
  public var url: String
  public var width: Double?
  public var height: Double?
  /// Null when nobody looked for them.
  public var faces: [Face]?

  /// The frame's size, when the booth recorded it.
  public var frame: Extent? {
    guard let width, let height, width > 0, height > 0 else { return nil }
    return Extent(width: width, height: height)
  }
}

/// One of the evening's prints, from `GET /api/kiosk/prints`.
public struct EveningPrint: Decodable, Equatable, Identifiable, Sendable {
  public var id: String
  public var templateId: String
  public var webUrl: String
  public var thumbUrl: String
  public var createdAt: Date
  public var guestCopies: Int
}

extension JSONDecoder {
  /// Reads the booth's timestamps, which JavaScript writes to the millisecond.
  public static var booth: JSONDecoder {
    let decoder = JSONDecoder()
    decoder.dateDecodingStrategy = .custom { decoder in
      let text = try decoder.singleValueContainer().decode(String.self)
      return try Date(text, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true))
    }
    return decoder
  }
}

let sessionPlaceholder = "{id}"

/// The session's page on the gallery, which the QR encodes.
public func sessionLink(template: String, id: String) -> String {
  let trimmed = template.trimmingCharacters(in: .whitespacesAndNewlines)
  if trimmed.contains(sessionPlaceholder) { return trimmed.replacing(sessionPlaceholder, with: id) }
  return "\(trimmed.replacing(/\/+$/, with: ""))/\(id)"
}
