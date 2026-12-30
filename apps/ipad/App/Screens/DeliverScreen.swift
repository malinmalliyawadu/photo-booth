import BoothKit
import CoreImage.CIFilterBuiltins
import SwiftUI

/// The print, as it was printed and sent, beside a gift tag with the QR code
/// to the gallery, and the print's progress under it. With no gallery there is
/// no tag: the print is the keepsake, and the line says where it comes out.
struct DeliverScreen: View {
  let snapshot: Snapshot
  let session: Session
  let template: Template
  @Environment(KioskModel.self) private var model
  @Environment(\.screen) private var screen

  var body: some View {
    let link = snapshot.qr.link(session: session.id)
    let layout = screen.isPortrait ? AnyLayout(VStackLayout(spacing: 32)) : AnyLayout(HStackLayout(spacing: 40))
    Room {
      VStack(spacing: 0) {
        ScreenHeader(title: "That’s a keeper", progress: KioskState.progress(snapshot, at: .done)) {}
        ErrorLine(message: model.error)
        Group {
          if let link {
            layout {
              Composite(session, template, over: true).inspectable(template, session.webUrl, session: session).carried(.print).frame(maxWidth: .infinity, maxHeight: .infinity)
              tag(link).rise(0.14).frame(width: screen.isPortrait ? nil : (screen.width - 136) / 2.3)
            }
          } else {
            VStack(spacing: 24) {
              Composite(session, template, over: true).inspectable(template, session.webUrl, session: session).carried(.print).aspectRatio(printRatio(template.extent, mat: true), contentMode: .fit).frame(maxWidth: 896)
              PrintLine(status: session.print).font(.title2).status().rise(0.14)
            }
            .frame(maxHeight: .infinity)
          }
        }
        .padding(.vertical, 24)
        HStack(spacing: 16) {
          StillThere(session: session, message: { "This screen closes in \($0)s. Tap anywhere to keep it." }) {}
          Spacer(minLength: 0)
          Button {
            Task { await model.command(session, "finish") }
          } label: {
            PendingLabel(title: "Done", icon: "checkmark", pending: model.busy)
          }
          .mainButton()
          .disabled(model.busy)
          .accessibilityIdentifier("done")
        }
      }
      .padding(.horizontal, 48)
      .padding(.vertical, 32)
      .overlay { TimeLeft(session: session) }
    }
    // The print is in the tray: the review's chime, so the ear learns it.
    .onChange(of: session.print == "printed", initial: true) { _, printed in if printed { model.sounds.chime() } }
  }

  private func tag(_ link: String) -> some View {
    // Big enough to scan from a step back, and in portrait still smaller than the print over it.
    let side = min(screen.height * 0.31, screen.width * 0.34)
    return VStack(spacing: 20) {
      VStack(spacing: 16) {
        QRCode(text: link).frame(width: side, height: side)
        Line().stroke(Color.velvet.opacity(0.25), style: StrokeStyle(lineWidth: 1, dash: [4, 4])).frame(height: 1)
        Label("Scan to keep them", systemImage: "qrcode").font(.display(30))
      }
      .foregroundStyle(Color.velvet)
      .padding(.horizontal, 28).padding(.top, 28).padding(.bottom, 24)
      .fixedSize()
      .background { Ticket().fill(Color.ivory).shadow(color: .black.opacity(0.45), radius: 24, y: 16) }
      galleryLine.font(.title3).foregroundStyle(Color.ivorySoft).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true).frame(maxWidth: 400)
      PrintLine(status: session.print).font(.title3).status()
    }
  }

  private var galleryLine: Text {
    guard let name = session.guestName else { return Text("Your photos will be in the gallery in a moment.") }
    return Text("Your photos will be in the gallery in a moment, under \(Text(name).fontWeight(.semibold).foregroundStyle(Color.ivory)).")
  }

  /// A gift tag: a card with a bite out of each side.
  private nonisolated struct Ticket: Shape {
    func path(in r: CGRect) -> Path {
      let bites = [r.minX, r.maxX].reduce(into: Path()) { $0.addEllipse(in: CGRect(x: $1 - 12, y: r.midY - 12, width: 24, height: 24)) }
      return Path(roundedRect: r, cornerRadius: 28).subtracting(bites)
    }
  }

  private nonisolated struct Line: Shape {
    func path(in r: CGRect) -> Path {
      Path {
        $0.move(to: CGPoint(x: r.minX, y: r.midY))
        $0.addLine(to: CGPoint(x: r.maxX, y: r.midY))
      }
    }
  }
}

private struct PrintLine: View {
  let status: String?
  var body: some View {
    HStack(spacing: 10) {
      switch status {
      case "printed": line("Your print is in the tray", "checkmark", .sage)
      case "failed": line("The print did not come out; the attendant can print it again", "printer", .claret)
      case "skipped": line("The printer needs a refill; your photos are safe", "printer", .amber)
      default:
        ProgressView()
        Text("Printing your copy")
      }
    }
    .accessibilityElement(children: .combine)
    .accessibilityIdentifier("print-status")
  }

  @ViewBuilder private func line(_ text: String, _ icon: String, _ tone: Color) -> some View {
    Image(systemName: icon).foregroundStyle(tone)
    Text(text).foregroundStyle(tone).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
  }
}

/// Made on the iPad from the link itself, so it never waits on the network.
struct QRCode: View {
  let text: String
  @State private var image: CGImage?

  var body: some View {
    Color.clear.overlay {
      if let image {
        Image(decorative: image, scale: 1).interpolation(.none).resizable().scaledToFit()
          .accessibilityElement()
          .accessibilityLabel("QR code for your photos")
          .accessibilityIdentifier("qr")
      }
    }
    .task(id: text) { image = await Self.draw(text) }
  }

  private nonisolated static let context = CIContext()

  @concurrent private static func draw(_ text: String) async -> CGImage? {
    let (ink, paper) = await (CIColor(color: UIColor(Color.velvet)), CIColor(color: UIColor(Color.ivory)))
    let code = CIFilter.qrCodeGenerator()
    code.message = Data(text.utf8)
    code.correctionLevel = "M"
    let colours = CIFilter.falseColor()
    colours.inputImage = code.outputImage
    colours.color0 = ink
    colours.color1 = paper
    return colours.outputImage.flatMap { context.createCGImage($0, from: $0.extent) }
  }
}
