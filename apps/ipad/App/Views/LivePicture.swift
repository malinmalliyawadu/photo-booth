import BoothKit
import CoreImage
import Metal
import QuartzCore
import SwiftUI

/// The live camera, mirrored, cropped and in a look. Drawn from the same
/// frames the faces are found in, so the props sit on the picture they were
/// placed for.
struct LivePicture: UIViewRepresentable {
  let hub: FrameHub
  let crop: Crop
  var look = Look.unchanged
  /// Draws one frame in this many: a picture that is only a blur needs few.
  var every = 1

  func makeUIView(context: Context) -> LiveView { LiveView(hub: hub, every: every) }

  func updateUIView(_ view: LiveView, context: Context) { view.show(crop, look.steps) }

  static func dismantleUIView(_ view: LiveView, coordinator: ()) { view.stop() }
}

/// The view only holds the layer and says how big it is. The frames go from
/// the camera to the screen without the main thread, so neither holds the
/// other up.
final class LiveView: UIView {
  override class var layerClass: AnyClass { CAMetalLayer.self }

  private let painter: LivePainter
  private let hub: FrameHub
  private var settling: Task<Void, Never>?
  private var sized = CGSize.zero

  init(hub: FrameHub, every: Int) {
    self.hub = hub
    painter = LivePainter(hub: hub, every: every)
    super.init(frame: .zero)
    isUserInteractionEnabled = false
    isOpaque = true
    backgroundColor = .black
    isAccessibilityElement = false
    painter.attach(layer as! CAMetalLayer)
    hub.watch(painter)
  }

  @available(*, unavailable) required init(coder: NSCoder) { fatalError("not from a nib") }

  func show(_ crop: Crop, _ steps: [LookStep]) { painter.show(crop, steps) }

  func stop() {
    settling?.cancel()
    hub.unwatch(painter)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    guard bounds.width > 0, bounds.height > 0, bounds.size != sized else { return }
    settling?.cancel()
    if sized == .zero { return resize() }
    // While the viewfinder grows from one screen to the next the layer stretches the picture it has:
    // new buffers at every step of the way would cost more than they show.
    settling = Task {
      try? await Task.sleep(for: .milliseconds(120))
      if !Task.isCancelled { resize() }
    }
  }

  private func resize() {
    sized = bounds.size
    let scale = traitCollection.displayScale
    painter.resize(CGSize(width: bounds.width * scale, height: bounds.height * scale))
  }
}

/// Draws the camera's frames into a layer, on a queue of its own.
nonisolated final class LivePainter: @unchecked Sendable {
  /// One of each for every picture: making them takes longer than a frame.
  private static let device = MTLCreateSystemDefaultDevice()
  private static let commands = device?.makeCommandQueue()
  /// No colour management: the frames are sRGB already, and the looks are sums on sRGB values.
  private static let images = commands.map { CIContext(mtlCommandQueue: $0, options: [.workingColorSpace: NSNull(), .cacheIntermediates: false]) }

  /// Before the first guest, so the first screen does not wait for them.
  static func warmUp() { _ = images }

  private let hub: FrameHub
  private let every: Int
  private let queue = DispatchQueue(label: "photo.booth.live", qos: .userInteractive)

  // Only touched on `queue`.
  private var layer: CAMetalLayer?
  private var crop = Crop.full
  private var steps: [LookStep] = []
  private var size = CGSize.zero
  private var drawn = -1
  private var stale = true

  init(hub: FrameHub, every: Int) {
    self.hub = hub
    self.every = every
  }

  @MainActor func attach(_ layer: CAMetalLayer) {
    layer.device = Self.device
    layer.pixelFormat = .bgra8Unorm
    layer.framebufferOnly = false
    layer.contentsGravity = .resize
    // Better a frame late than a queue waiting for a buffer that is not coming.
    layer.allowsNextDrawableTimeout = true
    nonisolated(unsafe) let layer = layer
    queue.async { self.layer = layer }
  }

  func show(_ crop: Crop, _ steps: [LookStep]) {
    queue.async {
      guard crop != self.crop || steps != self.steps else { return }
      (self.crop, self.steps, self.stale) = (crop, steps, true)
      self.draw()
    }
  }

  func resize(_ size: CGSize) {
    queue.async {
      (self.size, self.stale) = (size, true)
      self.draw()
    }
  }

  /// From the camera, with each new frame.
  func frameCame() { queue.async { self.draw() } }

  private func draw() {
    guard let layer, let images = Self.images, let frame = hub.current, size.width > 0 else { return }
    // Frames that queued up while one was being drawn are one frame: the latest.
    guard stale || frame.number >= drawn + every else { return }
    // No more pixels than the camera has for this crop; the layer stretches them for nothing.
    let sharp = min(1, max(crop.width * frame.size.width / size.width, crop.height * frame.size.height / size.height))
    let target = CGSize(width: max(1, (size.width * sharp).rounded()), height: max(1, (size.height * sharp).rounded()))
    if layer.drawableSize != target { layer.drawableSize = target }
    guard let buffer = Self.commands?.makeCommandBuffer(), let drawable = layer.nextDrawable() else { return }
    (drawn, stale) = (frame.number, false)
    let destination = CIRenderDestination(mtlTexture: drawable.texture, commandBuffer: buffer)
    destination.colorSpace = nil
    _ = try? images.startTask(toRender: picture(frame, target), from: CGRect(origin: .zero, size: target), to: destination, at: .zero)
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
