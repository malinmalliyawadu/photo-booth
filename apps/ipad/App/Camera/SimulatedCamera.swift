#if targetEnvironment(simulator)
  import BoothKit
  import CoreImage
  import CoreVideo
  import UIKit

  /// The simulator has no camera, so this one shows a still, drifting a
  /// little: the photo at `BOOTH_CAMERA_PHOTO` on the Mac, or a plain card.
  nonisolated final class SimulatedCamera: CameraEngine, @unchecked Sendable {
    let hub = FrameHub()
    private let still: CIImage
    private let name: String
    private let context = CIContext()

    init() {
      if let path = ProcessInfo.processInfo.environment["BOOTH_CAMERA_PHOTO"],
        let photo = CIImage(contentsOf: URL(fileURLWithPath: path), options: [.applyOrientationProperty: true])
      {
        still = photo
        name = "Simulated camera"
      } else {
        let card = CGRect(x: 0, y: 0, width: 1600, height: 1200)
        still = CIFilter(
          name: "CILinearGradient",
          parameters: [
            "inputPoint0": CIVector(x: 0, y: 0), "inputPoint1": CIVector(x: 1600, y: 1200),
            "inputColor0": CIColor(red: 0.16, green: 0.2, blue: 0.32), "inputColor1": CIColor(red: 0.75, green: 0.55, blue: 0.45),
          ])!.outputImage!.cropped(to: card)
        name = "Simulated camera (a plain card)"
      }
    }

    func events() -> AsyncThrowingStream<CameraEvent, any Error> {
      AsyncThrowingStream { continuation in
        let task = Task.detached { [self] in
          let photo = still.extent
          let size = Extent(width: 1440, height: (1440 * photo.height / photo.width).rounded())
          continuation.yield(.opened(name: name, photo: Extent(width: photo.width, height: photo.height)))
          continuation.yield(.framing(size))
          var tick = 0.0
          while !Task.isCancelled {
            if let buffer = frame(size, shift: 6 * sin(tick / 12)) { hub.publish(buffer) }
            tick += 1
            try? await Task.sleep(for: .milliseconds(66))
          }
          hub.clear()
        }
        continuation.onTermination = { _ in task.cancel() }
      }
    }

    private func frame(_ size: Extent, shift: Double) -> CVPixelBuffer? {
      var buffer: CVPixelBuffer?
      let attributes = [kCVPixelBufferIOSurfacePropertiesKey: [:], kCVPixelBufferMetalCompatibilityKey: true] as CFDictionary
      CVPixelBufferCreate(nil, Int(size.width), Int(size.height), kCVPixelFormatType_32BGRA, attributes, &buffer)
      guard let buffer else { return nil }
      let scale = size.width / still.extent.width
      let image = still.clampedToExtent().transformed(by: CGAffineTransform(scaleX: scale, y: scale).translatedBy(x: shift, y: 0))
      context.render(image, to: buffer, bounds: CGRect(x: 0, y: 0, width: size.width, height: size.height), colorSpace: CGColorSpace(name: CGColorSpace.sRGB))
      return buffer
    }

    func settle() async {}

    func photo(exposed: @escaping @Sendable () -> Void) async throws -> Data {
      try await Task.sleep(for: .milliseconds(120))
      exposed()
      guard let sRGB = CGColorSpace(name: CGColorSpace.sRGB), let jpeg = context.jpegRepresentation(of: still, colorSpace: sRGB) else {
        throw CameraFailure("could not encode the photo")
      }
      return jpeg
    }
  }
#endif
