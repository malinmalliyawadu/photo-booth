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

/// The props' and pose ideas' pictures, rasterised from the web's own artwork
/// by `pnpm ipad:assets`. They are decoded, and put in a look, off the main
/// thread and ahead of the screen that shows them: a dozen at once is most of
/// a second, which is a guest watching a frozen kiosk.
enum Artwork {
  fileprivate struct Key: Hashable { let prop: String, look: Look }
  @Observable final class Shelf {
    fileprivate var worn: [Key: UIImage] = [:]
    fileprivate var poses: [String: UIImage] = [:]
    @ObservationIgnored fileprivate var making: Set<Key> = []
  }
  private static let shelf = Shelf()

  static func pose(_ id: String) -> UIImage? { shelf.poses[id] }

  /// A prop in a look, as the print has it: the look goes on the photo and the
  /// props together. In its own colours for the moment a look is not ready.
  static func prop(_ id: String, look: Look = .unchanged) -> UIImage? {
    if let image = shelf.worn[Key(prop: id, look: look)] { return image }
    prepare([id], in: look)
    return shelf.worn[Key(prop: id, look: .unchanged)]
  }

  /// Everything a guest can meet, at launch.
  static func warmUp() {
    prepare(Catalogue.shared.props.map(\.id), in: .unchanged)
    Task {
      for pose in Catalogue.shared.poses { shelf.poses[pose.id] = await load("pose-\(pose.id)", .unchanged) }
    }
  }

  static func prepare(_ props: [String], in look: Look) {
    let wanted = props.map { Key(prop: $0, look: look) }.filter { $0.prop != Prop.none && shelf.worn[$0] == nil && !shelf.making.contains($0) }
    if wanted.isEmpty { return }
    shelf.making.formUnion(wanted)
    Task {
      for key in wanted {
        if let image = await load("prop-\(key.prop)", key.look) { shelf.worn[key] = image }
        shelf.making.remove(key)
      }
    }
  }

  @concurrent private static func load(_ name: String, _ look: Look) async -> UIImage? {
    guard let art = UIImage(named: "\(name).png")?.cgImage, let looked = Looks.apply(look, to: art) else { return nil }
    let image = UIImage(cgImage: looked)
    return image.preparingForDisplay() ?? image
  }
}
