import BoothKit
import CoreImage
import SwiftUI

/// A look's colours on pixels: `LookStep`s one after another on sRGB values, clamped
/// after each, which is what CSS filters do on the admin page and what the
/// compositor does on the print.
nonisolated enum Looks {
  /// No colour management: everything here is sRGB already.
  private static let context = CIContext(options: [.workingColorSpace: NSNull(), .cacheIntermediates: false])

  static func apply(_ steps: [LookStep], to image: CIImage) -> CIImage {
    steps.reduce(image) { image, step in
      let (name, parameters): (String, [String: Any]) =
        switch step {
        case .matrix(let m, let add):
          (
            "CIColorMatrix",
            [
              "inputRVector": CIVector(x: m[0], y: m[1], z: m[2], w: 0), "inputGVector": CIVector(x: m[3], y: m[4], z: m[5], w: 0),
              "inputBVector": CIVector(x: m[6], y: m[7], z: m[8], w: 0), "inputBiasVector": CIVector(x: add, y: add, z: add, w: 0),
            ]
          )
        case .curve(let channels):
          (
            "CIColorPolynomial",
            Dictionary(uniqueKeysWithValues: zip(["inputRedCoefficients", "inputGreenCoefficients", "inputBlueCoefficients"], channels.map { CIVector(x: $0[0], y: $0[1], z: $0[2], w: $0[3]) }))
          )
        }
      return image.applyingFilter(name, parameters: parameters).applyingFilter("CIColorClamp")
    }
  }

  static func apply(_ look: Look, to image: CGImage) -> CGImage? {
    let steps = look.steps
    if steps.isEmpty { return image }
    let out = apply(steps, to: CIImage(cgImage: image, options: [.colorSpace: NSNull()]))
    return context.createCGImage(out, from: out.extent, format: .RGBA8, colorSpace: CGColorSpace(name: CGColorSpace.sRGB))
  }
}

extension View {
  /// What a look does by place, over a photo and its props already in its
  /// colours and the mirror: `drawFinish` lays the same on the print, from the
  /// same pictures. Always the same view, so a photo stays when the look changes.
  func finished(_ look: Look) -> some View { modifier(Finished(finish: look.finish)) }
}

/// The light leak, the dark corners and the grain, decoded once. `Artwork.warmUp` asks for them first, off the main thread.
private nonisolated enum FinishPictures {
  static let all: [String: UIImage] = Dictionary(
    uniqueKeysWithValues: ["leak", "vignette", "grain"].compactMap { name in
      Bundle.main.path(forResource: "looks/\(name)", ofType: "png").flatMap(UIImage.init(contentsOfFile:)).map { (name, $0.preparingForDisplay() ?? $0) }
    })
}

private struct Finished: ViewModifier {
  let finish: Finish?

  func body(content: Content) -> some View {
    content
      .overlay {
        if let glow = finish?.glow {
          GeometryReader { space in
            content
              .blur(radius: max(space.size.width, space.size.height) * Catalogue.shared.glowRadius, opaque: true)
              .opacity(glow)
          }
          .blendMode(.screen)
          .allowsHitTesting(false)
          // The photo again, which VoiceOver has read already.
          .accessibilityHidden(true)
        }
      }
      .overlay { picture("leak", finish?.leak).blendMode(.screen) }
      .overlay { picture("vignette", finish?.vignette) }
      .overlay {
        // Covers the photo, so the specks stay round.
        if finish?.grain != nil { Color.clear.overlay { picture("grain", finish?.grain).aspectRatio(1, contentMode: .fill) } }
      }
      .clipped()
      .compositingGroup()
  }

  @ViewBuilder private func picture(_ name: String, _ strength: Double?) -> some View {
    if let strength, let image = FinishPictures.all[name] {
      Image(uiImage: image).resizable().opacity(strength).allowsHitTesting(false).accessibilityHidden(true)
    }
  }
}

/// The props' and pose ideas' pictures. The drawings are rasterised from the
/// web's own artwork by `pnpm ipad:assets`; the 3D props are core's own
/// pictures of each model from every side a head can turn to the camera. They
/// are decoded, and put in a look, off the main thread and ahead of the screen
/// that shows them: a dozen at once is most of a second, which is a guest
/// watching a frozen kiosk.
enum Artwork {
  fileprivate struct Worn: Hashable { let prop: String, look: Look }
  fileprivate struct Key: Hashable {
    let worn: Worn
    /// Which picture of a model; empty for a drawing, which has the one.
    let view: String
  }
  @Observable final class Shelf {
    fileprivate var worn: [Worn: [String: UIImage]] = [:]
    fileprivate var poses: [String: UIImage] = [:]
    @ObservationIgnored fileprivate var making: Set<Key> = []
    @ObservationIgnored fileprivate var usedAt: [Key: TimeInterval] = [:]
  }
  private static let shelf = Shelf()
  /// A model is 65 pictures in every look, at 0.7 MB each: about 200 MB of them, and the ones on screen past that.
  private static let most = 300
  private static let front = "0_0", chip = "chip"

  static func pose(_ id: String) -> UIImage? { shelf.poses[id] }

