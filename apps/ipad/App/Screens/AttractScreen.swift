import BoothKit
import SwiftUI

/// The attract loop. With the camera live the whole screen is a mirror and
/// the words sit along the foot, clear of the faces in it; without one the
/// evening's prints drift past; before the first print, a lamp. The whole
/// screen begins a session; "Print a copy" is the one button apart.
struct AttractScreen: View {
  let snapshot: Snapshot
  @Environment(KioskModel.self) private var model
  @Environment(\.screen) private var screen

  var body: some View {
    let mirror = snapshot.booth.usesIPadCamera && model.camera.isLive
    let prints = snapshot.recent.filter { $0.takenCount == $0.shotCount && !$0.shots.isEmpty && !$0.deleted }.prefix(12)
    ZStack(alignment: .bottom) {
      ZStack {
        Color.velvet
        if mirror {
          Mirror()
        } else if !prints.isEmpty {
          Wall(prints: Array(prints), templates: snapshot.templates)
        } else {
          Lamp()
        }
        shade(mirror)
      }
      .ignoresSafeArea()
      .contentShape(.rect)
      .onTapGesture(perform: model.begin)
      foot
    }
    .overlay(alignment: .topTrailing) {
      if KioskState.offersCopies(snapshot) {
        Button(action: model.openCopies) { Label("Print a copy", systemImage: "printer") }
          .sideButton()
          .rise()
          .padding(40)
          .accessibilityIdentifier("copies-open")
      }
    }
  }

  private func shade(_ mirror: Bool) -> some View {
    let stops: [(Double, Double)] = mirror ? [(0.3, 0), (0, 0.2), (0, 0.5), (0.7, 0.8), (0.88, 1)] : [(0.2, 0), (0, 0.3), (0.9, 0.72), (1, 1)]
    return LinearGradient(stops: stops.map { .init(color: .velvet.opacity($0.0), location: $0.1) }, startPoint: .top, endPoint: .bottom)
  }

  private var foot: some View {
    let name = snapshot.booth.eventName
    let size = nameSize(name)
    return HStack(alignment: .bottom, spacing: 40) {
      Text(name)
        .font(.displayItalic(size.points))
        .tracking(-0.5)
        .lineSpacing(-size.points * 0.15)
        .multilineTextAlignment(.leading)
        .minimumScaleFactor(0.5)
        .frame(maxWidth: size.points * size.measure, alignment: .leading)
        .shadow(color: .black.opacity(0.4), radius: 18, y: 4)
        .allowsHitTesting(false)
      Spacer(minLength: 0)
      VStack(alignment: .trailing, spacing: 20) {
        if CopyBooth(snapshot).printsPaused {
          Label(
            snapshot.qr.kind == "on" ? "Prints are paused for a moment. Your photos still go to the gallery." : "Prints are paused for a moment.",
            systemImage: "printer"
          )
          .font(.title3)
          .foregroundStyle(Color.amber)
          .multilineTextAlignment(.trailing)
          .frame(maxWidth: 320, alignment: .trailing)
          .accessibilityIdentifier("prints-paused")
        } else {
          Text("Tap anywhere").font(.title3.weight(.medium)).padding(.trailing, 28)
        }
        Button(action: model.begin) { Label("Begin", systemImage: "camera.fill") }
          .mainButton()
          .accessibilityLabel("\(snapshot.booth.eventName). Begin")
          .accessibilityIdentifier("attract")
      }
      .fixedSize(horizontal: true, vertical: false)
    }
    .padding(.horizontal, 48)
    .padding(.bottom, 40)
    .rise()
  }

  /// The name as big as it can go beside Begin; a long one steps down and wraps.
  private func nameSize(_ name: String) -> (points: CGFloat, measure: CGFloat) {
    let longest = name.split(whereSeparator: \.isWhitespace).map(\.count).max() ?? 0
    if name.count <= 16, longest <= 9 { return (screen.clamp(72, vw: 9.5, 136), 5.6) }
    if name.count <= 28, longest <= 13 { return (screen.clamp(56, vw: 7, 100), 7) }
    return (screen.clamp(44, vw: 5, 72), 9)
  }
}

/// The front camera filling the screen.
private struct Mirror: View {
  @Environment(KioskModel.self) private var model
  @State private var shown = false

  var body: some View {
    GeometryReader { space in
      let box = Extent(width: max(1, space.size.width), height: max(1, space.size.height))
      LivePicture(hub: model.camera.hub, crop: coverCrop(frame: model.camera.frame, slot: box))
    }
    .opacity(shown ? 1 : 0)
    .onAppear { withAnimation(.easeOut(duration: 1)) { shown = true } }
    .accessibilityHidden(true)
  }
}

/// The evening so far: prints on their mats, each a little askew, drifting past in two rows.
private struct Wall: View {
  let prints: [Session], templates: [Template]
  @Environment(\.screen) private var screen

  var body: some View {
    let half = (prints.count + 1) / 2
    let foot = prints.count > 1 ? Array(prints[half...]) : prints
    VStack(spacing: 40) {
      row(Array(prints[..<half]), seconds: 60, backwards: false)
      row(foot, seconds: 80, backwards: true)
    }
    .padding(.top, screen.height * 0.08)
    .frame(maxHeight: .infinity, alignment: .top)
    .opacity(0.6)
    .accessibilityHidden(true)
  }

  private func row(_ sessions: [Session], seconds: Double, backwards: Bool) -> some View {
    let height = screen.height * 0.3
    let items = sessions.compactMap { s in templates.first { $0.id == s.templateId }.map { (session: s, template: $0, width: height * printRatio($0.extent, mat: true)) } }
    let length = items.reduce(0) { $0 + $1.width + 40 }
    // Enough of them that the row never shows its end.
    let times = length > 0 ? Int((screen.width / length).rounded(.up)) + 1 : 0
    return Drift(length: length, seconds: seconds, backwards: backwards) {
      HStack(spacing: 40) {
        ForEach(0..<(items.count * times), id: \.self) { i in
          let item = items[i % items.count]
          Composite(item.session, item.template)
            .frame(width: item.width, height: height)
            .rotationEffect(.degrees(i % 2 == 0 ? -1.2 : 1.6))
        }
      }
    }
    .frame(width: screen.width, height: height, alignment: .leading)
  }
}

/// Slides its content along by `length`, then starts over where it looks the same.
private struct Drift<Content: View>: View {
  let length: CGFloat, seconds: Double, backwards: Bool
  @ViewBuilder var content: Content
  @State private var along = false
  @Environment(\.accessibilityReduceMotion) private var still

  var body: some View {
    content
      .fixedSize()
      .offset(x: along != backwards ? -length : 0)
      .onAppear { if !still { withAnimation(.linear(duration: seconds).repeatForever(autoreverses: false)) { along = true } } }
      .id(length)
  }
}

private struct Lamp: View {
  @Environment(\.screen) private var screen
  var body: some View {
    ZStack {
      Spotlight()
      Aperture().foregroundStyle(Color.gold.opacity(0.25)).frame(width: screen.height * 0.34)
        .padding(.bottom, screen.height * 0.18)
    }
  }
}
