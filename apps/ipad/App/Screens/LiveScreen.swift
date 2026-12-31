import BoothKit
import SwiftUI

/// Posing. The viewfinder fills the screen, cropped to the slot; the
/// countdown is a numeral inside an aperture ring that drains to zero; the
/// photos so far collect as small prints along the foot. A session with pose
/// ideas has this shot's across the top until the photo is taken.
struct LiveScreen: View {
  let session: Session
  let template: Template
  let ipad: Bool
  @Environment(KioskModel.self) private var model
  @Environment(\.screen) private var screen

  private var look: Look { Catalogue.shared.filter(session.filter)?.look ?? .unchanged }
  private var pose: Pose? {
    guard let poses = session.poses, !poses.isEmpty else { return nil }
    return Catalogue.shared.pose(poses.indices.contains(session.shot - 1) ? poses[session.shot - 1] : poses[0])
  }

  var body: some View {
    ZStack {
      CameraPreview(slots: template.slots, shot: session.shot, props: session.props, look: look).carried(.viewfinder).ignoresSafeArea()
      LinearGradient(
        stops: [.init(color: .velvet.opacity(0.6), location: 0), .init(color: .clear, location: 0.28), .init(color: .clear, location: 0.62), .init(color: .velvet.opacity(0.8), location: 1)],
        startPoint: .top, endPoint: .bottom
      )
      .ignoresSafeArea()
      .allowsHitTesting(false)
      clock
      VStack(spacing: 20) {
        header
        Spacer()
        footer
      }
      .padding(.horizontal, 48)
      .padding(.vertical, 32)
      flash
    }
  }

  /// The one part that looks at the time, so the camera and the rest are not redrawn with it.
  private var clock: some View {
    TimelineView(.periodic(from: .now, by: 0.05)) { _ in
      let left = secondsLeft
      // "Hold still" from the moment the digits reach zero, which is when the iPad fires.
      let capturing = session.phase == .capturing || left == 0
      count(left, capturing)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .onChange(of: capturing ? 0 : left, initial: true) { _, now in
          if now > 0 {
            model.sounds.tick(last: now == 1)
            AccessibilityNotification.Announcement("\(now)").post()
          }
        }
        .onChange(of: capturing ? session.shot : 0, initial: true) { _, shot in
          if shot > 0 {
            model.sounds.shutter()
            AccessibilityNotification.Announcement("Hold still").post()
          }
        }
    }
  }

  private var secondsLeft: Int {
    guard session.phase == .countdown, let endsAt = session.countdownEndsAt else { return 0 }
    return max(0, Int(endsAt.timeIntervalSince(model.clock.now()).rounded(.up)))
  }

  @ViewBuilder private var flash: some View {
    if ipad {
      // Up at once, down gently: the screen is the flash.
      Color.white
        .opacity(model.capture.flash == .on ? 1 : 0)
        .animation(model.capture.flash == .on ? nil : .easeOut(duration: 0.7), value: model.capture.flash)
        .ignoresSafeArea()
        .allowsHitTesting(false)
    } else if session.phase == .capturing {
      FadingFlash().id(session.shot)
    }
  }

  private var header: some View {
    VStack(spacing: 20) {
      ZStack(alignment: .top) {
        HStack(alignment: .top) {
          Text(session.redo ? "Photo \(session.shot) again" : "Photo \(session.shot) of \(session.shotCount)")
            .font(.title2.weight(.semibold)).monospacedDigit().fixedSize().status().accessibilityIdentifier("shot-label")
          Spacer()
          ConfirmButton(title: "Start over", icon: "xmark", question: "Stop and lose these photos?", confirm: "Start over") { Task { await model.command(session, "cancel") } }
            .accessibilityIdentifier("start-over")
        }
        if !screen.isPortrait { idea.padding(.horizontal, 230) }
      }
      if screen.isPortrait { idea }
    }
  }

  @ViewBuilder private var idea: some View {
    if let pose {
      HStack(spacing: 20) {
        PoseFigure(pose: pose).frame(width: 96, height: 96)
        VStack(alignment: .leading, spacing: 8) {
          Text(pose.title).font(.display(screen.clamp(38, vw: 3.6, 48))).foregroundStyle(Color.goldBright).lineLimit(1).minimumScaleFactor(0.6)
          Text(pose.hint).font(.title3)
        }
      }
      .padding(.vertical, 16).padding(.leading, 16).padding(.trailing, 28)
      .panel()
      .accessibilityElement(children: .combine)
      .accessibilityIdentifier("pose")
      .id(session.shot)
      .rise()
    }
  }

