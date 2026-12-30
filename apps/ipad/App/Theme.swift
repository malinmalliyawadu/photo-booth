import SwiftUI

/// The gilded darkroom, as `apps/booth/src/app/globals.css` has it: velvet
/// black, ivory type and champagne gold as the one accent.
extension Color {
  static let velvet = Color(hex: 0x0D0A0F)
  static let velvetRaised = Color(hex: 0x16111A)
  static let velvetLifted = Color(hex: 0x211A26)
  static let velvetEdge = Color(hex: 0x332A39)
  static let ivory = Color(hex: 0xF7F1E6)
  static let ivorySoft = Color(hex: 0xC9BFAE)
  static let ivoryFaint = Color(hex: 0x8A7F70)
  static let gold = Color(hex: 0xD9B56A)
  static let goldBright = Color(hex: 0xF0D79A)
  static let sage = Color(hex: 0x9FCFAE)
  static let amber = Color(hex: 0xE8B45A)
  static let claret = Color(hex: 0xE8788A)

  private init(hex: UInt32) {
    self.init(.sRGB, red: Double(hex >> 16 & 0xFF) / 255, green: Double(hex >> 8 & 0xFF) / 255, blue: Double(hex & 0xFF) / 255)
  }
}

extension Font {
  /// Bodoni Moda: every big word. The controls and the sentences are the system's own type.
  static func display(_ size: CGFloat) -> Font { variable("BodoniModa-Regular", size: size, axes: [.weight: 500, .opticalSize: min(96, max(6, size))]) }
  static func displayItalic(_ size: CGFloat) -> Font { variable("BodoniModa-Italic", size: size, axes: [.weight: 500, .opticalSize: min(96, max(6, size))]) }

  private enum Axis: Int {
    case weight = 0x7767_6874  // "wght"
    case opticalSize = 0x6F70_737A  // "opsz"
  }

  private static func variable(_ name: String, size: CGFloat, axes: [Axis: CGFloat]) -> Font {
    let variations = Dictionary(uniqueKeysWithValues: axes.map { ($0.key.rawValue, $0.value) })
    let descriptor = UIFontDescriptor(fontAttributes: [
      .name: name, UIFontDescriptor.AttributeName(rawValue: kCTFontVariationAttribute as String): variations,
    ])
    return Font(UIFont(descriptor: descriptor, size: size))
  }
}

extension EnvironmentValues {
  /// The kiosk's whole window, for type sized by it as CSS `vw` and `dvh` are.
  @Entry var screen = CGSize(width: 1194, height: 834)
  /// Where the things that go from one screen to the next are matched.
  @Entry var stage: Namespace.ID?
}

extension CGSize {
  var isPortrait: Bool { height > width }
  /// CSS `clamp(least, n vw, most)`.
  func clamp(_ least: CGFloat, vw: CGFloat, _ most: CGFloat) -> CGFloat { min(most, max(least, width * vw / 100)) }
}

extension Animation {
  /// From one screen to the next. A spring, so a tap halfway through turns it round.
  static let scene = Animation.smooth(duration: 0.5)
  /// The web kiosk's ease-out-expo.
  static func outExpo(_ seconds: Double) -> Animation { .timingCurve(0.16, 1, 0.3, 1, duration: seconds) }
}

/// A kiosk button's label: the system's glass around it, but sized to be
/// tapped with the back of a finger holding a drink.
private struct GuestLabelStyle: LabelStyle {
  let main: Bool
  func makeBody(configuration: Configuration) -> some View {
    HStack(spacing: main ? 14 : 10) {
      configuration.icon
      configuration.title
    }
    .font(main ? .title.weight(.semibold) : .title3.weight(.semibold))
    .lineLimit(1)
    .fixedSize()
    .padding(.horizontal, main ? 24 : 8)
    .padding(.vertical, main ? 16 : 6)
  }
}

extension View {
  /// The one way on from a screen: gold glass, the only gold button there.
  func mainButton() -> some View {
    labelStyle(GuestLabelStyle(main: true)).foregroundStyle(Color.velvet).buttonStyle(.glassProminent).buttonBorderShape(.capsule).controlSize(.extraLarge)
  }

  /// Every other way: clear glass, the same size beside the main one or small in a header.
  func sideButton(large: Bool = false, glass: Glass = .regular) -> some View {
    labelStyle(GuestLabelStyle(main: large)).foregroundStyle(Color.ivory).buttonStyle(.glass(glass)).buttonBorderShape(.capsule).controlSize(large ? .extraLarge : .large)
  }

  /// A panel of controls floating over the room.
  func panel() -> some View { glassEffect(.regular, in: .rect(cornerRadius: Panel.radius)) }

  /// A line that says how things are, floating over whatever is there.
  func status(_ glass: Glass = .regular) -> some View { padding(.horizontal, 22).padding(.vertical, 12).glassEffect(glass, in: .capsule) }

  /// The choice that is on, inside a panel: a highlight, never glass on glass.
  func chosen(_ on: Bool) -> some View {
    background(Color.gold.opacity(on ? 0.24 : 0), in: .rect(cornerRadius: Panel.inner))
      .overlay { RoundedRectangle(cornerRadius: Panel.inner).strokeBorder(Color.gold.opacity(on ? 0.9 : 0), lineWidth: 1.5) }
      .animation(.snappy(duration: 0.2), value: on)
  }
}

/// A panel's corners, and those of what sits `pad` inside it, on one centre.
enum Panel {
  static let radius: CGFloat = 32
  static let pad: CGFloat = 12
  static let inner: CGFloat = 20
}

/// A button that is its own artwork, giving a little under the finger.
struct PressStyle: ButtonStyle {
  var scale: CGFloat = 0.97
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .contentShape(.rect)
      .scaleEffect(configuration.isPressed ? scale : 1)
      .animation(.outExpo(0.15), value: configuration.isPressed)
  }
}

extension ButtonStyle where Self == PressStyle {
  static func press(_ scale: CGFloat = 0.97) -> PressStyle { PressStyle(scale: scale) }
}

extension View {
  /// Comes up from just below, `delay` seconds after the screen does.
  func rise(_ delay: Double = 0) -> some View { modifier(Rise(delay: delay)) }
}

/// Something the guests follow from one screen to the next, so each screen
/// comes out of the one before: the layout they tap becomes the viewfinder,
/// the viewfinder fills the screen, and one print is reviewed, developed and
/// handed over.
enum Carried: Hashable {
  case layout(String)
  case viewfinder
  case print
  case copy(String)
}

extension View {
  func carried(_ what: Carried) -> some View { modifier(Carry(what: what)) }
}

private struct Carry: ViewModifier {
  let what: Carried
  @Environment(\.stage) private var stage
  @Environment(\.accessibilityReduceMotion) private var still
  func body(content: Content) -> some View {
    if let stage, !still { content.matchedGeometryEffect(id: what, in: stage) } else { content }
  }
}

private struct Rise: ViewModifier {
  let delay: Double
  @State private var up = false
  @Environment(\.accessibilityReduceMotion) private var still

  func body(content: Content) -> some View {
    content
      .opacity(up ? 1 : 0)
      .offset(y: up || still ? 0 : 16)
      .onAppear { withAnimation(still ? .linear(duration: 0.01) : .smooth(duration: 0.5).delay(delay)) { up = true } }
  }
}
