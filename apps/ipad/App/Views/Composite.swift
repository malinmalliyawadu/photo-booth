import BoothKit
import SwiftUI

extension View {
  func mirrored(_ on: Bool = true) -> some View { scaleEffect(x: on ? -1 : 1) }
}

/// A photo to draw: a shot with its frame's size and faces, or a sample.
enum Photo: Equatable {
  case shot(Shot)
  case sample(String)

  var path: String {
    switch self {
    case .shot(let shot): shot.url
    case .sample(let path): path
    }
  }
}

/// A layout with photos in its slots, as large as its space allows. Until a
/// session is composed the kiosk draws it from the slot rectangles, with the
/// props, look and mirror on the photos and never on the overlay; after,
/// `composed` is the booth's own JPEG, which is exactly what was printed.
struct Composite: View {
  let template: Template
  var photos: [Int: Photo] = [:]
  var composed: String?
  var look = Look.unchanged
  var props = PropsWorn.none
  var mirrored = false
  /// Makes each photo a button, for looking closely: called with its shot.
  var onSlot: ((Int) -> Void)?
  /// Where the full-screen photo grows out of its slot.
  var zoom: Namespace.ID?

  static func photos(_ session: Session) -> [Int: Photo] { Dictionary(session.shots.map { ($0.shot, .shot($0)) }) { _, last in last } }
  static func samples(_ count: Int) -> [Int: Photo] { Dictionary(uniqueKeysWithValues: (1...max(1, count)).map { ($0, .sample("/samples/sample-\(($0 - 1) % 8 + 1).jpg")) }) }

  /// Draws the photos under the booth's JPEG too, so a print already on screen does not blink out while it loads.
  var over = false

  /// A session as it was printed, or as it will be.
  init(_ session: Session, _ template: Template, over: Bool = false) {
    self.over = over
    self.template = template
    photos = Self.photos(session)
    composed = session.webUrl
    look = Catalogue.shared.filter(session.filter)?.look ?? .unchanged
    props = session.props
    mirrored = session.mirrored
  }

  init(
    template: Template, photos: [Int: Photo] = [:], composed: String? = nil, look: Look = .unchanged, props: PropsWorn = .none, mirrored: Bool = false,
    zoom: Namespace.ID? = nil, onSlot: ((Int) -> Void)? = nil
  ) {
    self.template = template
    self.photos = photos
    self.composed = composed
    self.look = look
    self.props = props
    self.mirrored = mirrored
    self.zoom = zoom
    self.onSlot = onSlot
  }

  var body: some View {
    let ratio = printRatio(template.extent, mat: true)
    GeometryReader { space in
      let width = min(space.size.width, space.size.height * ratio)
      let mat = width * matShare
      print(width: width - 2 * mat)
        .padding(mat)
        .background {
          Color.ivory
            .shadow(color: .black.opacity(0.55), radius: 26, y: 20)
            .shadow(color: .black.opacity(0.4), radius: 10, y: 6)
        }
        .position(x: space.size.width / 2, y: space.size.height / 2)
    }
    .accessibilityElement(children: onSlot == nil ? .ignore : .contain)
    .accessibilityLabel(template.name)
  }

  private func print(width: CGFloat) -> some View {
    let scale = width / template.width
    let size = CGSize(width: width, height: template.height * scale)
    return ZStack(alignment: .topLeading) {
      Color.velvetLifted
      if composed == nil || over {
        ForEach(Array(template.slots.enumerated()), id: \.offset) { index, slot in
          slotPhoto(slot, scale: scale)
            .zooms(from: template.slots.firstIndex { $0.shot == slot.shot } == index ? slot.shot : nil, in: zoom)
            .frame(width: slot.width * scale, height: slot.height * scale)
            .offset(x: slot.x * scale, y: slot.y * scale)
        }
        BoothImage(path: template.screenUrl).allowsHitTesting(false)
      }
      if let composed { BoothImage(path: composed) }
      if let onSlot { slotButtons(scale: scale, onSlot) }
    }
    .frame(width: size.width, height: size.height)
    .clipped()
  }

  @ViewBuilder private func slotPhoto(_ slot: Slot, scale: CGFloat) -> some View {
    if let photo = photos[slot.shot] {
      CoveredPhoto(photo: photo, box: slot.extent, look: look, props: props, mirrored: mirrored)
        .background(Color.velvetEdge)
    } else {
      Color.velvetEdge.overlay { Text("\(slot.shot)").font(.display(24)).foregroundStyle(Color.ivoryFaint) }
    }
  }

