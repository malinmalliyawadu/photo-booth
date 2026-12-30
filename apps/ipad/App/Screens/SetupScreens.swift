import SwiftUI

/// The first launch, and after the address is cleared in Settings: which
/// booth this iPad belongs to. The attendant's screen, never a guest's.
struct SetupScreen: View {
  @Environment(KioskModel.self) private var model
  @State private var typed = ""
  @State private var problem: String?
  @State private var checking = false
  @FocusState private var focused: Bool

  var body: some View {
    NavigationStack {
      Form {
        Section {
          TextField("Booth address", text: $typed, prompt: Text(verbatim: "booth.example"))
            .keyboardType(.URL)
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .submitLabel(.go)
            .focused($focused)
            .onSubmit(connect)
            .accessibilityIdentifier("address")
        } header: {
          Text("Address")
        } footer: {
          if let problem {
            Label(problem, systemImage: "exclamationmark.triangle.fill").foregroundStyle(Color.claret).accessibilityIdentifier("address-problem")
          } else {
            Text("The address the booth’s own pages open at, such as booth.your-tailnet.ts.net.")
          }
        }
      }
      .navigationTitle("Which booth is this?")
      .toolbar {
        ToolbarItem(placement: .confirmationAction) {
          if checking { ProgressView() } else { Button("Connect", action: connect).disabled(typed.isEmpty) }
        }
      }
    }
    .onAppear { focused = true }
  }

  private func connect() {
    guard !checking, !typed.isEmpty else { return }
    checking = true
    problem = nil
    Task {
      problem = await model.connect(to: typed)
      checking = false
    }
  }
}

/// Before the first word from the booth: a controller still starting, or an iPad on the wrong Wi-Fi.
struct FindingScreen: View {
  @Environment(KioskModel.self) private var model
  @State private var slow = false

  var body: some View {
    Room {
      ContentUnavailableView {
        Label { Text("Looking for the booth").font(.displayItalic(52)) } icon: { ProgressView().controlSize(.extraLarge) }
      } description: {
        if slow {
          Text("No answer yet from \(model.client?.base.host() ?? "the booth"). Check that the controller is on, and that this iPad is on its network.").font(.title3)
        }
      } actions: {
        if slow { Button("Change the address", systemImage: "network") { model.forgetAddress() }.sideButton() }
      }
    }
    .task {
      try? await Task.sleep(for: .seconds(6))
      withAnimation { slow = true }
    }
  }
}
