import BoothKit
import SwiftUI

/// Between the layout and the countdown, one screen to get ready in: the
/// viewfinder the guests are about to pose in, the props worn live as they
/// tap them, a switch for pose ideas, and the line that says whose photos
/// these will be once a guest holds up the code from their invitation. Each
/// part is there only when the booth offers it.
struct ReadyScreen: View {
  let snapshot: Snapshot
  let template: Template
  private let offers: KioskState.Offers
  private let choices: [Prop]

  @Environment(KioskModel.self) private var model
  @Environment(\.screen) private var screen
  /// The first prop is on, so the guests see what this is the moment they arrive.
  @State private var worn: PropsWorn
  /// Off to start with: a group that knows what to do should not wait out the reading time.
  @State private var ideas = false
  @State private var plan: [Pose]
  /// The most faces seen at once, so one lost for a moment does not reshuffle the ideas.
  @State private var people = 0
  @State private var tag = GuestTag()

  init(snapshot: Snapshot, template: Template) {
    self.snapshot = snapshot
    self.template = template
    offers = KioskState.Offers(snapshot)
    choices = offers.props.isEmpty ? [] : propChoices(offers.props)
    _worn = State(initialValue: choices.count > 1 ? PropsWorn(choices[1].id) : .none)
    _plan = State(initialValue: planPoses(shots: template.shotCount, people: nil))
  }

  var body: some View {
    let layout = screen.isPortrait ? AnyLayout(VStackLayout(spacing: 32)) : AnyLayout(HStackLayout(spacing: 40))
    Room {
      VStack(spacing: 0) {
        ScreenHeader(title: choices.isEmpty ? "Ready when you are" : "Try on some props", progress: KioskState.progress(snapshot, at: .ready)) {
          Button(action: model.backFromReady) { Label("Back", systemImage: "arrow.left") }.sideButton()
        }
        ErrorLine(message: model.error)
        layout {
          viewfinder
          if !choices.isEmpty { props.rise(0.12) }
        }
        .padding(.vertical, 24)
        footer
      }
      .padding(.horizontal, 48)
      .padding(.vertical, 32)
    }
    .disabled(model.busy)
    .task(id: offers.guestHost) { if let host = offers.guestHost { await watchForCodes(host) } }
  }