  @ViewBuilder private func count(_ left: Int, _ capturing: Bool) -> some View {
    if capturing {
      Text("Hold still")
        .font(.display(screen.clamp(72, vw: 11, 144)))
        .shadow(color: .black.opacity(0.6), radius: 20, y: 6)
        .modifier(Tick())
        .accessibilityIdentifier("hold-still")
    } else if let endsAt = session.countdownEndsAt {
      // Under the pose idea where that is across the top, not behind it.
      let below = pose != nil && !screen.isPortrait
      let side = min(screen.width, screen.height) * (below ? 0.52 : 0.6)
      ZStack {
        Ring(starts: session.countdownSeconds, left: endsAt.timeIntervalSince(model.clock.now()), endsAt: endsAt).padding(12).accessibilityHidden(true)
        Text("\(left)")
          .font(.display(side * 0.62))
          .shadow(color: .black.opacity(0.7), radius: 25, y: 8)
          .modifier(Tick())
          .id(left)
          .accessibilityIdentifier("countdown")
      }
      .frame(width: side, height: side)
      .offset(y: below ? screen.height * 0.05 : 0)
    }
  }

  private var footer: some View {
    let photos = Composite.photos(session)
    let problem = ipad ? model.capture.error ?? (model.camera.health.status == .error ? model.camera.health.detail : nil) : nil
    return HStack(alignment: .bottom, spacing: 24) {
      HStack(alignment: .bottom, spacing: 16) {
        ForEach(1...max(1, session.shotCount), id: \.self) { n in
          // The photo being redone shows as the one to take, not the old frame.
          if let photo = photos[n], !(session.redo && n == session.shot) {
            CoveredPhoto(photo: photo, box: Extent(width: 4, height: 3), look: look, props: session.props, mirrored: session.mirrored)
              .padding(4)
              .background(Color.ivory)
              .frame(width: 128, height: 96)
              .rotationEffect(.degrees(n % 2 == 0 ? 1.5 : -1.5))
              .shadow(color: .black.opacity(0.6), radius: 12, y: 8)
              .rise()
          } else {
            let next = n == session.shot
            Text("\(n)").font(.display(24))
              .foregroundStyle(next ? Color.goldBright : .ivory.opacity(0.7))
              .frame(width: 128, height: 96)
              .glassEffect(next ? .regular.tint(.gold.opacity(0.2)) : .clear, in: .rect(cornerRadius: 14))
          }
        }
      }
      .accessibilityHidden(true)
      Spacer(minLength: 0)
      if let problem {
        Label(problem, systemImage: "exclamationmark.triangle.fill").font(.callout).foregroundStyle(Color.claret)
          .status()
          .frame(maxWidth: 448, alignment: .trailing)
          .accessibilityIdentifier("camera-error")
      }
    }
  }
}

/// The countdown's ring, draining to zero. Handed to Core Animation whole, so
/// it runs at the screen's own rate however busy the app is taking a photo.
private struct Ring: UIViewRepresentable {
  /// The whole countdown, and what is left of it, in seconds.
  let starts: Double, left: Double
  let endsAt: Date

  func makeUIView(context: Context) -> RingView { RingView() }
  func updateUIView(_ view: RingView, context: Context) { view.drain(starts: starts, left: left, endsAt: endsAt) }
}

private final class RingView: UIView {
  private let shade = CAShapeLayer(), track = CAShapeLayer(), arc = CAShapeLayer()
  private var endsAt: Date?

  init() {
    super.init(frame: .zero)
    isUserInteractionEnabled = false
    // The shade keeps the gold readable over a bright photo.
    for (line, colour, width) in [(shade, Color.velvet.opacity(0.35), 9.0), (track, Color.gold.opacity(0.35), 2.5), (arc, Color.gold, 6)] {
      line.fillColor = nil
      line.strokeColor = UIColor(colour).cgColor
      line.lineWidth = width
      layer.addSublayer(line)
    }
    arc.lineCap = .round
  }

  @available(*, unavailable) required init(coder: NSCoder) { fatalError("not from a nib") }

  func drain(starts: Double, left: Double, endsAt: Date) {
    guard endsAt != self.endsAt else { return }
    self.endsAt = endsAt
    let drain = CABasicAnimation(keyPath: "strokeEnd")
    drain.fromValue = starts > 0 ? max(0, min(1, left / starts)) : 0
    drain.toValue = 0
    drain.duration = max(0.01, left)
    arc.strokeEnd = 0
    arc.add(drain, forKey: "drain")
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let centre = CGPoint(x: bounds.midX, y: bounds.midY)
    let path = UIBezierPath(arcCenter: centre, radius: max(0, min(bounds.width, bounds.height) / 2), startAngle: -.pi / 2, endAngle: 1.5 * .pi, clockwise: true).cgPath
    for line in [shade, track, arc] { line.path = path }
  }
}

/// A numeral landing: a touch large and faint, then settled.
private struct Tick: ViewModifier {
  @State private var landed = false
  @Environment(\.accessibilityReduceMotion) private var still
  func body(content: Content) -> some View {
    content
      .scaleEffect(landed || still ? 1 : 1.22)
      .opacity(landed || still ? 1 : 0.35)
      .onAppear { withAnimation(.outExpo(0.36)) { landed = true } }
  }
}

private struct FadingFlash: View {
  @State private var lit = true
  var body: some View {
    Color.ivory.opacity(lit ? 1 : 0).ignoresSafeArea().allowsHitTesting(false).onAppear { withAnimation(.easeOut(duration: 0.7)) { lit = false } }
  }
}
