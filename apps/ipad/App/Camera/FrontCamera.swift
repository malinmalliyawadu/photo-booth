@preconcurrency import AVFoundation
import BoothKit

/// The iPad's front camera. Everything here happens on `queue`; the frames
/// arrive on `frames`.
nonisolated final class FrontCamera: NSObject, CameraEngine, @unchecked Sendable {
  let hub = FrameHub()
  private let queue = DispatchQueue(label: "photo.booth.camera")
  private let frames = DispatchQueue(label: "photo.booth.frames", qos: .userInteractive)

  // Only touched on `queue`.
  private var session: AVCaptureSession?
  private var photoOutput = AVCapturePhotoOutput()
  private var videoOutput = AVCaptureVideoDataOutput()
  private var rotation: AVCaptureDevice.RotationCoordinator?
  private var watching: NSKeyValueObservation?
  private var observers: [any NSObjectProtocol] = []
  private var taking: [Int64: PhotoTaker] = [:]
  private var continuation: AsyncThrowingStream<CameraEvent, any Error>.Continuation?

  // Only touched on `frames`.
  private var framing: Extent?

  func events() -> AsyncThrowingStream<CameraEvent, any Error> {
    AsyncThrowingStream { continuation in
      continuation.onTermination = { [self] _ in queue.async { self.close() } }
      Task { [self] in
        guard await AVCaptureDevice.requestAccess(for: .video) else {
          continuation.finish(throwing: CameraFailure("Booth is not allowed to use the camera: Settings › Apps › Booth › Camera"))
          return
        }
        queue.async {
          do { try self.open(continuation) } catch { continuation.finish(throwing: error) }
        }
      }
    }
  }

  private func open(_ continuation: AsyncThrowingStream<CameraEvent, any Error>.Continuation) throws {
    close()
    // The plain "Front Camera", which frames a group as the props and layouts were tried with.
    guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .front) ?? AVCaptureDevice.default(.builtInUltraWideCamera, for: .video, position: .front)
    else { throw CameraFailure("No front camera found") }

    // Center Stage would pan and zoom while the guests pose, so the photo would not be what they lined up.
    AVCaptureDevice.centerStageControlMode = .app
    AVCaptureDevice.isCenterStageEnabled = false

    let session = AVCaptureSession()
    let photoOutput = AVCapturePhotoOutput()
    let videoOutput = AVCaptureVideoDataOutput()
    session.beginConfiguration()
    session.sessionPreset = .photo
    // The compositor and the looks work in sRGB.
    session.automaticallyConfiguresCaptureDeviceForWideColor = false
    let input = try AVCaptureDeviceInput(device: device)
    guard session.canAddInput(input), session.canAddOutput(photoOutput), session.canAddOutput(videoOutput) else {
      throw CameraFailure("The front camera would not open")
    }
    session.addInput(input)
    session.addOutput(photoOutput)
    session.addOutput(videoOutput)
    videoOutput.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
    videoOutput.alwaysDiscardsLateVideoFrames = true
    videoOutput.setSampleBufferDelegate(self, queue: frames)
    session.commitConfiguration()

    try device.lockForConfiguration()
    if device.activeFormat.supportedColorSpaces.contains(.sRGB) { device.activeColorSpace = .sRGB }
    device.unlockForConfiguration()

    let largest = device.activeFormat.supportedMaxPhotoDimensions.max { Int($0.width) * Int($0.height) < Int($1.width) * Int($1.height) }
    if let largest { photoOutput.maxPhotoDimensions = largest }
    // The next photo of a burst can be taken while the last is developed.
    if photoOutput.isResponsiveCaptureSupported { photoOutput.isResponsiveCaptureEnabled = true }

    for output in [photoOutput, videoOutput] {
      guard let connection = output.connection(with: .video), connection.isVideoMirroringSupported else { continue }
      connection.automaticallyAdjustsVideoMirroring = false
      connection.isVideoMirrored = false
    }

    self.session = session
    self.photoOutput = photoOutput
    self.videoOutput = videoOutput
    self.continuation = continuation
    let rotation = AVCaptureDevice.RotationCoordinator(device: device, previewLayer: nil)
    self.rotation = rotation
    watching = rotation.observe(\.videoRotationAngleForHorizonLevelCapture) { [weak self] _, _ in
      guard let self else { return }
      queue.async { self.turn() }
    }
    turn()

    let center = NotificationCenter.default
    let on = { (name: Notification.Name, act: @escaping @Sendable (Notification) -> Void) in
      self.observers.append(center.addObserver(forName: name, object: session, queue: nil, using: act))
    }
    on(AVCaptureSession.wasInterruptedNotification) { _ in continuation.yield(.interrupted) }
    on(AVCaptureSession.interruptionEndedNotification) { _ in continuation.yield(.resumed) }
    on(AVCaptureSession.runtimeErrorNotification) { note in
      let why = (note.userInfo?[AVCaptureSessionErrorKey] as? any Error)?.localizedDescription ?? "unknown"
      continuation.finish(throwing: CameraFailure("The camera stopped (\(why)); reopening it"))
    }

    session.startRunning()
    let size = largest.map { Extent(width: Double($0.width), height: Double($0.height)) } ?? Extent(width: 0, height: 0)
    continuation.yield(.opened(name: device.localizedName, photo: size))
  }

  /// Keeps the frames and the photos level as the iPad is turned.
  private func turn() {
    guard let angle = rotation?.videoRotationAngleForHorizonLevelCapture else { return }
    for output in [photoOutput, videoOutput] {
      if let connection = output.connection(with: .video), connection.isVideoRotationAngleSupported(angle) { connection.videoRotationAngle = angle }
    }
  }

  private func close() {
    observers.forEach(NotificationCenter.default.removeObserver)
    observers = []
    watching = nil
    rotation = nil
    continuation = nil
    session?.stopRunning()
    session = nil
    taking.values.forEach { $0.fail(CameraFailure("The camera closed")) }
    taking = [:]
    frames.async { self.framing = nil }
    hub.clear()
  }

  func settle() async {
    let deadline = ContinuousClock.now + .milliseconds(300)
    while ContinuousClock.now < deadline {
      let adjusting = await withCheckedContinuation { continuation in
        queue.async { continuation.resume(returning: self.rotation?.device?.isAdjustingExposure ?? false) }
      }
      guard adjusting else { return }
      try? await Task.sleep(for: .milliseconds(20))
    }
  }

  func photo(exposed: @escaping @Sendable () -> Void) async throws -> Data {
    try await withCheckedThrowingContinuation { continuation in
      queue.async {
        guard let session = self.session, session.isRunning, !session.isInterrupted else {
          continuation.resume(throwing: CameraFailure("the camera has no picture"))
          return
        }
        let settings = AVCapturePhotoSettings(format: [AVVideoCodecKey: AVVideoCodecType.jpeg])
        settings.maxPhotoDimensions = self.photoOutput.maxPhotoDimensions
        // The booth has its own shutter, which the attendant can switch off.
        if self.photoOutput.isShutterSoundSuppressionSupported { settings.isShutterSoundSuppressionEnabled = true }
        let id = settings.uniqueID
        let taker = PhotoTaker(continuation, exposed: exposed) { self.queue.async { self.taking[id] = nil } }
        self.taking[id] = taker
        self.photoOutput.capturePhoto(with: settings, delegate: taker)
        self.queue.asyncAfter(deadline: .now() + 5) { taker.fail(CameraFailure("the camera did not answer")) }
      }
    }
  }
}

