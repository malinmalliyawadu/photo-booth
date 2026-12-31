import BoothKit
import CoreImage
import ImageIO
import Vision
import os

/// A photo's faces for the props, and what they say of it as one frame of a burst.
nonisolated struct SeenPhoto: Sendable {
  var faces: [Face]
  var frame: BurstFrame
}

/// Finds the faces for the props, live and in each photo taken, with
/// Apple's Vision. It finds a face from about 4% of the frame's width up,
/// which is a group a couple of metres away, and gives the box, the eyes,
/// the nose and the mouth that `placeProp` needs.
nonisolated enum FaceFinder {
  private static let log = Logger(subsystem: "photo.booth", category: "faces")

  /// The faces in a live frame; nil when Vision fails, which costs the props and nothing else.
  /// Measuring their heads for the hats is the slow part, so not every frame has to.
  @concurrent static func faces(in frame: CameraFrame, heads: Bool) async -> [Face]? {
    let handler = VNImageRequestHandler(cvPixelBuffer: frame.buffer, orientation: .up)
    guard let found = find(handler).map({ chosenFaces($0.map(face)) }) else { return nil }
    guard heads else { return found }
    return measured(found, handler, frame: Extent(width: Double(CVPixelBufferGetWidth(frame.buffer)), height: Double(CVPixelBufferGetHeight(frame.buffer))))
  }

  /// The faces in a photo, as fractions of it the right way up, and how they came out.
  @concurrent static func look(atJPEG data: Data) async -> SeenPhoto? {
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 1600,
    ]
    guard let source = CGImageSourceCreateWithData(data as CFData, nil), let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }
    let handler = VNImageRequestHandler(cgImage: image, orientation: .up)
    guard let seen = find(handler) else { return nil }
    let size = CGSize(width: image.width, height: image.height)
    return SeenPhoto(
      faces: measured(chosenFaces(seen.map(face)), handler, frame: Extent(width: size.width, height: size.height)),
      frame: BurstFrame(guests: seen.map { .init(box: box($0), eyes: openness($0, in: size)) }, quality: quality(handler, seen)))
  }

  /// Loads what a burst is judged with, which takes seconds the evening's first guests would spend holding still.
  @concurrent static func warmUp() async {
    let blank = CIImage(color: .gray).cropped(to: CGRect(x: 0, y: 0, width: 256, height: 256))
    let handler = VNImageRequestHandler(ciImage: blank)
    let face = VNFaceObservation(boundingBox: CGRect(x: 0.25, y: 0.25, width: 0.5, height: 0.5))
    _ = find(handler)
    _ = marks(handler, [face])
    _ = people(handler)
    _ = quality(handler, [face])
  }

  /// How open a face's eyes are, the two averaged so a wink is not a blink.
  private static func openness(_ seen: VNFaceObservation, in size: CGSize) -> Double? {
    #if targetEnvironment(simulator)
      return nil  // Its landmarks are nonsense; see `face`.
    #else
      let eyes = [seen.landmarks?.leftEye, seen.landmarks?.rightEye].compactMap { eye in
        eye.flatMap { eyeOpenness($0.pointsInImage(imageSize: size).map { FacePoint(x: $0.x, y: $0.y) }) }
      }
      return eyes.isEmpty ? nil : eyes.reduce(0, +) / Double(eyes.count)
    #endif
  }

  /// Vision's own mark for how well the faces were captured, made for
  /// comparing photos of the same people; nil when it has none.
  private static func quality(_ handler: VNImageRequestHandler, _ seen: [VNFaceObservation]) -> Double? {
    guard !seen.isEmpty else { return nil }
    let request = VNDetectFaceCaptureQualityRequest()
    request.inputFaceObservations = seen
    useProcessorInSimulator(request)
    try? handler.perform([request])
    let marks = (request.results ?? []).compactMap(\.faceCaptureQuality).map(Double.init)
    return marks.isEmpty ? nil : marks.reduce(0, +) / Double(marks.count)
  }

  /// The faces with their heads measured from the guests' outline, where it says.
  private static func measured(_ faces: [Face], _ handler: VNImageRequestHandler, frame: Extent) -> [Face] {
    guard !faces.isEmpty, let mask = people(handler) else { return faces }
    return faces.map { face in
      var face = face
      face.head = measureHead(face, in: mask, frame: frame)
      return face
    }
  }

  /// The guests cut out from the room. Balanced, since on the fast one's
  /// small mask a head at the back of a group is twenty points wide.
  private static func people(_ handler: VNImageRequestHandler) -> PeopleMask? {
    #if targetEnvironment(simulator)
      return nil  // It fails there, or cuts out nobody.
    #else
      let request = VNGeneratePersonSegmentationRequest()
      request.qualityLevel = .balanced
      request.outputPixelFormat = kCVPixelFormatType_OneComponent8
      do {
        try handler.perform([request])
      } catch {
        log.error("Cutting out the guests failed: \(error.localizedDescription, privacy: .public)")
        return nil
      }
      guard let buffer = request.results?.first?.pixelBuffer else { return nil }
      CVPixelBufferLockBaseAddress(buffer, .readOnly)
      defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
      guard let base = CVPixelBufferGetBaseAddress(buffer) else { return nil }
      let (width, height, stride) = (CVPixelBufferGetWidth(buffer), CVPixelBufferGetHeight(buffer), CVPixelBufferGetBytesPerRow(buffer))
      var values: [UInt8] = []
      values.reserveCapacity(width * height)
      for y in 0..<height { values.append(contentsOf: UnsafeRawBufferPointer(start: base + y * stride, count: width)) }
      return PeopleMask(width: width, height: height, values: values)
    #endif
  }

  /// The faces with their landmarks. The boxes come first and by themselves:
  /// only that request says which way a head is turned, and the landmarks
  /// keep what it said. Asked for landmarks alone, Vision has no pitch.
  private static func find(_ handler: VNImageRequestHandler) -> [VNFaceObservation]? {
    #if targetEnvironment(simulator)
      return marks(handler, nil)
    #else
      let request = VNDetectFaceRectanglesRequest()
      do {
        try handler.perform([request])
      } catch {
        log.error("Looking for faces failed: \(error.localizedDescription, privacy: .public)")
        return nil
      }
      let seen = request.results ?? []
      return seen.isEmpty ? [] : marks(handler, seen)
    #endif
  }

  /// The landmarks of the faces seen, or of any it finds itself.
  private static func marks(_ handler: VNImageRequestHandler, _ seen: [VNFaceObservation]?) -> [VNFaceObservation]? {
    let request = VNDetectFaceLandmarksRequest()
    request.inputFaceObservations = seen
    useProcessorInSimulator(request)
    do {
      try handler.perform([request])
    } catch {
      log.error("Looking for faces failed: \(error.localizedDescription, privacy: .public)")
      return nil
    }
    return request.results ?? []
  }

  /// Vision measures from the bottom left, the booth from the top left.
  private static func box(_ seen: VNFaceObservation) -> Crop {
    let b = seen.boundingBox
    return Crop(x: b.minX, y: 1 - b.maxY, width: b.width, height: b.height)
  }

  /// A point Vision has no answer for, or puts outside the face, is where it
  /// sits on most faces, so everyone found gets their crown.
  private static func face(_ seen: VNFaceObservation) -> Face {
    let b = seen.boundingBox
    func middle(_ regions: VNFaceLandmarkRegion2D?..., typically: FacePoint) -> FacePoint {
      for case let points? in regions.map({ $0?.normalizedPoints }) where !points.isEmpty {
        let x = points.reduce(0) { $0 + $1.x } / Double(points.count)
        let y = 1 - points.reduce(0) { $0 + $1.y } / Double(points.count)
        if (0...1).contains(x), (0...1).contains(y) { return FacePoint(x: b.minX + x * b.width, y: 1 - b.maxY + y * b.height) }
      }
      return FacePoint(x: b.minX + typically.x * b.width, y: 1 - b.maxY + typically.y * b.height)
    }
    #if targetEnvironment(simulator)
      // Its processor-only models drift further off with every call, to 1e27 within a minute; the boxes hold.
      let marks: VNFaceLandmarks2D? = nil
    #else
      let marks = seen.landmarks
    #endif
    var face = Face(
      box: box(seen),
      eyes: (middle(marks?.leftPupil, marks?.leftEye, typically: FacePoint(x: 0.3, y: 0.42)), middle(marks?.rightPupil, marks?.rightEye, typically: FacePoint(x: 0.7, y: 0.42))),
      nose: middle(marks?.nose, marks?.noseCrest, typically: FacePoint(x: 0.5, y: 0.6)),
      mouth: middle(marks?.outerLips, typically: FacePoint(x: 0.5, y: 0.79)),
      score: Double(seen.confidence))
    #if !targetEnvironment(simulator)
      face.turn = turn(seen)
    #endif
    return face
  }

  /// Which way the head faces, for the 3D props. Vision gives radians.
  private static func turn(_ seen: VNFaceObservation) -> Turn? {
    guard let yaw = seen.yaw?.doubleValue, let pitch = seen.pitch?.doubleValue, yaw.isFinite, pitch.isFinite else { return nil }
    return Turn(yaw: yaw * 180 / .pi, pitch: pitch * 180 / .pi)
  }
}

