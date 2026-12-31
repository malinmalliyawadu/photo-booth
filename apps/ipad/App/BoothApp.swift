import BoothKit
import SwiftUI

@main
struct BoothApp: App {
  @State private var model = KioskModel()

  var body: some Scene {
    WindowGroup {
      KioskView()
        .environment(model)
        .preferredColorScheme(.dark)
        .tint(.gold)
        .statusBarHidden()
        .persistentSystemOverlays(.hidden)
        .onAppear {
          UIApplication.shared.isIdleTimerDisabled = true
          // The system's segments are sized for a hand-held screen; these are read from a step back.
          let segments = UISegmentedControl.appearance()
          segments.setTitleTextAttributes([.font: UIFont.systemFont(ofSize: 20, weight: .semibold)], for: .normal)
        }
    }
  }
}

/// The guest-facing screen: whichever one the snapshot and the guest's own
/// taps call for.
struct KioskView: View {
  @Environment(KioskModel.self) private var model
  @Environment(\.scenePhase) private var phase
  @Namespace private var stage

  var body: some View {
    GeometryReader { window in
      let insets = window.safeAreaInsets
      ZStack(alignment: .top) {
        if model.client == nil {
          SetupScreen()
        } else if let snapshot = model.snapshot {
          // A plain fade: what is carried across stays sharp on its way, and a blur of the whole screen, glass and live camera
          // and all, is more than a frame's work.
          Group { screen(snapshot) }.transition(.opacity).environment(\.stage, stage)
          if !model.connected { reconnecting }
        } else {
          FindingScreen()
        }
      }
      .environment(\.screen, CGSize(width: window.size.width + insets.leading + insets.trailing, height: window.size.height + insets.top + insets.bottom))
    }
    .foregroundStyle(Color.ivory)
    // Behind the screens, not among them: SwiftUI draws one that is leaving at the back of its stack.
    .background { Ambience(light: light).animation(.easeInOut(duration: 0.8), value: light) }
    .background { TouchWatcher { model.touched() } }
    .task(id: model.client?.base) { await model.follow() }
    .task { await model.watchForIdle() }
    #if targetEnvironment(simulator)
      .onChange(of: model.snapshot.map { String(String(describing: model.state.screen($0)).prefix { $0 != "(" }) }, initial: true) { _, now in FrameMeter.shared?.enter(now ?? "finding") }
      .task { await FrameMeter.shared?.walk(model) }
    #endif
    // The address may have been changed in Settings meanwhile.
    .onChange(of: phase) { _, now in if now == .active { model.readAddress() } else { model.capture.lightsDown() } }
  }

  @ViewBuilder private func screen(_ s: Snapshot) -> some View {
    switch model.state.screen(s) {
    case .paused: PausedScreen()
    case .ended(let safe): EndedScreen(photosSafe: safe)
    case .attract: AttractScreen(snapshot: s)
    case .picker: PickerScreen(snapshot: s)
    case .ready(let template): ReadyScreen(snapshot: s, template: template)
    case .copies: CopiesScreen(snapshot: s)
    case .live(let session, let template): LiveScreen(session: session, template: template, ipad: s.booth.usesIPadCamera)
    case .composing: ComposingScreen(snapshot: s)
    case .review(let session, let template): ReviewScreen(snapshot: s, session: session, template: template, reveal: model.state.reveals(session))
    case .deliver(let session, let template): DeliverScreen(snapshot: s, session: session, template: template)
    }
  }

  /// Their own photos once the camera has done its part, the camera before.
  private var light: Light {
    guard let snapshot = model.snapshot else { return .lamp }
    if case .paused = model.state.screen(snapshot) { return .lamp }
    if let session = snapshot.session, session.phase != .countdown, session.phase != .capturing { return Light(session) }
    return .camera
  }

  private var reconnecting: some View {
    Label("Reconnecting to the booth", systemImage: "wifi.exclamationmark")
      .font(.callout.weight(.semibold))
      .foregroundStyle(Color.amber)
      .status()
      .padding(.top, 12)
      .allowsHitTesting(false)
      .accessibilityIdentifier("disconnected")
  }
}

/// Hears every touch in the window without taking any of them.
private struct TouchWatcher: UIViewRepresentable {
  let onTouch: () -> Void

  func makeUIView(context: Context) -> Host { Host() }
  func updateUIView(_ view: Host, context: Context) { view.touches.onTouch = onTouch }

  final class Host: UIView {
    let touches = Touches()
    override func didMoveToWindow() {
      super.didMoveToWindow()
      touches.view?.removeGestureRecognizer(touches)
      window?.addGestureRecognizer(touches)
    }
  }

  final class Touches: UIGestureRecognizer, UIGestureRecognizerDelegate {
    var onTouch: () -> Void = {}

    init() {
      super.init(target: nil, action: nil)
      cancelsTouchesInView = false
      delaysTouchesEnded = false
      delegate = self
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
      onTouch()
      state = .failed
    }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }
  }
}
