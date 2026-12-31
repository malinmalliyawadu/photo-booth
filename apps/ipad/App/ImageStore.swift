import BoothKit
import ImageIO
import SwiftUI

/// The booth's pictures, decoded at screen size and kept for the evening.
/// Everything under `/media` is immutable, so a URL is never fetched twice
/// while it is in memory.
final class ImageStore {
  private let cache = NSCache<NSString, UIImage>()
  private var loading: [NSString: Task<UIImage?, Never>] = [:]
  private let session: URLSession
  /// The longest side a picture is decoded at.
  enum Size: Int {
    /// A swatch, made from the screen's.
    case swatch = 480
    /// A print filling an iPad.
    case screen = 1800
    /// For looking closely: all a 12-megapixel camera has.
    case detailed = 4096
  }

  init() {
    cache.totalCostLimit = 300 << 20
    let configuration = URLSessionConfiguration.default
    configuration.timeoutIntervalForRequest = 15
    session = URLSession(configuration: configuration)
  }

  func cached(_ url: URL, look: Look = .unchanged, size: Size = .screen) -> UIImage? { cache.object(forKey: key(url, look, size)) }

  /// The picture in a look; the plain one is fetched once and each look made from it.
  func image(_ url: URL, look: Look = .unchanged, size: Size = .screen) async -> UIImage? {
    if look == .unchanged { return await plain(url, size) }
    return await once(key(url, look, size)) { [self] in
      guard let plain = await plain(url, size)?.cgImage else { return nil }
      return await Self.apply(look, to: plain)
    }
  }

  private func plain(_ url: URL, _ size: Size) async -> UIImage? {
    await once(key(url, .unchanged, size)) { [self] in
      guard size == .swatch else { return await Self.load(url, session, longest: size.rawValue) }
      return if let whole = await plain(url, .screen) { await Self.shrink(whole, longest: size.rawValue) } else { nil }
    }
  }

  /// Made once however many ask at the same moment: a glow is the same photo twice, at up to 48 MB.
  private func once(_ name: NSString, _ make: @escaping () async -> UIImage?) async -> UIImage? {
    if let image = cache.object(forKey: name) { return image }
    if let task = loading[name] { return await task.value }
    let task = Task { await make() }
    loading[name] = task
    let image = await task.value
    loading[name] = nil
    if let image { keep(image, name) }
    return image
  }

  private func key(_ url: URL, _ look: Look, _ size: Size) -> NSString { "\(look.hashValue) \(size.rawValue) \(url.absoluteString)" as NSString }

  private func keep(_ image: UIImage, _ key: NSString) { cache.setObject(image, forKey: key, cost: Int(image.size.width * image.size.height * 4)) }

  @concurrent private static func apply(_ look: Look, to image: CGImage) async -> UIImage? { Looks.apply(look, to: image).map(ready) }

  @concurrent private static func shrink(_ image: UIImage, longest: Int) async -> UIImage? {
    let scale = min(1, Double(longest) / max(image.size.width, image.size.height))
    return image.preparingThumbnail(of: CGSize(width: image.size.width * scale, height: image.size.height * scale))
  }

  /// Decoded into what the screen draws, here and not on the main thread at the moment it is shown.
  private nonisolated static func ready(_ image: CGImage) -> UIImage {
    let image = UIImage(cgImage: image)
    return image.preparingForDisplay() ?? image
  }

  @concurrent private static func load(_ url: URL, _ session: URLSession, longest: Int) async -> UIImage? {
    guard let (data, response) = try? await session.data(from: url), (response as? HTTPURLResponse)?.statusCode == 200,
      let source = CGImageSourceCreateWithData(data as CFData, nil)
    else { return nil }
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceShouldCacheImmediately: true,
      kCGImageSourceThumbnailMaxPixelSize: longest,
    ]
    return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary).map(ready)
  }
}

/// A picture from the booth, stretched to its frame, or cropped to cover it.
struct BoothImage: View {
  let path: String
  var look = Look.unchanged
  var covers = false
  @Environment(KioskModel.self) private var model
  @Environment(\.pictureSize) private var size
  @State private var loaded: (path: String, image: UIImage)?

  private struct Wanted: Equatable { let url: URL?, look: Look, size: ImageStore.Size }

  var body: some View {
    let url = model.client?.url(path)
    // Until a new look is ready the photo stays in the old one, rather than blinking.
    let image = url.flatMap { model.images.cached($0, look: look, size: size) ?? model.images.cached($0, look: look) } ?? (loaded?.path == path ? loaded?.image : nil)
    Color.clear
      .overlay {
        if let image {
          if covers { Image(uiImage: image).resizable().scaledToFill() } else { Image(uiImage: image).resizable() }
        }
      }
      .clipped()
      .task(id: Wanted(url: url, look: look, size: size)) {
        guard let url else { return }
        // A blip on the Wi-Fi must not leave a hole in the print.
        while !Task.isCancelled {
          if let image = await model.images.image(url, look: look, size: size) {
            loaded = (path, image)
            return
          }
          try? await Task.sleep(for: .seconds(2))
        }
      }
  }
}
