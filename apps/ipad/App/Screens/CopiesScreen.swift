import BoothKit
import SwiftUI

/// "Print a copy": the evening's prints, newest first, for a guest to find
/// theirs; then that print with the button, or the reason there is none; then
/// "On its way". The rule is `CopyBooth`'s, which the booth checks again.
struct CopiesScreen: View {
  let snapshot: Snapshot
  @Environment(KioskModel.self) private var model
  @State private var prints: [EveningPrint]?
  @State private var failed = false
  @State private var attempt = 0
  @State private var chosen: String?
  @State private var sent = false

  var body: some View {
    Group {
      if let index = prints?.firstIndex(where: { $0.id == chosen }), let print = prints?[index], let template = layout(print) {
        CopyScreen(print: print, template: template, booth: CopyBooth(snapshot), sent: sent) {
          withAnimation(.scene) { chosen = nil }
        } onSent: {
          prints?[index].guestCopies = $0
          sent = true
        }
      } else {
        list
      }
    }
    .task(id: attempt) {
      failed = false
      do { prints = try await model.client?.prints() } catch { failed = !Task.isCancelled }
    }
  }

  private func layout(_ print: EveningPrint) -> Template? { snapshot.templates.first { $0.id == print.templateId } }

  private var list: some View {
    Room {
      ScrollView {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 24), count: 4), spacing: 28) {
          ForEach(Array((prints ?? []).enumerated()), id: \.element.id) { i, print in
            if let template = layout(print) { tile(print, template).rise(Double(min(i, 11)) * 0.04) }
          }
        }
        .padding(.horizontal, 48)
        .padding(.vertical, 24)
      }
      .overlay { if prints?.isEmpty ?? true { nothing } }
      // The prints pass under the title, which the system keeps legible.
      .safeAreaBar(edge: .top) {
        ScreenHeader(title: "Find your print") {
          Button(action: model.backToAttract) { Label("Back", systemImage: "arrow.left") }.sideButton()
        }
        .padding(.horizontal, 48)
        .padding(.vertical, 32)
      }
    }
  }

  @ViewBuilder private var nothing: some View {
    if failed {
      ContentUnavailableView {
        Label("Couldn’t reach the booth", systemImage: "wifi.exclamationmark")
      } actions: {
        Button { attempt += 1 } label: { Label("Try again", systemImage: "arrow.counterclockwise") }.sideButton()
      }
    } else if prints == nil {
      ProgressView("Finding tonight’s prints").controlSize(.extraLarge).font(.title2)
    } else {
      ContentUnavailableView("No prints yet tonight", systemImage: "photo.on.rectangle.angled", description: Text("Yours will be the first."))
    }
  }

  private func tile(_ print: EveningPrint, _ template: Template) -> some View {
    Button {
      sent = false
      withAnimation(.scene) { chosen = print.id }
    } label: {
      VStack(spacing: 12) {
        Composite(template: template, composed: print.thumbUrl).carried(.copy(print.id)).aspectRatio(5 / 4, contentMode: .fit)
        Text(print.createdAt, format: .dateTime.hour().minute()).font(.title3).monospacedDigit().foregroundStyle(Color.ivorySoft)
      }
      .padding(8)
    }
    .buttonStyle(.press())
    .accessibilityElement(children: .ignore)
    .accessibilityAddTraits(.isButton)
    .accessibilityLabel("Print taken at \(print.createdAt.formatted(date: .omitted, time: .shortened))")
    .accessibilityIdentifier("print-\(print.id)")
  }
}

private struct CopyScreen: View {
  let print: EveningPrint
  let template: Template
  let booth: CopyBooth
  let sent: Bool
  let onBack: () -> Void
  let onSent: (Int) -> Void
  @Environment(KioskModel.self) private var model
  @Environment(\.screen) private var screen
  @State private var busy = false
  @State private var error: String?

  var body: some View {
    let refusal = error ?? booth.refusal(CopySession(print), now: model.clock.now())
    let layout = screen.isPortrait ? AnyLayout(VStackLayout(spacing: 32)) : AnyLayout(HStackLayout(spacing: 40))
    Room {
      VStack(spacing: 0) {
        ScreenHeader(title: sent ? "On its way" : "Another copy") {
          if !sent { Button(action: onBack) { Label("All prints", systemImage: "arrow.left") }.sideButton().disabled(busy) }
        }
        layout {
          Composite(template: template, composed: print.webUrl)
            .inspectable(template, print.webUrl)
            .carried(.copy(print.id))
            .aspectRatio(printRatio(template.extent, mat: true), contentMode: .fit)
            .frame(maxWidth: .infinity, maxHeight: screen.isPortrait ? nil : .infinity)
          words(refusal).rise(0.12).frame(width: screen.isPortrait ? nil : (screen.width - 136) / 2.4, alignment: .leading)
        }
        .padding(.vertical, 24)
        .frame(maxHeight: .infinity)
        HStack {
          Spacer()
          if sent {
            Button(action: model.backToAttract) { Label("Done", systemImage: "checkmark") }.mainButton().accessibilityIdentifier("copy-done")
          } else {
            Button(action: send) { PendingLabel(title: "Print a copy", icon: "printer.fill", pending: busy) }
              .mainButton()
              .disabled(busy || refusal != nil)
              .accessibilityIdentifier("print-copy")
          }
        }
      }
      .padding(.horizontal, 48)
      .padding(.vertical, 32)
    }
    .task(id: sent) {
      guard sent else { return }
      try? await Task.sleep(for: .seconds(12))
      if !Task.isCancelled { model.backToAttract() }
    }
  }

  private func words(_ refusal: String?) -> some View {
    let portrait = screen.isPortrait
    return VStack(alignment: portrait ? .center : .leading, spacing: 24) {
      Text("Taken at \(print.createdAt, format: .dateTime.hour().minute())").font(.title3).monospacedDigit().foregroundStyle(Color.ivorySoft)
      if sent {
        Label("Printing your copy", systemImage: "checkmark").font(.title2).foregroundStyle(Color.sage).accessibilityIdentifier("copy-sent")
        Text("Collect it from the printer’s tray in about a minute.").font(.title3).foregroundStyle(Color.ivorySoft)
      } else if let refusal {
        Text(refusal).font(.title2).foregroundStyle(Color.amber).accessibilityIdentifier("copy-refusal")
      } else {
        Text("The same print again, out of the printer in about a minute.").font(.title3).foregroundStyle(Color.ivorySoft)
        if booth.guestCopyLimit > 1 {
          Text("\(booth.copiesLeft(of: print.guestCopies)) of \(booth.guestCopyLimit) copies left for this print").font(.title3).monospacedDigit().foregroundStyle(Color.ivorySoft)
        }
      }
    }
    .multilineTextAlignment(portrait ? .center : .leading)
    .frame(maxWidth: 384, alignment: portrait ? .center : .leading)
  }

  private func send() {
    guard let client = model.client else { return }
    struct Answer: Decodable { let guestCopies: Int }
    busy = true
    error = nil
    Task {
      defer { busy = false }
      do {
        onSent(try JSONDecoder().decode(Answer.self, from: await client.post("/api/sessions/\(print.id)/copy")).guestCopies)
      } catch let refused as BoothClient.Refusal {
        error = refused.message
      } catch {
        self.error = BoothClient.unreachable
      }
    }
  }
}
