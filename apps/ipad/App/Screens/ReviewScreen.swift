import BoothKit
import SwiftUI

/// The photos, in the look and the props the guest settles on here. It opens
/// on the print alone, with the chime, for two seconds or until a tap; then
/// the choices come in. A tap shows at once and goes to the booth, whose next
/// snapshot confirms it. A photo on the print is a button: it opens full
/// screen to look closely, where a blink shows, and can be retaken alone.
struct ReviewScreen: View {
  let snapshot: Snapshot
  let session: Session
  let template: Template

  private struct Viewing: Identifiable { let id: Int }
  private enum Tab { case look, props }
  private enum Way { case accept, retake, cancel }

  @Environment(KioskModel.self) private var model
  @Environment(\.screen) private var screen
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var revealing: Bool
  @Namespace private var zoom
  @State private var viewing: Viewing?
  @State private var tapped: Way?
  @State private var tab = Tab.look
  // Chosen here and not yet confirmed by the booth.
  @State private var chosenFilter: String?
  @State private var chosenProps: PropsWorn?
  @State private var chosenMirror: Bool?

  init(snapshot: Snapshot, session: Session, template: Template, reveal: Bool) {
    self.snapshot = snapshot
    self.session = session
    self.template = template
    _revealing = State(initialValue: reveal)
  }

  private var filter: String { chosenFilter ?? session.filter }
  private var look: Look { Catalogue.shared.filter(filter)?.look ?? .unchanged }
  private var worn: PropsWorn { chosenProps ?? session.props }
  private var mirrored: Bool { chosenMirror ?? session.mirrored }

  private var filters: [Filter] { snapshot.booth.filters.compactMap(Catalogue.shared.filter) }
  private var asksLook: Bool { filters.count > 1 }
  private var asksProps: Bool { !KioskState.Offers.drawable(snapshot.booth.props).isEmpty && session.shots.contains { !($0.faces ?? []).isEmpty } }
  private var showing: Tab { asksLook && asksProps ? tab : asksLook ? .look : .props }
  private var one: Bool { session.shotCount == 1 }

  var body: some View {
    Room {
      if revealing {
        print
          .carried(.print)
          .frame(height: screen.height * 0.78)
          .rise()
          .padding(.horizontal, 48)
          .accessibilityIdentifier("reveal")
          // The one print goes from here to its place: no fading out of itself on the way.
          .transition(.asymmetric(insertion: .opacity, removal: .identity))
      } else {
        settled.transition(.asymmetric(insertion: .identity, removal: .opacity))
      }
    }
    .contentShape(.rect)
    .onTapGesture { if revealing { endReveal() } }
    .onAppear { model.sounds.chime() }
    // Every look the guest can tap next, before they do.
    .task(id: worn) { for look in [look] + filters.map(\.look) { Artwork.prepare(worn, on: session.shots, in: look) } }
    .task(id: filter) {
      guard asksProps else { return }
      Artwork.prepare(snapshot.booth.props, in: look)
      for prop in snapshot.booth.props { Artwork.prepare(PropsWorn(prop), on: Array(session.shots.prefix(1)), in: look) }
    }
    .task {
      guard revealing else { return }
      try? await Task.sleep(for: .seconds(2))
      endReveal()
    }
    .fullScreenCover(item: $viewing) { opened in
      PhotoViewer(
        pages: Inspected.photos(session, template, look: look, props: worn, mirrored: mirrored), current: opened.id, zoom: zoom, session: session,
        message: { "Printing as it is in \($0)s. Tap for more time." }
      ) { shot in
        // Opening the photo was the first tap; this is the second.
        Button {
          viewing = nil
          go(.retake, "retake", one ? nil : ["shot": shot])
        } label: {
          Label(one ? "Retake this photo" : "Retake photo \(shot)", systemImage: "arrow.counterclockwise")
        }
        .sideButton(large: true, glass: PhotoViewer<EmptyView>.glass)
        .accessibilityIdentifier("retake-one")
      }
    }
    .onChange(of: session.filter) { if chosenFilter == session.filter { chosenFilter = nil } }
    .onChange(of: session.props) { if chosenProps == session.props { chosenProps = nil } }
    .onChange(of: session.mirrored) { if chosenMirror == session.mirrored { chosenMirror = nil } }
  }

