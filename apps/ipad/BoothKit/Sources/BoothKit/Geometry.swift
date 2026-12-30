import Foundation

/// A width and a height in any unit: a camera frame's pixels, a slot, a swatch's shape.
public struct Extent: Codable, Hashable, Sendable {
  public var width: Double
  public var height: Double
  public init(width: Double, height: Double) {
    self.width = width
    self.height = height
  }
  public var ratio: Double { height > 0 ? width / height : 1 }
}

/// A rectangle as fractions of the camera frame, 0 to 1.
public struct Crop: Codable, Hashable, Sendable {
  public var x, y, width, height: Double
  public init(x: Double, y: Double, width: Double, height: Double) {
    self.x = x
    self.y = y
    self.width = width
    self.height = height
  }
  public static let full = Crop(x: 0, y: 0, width: 1, height: 1)

  fileprivate static func centred(_ width: Double, _ height: Double) -> Crop {
    Crop(x: (1 - width) / 2, y: (1 - height) / 2, width: width, height: height)
  }
}

/// The centred cover crop of a frame for one slot's shape: what the layout keeps of a photo.
public func coverCrop(frame: Extent, slot: Extent) -> Crop {
  guard frame.width > 0, frame.height > 0, slot.width > 0, slot.height > 0 else { return .full }
  return slot.ratio >= frame.ratio
    ? .centred(1, frame.ratio / slot.ratio)
    : .centred(slot.ratio / frame.ratio, 1)
}

/// The part of the frame visible in every slot the shot fills, so nobody
/// framed at the edge of one is cut off in another.
public func viewfinderCrop(frame: Extent, slots: [Slot], shot: Int) -> Crop {
  let crops = slots.filter { $0.shot == shot }.map { coverCrop(frame: frame, slot: $0.extent) }
  guard let width = crops.map(\.width).min(), let height = crops.map(\.height).min() else { return .full }
  return .centred(width, height)
}

/// The ivory mat's width around a print, as a fraction of the print's width.
public let matShare = 0.025

/// The shape of a print, width over height. The mat is a share of the
/// width on every side, so a matted print is a little squarer.
public func printRatio(_ layout: Extent, mat: Bool) -> Double {
  let pad = mat ? matShare : 0
  return layout.ratio * (1 + 2 * pad) / (1 + 2 * pad * layout.ratio)
}
