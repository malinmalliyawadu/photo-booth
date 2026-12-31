import BoothKit
import SwiftUI

/// Something to look at closely: one of the photos, or the finished print.
struct Inspected: Identifiable {
  let id: Int
  let title: String
  let extent: Extent
  let picture: AnyView

  static func print(_ template: Template, _ path: String) -> Inspected {
    Inspected(id: 0, title: template.name, extent: template.extent, picture: AnyView(BoothImage(path: path)))
  }

  /// The photos as the print has them: cropped to their slot, in the look, the props and the mirror.
  static func photos(_ session: Session, _ template: Template, look: Look, props: PropsWorn, mirrored: Bool) -> [Inspected] {
    session.shots.sorted { $0.shot < $1.shot }.compactMap { shot in
      guard let slot = template.slots.first(where: { $0.shot == shot.shot }) else { return nil }
      let photo = CoveredPhoto(photo: .shot(shot), box: slot.extent, look: look, props: props, mirrored: mirrored)
      return Inspected(
        id: shot.shot, title: session.shotCount == 1 ? "Your photo" : "Photo \(shot.shot) of \(session.shotCount)", extent: slot.extent, picture: AnyView(photo))
    }
  }
}

extension EnvironmentValues {
  /// How big a picture is needed: the camera's own resolution for looking closely, a few pixels for a swatch.
  @Entry var pictureSize = ImageStore.Size.screen
}

/// Photos filling the screen, to pinch, double-tap and swipe between. It
/// grows out of the picture that was tapped, and a swipe down puts it back.
struct PhotoViewer<Actions: View>: View {
  let pages: [Inspected]
  /// Kept in here, so what the buttons act on is always the photo on screen.
  @State var current: Int
  let zoom: Namespace.ID
  let session: Session?
  let message: (Int) -> String
  @ViewBuilder var actions: (Int) -> Actions
  @Environment(\.dismiss) private var dismiss
  @Environment(KioskModel.self) private var model
  @State private var zoomed = false
  @State private var pull = Pull()

  var body: some View {
    TabView(selection: $current) {
      ForEach(pages) { page in
        Zoomable(extent: page.extent, label: page.title, active: page.id == current, zoomed: $zoomed, onPull: pulled) {
          page.picture.environment(\.pictureSize, .detailed).environment(model)
        }
        .ignoresSafeArea()
        .tag(page.id)
      }
    }
    .tabViewStyle(.page(indexDisplayMode: .never))
    .ignoresSafeArea()
    .modifier(Pulled(pull: pull))
    .background { Color.velvet.ignoresSafeArea() }
    .overlay(alignment: .top) {
      HStack {
        // A print has its name on it already.
        if pages.count > 1, let page = pages.first(where: { $0.id == current }) { Text(page.title).font(.title3.weight(.semibold)).status(Self.glass) }
        Spacer()
        Button { dismiss() } label: { Label("Close", systemImage: "xmark") }.sideButton(glass: Self.glass).accessibilityIdentifier("close-photo")
      }
      .padding(.horizontal, 48).padding(.top, 32)
    }
    .overlay(alignment: .bottom) {
      HStack(spacing: 16) {
        if let session { StillThere(session: session, message: message) {} }
        Spacer(minLength: 0)
        actions(current)
      }
      .padding(.horizontal, 48).padding(.bottom, 32)
    }
    .overlay { if let session { TimeLeft(session: session) } }
    .foregroundStyle(Color.ivory)
    // Close up, a drag moves the photo; it must not also put it away.
    .interactiveDismissDisabled(zoomed)
    .navigationTransition(.zoom(sourceID: current, in: zoom))
    .statusBarHidden()
    .persistentSystemOverlays(.hidden)
  }

  /// Darkened, to read over an ivory print as well as a night sky.
  static var glass: Glass { .regular.tint(Color.velvet.opacity(0.6)) }

  private func pulled(_ distance: CGFloat, _ letGo: Bool) {
    guard letGo else { return pull.distance = max(0, distance) }
    withAnimation(.smooth(duration: 0.3)) { pull.distance = 0 }
    if distance > 140 { dismiss() }
  }
}

/// How far down a finger has pulled the photo, to put it away. Apart from
/// the viewer, so following the finger moves the pages without making them again.
@Observable private final class Pull { var distance: CGFloat = 0 }

private struct Pulled: ViewModifier {
  let pull: Pull
  func body(content: Content) -> some View { content.offset(y: pull.distance).scaleEffect(1 - min(0.12, pull.distance / 4000)) }
}

