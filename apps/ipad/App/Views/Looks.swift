import BoothKit
import CoreImage
import UIKit

/// A look on pixels: `LookStep`s one after another on sRGB values, clamped
/// after each, which is what CSS filters do on the web kiosk and what the
/// compositor does on the print.
nonisolated enum Looks {
  /// No colour management: everything here is sRGB already.
  private static let context = CIContext(options: [.workingColorSpace: NSNull(), .cacheIntermediates: false])

  static func apply(_ steps: [LookStep], to image: CIImage) -> CIImage {
    steps.reduce(image) { image, step in
      let m = step.matrix
      return image.applyingFilter(
        "CIColorMatrix",
        parameters: [
          "inputRVector": CIVector(x: m[0], y: m[1], z: m[2], w: 0), "inputGVector": CIVector(x: m[3], y: m[4], z: m[5], w: 0),
          "inputBVector": CIVector(x: m[6], y: m[7], z: m[8], w: 0), "inputBiasVector": CIVector(x: step.add, y: step.add, z: step.add, w: 0),
        ]
      ).applyingFilter("CIColorClamp")
    }
  }

  static func apply(_ look: Look, to image: CGImage) -> CGImage? {
    let steps = look.steps
    if steps.isEmpty { return image }
    let out = apply(steps, to: CIImage(cgImage: image, options: [.colorSpace: NSNull()]))
    return context.createCGImage(out, from: out.extent, format: .RGBA8, colorSpace: CGColorSpace(name: CGColorSpace.sRGB))
  }
}

/// The props' and pose ideas' pictures, rasterised from the web's own artwork by `pnpm ipad:assets`.
enum Artwork {
  private struct Key: Hashable { let prop: String, look: Look }
  private static var worn: [Key: UIImage] = [:]

  static func pose(_ id: String) -> UIImage? { UIImage(named: "pose-\(id).png") }

  /// A prop in a look, as the print has it: the look goes on the photo and the props together.
  static func prop(_ id: String, look: Look = .unchanged) -> UIImage? {
    let key = Key(prop: id, look: look)
    if let image = worn[key] { return image }
    guard let art = UIImage(named: "prop-\(id).png")?.cgImage, let looked = Looks.apply(look, to: art) else { return nil }
    let image = UIImage(cgImage: looked)
    worn[key] = image
    return image
  }
}
