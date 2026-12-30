import BoothKit
import CoreImage
import MetalKit
import SwiftUI

/// The live camera, mirrored, cropped and in a look. Drawn from the same
/// frames the faces are found in, so the props sit on the picture they were
/// placed for.
struct LivePicture: UIViewRepresentable {
  let hub: FrameHub
  let crop: Crop
  var look = Look.unchanged

  func makeUIView(context: Context) -> LiveView { LiveView(hub: hub) }

  func updateUIView(_ view: LiveView, context: Context) {
    view.crop = crop
    view.steps = look.steps
  }

  static func dismantleUIView(_ view: LiveView, coordinator: ()) { view.isPaused = true }
}

final class LiveView: MTKView {
  var crop = Crop.full { didSet { if crop != oldValue { drawn = -1 } } }
  var steps: [LookStep] = [] { didSet { if steps != oldValue { drawn = -1 } } }

  private let hub: FrameHub
  private let commands: (any MTLCommandQueue)?
  private let images: CIContext?
  private var drawn = -1

  init(hub: FrameHub) {
    self.hub = hub
    let device = MTLCreateSystemDefaultDevice()
    commands = device?.makeCommandQueue()
    // No colour management: the frames are sRGB already, and the looks are sums on sRGB values.
    images = commands.map { CIContext(mtlCommandQueue: $0, options: [.workingColorSpace: NSNull(), .cacheIntermediates: false]) }
    super.init(frame: .zero, device: device)
    framebufferOnly = false
    colorPixelFormat = .bgra8Unorm
    preferredFramesPerSecond = 30
    isUserInteractionEnabled = false
    isOpaque = true
    backgroundColor = .black
    isAccessibilityElement = false
  }

  @available(*, unavailable) required init(coder: NSCoder) { fatalError("not from a nib") }

  override func layoutSubviews() {
    super.layoutSubviews()
    drawn = -1
  }

  override func draw(_ rect: CGRect) {
    guard let frame = hub.current, frame.number != drawn, let images, let buffer = commands?.makeCommandBuffer(), let drawable = currentDrawable else { return }
    drawn = frame.number
    let size = CGSize(width: drawable.texture.width, height: drawable.texture.height)
    let image = picture(frame, size)
    let destination = CIRenderDestination(mtlTexture: drawable.texture, commandBuffer: buffer)
    destination.colorSpace = nil
    _ = try? images.startTask(toRender: image, from: CGRect(origin: .zero, size: size), to: destination, at: .zero)
    buffer.present(drawable)
    buffer.commit()
  }

  private func picture(_ frame: CameraFrame, _ size: CGSize) -> CIImage {
    let (w, h) = (frame.size.width, frame.size.height)
    // Core Image measures from the bottom.
    let origin = CGPoint(x: crop.x * w, y: (1 - crop.y - crop.height) * h)
    let place = CGAffineTransform(translationX: -origin.x, y: -origin.y)
      .concatenating(CGAffineTransform(scaleX: -size.width / (crop.width * w), y: size.height / (crop.height * h)))
      .concatenating(CGAffineTransform(translationX: size.width, y: 0))
    return Looks.apply(steps, to: CIImage(cvPixelBuffer: frame.buffer, options: [.colorSpace: NSNull()]).transformed(by: place))
  }
}
