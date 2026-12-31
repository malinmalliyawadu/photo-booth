import AVFoundation
import BoothKit
import Synchronization

/// A frame from the live camera, upright and unmirrored. The buffer is
/// written once, by the camera, before anyone else sees it.
nonisolated struct CameraFrame: @unchecked Sendable {
  let buffer: CVPixelBuffer
  let number: Int
  var size: Extent { Extent(width: Double(CVPixelBufferGetWidth(buffer)), height: Double(CVPixelBufferGetHeight(buffer))) }
}

/// The latest frame. The preview, the face finder and the code reader each
/// take it when they are ready for one, so a slow reader holds nobody up.
nonisolated final class FrameHub: Sendable {
  private let latest = Mutex<(frame: CameraFrame?, count: Int)>((nil, 0))
  private let watchers = Mutex<[ObjectIdentifier: LivePainter]>([:])

  var current: CameraFrame? { latest.withLock { $0.frame } }

  func publish(_ buffer: CVPixelBuffer) {
    let next = UncheckedBuffer(buffer: buffer)
    latest.withLock {
      $0.count += 1
      $0.frame = CameraFrame(buffer: next.buffer, number: $0.count)
    }
    watchers.withLock { Array($0.values) }.forEach { $0.frameCame() }
  }

  /// Tells a live picture of each frame as it comes, until it is unwatched.
  func watch(_ painter: LivePainter) { watchers.withLock { $0[ObjectIdentifier(painter)] = painter } }
  func unwatch(_ painter: LivePainter) { watchers.withLock { $0[ObjectIdentifier(painter)] = nil } }

  func clear() { latest.withLock { $0.frame = nil } }

  private struct UncheckedBuffer: @unchecked Sendable { let buffer: CVPixelBuffer }
}

nonisolated enum CameraEvent: Sendable {
  /// Open, and what it is: the name and the size of its photos.
  case opened(name: String, photo: Extent)
  /// The live frames' size, which changes when the iPad is turned.
  case framing(Extent)
  /// Another app, a call or a locked screen has it.
  case interrupted
  case resumed
}

nonisolated struct CameraFailure: LocalizedError {
  let errorDescription: String?
  init(_ description: String) { errorDescription = description }
}

/// Something with a front camera's picture. `run` holds it open and says
/// how it is getting on until it fails or is cancelled.
nonisolated protocol CameraEngine: AnyObject, Sendable {
  var hub: FrameHub { get }
  func events() -> AsyncThrowingStream<CameraEvent, any Error>
  /// A full-size photo as a JPEG, the right way up when its EXIF is read, never mirrored.
  /// `exposed` is called as soon as it is taken, before it is developed.
  func photo(exposed: @escaping @Sendable () -> Void) async throws -> Data
  /// Waits for the exposure to settle after the light changed, but never long.
  func settle() async
}
