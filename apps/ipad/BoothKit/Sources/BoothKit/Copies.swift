import Foundation

/// The booth as far as a copy, or a print at all, cares.
public struct CopyBooth: Decodable, Equatable, Sendable {
  public var guestCopyLimit: Int
  public var paperLeft: Int
  public var inkLeft: Int
  public var pendingPrints: Int
  public var printerDown: Bool

  public init(_ s: Snapshot) {
    guestCopyLimit = s.booth.guestCopyLimit
    paperLeft = s.booth.paperLeft
    inkLeft = s.booth.inkLeft
    pendingPrints = s.queue.pendingPrints
    printerDown = s.components["printer"]?.status == "error"
  }

  private var needsRefill: Bool { paperLeft <= 0 || inkLeft <= 0 }

  /// A guest starting now would get no print.
  public var printsPaused: Bool { printerDown || needsRefill }

  /// Why no guest can have a copy right now, whichever print they pick.
  public var copiesPaused: String? {
    if guestCopyLimit <= 0 { return "Copies are not on offer right now" }
    if printerDown { return "The printer is not answering; the attendant can help" }
    if needsRefill { return "The printer needs a refill; the attendant can help" }
    if min(paperLeft, inkLeft) - pendingPrints <= Catalogue.shared.copyReserve {
      return "The last few cards are kept for new photos; the attendant can print one for you"
    }
    return nil
  }

  /// Why a guest cannot have a copy of this print, in the words the booth
  /// itself would refuse with, or nil when they can.
  public func refusal(_ print: CopySession, now: Date) -> String? {
    if guestCopyLimit <= 0 { return "Copies are not on offer right now" }
    if !print.isFindable(now: now) { return "That print is not available" }
    if copiesLeft(of: print.guestCopies) == 0 {
      return guestCopyLimit == 1 ? "This print has had its copy" : "This print has had its \(guestCopyLimit) copies"
    }
    return copiesPaused
  }

  public func copiesLeft(of taken: Int) -> Int { max(0, guestCopyLimit - taken) }
}

/// A session as far as a copy cares.
public struct CopySession: Decodable, Sendable {
  public var phase: Phase
  public var composed: Bool
  public var deleted: Bool
  public var createdAt: Date
  public var guestCopies: Int

  public init(_ s: Session) {
    phase = s.phase
    composed = s.thumbUrl != nil
    deleted = s.deleted
    createdAt = s.createdAt
    guestCopies = s.guestCopies
  }

  /// One the booth listed, so finished and composed.
  public init(_ p: EveningPrint) {
    phase = .done
    composed = true
    deleted = false
    createdAt = p.createdAt
    guestCopies = p.guestCopies
  }

  /// Whether a guest browsing the evening's prints sees this one.
  public func isFindable(now: Date) -> Bool {
    phase == .done && composed && !deleted && now.timeIntervalSince(createdAt) * 1000 <= Catalogue.shared.timings.copyWindowMs
  }
}