  private func endReveal() { withAnimation(still ? nil : .smooth(duration: 0.6)) { revealing = false } }

  private var print: some View {
    Composite(
      template: template, photos: Composite.photos(session), look: look, props: worn, mirrored: mirrored, zoom: zoom,
      onSlot: revealing ? nil : { viewing = Viewing(id: $0) })
  }

  private var settled: some View {
    let layout = screen.isPortrait ? AnyLayout(VStackLayout(spacing: 32)) : AnyLayout(HStackLayout(spacing: 40))
    let title = !asksLook && !asksProps ? "Here’s your photo" : showing == .look ? "Choose your look" : "Change the props"
    return VStack(spacing: 0) {
      ScreenHeader(title: title, progress: KioskState.progress(snapshot, at: .review)) {
        ConfirmButton(title: "Start over", icon: "xmark", question: "Lose these photos and start over?", confirm: "Start over", pending: pending(.cancel)) { go(.cancel, "cancel") }
          .accessibilityIdentifier("start-over")
      }
      .rise()
      ErrorLine(message: model.error)
      layout {
        print
          .carried(.print)
          .frame(maxWidth: .infinity, maxHeight: .infinity)
          // Over the choices as they come in, on its way past them.
          .zIndex(1)
        choices.rise(0.12)
      }
      .padding(.vertical, 24)
      footer.rise(0.12)
    }
    .padding(.horizontal, 48)
    .padding(.vertical, 32)
    .overlay { TimeLeft(session: session) }
  }

  // MARK: The choices

  private var choices: some View {
    VStack(spacing: 8) {
      if asksLook, asksProps {
        Picker("Change", selection: $tab) {
          Text("Look").tag(Tab.look)
          Text("Props").tag(Tab.props)
        }
        .pickerStyle(.segmented)
        .controlSize(.extraLarge)
        .padding(.bottom, 4)
        .accessibilityIdentifier("tabs")
      }
      ScrollView {
        if asksLook, showing == .look { looks } else if asksProps, showing == .props { props }
      }
      .scrollBounceBehavior(.basedOnSize)
      .fixedSize(horizontal: false, vertical: screen.isPortrait || !(asksLook || asksProps))
      if !screen.isPortrait { Spacer(minLength: 0) }
      // The mirror changes the whole photo the way a look does, so it lives with the looks.
      if showing == .look || !asksLook {
        if asksLook || asksProps { Divider().padding(.horizontal, 8) }
        Toggle(isOn: Binding { mirrored } set: { mirror($0) }) {
          HStack(spacing: 16) {
            swatch(look: look, mirrored: true).frame(width: ChoiceSwatch.size.width, height: ChoiceSwatch.size.height).clipShape(.rect(cornerRadius: 12))
            VStack(alignment: .leading, spacing: 2) {
              Text("Mirrored").font(.title3.weight(.semibold))
              Text("The way you saw yourself").font(.callout).foregroundStyle(Color.ivorySoft)
            }
            Spacer(minLength: 0)
          }
          // The words are part of the target, not just the switch.
          .contentShape(.rect)
          .onTapGesture { mirror(!mirrored) }
        }
        .padding(.leading, 8).padding(.trailing, 16).padding(.vertical, 8)
        .accessibilityIdentifier("mirror")
      }
    }
    .padding(Panel.pad)
    .panel()
    .frame(maxWidth: screen.isPortrait ? .infinity : (screen.width - 136) / 2.4)
  }

  private func mirror(_ on: Bool) {
    chosenMirror = on
    Task { if !(await model.command(session, "mirror", ["mirrored": on])) { chosenMirror = nil } }
  }

