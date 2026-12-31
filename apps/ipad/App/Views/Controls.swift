import BoothKit
import SwiftUI

/// The head of a screen: its title, where the guests are, and a way out.
struct ScreenHeader<Trailing: View>: View {
  let title: String
  var progress: (at: Int, of: Int)?
  @ViewBuilder var trailing: Trailing
  @Environment(\.screen) private var screen

  var body: some View {
    HStack(spacing: 24) {
      Text(title)
        .font(.display(screen.clamp(44, vw: 6, 72)))
        .tracking(-0.8)
        .lineLimit(1)
        .minimumScaleFactor(0.6)
        .accessibilityAddTraits(.isHeader)
        .rise()
      Spacer(minLength: 0)
      if let progress { FilmProgress(at: progress.at, of: progress.of) }
      trailing
    }
  }
}

/// Where the guests are, as a strip of film frames, counting only the screens this visit shows.
struct FilmProgress: View {
  let at: Int, of: Int
  var body: some View {
    HStack(spacing: 6) {
      ForEach(1...max(1, of), id: \.self) { n in
        let frame = RoundedRectangle(cornerRadius: 3)
        ZStack {
          if n < at {
            frame.fill(Color.ivory.opacity(0.55))
          } else if n == at {
            frame.fill(Color.gold).shadow(color: .gold.opacity(0.6), radius: 7)
          } else {
            frame.strokeBorder(Color.ivory.opacity(0.3))
          }
        }
        .frame(width: 28, height: 20)
      }
    }
    .accessibilityElement()
    .accessibilityLabel("Step \(at) of \(of)")
  }
}

/// What the booth said no with.
struct ErrorLine: View {
  let message: String?
  var body: some View {
    if let message {
      Label(message, systemImage: "exclamationmark.triangle.fill")
        .font(.title3)
        .foregroundStyle(Color.claret)
        .status()
        .padding(.top, 16)
        .accessibilityIdentifier("error")
    }
  }
}

/// A button's label, with a spinner for its icon while its command is on its way.
struct PendingLabel: View {
  let title: String, icon: String
  var pending = false
  var body: some View {
    Label {
      Text(title)
    } icon: {
      // The icon keeps its place, so the button does not change width under the finger.
      Image(systemName: icon).opacity(pending ? 0 : 1).overlay { if pending { ProgressView().tint(nil) } }
    }
  }
}

/// A button that throws photos away asks first, in a dialog out of the
/// button itself, and lets go after a few seconds: a stray finger, or the
/// back of a hand holding a drink, costs nothing.
struct ConfirmButton: View {
  let title: String, icon: String
  let question: String, confirm: String
  var large = false
  var pending = false
  let action: () -> Void
  @State private var asking = false

  var body: some View {
    Button { asking = true } label: { PendingLabel(title: title, icon: icon, pending: pending) }
      .sideButton(large: large)
      .confirmationDialog(question, isPresented: $asking, titleVisibility: .visible) {
        Button(confirm, role: .destructive, action: action)
      }
      .task(id: asking) {
        guard asking else { return }
        try? await Task.sleep(for: .seconds(6))
        if !Task.isCancelled { asking = false }
      }
  }
}

/// The last stretch before the review prints as it is, or the QR screen
/// closes: a line saying so. Any touch then asks for the full time again
/// (`KioskModel.touched`); nothing shows before, so nobody is hurried.
struct StillThere<Idle: View>: View {
  let session: Session
  let message: (Int) -> String
  @ViewBuilder var idle: Idle
  @Environment(KioskModel.self) private var model

  var body: some View {
    TimelineView(.periodic(from: .now, by: 0.25)) { _ in
      if let left = timeoutWarning(phase: session.phase, timeoutAt: session.timeoutAt, now: model.clock.now()) {
        Label { Text(message(left)).monospacedDigit() } icon: { Image(systemName: "hourglass").foregroundStyle(Color.gold) }
          .font(.title3)
          .status()
          .accessibilityIdentifier("still-there")
      } else {
        idle
      }
    }
  }
}

/// The gold hairline draining along the foot of the screen in that last stretch.
struct TimeLeft: View {
  let session: Session
  @Environment(KioskModel.self) private var model

