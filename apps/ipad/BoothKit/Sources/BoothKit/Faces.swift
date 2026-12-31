import Foundation

public struct FacePoint: Codable, Hashable, Sendable {
  public var x, y: Double
  public init(x: Double, y: Double) {
    self.x = x
    self.y = y
  }
}

/// A head, hair and all, in widths of its own face: how wide it is at the
/// hairline, and how far its top is above the eyes.
public struct Head: Codable, Hashable, Sendable {
  public var width, top: Double
  public init(width: Double, top: Double) {
    self.width = width
    self.top = top
  }
}

/// How far a head is turned from facing the camera, in degrees: `yaw` with
/// the nose going to the frame's right, `pitch` with it going down.
public struct Turn: Codable, Hashable, Sendable {
  public var yaw, pitch: Double
  public init(yaw: Double, pitch: Double) {
    self.yaw = yaw
    self.pitch = pitch
  }

  /// Dragged along behind a measured one, never further from it than the
  /// detector's jitter, so a prop on a still head keeps still.
  func following(_ to: Turn) -> Turn {
    let slack = Catalogue.shared.turnSlack
    func follow(_ from: Double, _ to: Double) -> Double { min(to + slack, max(to - slack, from)) }
    return Turn(yaw: follow(yaw, to.yaw), pitch: follow(pitch, to.pitch))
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
  /// Which guest this is, as the live picture followed them: a mix of props
  /// goes by it, so a guest poses and prints in the same one.
  public var seat: Int?
  /// What hats are sized by (`measureHead`); nil where the guest's outline does not say.
  public var head: Head?
  /// Which side of a 3D prop the camera sees; nil looks straight on.
  public var turn: Turn?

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
    seat = try c.decodeIfPresent(Int.self, forKey: .seat)
    head = try c.decodeIfPresent(Head.self, forKey: .head)
    turn = try c.decodeIfPresent(Turn.self, forKey: .turn)
    guard eyes.count == 2 else {
      throw DecodingError.dataCorruptedError(forKey: .eyes, in: c, debugDescription: "a face has two eyes")
    }
  }

  var eyeMiddle: FacePoint { FacePoint(x: (eyes[0].x + eyes[1].x) / 2, y: (eyes[0].y + eyes[1].y) / 2) }

  /// The face `alpha` of the way from this one to another. The head, which
  /// only seems to change, settles at its own slow pace, and outlasts a
  /// frame it was not measured in.
  func blended(to: Face, alpha: Double) -> Face {
    func mix(_ a: Double, _ b: Double) -> Double { a + (b - a) * alpha }
    func mix(_ a: FacePoint, _ b: FacePoint) -> FacePoint { FacePoint(x: mix(a.x, b.x), y: mix(a.y, b.y)) }
    var face = to
    face.box = Crop(x: mix(box.x, to.box.x), y: mix(box.y, to.box.y), width: mix(box.width, to.box.width), height: mix(box.height, to.box.height))
    face.eyes = [mix(eyes[0], to.eyes[0]), mix(eyes[1], to.eyes[1])]
    face.nose = mix(nose, to.nose)
    face.mouth = mix(mouth, to.mouth)
    face.head = to.head.map { new in
      let rule = Catalogue.shared.head
      let was = head ?? rule.typical
      return Head(width: was.width + (new.width - was.width) * rule.settle, top: was.top + (new.top - was.top) * rule.settle)
    } ?? head
    face.turn = to.turn.map { turn?.following($0) ?? $0 } ?? turn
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
    var face = Face(
      box: Crop(x: round(f.box.x), y: round(f.box.y), width: round(f.box.width), height: round(f.box.height)),
      eyes: (point(f.eyes[0]), point(f.eyes[1])), nose: point(f.nose), mouth: point(f.mouth), score: round(min(1, max(0, f.score)))
    )
    face.seat = f.seat
    face.head = f.head.map { Head(width: round($0.width), top: round($0.top)) }
    face.turn = f.turn.map { Turn(yaw: round($0.yaw), pitch: round($0.pitch)) }
    return face
  }
  return (try? JSONEncoder().encode(rounded)).flatMap { String(data: $0, encoding: .utf8) }
}

/// A face as the live preview follows it: smoothed, and kept a moment
/// after the detector loses it, so a blink of the detector is not a blink
/// of the crown.
public struct TrackedFace: Hashable, Identifiable, Sendable {
  public var id: Int
  /// The guest's place in a mix of props: the lowest one free when they came in.
  public var seat: Int
  public var face: Face
  /// Milliseconds on the caller's clock.
  public var seenAt: Double

  /// The face with its seat on it, as a photo's faces have.
  public var seatedFace: Face {
    var face = face
    face.seat = seat
    return face
  }
}

public struct FaceTracker: Sendable {
  public private(set) var faces: [TrackedFace] = []
  private var lastId = 0

  public init() {}
  init(following faces: [TrackedFace]) { self.faces = faces }

  /// Each face found takes over the nearest one followed, within a face's
  /// width, and moves towards it: all the way when it moved a lot, a third
  /// of the way when it is only the detector's jitter. A new one takes the
  /// lowest seat nobody has, so nobody else's prop changes.
  public mutating func update(_ detected: [Face], now: Double) {
    var free = faces
    var next: [TrackedFace] = []
    var arrived: [Face] = []
    for face in detected {
      guard let (index, distance) = Self.nearest(to: face, in: free) else {
        arrived.append(face)
        continue
      }
      let was = free.remove(at: index)
      let alpha = min(1, max(1.0 / 3, distance / (0.25 * face.box.width)))
      next.append(TrackedFace(id: was.id, seat: was.seat, face: was.face.blended(to: face, alpha: alpha), seenAt: now))
    }
    next += free.filter { now - $0.seenAt < Catalogue.shared.timings.faceGraceMs }
    var seats = Set(next.map(\.seat))
    for face in arrived {
      lastId += 1
      next.append(TrackedFace(id: lastId, seat: Self.takeSeat(&seats), face: face, seenAt: now))
    }
    faces = next.sorted { $0.id < $1.id }
  }

  /// The faces found in a photo, each in the seat of the guest followed
  /// there; the rest take the lowest seats free, from the frame's left. A
  /// followed guest keeps the head they were followed with, so the hat they
  /// posed in is the size that prints.
  public func seated(_ found: [Face]) -> [Face] {
    var free = faces
    let known = found.map { face in Self.nearest(to: face, in: free).map { free.remove(at: $0.index) } }
    var seats = Set(known.compactMap { $0?.seat })
    return zip(found, known).map { face, was in
      var face = face
      face.seat = was?.seat ?? Self.takeSeat(&seats)
      face.head = was?.face.head ?? face.head
      return face
    }
  }

  /// The nearest of the faces whose eyes are within one face's width.
  private static func nearest(to face: Face, in free: [TrackedFace]) -> (index: Int, distance: Double)? {
    let eye = face.eyeMiddle
    return free.indices
      .map { i in (index: i, distance: hypot(eye.x - free[i].face.eyeMiddle.x, eye.y - free[i].face.eyeMiddle.y)) }
      .filter { $0.distance < max(face.box.width, free[$0.index].face.box.width) }
      .min { $0.distance < $1.distance }
  }

  private static func takeSeat(_ taken: inout Set<Int>) -> Int {
    var seat = 0
    while !taken.insert(seat).inserted { seat += 1 }
    return seat
  }

  public mutating func reset() { faces = [] }
}