extension FrontCamera: AVCaptureVideoDataOutputSampleBufferDelegate {
  nonisolated func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
    guard let buffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
    hub.publish(buffer)
    let size = Extent(width: Double(CVPixelBufferGetWidth(buffer)), height: Double(CVPixelBufferGetHeight(buffer)))
    guard size != framing else { return }
    framing = size
    queue.async { self.continuation?.yield(.framing(size)) }
  }
}

/// Waits for one photo, and answers once whichever way it goes.
private nonisolated final class PhotoTaker: NSObject, AVCapturePhotoCaptureDelegate, @unchecked Sendable {
  private let lock = NSLock()
  private var continuation: CheckedContinuation<Data, any Error>?
  private let exposed: @Sendable () -> Void
  private let done: @Sendable () -> Void

  init(_ continuation: CheckedContinuation<Data, any Error>, exposed: @escaping @Sendable () -> Void, done: @escaping @Sendable () -> Void) {
    self.continuation = continuation
    self.exposed = exposed
    self.done = done
  }

  func fail(_ error: any Error) { finish(.failure(error)) }

  private func finish(_ result: Result<Data, any Error>) {
    let waiting = lock.withLock {
      defer { continuation = nil }
      return continuation
    }
    guard let waiting else { return }
    waiting.resume(with: result)
    done()
  }

  func photoOutput(_ output: AVCapturePhotoOutput, didCapturePhotoFor resolvedSettings: AVCaptureResolvedPhotoSettings) { exposed() }

  func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: (any Error)?) {
    if let error { return fail(error) }
    guard let data = photo.fileDataRepresentation() else { return fail(CameraFailure("could not encode the photo")) }
    finish(.success(data))
  }

  func photoOutput(_ output: AVCapturePhotoOutput, didFinishCaptureFor resolvedSettings: AVCaptureResolvedPhotoSettings, error: (any Error)?) {
    if let error { fail(error) }
  }
}
