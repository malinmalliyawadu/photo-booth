import Foundation

/// What one frame of a burst shows of the guests, enough to tell which frame to keep.
public struct BurstFrame: Equatable, Sendable {
  public struct Guest: Equatable, Sendable {
    public var box: Crop
    /// How open the eyes are, height over width; nil when they could not be made out.
    public var eyes: Double?
    public init(box: Crop, eyes: Double?) {
      self.box = box
      self.eyes = eyes
    }
  }
  public var guests: [Guest]
  /// How well the faces came out (sharpness, light, expression), 0 to 1; nil when nothing judged it.
  public var quality: Double?
  public init(guests: [Guest], quality: Double?) {
    self.guests = guests
    self.quality = quality
  }
}

/// Eyes this far shut from the same guest's widest in the burst are a
/// blink. Measured against themselves, because eyes differ, and somebody
/// laughing with them narrowed in every frame is not blinking.
private let blink = 0.65
/// A better face has to be this much better to beat an earlier frame, which is nearer the shutter's sound.
private let clearlyBetter = 0.05

/// Which frame of a burst to keep: the one with the most guests seen with
/// their eyes open, then the one their faces came out clearly best in, then
/// the earliest. Nil is a frame nobody could look at.
public func bestFrame(_ frames: [BurstFrame?]) -> Int {
  func widest(_ guest: BurstFrame.Guest) -> Double {
    frames.compactMap { frame in
      frame?.guests
        .map { (guest: $0, distance: hypot($0.box.x + $0.box.width / 2 - guest.box.x - guest.box.width / 2, $0.box.y + $0.box.height / 2 - guest.box.y - guest.box.height / 2)) }
        .filter { $0.distance < guest.box.width / 2 }
        .min { $0.distance < $1.distance }?.guest.eyes
    }.max() ?? 0
  }
  func open(_ frame: BurstFrame?) -> Int {
    frame?.guests.count { guest in guest.eyes.map { $0 >= blink * widest(guest) } ?? true } ?? 0
  }

  var best = 0
  for i in frames.indices.dropFirst() {
    let (now, kept) = (open(frames[i]), open(frames[best]))
    // A frame without a mark is not a bad one.
    let better = if let a = frames[i]?.quality, let b = frames[best]?.quality { a > b + clearlyBetter } else { false }
    if now > kept || (now == kept && better) { best = i }
  }
  return best
}

/// An eye's height over its width, from its outline in units as long across
/// as down. Measured along the eye itself, so a tilted head reads the same.
public func eyeOpenness(_ outline: [FacePoint]) -> Double? {
  var width = 0.0
  var along = FacePoint(x: 1, y: 0)
  for (i, a) in outline.enumerated() {
    for b in outline.dropFirst(i + 1) {
      let distance = hypot(b.x - a.x, b.y - a.y)
      if distance > width {
        width = distance
        along = FacePoint(x: (b.x - a.x) / distance, y: (b.y - a.y) / distance)
      }
    }
  }
  guard outline.count > 2, width > 0 else { return nil }
  let across = outline.map { $0.y * along.x - $0.x * along.y }
  return (across.max()! - across.min()!) / width
}