  private var viewfinder: some View {
    VStack(spacing: 16) {
      CameraPreview(slots: template.slots, shot: 1, props: worn, onPeople: offers.poseIdeas ? { saw($0) } : nil)
        .clipShape(.rect(cornerRadius: Panel.radius))
        .shadow(color: .black.opacity(0.4), radius: 24, y: 12)
        .carried(.viewfinder)
        .carried(.layout(template.id))
        .layoutPriority(-1)
      // Under the picture: over it, a wide layout's guests lost their shoulders to it.
      if offers.guestHost != nil { TagLine(tag: tag, onClear: { tag.clear() }).frame(maxWidth: 640) }
      if offers.poseIdeas, ideas { posePlan.transition(.opacity) }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }

  private var props: some View {
    VStack(alignment: .leading, spacing: 12) {
      Text(worn.isMix ? mixLine(shots: template.shotCount) : "Everyone in the photo wears them. You can change them after.")
        .font(.title3).foregroundStyle(Color.ivorySoft)
        .padding(.horizontal, 8).padding(.top, 8)
        .fixedSize(horizontal: false, vertical: true)
      ScrollView {
        PropGrid(choices: choices, shots: template.shotCount, worn: worn, onPick: { worn = $0 }) { PropSwatch(prop: $0.id) }
      }
      .scrollBounceBehavior(.basedOnSize)
      .fixedSize(horizontal: false, vertical: screen.isPortrait)
      if !screen.isPortrait { Spacer(minLength: 0) }
    }
    .padding(Panel.pad)
    .panel()
    .frame(maxWidth: screen.isPortrait ? .infinity : (screen.width - 136) / 2.4)
  }

  // MARK: Pose ideas

  private var headcount: Int? { people == 0 ? nil : min(people, 3) }

  private func saw(_ count: Int) {
    let before = headcount
    people = max(people, count)
    if headcount != before { shuffle() }
  }

  private func shuffle() { plan = planPoses(shots: template.shotCount, people: headcount) }

  private var posePlan: some View {
    let alone = plan.count == 1
    // Several ideas share the row, so a narrow card puts its figure over the title.
    let stacked = !alone && (screen.isPortrait || !choices.isEmpty)
    return HStack(spacing: 12) {
      HStack(spacing: 8) {
        ForEach(Array(plan.enumerated()), id: \.offset) { i, pose in
          let card = stacked ? AnyLayout(VStackLayout(spacing: 6)) : AnyLayout(HStackLayout(spacing: 12))
          card {
            PoseFigure(pose: pose).frame(width: alone ? 64 : 48, height: alone ? 64 : 48)
            VStack(alignment: stacked ? .center : .leading, spacing: 4) {
              Text("\(alone ? Text(verbatim: "") : Text("\(i + 1)  ").font(.display(20)).foregroundStyle(Color.gold))\(Text(pose.title).font(.display(alone ? 24 : 20)))")
                .multilineTextAlignment(stacked ? .center : .leading)
                .lineLimit(2)
                .minimumScaleFactor(0.8)
              if alone { Text(pose.hint).font(.callout).foregroundStyle(Color.ivorySoft) }
            }
          }
          .padding(10)
          .frame(maxWidth: .infinity, maxHeight: .infinity)
          .background(Color.ivory.opacity(0.08), in: .rect(cornerRadius: Panel.inner))
          .accessibilityElement(children: .combine)
          .id(pose.id)
          .rise(Double(i) * 0.06)
          .accessibilityIdentifier("pose-idea-\(i + 1)")
        }
      }
      .fixedSize(horizontal: false, vertical: true)
      Button("Other ideas", systemImage: "shuffle", action: shuffle)
        .labelStyle(.iconOnly).font(.title3.weight(.semibold))
        .buttonStyle(.bordered).buttonBorderShape(.circle).controlSize(.extraLarge).tint(.ivory)
        .accessibilityIdentifier("shuffle")
    }
    .padding(Panel.pad)
    // Or VoiceOver takes the whole panel for the button.
    .accessibilityElement(children: .contain)
    .panel()
  }

  // MARK: The foot

  private var footer: some View {
    HStack(spacing: 16) {
      if offers.poseIdeas {
        Toggle(isOn: $ideas.animation(.smooth(duration: 0.4))) {
          Label { Text("Pose ideas") } icon: { Image(systemName: "sparkles").foregroundStyle(Color.gold) }
            .font(.title3.weight(.semibold))
            .contentShape(.rect)
            .onTapGesture { withAnimation(.smooth(duration: 0.4)) { ideas.toggle() } }
        }
        .fixedSize()
        .padding(.leading, 26).padding(.trailing, 20).padding(.vertical, 16)
        .glassEffect(.regular.interactive(), in: .capsule)
        .accessibilityIdentifier("pose-ideas")
      }
      Spacer(minLength: 0)
      Button {
        Task {
          await model.start(template.id, props: choices.isEmpty ? nil : worn, poses: offers.poseIdeas && ideas ? plan.map(\.id) : nil, guest: tag.forSession)
        }
      } label: {
        PendingLabel(title: "Start the countdown", icon: "camera.fill", pending: model.busy)
      }
      .mainButton()
      .accessibilityIdentifier("start")
    }
  }

  // MARK: Whose photos they are

  /// Reads the codes in the picture a few times a second. Only links to the event's own site count.
  private func watchForCodes(_ host: String) async {
    while !Task.isCancelled {
      if let frame = model.camera.hub.current {
        let code = await CodeReader.codes(in: frame).lazy.compactMap { guestCode($0, host: host) }.first
        if Task.isCancelled { return }
        if let asked = tag.saw(code) { Task { await ask(asked) } }
      }
      try? await Task.sleep(for: .milliseconds(250))
    }
  }

  private func ask(_ code: String) async {
    guard let client = model.client else { return }
    tag.settle(code, await client.guest(code))
    // Heard as well as seen: the guest is looking at their phone.
    if tag.isTagged { model.sounds.tick(last: true) }
  }
}

struct PoseFigure: View {
  let pose: Pose
  var body: some View {
    if let art = Artwork.pose(pose.id) { Image(uiImage: art).resizable().scaledToFit().accessibilityHidden(true) }
  }
}

/// Says a code can be held up, then whose photos these will be. Always two
/// lines tall, so nothing moves under a finger when the name comes in.
private struct TagLine: View {
  let tag: GuestTag
  let onClear: () -> Void

  var body: some View {
    HStack(spacing: 12) {
      Group {
        if tag.status == .checking {
          ProgressView()
        } else {
          Image(systemName: tag.isTagged ? "person.fill" : "qrcode").foregroundStyle(Color.gold)
        }
      }
      .frame(width: 24)
      VStack(alignment: .leading, spacing: 2) {
        Text(line).lineLimit(tag.isTagged ? 1 : 2)
        if tag.isTagged { Text("You can put your code away now.").font(.callout).foregroundStyle(Color.ivorySoft) }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .accessibilityElement(children: .combine)
      .accessibilityIdentifier("guest-tag")
      if tag.isTagged {
        Button("Take the name off these photos", systemImage: "xmark", action: onClear)
          .labelStyle(.iconOnly).buttonStyle(.bordered).buttonBorderShape(.circle).controlSize(.large).tint(.ivory)
      }
    }
    .font(.title3)
    .padding(.leading, 24)
    .padding(.trailing, 16)
    .padding(.vertical, 8)
    .frame(minHeight: 72)
    .glassEffect(tag.isTagged ? .regular.tint(.gold.opacity(0.35)) : .regular, in: .capsule)
    .animation(.smooth(duration: 0.3), value: tag)
  }

  private var line: AttributedString {
    switch tag.status {
    case .none: return "Hold up the QR code from your invitation to put your name on these"
    case .checking: return "Finding your name"
    case .known(let name):
      var who = AttributedString(name)
      who.font = .title3.weight(.semibold)
      return "These are for " + who
    case .unavailable: return "Got it. Your name goes on when the photos are sent."
    case .unknown: return "That code isn’t a guest’s. Try the one on your own invitation."
    }
  }
}