  var body: some View {
    TimelineView(.periodic(from: .now, by: 0.25)) { _ in
      let now = model.clock.now()
      if let at = session.timeoutAt, timeoutWarning(phase: session.phase, timeoutAt: at, now: now) != nil {
        let share = at.timeIntervalSince(now) * 1000 / Catalogue.shared.timings.timeoutWarningMs
        Rectangle().fill(Color.gold).frame(height: 3).shadow(color: .gold, radius: 7)
          .scaleEffect(x: max(0, min(1, share)))
          .animation(.linear(duration: 0.3), value: share)
      }
    }
    .frame(maxHeight: .infinity, alignment: .bottom)
    .ignoresSafeArea()
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }
}

/// Small enough that all five looks and the mirror fit without scrolling.
enum ChoiceSwatch { static let size = CGSize(width: 60, height: 44) }

/// A look: a swatch of the guest's own photo in it, its name and a check.
/// Stacked, a tile for a row of them in portrait.
struct Choice<Swatch: View>: View {
  let title: String
  let on: Bool
  var stacked = false
  let action: () -> Void
  @ViewBuilder var swatch: Swatch

  var body: some View {
    let layout = stacked ? AnyLayout(VStackLayout(spacing: 6)) : AnyLayout(HStackLayout(spacing: 16))
    Button(action: action) {
      layout {
        if stacked {
          swatch.aspectRatio(4.75 / 3.5, contentMode: .fit).clipShape(.rect(cornerRadius: 12))
        } else {
          swatch.frame(width: ChoiceSwatch.size.width, height: ChoiceSwatch.size.height).clipShape(.rect(cornerRadius: 12))
        }
        Text(title).font(stacked ? .callout.weight(.semibold) : .title3.weight(.semibold)).lineLimit(1)
        if !stacked {
          Spacer(minLength: 0)
          Image(systemName: "checkmark").font(.title3.weight(.bold)).foregroundStyle(Color.gold).opacity(on ? 1 : 0).padding(.trailing, 8)
        }
      }
      .padding(8)
      .chosen(on)
    }
    .buttonStyle(.press(0.985))
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(title)
    .accessibilityAddTraits(on ? [.isButton, .isSelected] : .isButton)
  }
}

/// A prop's swatch: wide enough that four rows of them fit beside the viewfinder.
enum PropTile {
  static let aspect = 1.55
  /// Face widths across, far enough back for the halo and the bow tie.
  static let zoom = 3.5
}

/// The props as a grid of tiles, each with a swatch.
struct PropGrid<Swatch: View>: View {
  let choices: [Prop]
  let chosen: String
  let onPick: (String) -> Void
  @ViewBuilder var swatch: (Prop) -> Swatch
  @Environment(\.screen) private var screen

  var body: some View {
    let columns = Array(repeating: GridItem(.flexible(minimum: 0), spacing: 4, alignment: .top), count: screen.isPortrait ? 7 : 4)
    LazyVGrid(columns: columns, spacing: 4) {
      ForEach(choices) { prop in
        let on = chosen == prop.id
        Button {
          onPick(prop.id)
        } label: {
          VStack(spacing: 6) {
            Color.clear.aspectRatio(PropTile.aspect, contentMode: .fit).overlay { swatch(prop) }.clipShape(.rect(cornerRadius: 14))
            Text(prop.name)
              .font(.callout.weight(.semibold))
              .multilineTextAlignment(.center)
              .lineLimit(2)
              .minimumScaleFactor(0.85)
          }
          .padding(6)
          .frame(maxWidth: .infinity)
          .chosen(on)
        }
        .buttonStyle(.press())
        .accessibilityLabel(prop.name)
        .accessibilityAddTraits(on ? .isSelected : [])
        .accessibilityIdentifier("prop-\(prop.id)")
      }
    }
  }
}

/// A prop's artwork on its own, when there is no face to show it on.
struct PropSwatch: View {
  let prop: String
  var body: some View {
    ZStack {
      if let art = Artwork.prop(prop) {
        Image(uiImage: art).resizable().scaledToFit().padding(6)
      } else {
        Image(systemName: "nosign").font(.system(size: 30, weight: .light)).foregroundStyle(Color.ivorySoft)
      }
    }
  }
}