  /// A prop on its own, for a tile.
  static func prop(_ id: String) -> UIImage? { picture(Key(worn: Worn(prop: id, look: .unchanged), view: isModel(id) ? chip : "")) }

  /// A prop as it is placed on a face, in a look, as the print has it: the look
  /// goes on the photo and the props together. For the moment it is not ready,
  /// the nearest side of it that is, then its own colours.
  static func prop(_ id: String, view: String?, look: Look) -> UIImage? {
    let key = Key(worn: Worn(prop: id, look: look), view: view ?? "")
    return picture(key) ?? nearest(to: key.view, of: key.worn) ?? nearest(to: key.view, of: Worn(prop: id, look: .unchanged))
  }

  /// Everything a guest can meet, at launch.
  static func warmUp() {
    Task.detached(priority: .userInitiated) { _ = FinishPictures.all }
    let props = Catalogue.shared.props.map(\.id)
    prepare(props, in: .unchanged)
    make(props.filter(isModel).map { Key(worn: Worn(prop: $0, look: .unchanged), view: chip) })
    Task {
      for pose in Catalogue.shared.poses { shelf.poses[pose.id] = await load("pose-\(pose.id)", .unchanged) }
    }
  }

  static func prepare(_ props: [String], in look: Look) {
    make(props.map { Key(worn: Worn(prop: $0, look: look), view: isModel($0) ? front : "") })
  }

  /// The sides of the props that the guests in these photos turned to the camera, for the print in a look.
  static func prepare(_ worn: PropsWorn, on shots: [Shot], in look: Look) {
    make(
      shots.flatMap { shot in
        (shot.faces ?? []).enumerated().compactMap { index, face in
          guard let frame = shot.frame, let prop = Catalogue.shared.prop(worn.wears(face.seat, index: index, shot: shot.shot)), let at = placeProp(prop, on: face, frame: frame) else { return nil }
          return Key(worn: Worn(prop: prop.id, look: look), view: at.view ?? "")
        }
      })
  }

  private static func isModel(_ id: String) -> Bool { Catalogue.shared.prop(id)?.isModel ?? false }

  private static func picture(_ key: Key) -> UIImage? {
    guard let image = shelf.worn[key.worn]?[key.view] else {
      make([key])
      return nil
    }
    shelf.usedAt[key] = ProcessInfo.processInfo.systemUptime
    return image
  }

  private static func nearest(to view: String, of worn: Worn) -> UIImage? {
    func turn(_ name: String) -> (yaw: Int, pitch: Int)? {
      let parts = name.split(separator: "_").compactMap { Int($0) }
      return parts.count == 2 ? (parts[0], parts[1]) : nil
    }
    guard let made = shelf.worn[worn] else { return nil }
    guard let wanted = turn(view) else { return made[view] }
    func away(_ name: String) -> Int? { turn(name).map { abs($0.yaw - wanted.yaw) + abs($0.pitch - wanted.pitch) } }
    return made.compactMap { name, image in away(name).map { (away: $0, image: image) } }.min { $0.away < $1.away }?.image
  }

  private static func make(_ keys: [Key]) {
    let wanted = Set(keys).filter { $0.worn.prop != Prop.none && shelf.worn[$0.worn]?[$0.view] == nil && !shelf.making.contains($0) }
    if wanted.isEmpty { return }
    shelf.making.formUnion(wanted)
    Task {
      for key in wanted {
        let file = key.view.isEmpty ? "prop-\(key.worn.prop)" : "props/\(key.worn.prop)/\(key.view)"
        if let image = await load(file, key.worn.look) {
          shelf.worn[key.worn, default: [:]][key.view] = image
          shelf.usedAt[key] = ProcessInfo.processInfo.systemUptime
        }
        if shelf.worn[key.worn]?[key.view] != nil { shelf.making.remove(key) }
      }
      clearOut()
      // One that would not load is tried again, but not at every frame.
      let failed = wanted.filter { shelf.making.contains($0) }
      if failed.isEmpty { return }
      try? await Task.sleep(for: .seconds(5))
      shelf.making.subtract(failed)
    }
  }

  /// Lets go of the sides nobody has turned to for longest. What is on screen
  /// is used again each time the shelf changes, so it is never old.
  private static func clearOut() {
    let now = ProcessInfo.processInfo.systemUptime
    let spare = shelf.usedAt.count - most
    if spare <= 0 { return }
    let old = shelf.usedAt.filter { now - $0.value > 10 && ($0.key.worn.look != .unchanged || $0.key.view != front && $0.key.view != chip && !$0.key.view.isEmpty) }
    for (key, _) in old.sorted(by: { $0.value < $1.value }).prefix(spare) {
      shelf.usedAt[key] = nil
      shelf.worn[key.worn]?[key.view] = nil
    }
  }

  @concurrent private static func load(_ name: String, _ look: Look) async -> UIImage? {
    let art = name.contains("/") ? Bundle.main.path(forResource: name, ofType: "webp").flatMap(UIImage.init(contentsOfFile:)) : UIImage(named: "\(name).png")
    guard let art = art?.cgImage, let looked = Looks.apply(look, to: art) else { return nil }
    let image = UIImage(cgImage: looked)
    return image.preparingForDisplay() ?? image
  }
}
