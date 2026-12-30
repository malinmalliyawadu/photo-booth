import Foundation

/// Which screen shows. It is a function of the snapshot and of where a
/// guest has gone from the attract loop, as on the web kiosk; there is no
/// "idle" or "pick a layout" in the booth's own state.
public enum KioskScreen: Equatable, Sendable {
  case paused
  /// A session failed: said before the attract loop comes back.
  case ended(photosSafe: Bool)
  case attract
  case picker
  case ready(Template)
  case copies
  case live(Session, Template)
  case composing
  case review(Session, Template)
  case deliver(Session, Template)
}

public struct KioskState: Sendable {
  public enum Away: Equatable, Sendable {
    case picker, copies
    /// Getting ready for this layout, before the session starts.
    case ready(String)
  }

  public private(set) var away: Away?
  /// The review opens on the print alone, only when this screen watched
  /// the photos being taken: an app opened on the review goes straight to
  /// the choices. Holds the session and deadline it is for.
  private var reveal: RevealKey?
  private var followed: String?
  private var dismissed: String?
  private var seen: (id: String, phase: Phase)?

  private struct RevealKey: Equatable, Sendable {
    let session: String
    let timeoutAt: Date?
  }

  public init() {}

  /// The event's part in what the get-ready screen offers.
  public struct Offers: Equatable, Sendable {
    public let props: [String]
    public let poseIdeas: Bool
    public let guestHost: String?
    public var any: Bool { !props.isEmpty || poseIdeas || guestHost != nil }

    public init(_ s: Snapshot) {
      let ipad = s.booth.usesIPadCamera
      props = ipad ? Self.drawable(s.booth.props) : []
      poseIdeas = s.booth.poseIdeas
      guestHost = ipad ? s.guests.activeHost : nil
    }

    /// The props the booth offers that this app has the artwork for.
    public static func drawable(_ offered: [String]) -> [String] { offered.filter { $0 != Prop.none && Catalogue.shared.prop($0) != nil } }
  }

  /// Call with every snapshot before asking for the screen.
  public mutating func follow(_ s: Snapshot) {
    if let session = s.session {
      if session.id != followed {
        followed = session.id
        away = nil
      }
      let posed = seen.map { $0.id == session.id && ($0.phase == .countdown || $0.phase == .capturing) } ?? false
      if session.phase == .review, posed { reveal = RevealKey(session: session.id, timeoutAt: session.timeoutAt) }
      seen = (session.id, session.phase)
    } else {
      seen = nil
    }
    // Switched off, or the last print deleted, while a guest was browsing.
    if away == .copies, !Self.anyFindable(s) { away = nil }
  }

  public func reveals(_ session: Session) -> Bool { reveal == RevealKey(session: session.id, timeoutAt: session.timeoutAt) }

  public func screen(_ s: Snapshot) -> KioskScreen {
    if let session = s.session, let template = s.templates.first(where: { $0.id == session.templateId }) {
      switch session.phase {
      case .countdown, .capturing: return .live(session, template)
      case .review: return .review(session, template)
      case .delivering: return .deliver(session, template)
      default: return .composing
      }
    }
    if s.booth.paused, s.session == nil { return .paused }
    if s.session == nil, let followed, followed != dismissed,
      let outcome = s.recent.first(where: { $0.id == followed }), outcome.phase == .failed
    {
      return .ended(photosSafe: outcome.takenCount >= outcome.shotCount)
    }
    switch away {
    case .picker: return .picker
    case .copies: return .copies
    case .ready(let id):
      // The layout went, or there is nothing left to get ready with.
      guard Offers(s).any, let template = Self.layouts(s).first(where: { $0.id == id }) else { return .attract }
      return .ready(template)
    case nil: return .attract
    }
  }

  /// The layouts on offer: the locked one alone when there is one.
  public static func layouts(_ s: Snapshot) -> [Template] {
    s.templates.filter { $0.active && (s.booth.lockedTemplateId == nil || $0.id == s.booth.lockedTemplateId) }
  }

  private static func anyFindable(_ s: Snapshot) -> Bool {
    s.booth.guestCopyLimit > 0 && s.recent.contains { CopySession($0).isFindable(now: s.at) }
  }

  /// Whether the attract loop offers "Print a copy": a print to find, and
  /// nothing that would refuse every guest.
  public static func offersCopies(_ s: Snapshot) -> Bool { anyFindable(s) && CopyBooth(s).copiesPaused == nil }

  /// The screens this visit shows, for the film-frame progress.
  public static func progress(_ s: Snapshot, at stage: Stage) -> (at: Int, of: Int) {
    let stages = Stage.allCases.filter {
      switch $0 {
      case .layout: s.booth.lockedTemplateId == nil
      case .ready: Offers(s).any
      default: true
      }
    }
    return ((stages.firstIndex(of: stage) ?? 0) + 1, stages.count)
  }

  public enum Stage: CaseIterable, Sendable { case layout, ready, photos, review, done }

  // Where a guest goes.

  /// A layout picked. True when there is nothing to get ready with, so the session starts now.
  public mutating func pick(_ template: String, _ s: Snapshot) -> Bool {
    guard Offers(s).any else { return true }
    away = .ready(template)
    return false
  }

  /// The attract loop tapped. A layout to start at once, when the attendant locked one and there is nothing to get ready with.
  public mutating func begin(_ s: Snapshot) -> String? {
    guard let locked = s.booth.lockedTemplateId else {
      away = .picker
      return nil
    }
    return pick(locked, s) ? locked : nil
  }

  public mutating func openCopies() { away = .copies }
  public mutating func backToAttract() { away = nil }
  /// Back from getting ready: to the picker, or past it when the layout is locked.
  public mutating func backFromReady(_ s: Snapshot) { away = s.booth.lockedTemplateId == nil ? .picker : nil }
  public mutating func dismissEnded() { dismissed = followed }
}
