import BoothKit
import SwiftUI

/// A screen's place in the room: all of it.
struct Room<Content: View>: View {
  @ViewBuilder var content: Content
  var body: some View { content.frame(maxWidth: .infinity, maxHeight: .infinity) }
}

/// What lights the room behind every screen: a soft blur of what the guests
/// are looking at, the camera or their photo, which is also what the glass
/// over it bends. A lamp when there is neither.
enum Light: Equatable {
  case camera
  case photo(String)
  case lamp

  /// A session's first photo, or the lamp before there is one.
  init(_ session: Session) { self = session.shots.first.map { .photo($0.url) } ?? .lamp }
}

/// The room itself. One for the whole kiosk, so it stays put while the
/// screens change in front of it. Decoration, hidden from VoiceOver.
struct Ambience: View {
  let light: Light
  @Environment(KioskModel.self) private var model

  var body: some View {
    ZStack {
      Color.velvet
      switch light {
      case .camera where model.camera.isLive && model.snapshot?.booth.usesIPadCamera == true:
        soft { box in LivePicture(hub: model.camera.hub, crop: coverCrop(frame: model.camera.frame, slot: box), every: 3) }
      case .photo(let path):
        soft { _ in BoothImage(path: path, covers: true) }
      default:
        Spotlight()
      }
    }
    .ignoresSafeArea()
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }

  /// Drawn at a sixteenth of the size and blown up, so the blur costs next to nothing.
  private func soft(@ViewBuilder _ picture: @escaping (Extent) -> some View) -> some View {
    GeometryReader { space in
      let (w, h) = (max(1, space.size.width), max(1, space.size.height))
      picture(Extent(width: w, height: h))
        .frame(width: w / 16, height: h / 16)
        .clipped()
        .blur(radius: 5, opaque: true)
        .saturation(1.2)
        .scaleEffect(16 * 1.1)
        .position(x: w / 2, y: h / 2)
    }
    .clipped()
    .overlay { Color.velvet.opacity(0.62) }
  }
}

/// A lamp from above, and an aubergine glow from below.
struct Spotlight: View {
  var body: some View {
    ZStack {
      EllipticalGradient(colors: [.gold.opacity(0.16), .clear], center: UnitPoint(x: 0.5, y: -0.1), endRadiusFraction: 0.44)
      EllipticalGradient(colors: [Color(red: 43 / 255, green: 24 / 255, blue: 46 / 255).opacity(0.65), .clear], center: UnitPoint(x: 0.5, y: 1.1), endRadiusFraction: 0.52)
    }
    .allowsHitTesting(false)
  }
}

/// Four film-frame brackets.
struct Corners: View {
  var body: some View {
    CornerShape()
      .stroke(Color.gold.opacity(0.9), lineWidth: 1.5)
      .allowsHitTesting(false)
      .accessibilityHidden(true)
  }

  private nonisolated struct CornerShape: Shape {
    func path(in r: CGRect) -> Path {
      let arm = min(28, r.width / 4, r.height / 4)
      var p = Path()
      for (x, y, dx, dy) in [(r.minX, r.minY, arm, arm), (r.maxX, r.minY, -arm, arm), (r.minX, r.maxY, arm, -arm), (r.maxX, r.maxY, -arm, -arm)] {
        p.move(to: CGPoint(x: x + dx, y: y))
        p.addLine(to: CGPoint(x: x, y: y))
        p.addLine(to: CGPoint(x: x, y: y + dy))
      }
      return p
    }
  }
}

struct Hairline: View {
  var body: some View {
    LinearGradient(
      stops: [.init(color: .clear, location: 0), .init(color: .gold.opacity(0.7), location: 0.2), .init(color: .gold.opacity(0.7), location: 0.8), .init(color: .clear, location: 1)],
      startPoint: .leading, endPoint: .trailing
    )
    .frame(height: 1)
    .accessibilityHidden(true)
  }
}

/// A gold rule with a small diamond at its centre.
struct Rule: View {
  var body: some View {
    HStack(spacing: 12) {
      Hairline()
      Rectangle().fill(Color.gold).frame(width: 6, height: 6).rotationEffect(.degrees(45))
      Hairline()
    }
    .accessibilityHidden(true)
  }
}

/// The brass aperture from the icon, as a mark.
struct Aperture: View {
  var body: some View {
    ApertureShape()
      .aspectRatio(1, contentMode: .fit)
      .accessibilityHidden(true)
  }

  /// Drawn in the icon's 512-unit square, stroked at its 22 units.
  private nonisolated struct ApertureShape: Shape {
    func path(in r: CGRect) -> Path {
      var p = Path()
      p.addEllipse(in: CGRect(x: 120, y: 120, width: 272, height: 272))
      for (x1, y1, x2, y2) in [
        (286, 204, 360.7, 333.2), (226, 204, 375.2, 204), (196, 256, 270.6, 126.8), (226, 308, 151.4, 178.8), (286, 308, 136.8, 308),
        (316, 256, 241.4, 385.2),
      ] as [(Double, Double, Double, Double)] {
        p.move(to: CGPoint(x: x1, y: y1))
        p.addLine(to: CGPoint(x: x2, y: y2))
      }
      let scale = min(r.width, r.height) / 512
      return p.strokedPath(StrokeStyle(lineWidth: 20, lineCap: .round)).applying(CGAffineTransform(scaleX: scale, y: scale))
    }
  }
}