/// The system's own pinch, pan and double tap over a picture fitted to the space.
private struct Zoomable<Content: View>: UIViewRepresentable {
  let extent: Extent
  let label: String
  let active: Bool
  @Binding var zoomed: Bool
  let onPull: (CGFloat, Bool) -> Void
  @ViewBuilder var content: Content

  func makeUIView(context: Context) -> ZoomView { ZoomView(AnyView(content)) }

  func updateUIView(_ view: ZoomView, context: Context) {
    view.host.rootView = AnyView(content)
    view.extent = extent
    view.host.view.isAccessibilityElement = true
    view.host.view.accessibilityLabel = label
    view.onPull = onPull
    view.onZoom = { now in if active, zoomed != now { zoomed = now } }
    // The next photo starts whole, and so does this one on the way back.
    if !active, view.zoomScale != 1 { view.zoomScale = 1 }
  }
}

private final class ZoomView: UIScrollView, UIScrollViewDelegate, UIGestureRecognizerDelegate {
  let host: UIHostingController<AnyView>
  var extent = Extent(width: 1, height: 1) { didSet { if extent != oldValue { fitted = .zero; setNeedsLayout() } } }
  var onZoom: (Bool) -> Void = { _ in }
  /// How far down, with where a flick would carry it once let go.
  var onPull: (CGFloat, Bool) -> Void = { _, _ in }
  private let puller = UIPanGestureRecognizer()
  private var fitted = CGSize.zero

  init(_ content: AnyView) {
    host = UIHostingController(rootView: content)
    super.init(frame: .zero)
    host.view.backgroundColor = .clear
    host.safeAreaRegions = []
    addSubview(host.view)
    delegate = self
    maximumZoomScale = 6
    showsHorizontalScrollIndicator = false
    showsVerticalScrollIndicator = false
    contentInsetAdjustmentBehavior = .never
    decelerationRate = .fast
    // Whole, a drag belongs to what is outside: the next photo, or putting this one away.
    panGestureRecognizer.isEnabled = false
    let twice = UITapGestureRecognizer(target: self, action: #selector(doubleTapped))
    twice.numberOfTapsRequired = 2
    addGestureRecognizer(twice)
    puller.addTarget(self, action: #selector(pulled))
    puller.maximumNumberOfTouches = 1
    puller.delegate = self
    addGestureRecognizer(puller)
  }

  @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }

  override func layoutSubviews() {
    super.layoutSubviews()
    // Only when the space changes, such as the iPad turning: a pinch lays out on every frame.
    if fitted != bounds.size, bounds.width > 0 {
      fitted = bounds.size
      zoomScale = 1
      let scale = min(bounds.width / extent.width, bounds.height / extent.height)
      let size = CGSize(width: extent.width * scale, height: extent.height * scale)
      host.view.frame = CGRect(origin: .zero, size: size)
      contentSize = size
    }
    centre()
  }

  private func centre() {
    let x = max(0, (bounds.width - contentSize.width) / 2), y = max(0, (bounds.height - contentSize.height) / 2)
    let inset = UIEdgeInsets(top: y, left: x, bottom: y, right: x)
    if contentInset != inset { contentInset = inset }
  }

  func viewForZooming(in scrollView: UIScrollView) -> UIView? { host.view }
  func scrollViewDidZoom(_ scrollView: UIScrollView) {
    centre()
    let now = zoomScale > 1.01
    if panGestureRecognizer.isEnabled != now { panGestureRecognizer.isEnabled = now }
    // Not while SwiftUI is updating this view.
    Task { onZoom(now) }
  }

  /// Only straight down, and only from the whole photo; across is the next one's.
  override func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool {
    guard gesture === puller else { return super.gestureRecognizerShouldBegin(gesture) }
    let speed = puller.velocity(in: window)
    return zoomScale <= 1.01 && speed.y > abs(speed.x)
  }

  @objc private func pulled(_ pan: UIPanGestureRecognizer) {
    // Measured in the window: this view is moving with the finger.
    let down = pan.translation(in: window).y
    switch pan.state {
    case .changed: onPull(down, false)
    case .ended: onPull(down + pan.velocity(in: window).y * 0.15, true)
    case .cancelled, .failed: onPull(0, true)
    default: break
    }
  }

  @objc private func doubleTapped(_ tap: UITapGestureRecognizer) {
    if zoomScale > 1.01 { return setZoomScale(1, animated: true) }
    let at = tap.location(in: host.view), size = CGSize(width: bounds.width / 3, height: bounds.height / 3)
    zoom(to: CGRect(x: at.x - size.width / 2, y: at.y - size.height / 2, width: size.width, height: size.height), animated: true)
  }
}
