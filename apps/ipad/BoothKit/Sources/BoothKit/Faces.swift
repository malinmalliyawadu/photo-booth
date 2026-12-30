import Foundation

public struct FacePoint: Codable, Hashable, Sendable {
  public var x, y: Double
  public init(x: Double, y: Double) {
    self.x = x
    self.y = y
  }
}

/// A face in a photo, every position a fraction of the camera's own
/// unmirrored frame from its top left. The same shape the booth stores
/// (`packages/core/src/faces.ts`), so the print's props land on it.
public struct Face: Codable, Hashable, Sendable {
  /// From brow to chin and cheek to cheek.
  public var box: Crop
  /// The eye on the frame's left first.
  public var eyes: [FacePoint]
  public var nose: FacePoint
  public var mouth: FacePoint
  public var score: Double

  public init(box: Crop, eyes: (FacePoint, FacePoint), nose: FacePoint, mouth: FacePoint, score: Double) {
    self.box = box
    self.eyes = eyes.0.x <= eyes.1.x ? [eyes.0, eyes.1] : [eyes.1, eyes.0]
    self.nose = nose
    self.mouth = mouth
    self.score = score
  }

  public init(from decoder: any Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    box = try c.decode(Crop.self, forKey: .box)
    eyes = try c.decode([FacePoint].self, forKey: .eyes)
    nose = try c.decode(FacePoint.self, forKey: .nose)
    mouth = try c.decode(FacePoint.self, forKey: .mouth)
    score = try c.decode(Double.self, forKey: .score)
    guard eyes.count == 2 else {
      throw DecodingError.dataCorruptedError(forKey: .eyes, in: c, debugDescription: "a face has two eyes")
    }
  }

  var eyeMiddle: FacePoint { FacePoint(x: (eyes[0].x + eyes[1].x) / 2, y: (eyes[0].y + eyes[1].y) / 2) }

  /// The face `alpha` of the way from this one to another.
  func blended(to: Face, alpha: Double) -> Face {
    func mix(_ a: Double, _ b: Double) -> Double { a + (b - a) * alpha }
    func mix(_ a: FacePoint, _ b: FacePoint) -> FacePoint { FacePoint(x: mix(a.x, b.x), y: mix(a.y, b.y)) }
    var face = to
    face.box = Crop(x: mix(box.x, to.box.x), y: mix(box.y, to.box.y), width: mix(box.width, to.box.width), height: mix(box.height, to.box.height))
    face.eyes = [mix(eyes[0], to.eyes[0]), mix(eyes[1], to.eyes[1])]
    face.nose = mix(nose, to.nose)
    face.mouth = mix(mouth, to.mouth)
    return face
  }
}

/// The most certain faces, no more than the booth takes, in reading order.
public func chosenFaces(_ faces: [Face]) -> [Face] {
  faces
    .sorted { $0.score > $1.score }
    .prefix(Catalogue.shared.maxFaces)
    .sorted { ($0.box.x, $0.box.y) < ($1.box.x, $1.box.y) }
}

/// The faces as the header a photo is sent with, to four decimals: a
/// tenth of a pixel, and a quarter of the bytes.
public func facesHeader(_ faces: [Face]) -> String? {
  func round(_ v: Double) -> Double { (v * 10_000).rounded() / 10_000 }
  func point(_ p: FacePoint) -> FacePoint { FacePoint(x: round(p.x), y: round(p.y)) }
  let rounded = faces.map { f in
    Face(
      box: Crop(x: round(f.box.x), y: round(f.box.y), width: round(f.box.width), height: round(f.box.height)),
      eyes: (point(f.eyes[0]), point(f.eyes[1])), nose: point(f.nose), mouth: point(f.mouth), score: round(min(1, max(0, f.score)))
    )
  }
  return (try? JSONEncoder().encode(rounded)).flatMap { String(data: $0, encoding: .utf8) }
}

/// A face as the live preview follows it: smoothed, and kept a moment
/// after the detector loses it, so a blink of the detector is not a blink
/// of the crown.
public struct TrackedFace: Hashable, Identifiable, Sendable {
  public var id: Int
  public var face: Face
  /// Milliseconds on the caller's clock.
  public var seenAt: Double
}

public struct FaceTracker: Sendable {
  public private(set) var faces: [TrackedFace] = []
  private var lastId = 0

  public init() {}

  /// Each face found takes over the nearest one followed, within a face's
  /// width, and moves towards it: all the way when it moved a lot, a third
  /// of the way when it is only the detector's jitter.
  public mutating func update(_ detected: [Face], now: Double) {
    var free = faces
    var next: [TrackedFace] = []
    for face in detected {
      let eye = face.eyeMiddle
      let nearest = free.indices
        .map { i in (i, hypot(eye.x - free[i].face.eyeMiddle.x, eye.y - free[i].face.eyeMiddle.y)) }
        .filter { i, distance in distance < max(face.box.width, free[i].face.box.width) }
        .min { $0.1 < $1.1 }
      guard let (index, distance) = nearest else {
        lastId += 1
        next.append(TrackedFace(id: lastId, face: face, seenAt: now))
        continue
      }
      let was = free.remove(at: index)
      let alpha = min(1, max(1.0 / 3, distance / (0.25 * face.box.width)))
      next.append(TrackedFace(id: was.id, face: was.face.blended(to: face, alpha: alpha), seenAt: now))
    }
    next += free.filter { now - $0.seenAt < Catalogue.shared.timings.faceGraceMs }
    faces = next.sorted { $0.id < $1.id }
  }

  public mutating func reset() { faces = [] }
}