  private func slotButtons(scale: CGFloat, _ onSlot: @escaping (Int) -> Void) -> some View {
    ForEach(Array(template.slots.enumerated()), id: \.offset) { index, slot in
      Button { onSlot(slot.shot) } label: { Color.velvet.opacity(0.001) }
        .buttonStyle(.plain)
        .frame(width: slot.width * scale, height: slot.height * scale)
        .offset(x: slot.x * scale, y: slot.y * scale)
        .accessibilityLabel("Photo \(slot.shot)")
        .accessibilityHint("Opens it full screen")
        .accessibilityIdentifier("slot-\(index + 1)")
    }
  }
}

extension View {
  /// Marks what a `PhotoViewer` page grows out of.
  @ViewBuilder func zooms(from id: Int?, in space: Namespace.ID?) -> some View {
    if let id, let space { matchedTransitionSource(id: id, in: space) } else { self }
  }

  /// Makes a finished print a button that opens it full screen.
  func inspectable(_ template: Template, _ path: String?, session: Session? = nil) -> some View {
    modifier(InspectPrint(template: template, path: path, session: session))
  }
}

private struct InspectPrint: ViewModifier {
  let template: Template
  let path: String?
  let session: Session?
  @Namespace private var zoom
  @State private var open = false

  func body(content: Content) -> some View {
    content
      .matchedTransitionSource(id: 0, in: zoom)
      .contentShape(.rect)
      .onTapGesture { open = path != nil }
      .accessibilityAddTraits(.isButton)
      .accessibilityHint("Opens it full screen")
      .accessibilityIdentifier("inspect-print")
      .fullScreenCover(isPresented: $open) {
        PhotoViewer(pages: path.map { [.print(template, $0)] } ?? [], current: 0, zoom: zoom, session: session, message: { "This screen closes in \($0)s. Tap for more time." }) { _ in }
      }
  }
}

/// A photo filling a box as a slot crops it: centred cover, props and all. A
/// photo that does not know its size is the same crop without the props.
struct CoveredPhoto: View {
  let photo: Photo
  let box: Extent
  var look = Look.unchanged
  var props = PropsWorn.none
  var mirrored = false

  var body: some View { drawn.finished(look) }

  @ViewBuilder private var drawn: some View {
    if case .shot(let shot) = photo, let frame = shot.frame {
      FramedPhoto(shot: shot, frame: frame, crop: coverCrop(frame: frame, slot: box), look: look, props: props, mirrored: mirrored)
    } else {
      BoothImage(path: photo.path, look: look, covers: true).mirrored(mirrored)
    }
  }
}

/// Part of a photo filling its space. The whole frame is laid out at the
/// scale the crop needs, with the props at the frame's own coordinates, which
/// is where the compositor draws them; the look and the mirror then take the
/// visible box, photo and props together, as on the print.
struct FramedPhoto: View {
  let shot: Shot
  let frame: Extent
  let crop: Crop
  var look = Look.unchanged
  var props = PropsWorn.none
  var mirrored = false

  var body: some View {
    FrameLayer(crop: crop) {
      BoothImage(path: shot.url, look: look)
      PropLayer(faces: (shot.faces ?? []).enumerated().map { ($0.offset, $0.element) }, props: props, shot: shot.shot, look: look, frame: frame)
    }
    .mirrored(mirrored)
  }
}

/// Lays its content out as a whole camera frame, of which only `crop` shows.
struct FrameLayer<Content: View>: View {
  let crop: Crop
  @ViewBuilder var content: Content

  var body: some View {
    GeometryReader { space in
      let (w, h) = (space.size.width / crop.width, space.size.height / crop.height)
      ZStack(alignment: .topLeading) { content }
        .frame(width: w, height: h)
        .offset(x: -crop.x * w, y: -crop.y * h)
        .frame(width: space.size.width, height: space.size.height, alignment: .topLeading)
        .clipped()
    }
  }
}

/// Each face's prop, over a space that is the whole frame.
struct PropLayer: View {
  let faces: [(id: Int, face: Face)]
  let props: PropsWorn
  /// Which photo this is: a mix is another one in each.
  let shot: Int
  var look = Look.unchanged
  let frame: Extent

  var body: some View {
    if props != .none {
      GeometryReader { space in
        let scale = space.size.width / frame.width
        ForEach(Array(faces.enumerated()), id: \.element.id) { index, seen in
          let id = props.wears(seen.face.seat, index: index, shot: shot)
          if let worn = Catalogue.shared.prop(id), let at = placeProp(worn, on: seen.face, frame: frame), let art = Artwork.prop(id, view: at.view, look: look) {
            Image(uiImage: art)
              .resizable()
              .frame(width: at.width * scale, height: at.height * scale)
              .rotationEffect(.degrees(at.angle))
              .position(x: at.x * scale, y: at.y * scale)
          }
        }
      }
      .allowsHitTesting(false)
      .accessibilityHidden(true)
    }
  }
}
