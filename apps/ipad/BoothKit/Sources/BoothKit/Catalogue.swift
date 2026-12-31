import Foundation

/// The looks, props, pose ideas and timings, written out of `packages/core`
/// by `pnpm ipad:assets`, so the app and the controller know the same things.
public struct Catalogue: Decodable, Sendable {
  public let filters: [Filter]
  /// How far a glow spreads, as a share of the photo's longer side.
  public let glowRadius: Double
  public let props: [Prop]
  public let poses: [Pose]
  public let timings: Timings
  public let copyReserve: Int
  public let maxFaces: Int
  public let facesHeader: String
  public let head: HeadRule
  /// What a head seems to turn while it is still, in degrees.
  public let turnSlack: Double
  public let views: Views

  /// The turns the 3D props are pictured at: every `step` degrees as far as `most` either way.
  public struct Views: Decodable, Sendable {
    public struct Angles: Decodable, Sendable {
      public let step, most: Double
      func within(_ degrees: Double) -> Double { min(most, max(-most, degrees)) }
      /// Halves round up, as in core.
      func nearest(_ degrees: Double) -> Int { Int((within(degrees) / step + 0.5).rounded(.down) * step) }
    }
    public let yaw, pitch: Angles

    /// The picture for a head turned like this: the nearest, and past the last the last.
    func name(_ turn: Turn?) -> String { "\(yaw.nearest(turn?.yaw ?? 0))_\(pitch.nearest(turn?.pitch ?? 0))" }
  }

  /// The head the props are drawn for, how far a hat goes from it, and how fast a followed one settles.
  public struct HeadRule: Decodable, Sendable {
    public struct Scale: Decodable, Sendable { public let least, most: Double }
    public let typical: Head
    public let scale: Scale
    public let settle: Double
  }

  public struct Timings: Decodable, Sendable {
    public let kioskIdleMs: Double
    public let timeoutWarningMs: Double
    public let faceGraceMs: Double
    public let copyWindowMs: Double
  }

  public static let shared: Catalogue = {
    // In the app's own bundle and checked by the tests: missing, the build is broken.
    guard let url = Bundle.module.url(forResource: "catalogue", withExtension: "json"),
      let catalogue = try? JSONDecoder().decode(Catalogue.self, from: Data(contentsOf: url))
    else { fatalError("catalogue.json is missing or malformed; run pnpm ipad:assets") }
    return catalogue
  }()

  public func filter(_ id: String) -> Filter? { filters.first { $0.id == id } }
  public func prop(_ id: String) -> Prop? { props.first { $0.id == id } }
  public func pose(_ id: String) -> Pose? { poses.first { $0.id == id } }
}

public struct Filter: Decodable, Identifiable, Sendable {
  public let id: String
  public let name: String
  public let look: Look
}

public struct Prop: Decodable, Identifiable, Sendable {
  public static let none = "none"

  public let id: String
  public let name: String
  public let fit: Fit
  /// The artwork's shape; a 3D model's pictures are square.
  public let art: Extent?
  /// Whether it is a 3D model, with a picture for every turn of a head.
  public var isModel: Bool { fit.depth != nil }

  public struct Fit: Decodable, Sendable {
    public enum Pin: String, Decodable, Sendable { case eyes, nose, mouth }
    public enum Size: String, Decodable, Sendable { case face, head }
    /// Whose size it goes by: a hat's is the head's, where that was measured.
    public let by: Size
    /// The point on the face the prop is pinned to.
    public let to: Pin
    /// From that point along the face's own axes, in face widths.
    public let offset: FacePoint
    /// The artwork's width, in face widths.
    public let width: Double
    /// The point of the artwork that goes on the pin, as fractions of it.
    public let pin: FacePoint
    /// How far behind the face a model's pin is, in face widths; nil for a drawing.
    public let depth: Double?
  }
}

/// The kiosk's choices: no props first, then each on offer that this app can draw.
public func propChoices(_ offered: [String]) -> [Prop] {
  ([Prop.none] + offered.filter { $0 != Prop.none }).compactMap(Catalogue.shared.prop)
}

/// What a session wears: one prop on everybody, or a mix, which gives each
/// guest their own, and another in every photo. The shape the booth's API
/// takes and sends.
public struct PropsWorn: Encodable, Equatable, Sendable {
  public static let mixed = "mix"
  public static let none = PropsWorn(Prop.none)

  public let prop: String
  /// For a mix, a deal for each photo; a guest wears the prop at their seat, round again past the end.
  public let mix: [[String]]?

  public init(_ prop: String, mix: [[String]]? = nil) {
    self.prop = prop
    self.mix = mix
  }

  /// A mix of the props on offer: shuffled, and for each photo turned round
  /// the guests by a different amount, so nobody wears one twice until they
  /// run out. Dealt again, the first guest's first always changes, so a tap
  /// never seems to do nothing.
  public static func dealt(_ offered: [String], shots: Int, after before: PropsWorn? = nil) -> PropsWorn {
    let deal = offered.filter { $0 != Prop.none }.shuffled()
    guard !deal.isEmpty else { return .none }
    let turns = deal.indices.shuffled()
    let again = before?.mix?.first?.first == deal[turns[0]] ? 1 : 0
    return PropsWorn(mixed, mix: (0..<shots).map { shot in
      deal.indices.map { seat in deal[(seat + turns[shot % turns.count] + again) % deal.count] }
    })
  }

