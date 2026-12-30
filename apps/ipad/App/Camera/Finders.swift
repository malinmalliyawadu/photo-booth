import BoothKit
import ImageIO
import Vision
import os

/// Finds the faces for the props, live and in each photo taken, with
/// Apple's Vision. It finds a face from about 4% of the frame's width up,
/// which is a group a couple of metres away, and gives the box, the eyes,
/// the nose and the mouth that `placeProp` needs.
nonisolated enum FaceFinder {
  private static let log = Logger(subsystem: "photo.booth", category: "faces")

  /// The faces in a live frame; nil when Vision fails, which costs the props and nothing else.
  @concurrent static func faces(in frame: CameraFrame) async -> [Face]? {
    find(VNImageRequestHandler(cvPixelBuffer: frame.buffer, orientation: .up))
  }

  /// The faces in a photo, as fractions of it the right way up.
  @concurrent static func faces(inJPEG data: Data) async -> [Face]? {
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 1600,
    ]
    guard let source = CGImageSourceCreateWithData(data as CFData, nil), let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }
    return find(VNImageRequestHandler(cgImage: image, orientation: .up))
  }

  private static func find(_ handler: VNImageRequestHandler) -> [Face]? {
    let request = VNDetectFaceLandmarksRequest()
    useProcessorInSimulator(request)
    do {
      try handler.perform([request])
    } catch {
      log.error("Looking for faces failed: \(error.localizedDescription, privacy: .public)")
      return nil
    }
    return chosenFaces((request.results ?? []).map(face))
  }

  /// Vision measures from the bottom left, the booth from the top left. A
  /// point Vision has no answer for, or puts outside the face, is where it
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
    return Face(
      box: Crop(x: b.minX, y: 1 - b.maxY, width: b.width, height: b.height),
      eyes: (middle(marks?.leftPupil, marks?.leftEye, typically: FacePoint(x: 0.3, y: 0.42)), middle(marks?.rightPupil, marks?.rightEye, typically: FacePoint(x: 0.7, y: 0.42))),
      nose: middle(marks?.nose, marks?.noseCrest, typically: FacePoint(x: 0.5, y: 0.6)),
      mouth: middle(marks?.outerLips, typically: FacePoint(x: 0.5, y: 0.79)),
      score: Double(seen.confidence))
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

  /// Follows until cancelled, about twenty times a second or as fast as Vision goes.
  func follow(_ hub: FrameHub) async {
    var seen = -1
    // One follower for every screen, so a prop stays on as the viewfinder grows from one to the next. Faces from a while ago do not.
    if ProcessInfo.processInfo.systemUptime - at > 1 { stop() }
    while !Task.isCancelled {
      if let frame = hub.current, frame.number != seen {
        seen = frame.number
        let found = await FaceFinder.faces(in: frame) ?? []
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