/// Reads the QR codes in a live frame, for the one on a guest's invitation.
nonisolated enum CodeReader {
  @concurrent static func codes(in frame: CameraFrame) async -> [String] {
    let request = VNDetectBarcodesRequest()
    #if targetEnvironment(simulator)
      // The newer readers find nothing on its processor.
      request.revision = VNDetectBarcodesRequestRevision2
    #endif
    request.symbologies = [.qr]
    useProcessorInSimulator(request)
    try? VNImageRequestHandler(cvPixelBuffer: frame.buffer, orientation: .up).perform([request])
    return (request.results ?? []).compactMap(\.payloadStringValue)
  }
}

/// Vision's models want hardware the simulator does not have.
private nonisolated func useProcessorInSimulator(_ request: VNRequest) {
  #if targetEnvironment(simulator)
    for (stage, devices) in (try? request.supportedComputeStageDevices) ?? [:] {
      if let cpu = devices.first(where: { if case .cpu = $0 { true } else { false } }) { request.setComputeDevice(cpu, for: stage) }
    }
  #endif
}

/// The faces in the live picture, followed from frame to frame.
@Observable
final class FaceFollower {
  private(set) var faces: [TrackedFace] = []
  @ObservationIgnored private var tracker = FaceTracker()
  @ObservationIgnored private var at = 0.0

