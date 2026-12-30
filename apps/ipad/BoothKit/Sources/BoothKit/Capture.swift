import Foundation

/// When the iPad takes the photo: at the kiosk's own zero, held until the
/// session says `capturing`, then handed over. A port of
/// `packages/core/src/kiosk-capture.ts`; one countdown is one episode,
/// keyed by session, shot and deadline, so a retry is a new episode and a
/// late snapshot repeating the old deadline is not.
public struct CaptureEpisode: Equatable, Sendable {
  public enum Stage: Sendable { case armed, taking, held, sent }
  public var session: String
  public var shot: Int
  /// Nil when it began in `capturing`.
  public var endsAt: Date?
  public var stage: Stage

  public init(session: String, shot: Int, endsAt: Date?, stage: Stage) {
    self.session = session
    self.shot = shot
    self.endsAt = endsAt
    self.stage = stage
  }

  public func isSame(as other: CaptureEpisode) -> Bool {
    session == other.session && shot == other.shot && endsAt == other.endsAt
  }

  fileprivate func at(_ stage: Stage) -> CaptureEpisode {
    var next = self
    next.stage = stage
    return next
  }
}

/// The parts of the active session the plan reads.
public struct CaptureView: Equatable, Sendable {
  public var id: String
  public var phase: Phase
  public var shot: Int
  public var countdownEndsAt: Date?

  public init(id: String, phase: Phase, shot: Int, countdownEndsAt: Date?) {
    self.id = id
    self.phase = phase
    self.shot = shot
    self.countdownEndsAt = countdownEndsAt
  }
  public init(_ s: Session) { self.init(id: s.id, phase: s.phase, shot: s.shot, countdownEndsAt: s.countdownEndsAt) }
}

public enum CaptureAction: Equatable, Sendable {
  case none
  /// Take the frame at this instant, replacing any earlier timer.
  case arm(Date)
  case take
  /// Hand the held frame to the booth now.
  case send
}

/// Follows the snapshots and says what to do next; the caller owns the
/// timer, the camera and the network.
public struct CapturePlanner: Sendable {
  public private(set) var episode: CaptureEpisode?

  public init(episode: CaptureEpisode? = nil) { self.episode = episode }

  public mutating func update(_ view: CaptureView?) -> CaptureAction {
    guard let view, view.phase == .countdown || view.phase == .capturing else {
      episode = nil
      return .none
    }
    let current = episode.flatMap { $0.session == view.id && $0.shot == view.shot ? $0 : nil }

    if view.phase == .countdown {
      guard let endsAt = view.countdownEndsAt else {
        episode = nil
        return .none
      }
      if let current, current.endsAt == endsAt { return .none }
      episode = CaptureEpisode(session: view.id, shot: view.shot, endsAt: endsAt, stage: .armed)
      return .arm(endsAt)
    }

    guard let current else {
      episode = CaptureEpisode(session: view.id, shot: view.shot, endsAt: nil, stage: .taking)
      return .take
    }
    switch current.stage {
    case .armed:
      episode = current.at(.taking)
      return .take
    case .held:
      episode = current.at(.sent)
      return .send
    case .taking, .sent:
      return .none
    }
  }

  /// The timer fired: whether to take the frame, which is only while the
  /// episode it was armed for still waits for it.
  public mutating func beginTaking(_ armed: CaptureEpisode) -> Bool { step(armed, from: .armed, to: .taking) }
  /// The frame is read, or failed: whether it is still wanted.
  public mutating func frameTaken(_ took: CaptureEpisode) -> Bool { step(took, from: .taking, to: .held) }
  /// The hand-over failed in a way worth retrying: whether to try again.
  public mutating func sendFailed(_ sent: CaptureEpisode) -> Bool { step(sent, from: .sent, to: .held) }

  private mutating func step(_ of: CaptureEpisode, from: CaptureEpisode.Stage, to: CaptureEpisode.Stage) -> Bool {
    guard let episode, episode.isSame(as: of), episode.stage == from else { return false }
    self.episode = episode.at(to)
    return true
  }
}