  private var looks: some View {
    // More than a row or a column holds go in a grid.
    let many = filters.count > 5
    let layout = screen.isPortrait ? AnyLayout(HStackLayout(spacing: 4)) : AnyLayout(VStackLayout(spacing: 4))
    let grid = Array(repeating: GridItem(.flexible(), spacing: 4), count: screen.isPortrait ? 6 : 4)
    return Group {
      if many { LazyVGrid(columns: grid, spacing: 4) { lookChoices(stacked: true) } } else { layout { lookChoices(stacked: screen.isPortrait) } }
    }
  }

  private func lookChoices(stacked: Bool) -> some View {
    ForEach(filters) { option in
      Choice(title: option.name, on: filter == option.id, stacked: stacked) {
        chosenFilter = option.id
        Task { if !(await model.command(session, "filter", ["filter": option.id])), chosenFilter == option.id { chosenFilter = nil } }
      } swatch: {
        swatch(look: option.look, mirrored: false)
      }
      .accessibilityIdentifier("filter-\(option.id)")
    }
  }

  private var props: some View {
    VStack(alignment: .leading, spacing: 8) {
      PropGrid(choices: propChoices(snapshot.booth.props), shots: session.shotCount, worn: worn) { next in
        chosenProps = next
        Task { if !(await model.command(session, "prop", next)), chosenProps == next { chosenProps = nil } }
      } swatch: { option in
        faceSwatch(option.id)
      }
      if worn.isMix { Text(mixLine(shots: session.shotCount)).font(.callout).foregroundStyle(Color.ivorySoft).padding(.horizontal, 8).fixedSize(horizontal: false, vertical: true) }
    }
  }

  @ViewBuilder private func swatch(look: Look, mirrored: Bool) -> some View {
    if let first = session.shots.first {
      CoveredPhoto(photo: .shot(first), box: Extent(width: 4.75, height: 3.5), look: look, props: worn, mirrored: mirrored).environment(\.pictureSize, .swatch)
    } else {
      Color.velvetLifted
    }
  }

  /// A prop on the biggest face in the first photo, close up.
  @ViewBuilder private func faceSwatch(_ id: String) -> some View {
    if let shot = session.shots.first, let frame = shot.frame, let face = shot.faces?.max(by: { $0.box.width < $1.box.width }) {
      FramedPhoto(shot: shot, frame: frame, crop: faceCrop(face, frame: frame, aspect: PropTile.aspect, zoom: PropTile.zoom), look: look, props: PropsWorn(id))
    } else {
      PropSwatch(prop: id)
    }
  }

  // MARK: The ways on

  private func pending(_ way: Way) -> Bool { model.busy && tapped == way }

  private func go(_ way: Way, _ command: String, _ body: [String: Int]? = nil) {
    tapped = way
    Task {
      await model.command(session, command, body)
      tapped = nil
    }
  }

  private var footer: some View {
    let layout = screen.isPortrait ? AnyLayout(VStackLayout(alignment: .leading, spacing: 12)) : AnyLayout(HStackLayout(spacing: 16))
    return layout {
      StillThere(session: session, message: { "Printing as it is in \($0)s. Tap for more time." }) {
        Text(one ? "Tap the photo for a closer look." : "Someone blinked? Tap a photo to look closer or retake it.")
          .font(.title3).foregroundStyle(Color.ivorySoft)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      HStack(spacing: 16) {
        if screen.isPortrait { Spacer(minLength: 0) }
        ConfirmButton(
          title: one ? "Retake" : "Retake all \(session.shotCount)", icon: "arrow.counterclockwise",
          question: one ? "Take this photo again?" : "Take all \(session.shotCount) photos again?", confirm: one ? "Retake" : "Retake all \(session.shotCount)",
          large: true, pending: pending(.retake)
        ) { go(.retake, "retake") }
        .accessibilityIdentifier("retake")
        Button {
          go(.accept, "accept")
        } label: {
          PendingLabel(title: "Print it", icon: "printer.fill", pending: pending(.accept))
        }
        .mainButton()
        .accessibilityIdentifier("accept")
      }
      .disabled(tapped != nil)
    }
  }
}