  /// Heads do not change, so they are looked at this often and not in every frame.
  private static let measureEvery = 0.25

  /// Whether the faces followed are still the guests in front of the camera.
  private var isFresh: Bool { ProcessInfo.processInfo.systemUptime - at < 1 }

  /// A photo's faces in the seats of the guests followed there, so a mix of props prints as it was posed in.
  func seated(_ found: [Face]) -> [Face] { (isFresh ? tracker : FaceTracker()).seated(found) }

  /// Follows until cancelled, about twenty times a second or as fast as Vision goes.
  func follow(_ hub: FrameHub) async {
    var seen = -1
    var measured = 0.0
    // One follower for every screen, so a prop stays on as the viewfinder grows from one to the next. Faces from a while ago do not.
    if !isFresh { stop() }
    while !Task.isCancelled {
      if let frame = hub.current, frame.number != seen {
        seen = frame.number
        let now = ProcessInfo.processInfo.systemUptime
        let measuring = now - measured >= Self.measureEvery
        if measuring { measured = now }
        let found = await FaceFinder.faces(in: frame, heads: measuring) ?? []
        if Task.isCancelled { break }
        at = ProcessInfo.processInfo.systemUptime
        tracker.update(found, now: at * 1000)
        if faces != tracker.faces { faces = tracker.faces }
      }
      try? await Task.sleep(for: .milliseconds(15))
    }
  }

  func stop() {
    tracker.reset()
    faces = []
  }
}
