import BoothKit
import SwiftUI

struct PausedScreen: View {
  @Environment(KioskModel.self) private var model
  @Environment(\.screen) private var screen
  var body: some View {
    Room {
      VStack(spacing: 28) {
        if let name = model.snapshot?.booth.eventName, coupleNames(name) != nil {
          Wordmark(name: name, size: 40, width: screen.width * 0.7)
        } else {
          Aperture().foregroundStyle(Color.gold).frame(width: 72, height: 72)
        }
        Text("Back in a moment").font(.display(screen.clamp(56, vw: 9, 112)))
        Rule().frame(width: 256)
        Text("The booth is taking a short break.").font(.title2).foregroundStyle(Color.ivorySoft)
      }
      .padding(40)
    }
    .accessibilityIdentifier("paused")
  }
}

/// Between the print going and the files landing: the guests' print stays
/// where they can see it.
struct ComposingScreen: View {
  let snapshot: Snapshot
  @Environment(\.screen) private var screen

  var body: some View {
    Room {
      VStack(spacing: 32) {
        if let session = snapshot.session, let template = snapshot.templates.first(where: { $0.id == session.templateId }) {
          Composite(session, template).carried(.print).frame(height: screen.height * 0.6)
        }
        HStack(spacing: 16) {
          ProgressView()
          Text("Developing your print")
        }
        .font(.title2.weight(.semibold))
        .status()
      }
      .padding(48)
    }
    .accessibilityElement(children: .combine)
    .accessibilityIdentifier("composing")
  }
}

/// A session that failed: what it means for the guest's photos, never why. The reason is the attendant's, on admin.
struct EndedScreen: View {
  let photosSafe: Bool
  @Environment(KioskModel.self) private var model
  @Environment(\.screen) private var screen
  var body: some View {
    Button(action: model.dismissEnded) {
      Room {
        VStack(spacing: 24) {
          Text("That didn’t work").font(.display(screen.clamp(56, vw: 9, 112)))
          Text(
            photosSafe
              ? "Sorry about that. Your photos are safe, but the print could not be made. The attendant can print it for you."
              : "Sorry about that. The camera stopped answering, so the photos were not taken. Tap to start again."
          )
          .font(.title2).foregroundStyle(Color.ivorySoft).multilineTextAlignment(.center).frame(maxWidth: 672)
        }
        .padding(40)
      }
    }
    .buttonStyle(.plain)
    .accessibilityIdentifier("ended")
    .task {
      try? await Task.sleep(for: .seconds(8))
      if !Task.isCancelled { model.dismissEnded() }
    }
  }
}