  public var isMix: Bool { prop == Self.mixed }
  /// Every prop somebody may be wearing.
  public var all: Set<String> { isMix ? Set((mix ?? []).joined()) : [prop] }

  /// What one face wears in a photo; `index` is its place there, for a face with no seat.
  public func wears(_ seat: Int?, index: Int, shot: Int) -> String {
    guard isMix else { return prop }
    guard let mix, !mix.isEmpty else { return Prop.none }
    let deal = mix[(shot - 1) % mix.count]
    return deal.isEmpty ? Prop.none : deal[(seat ?? index) % deal.count]
  }
}

/// Where one prop goes on one face, in the frame's pixels: the artwork's
/// middle, its size, and its turn in degrees clockwise.
public struct PropPlacement: Codable, Equatable, Sendable {
  /// Which picture of a model; nil for a drawing, which has the one.
  public var view: String?
  public var x, y, width, height, angle: Double
}

/// A face's own axes in the frame's pixels.
struct FaceAxes {
  let x, y, angle, size: Double

  init(_ face: Face, frame: Extent) {
    x = face.eyeMiddle.x * frame.width
    y = face.eyeMiddle.y * frame.height
    angle = atan2((face.eyes[1].y - face.eyes[0].y) * frame.height, (face.eyes[1].x - face.eyes[0].x) * frame.width)
    size = face.box.width * frame.width
  }

  /// The point `u` face widths along the eye line and `v` down the face from the middle of the eyes, in the frame's pixels.
  func point(_ u: Double, _ v: Double) -> FacePoint {
    FacePoint(x: x + size * (u * cos(angle) - v * sin(angle)), y: y + size * (u * sin(angle) + v * cos(angle)))
  }
}

public func placeProp(_ prop: Prop, on face: Face, frame: Extent) -> PropPlacement? {
  guard let art = prop.art else { return nil }
  let fit = prop.fit
  let axes = FaceAxes(face, frame: frame)
  let pin =
    switch fit.to {
    case .eyes: FacePoint(x: axes.x, y: axes.y)
    case .nose: FacePoint(x: face.nose.x * frame.width, y: face.nose.y * frame.height)
    case .mouth: FacePoint(x: face.mouth.x * frame.width, y: face.mouth.y * frame.height)
    }
  // Along the face: u is its right (along the eye line), v its down.
  func along(_ u: Double, _ v: Double) -> FacePoint {
    FacePoint(x: u * cos(axes.angle) - v * sin(axes.angle), y: u * sin(axes.angle) + v * cos(axes.angle))
  }
  let rule = Catalogue.shared.head
  let head = (fit.by == .head ? face.head : nil) ?? rule.typical
  func scale(_ ratio: Double) -> Double { min(rule.scale.most, max(rule.scale.least, ratio)) }
  let wider = scale(head.width / rule.typical.width)
  let width = fit.width * axes.size * wider
  let height = width * art.height / art.width
  var from = FacePoint(x: fit.offset.x, y: fit.offset.y * scale(head.top / rule.typical.top))
  if let depth = fit.depth { from = swung(from, depth: depth * wider, face.turn) }
  let offset = along(from.x * axes.size, from.y * axes.size)
  let toMiddle = along((0.5 - fit.pin.x) * width, (0.5 - fit.pin.y) * height)
  return PropPlacement(
    view: prop.isModel ? Catalogue.shared.views.name(face.turn) : nil,
    x: pin.x + offset.x + toMiddle.x, y: pin.y + offset.y + toMiddle.y,
    width: width, height: height, angle: axes.angle * 180 / .pi
  )
}

/// Where a point of the head is seen once the head is turned about its eyes:
/// `at` along the face, `depth` behind it. No further than the pictures go.
private func swung(_ at: FacePoint, depth: Double, _ turn: Turn?) -> FacePoint {
  guard let turn else { return at }
  let views = Catalogue.shared.views
  let yaw = views.yaw.within(turn.yaw) * .pi / 180, pitch = views.pitch.within(turn.pitch) * .pi / 180
  let back = depth * cos(pitch) + at.y * sin(pitch)
  return FacePoint(x: at.x * cos(yaw) - back * sin(yaw), y: at.y * cos(pitch) - depth * sin(pitch))
}

/// A close-up of one face for a swatch: `zoom` face widths across, centred
/// a little above the eyes so a crown is in it, kept inside the frame.
public func faceCrop(_ face: Face, frame: Extent, aspect: Double, zoom: Double = 2.6) -> Crop {
  let axes = FaceAxes(face, frame: frame)
  var width = min(frame.width, axes.size * zoom)
  var height = width / aspect
  if height > frame.height {
    height = frame.height
    width = height * aspect
  }
  let left = min(frame.width - width, max(0, axes.x - width / 2))
  let top = min(frame.height - height, max(0, axes.y - 0.12 * axes.size - height / 2))
  return Crop(x: left / frame.width, y: top / frame.height, width: width / frame.width, height: height / frame.height)
}
