import BoothKit
import SwiftUI

/// The layouts on offer, each shown as the print it makes.
struct PickerScreen: View {
  let snapshot: Snapshot
  @Environment(KioskModel.self) private var model

  var body: some View {
    let layouts = KioskState.layouts(snapshot)
    let columns = layouts.count <= 3 ? max(1, layouts.count) : (layouts.count + 1) / 2
    Room {
      VStack(spacing: 0) {
        ScreenHeader(title: "Choose your layout", progress: KioskState.progress(snapshot, at: .layout)) {
          Button(action: model.backToAttract) { Label("Back", systemImage: "arrow.left") }.sideButton()
        }
        ErrorLine(message: model.error)
        if layouts.isEmpty {
          ContentUnavailableView("No layouts are switched on", systemImage: "rectangle.on.rectangle.slash", description: Text("The attendant can fix that from the admin page."))
        }
        GlassEffectContainer(spacing: 0) { VStack(spacing: 20) {
          ForEach(Array(stride(from: 0, to: layouts.count, by: columns)), id: \.self) { start in
            HStack(spacing: 20) {
              ForEach(start..<(start + columns), id: \.self) { i in
                if i < layouts.count { card(layouts[i], number: i + 1) } else { Color.clear }
              }
            }
          }
        } }
        .padding(.top, 28)
      }
      .padding(.horizontal, 48)
      .padding(.vertical, 32)
    }
    .disabled(model.busy)
  }

  private func card(_ t: Template, number: Int) -> some View {
    Button {
      model.pick(t)
    } label: {
      VStack(spacing: 16) {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
          Text(t.name).font(.display(30)).lineLimit(1)
          Spacer(minLength: 0)
          Text(t.shotCount == 1 ? "1 photo" : "\(t.shotCount) photos").font(.title3).monospacedDigit().foregroundStyle(Color.ivorySoft).fixedSize()
        }
        Composite(template: t, photos: Composite.samples(t.shotCount)).carried(.layout(t.id)).padding(.bottom, 4)
      }
      .padding(24)
      .contentShape(.rect(cornerRadius: Panel.radius))
      .glassEffect(.regular.interactive(), in: .rect(cornerRadius: Panel.radius))
    }
    .buttonStyle(.plain)
    .accessibilityElement(children: .ignore)
    .accessibilityAddTraits(.isButton)
    .accessibilityLabel("\(t.name), \(t.shotCount == 1 ? "1 photo" : "\(t.shotCount) photos")")
    .accessibilityIdentifier("layout-\(number)")
    .rise(0.09 + Double(number - 1) * 0.08)
  }
}
