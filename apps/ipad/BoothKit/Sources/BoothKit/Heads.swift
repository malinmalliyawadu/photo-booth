import Foundation

/// The guests cut out from the room: how surely each point of a small copy
/// of the frame is a person, row by row from the top left, 0 to 255.
public struct PeopleMask: Sendable {
  let width, height: Int
  let values: [UInt8]

  public init(width: Int, height: Int, values: [UInt8]) {
    precondition(values.count == width * height)
    self.width = width
    self.height = height
    self.values = values
  }

  /// Whether there is a person at a point, in fractions of the frame; nil outside it.
  func isPerson(x: Double, y: Double) -> Bool? {
    guard (0..<1).contains(x), (0..<1).contains(y) else { return nil }
    return values[Int(y * Double(height)) * width + Int(x * Double(width))] > 127
  }
}

/// How far above the eyes the hairline is looked for, in face widths: over
/// the brow, and under where a bald head starts to round off.
private let hairline = [0.26, 0.29, 0.32, 0.35, 0.38]
/// Further from the middle of the face than this, in face widths, is a
/// neighbour or a raised hand and not the head.
private let widestSide = 0.8
private let highestTop = 1.3

/// How big a guest's head is, hair and all, from their outline along the
/// face's own axes, so a tilted head measures as it does level. Nil when
/// the outline does not say: the head runs off the frame, or into somebody
/// behind it. With a neighbour's head against one side, it is twice the other.
public func measureHead(_ face: Face, in mask: PeopleMask, frame: Extent) -> Head? {
  let axes = FaceAxes(face, frame: frame)
  guard axes.size > 0 else { return nil }
  // Half a point of the mask at a time.
  let step = 0.5 * min(frame.width / Double(mask.width), frame.height / Double(mask.height)) / axes.size

  /// From a point on the face, in face widths along (u) and down (v) it, to the outline.
  func reach(u: Double, v: Double, du: Double, dv: Double, most: Double) -> Double? {
    var far = 0.0
    while far <= most {
      let p = axes.point(u + du * far, v + dv * far)
      guard let person = mask.isPerson(x: p.x / frame.width, y: p.y / frame.height) else { return nil }
      if !person { return far }
      far += step
    }
    return nil
  }

  guard let top = reach(u: 0, v: 0, du: 0, dv: -1, most: highestTop), top > hairline.first! else { return nil }
  let widths = hairline.compactMap { up -> Double? in
    let left = reach(u: 0, v: -up, du: -1, dv: 0, most: widestSide)
    let right = reach(u: 0, v: -up, du: 1, dv: 0, most: widestSide)
    guard let one = left ?? right else { return nil }
    return one + (right ?? one)
  }.sorted()
  guard !widths.isEmpty, widths[widths.count / 2] > 0 else { return nil }
  return Head(width: widths[widths.count / 2], top: top)
}
