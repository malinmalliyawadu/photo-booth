import Foundation

/// The booth's time on an iPad whose own clock may be off. A snapshot was
/// written a moment before it arrived, so `at` less the iPad's time is
/// never more than the true difference, and the largest of the last few is
/// the closest. A difference too small to see is the network, not the clock.
public struct BoothClock: Sendable {
  private var seen: [TimeInterval] = []
  private static let kept = 20
  private static let noticeable: TimeInterval = 0.25

  public init() {}

  public mutating func heard(_ at: Date, received: Date) {
    seen.append(at.timeIntervalSince(received))
    if seen.count > Self.kept { seen.removeFirst() }
  }

  public var offset: TimeInterval {
    guard let best = seen.max(), abs(best) >= Self.noticeable else { return 0 }
    return best
  }

  /// The booth's time now.
  public func now(_ device: Date = .now) -> Date { device.addingTimeInterval(offset) }
}

/// The whole seconds left before the session moves on, while the kiosk
/// should be warning about it; nil at any other time.
public func timeoutWarning(phase: Phase, timeoutAt: Date?, now: Date) -> Int? {
  guard let timeoutAt, phase == .review || phase == .delivering else { return nil }
  let left = timeoutAt.timeIntervalSince(now)
  guard left * 1000 <= Catalogue.shared.timings.timeoutWarningMs else { return nil }
  // To the millisecond, which is all the booth's timestamps hold.
  return max(0, Int(((left * 1000).rounded() / 1000).rounded(.up)))
}
