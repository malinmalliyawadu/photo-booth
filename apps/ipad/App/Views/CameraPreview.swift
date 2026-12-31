import BoothKit
import SwiftUI

/// The camera as the guests see it: mirrored, in the look and props they
/// picked, and cropped to exactly what the layout keeps of this shot, with
/// film corners where the photo ends.
struct CameraPreview: View {
  let slots: [Slot]
  let shot: Int
  var props = PropsWorn.none
  var look = Look.unchanged
  /// Told how many faces there are, for a screen that plans for them.
  var onPeople: ((Int) -> Void)?

  @Environment(KioskModel.self) private var model

  var body: some View {
    let ipad = model.snapshot?.booth.usesIPadCamera ?? true
    let camera = model.camera
    let frame = ipad ? camera.frame : Extent(width: 3, height: 2)
    let crop = viewfinderCrop(frame: frame, slots: slots, shot: shot)
    let follows = ipad && camera.isLive && (props != .none || onPeople != nil)
    ZStack {
      ZStack {
        if ipad {
          LivePicture(hub: camera.hub, crop: crop, look: look)
          if props != .none {
            FrameLayer(crop: crop) { LiveProps(follower: model.follower, props: props, shot: shot, look: look, frame: frame) }.mirrored()
          }
        } else {
          OtherCamera()
        }
      }
      // The glow is left to the photo: here it would be a second camera, blurred at every frame.
      .finished(look.withoutGlow)
      Corners().padding(24)
    }
    .aspectRatio(crop.width * frame.width / (crop.height * frame.height), contentMode: .fit)
    .accessibilityElement()
    .accessibilityLabel("The camera’s view of you")
    .accessibilityIdentifier("viewfinder")
    .task(id: follows) {
      if follows { await model.follower.follow(camera.hub) }
    }
    .background { if let onPeople { Headcount(follower: model.follower, onPeople: onPeople) } }
  }
}

/// The props on the faces as they move, redrawn by themselves: the faces
/// change twenty times a second, and nothing around them does.
private struct LiveProps: View {
  let follower: FaceFollower
  let props: PropsWorn, shot: Int, look: Look, frame: Extent
  var body: some View { PropLayer(faces: follower.faces.map { ($0.id, $0.seatedFace) }, props: props, shot: shot, look: look, frame: frame) }
}

private struct Headcount: View {
  let follower: FaceFollower
  let onPeople: (Int) -> Void
  var body: some View { Color.clear.onChange(of: follower.faces.count, initial: true) { _, count in onPeople(count) } }
}

/// In place of the picture when the booth shoots with another camera.
private struct OtherCamera: View {
  var body: some View {
    ZStack {
      EllipticalGradient(colors: [Color.velvetEdge, .velvetRaised, .velvet], center: UnitPoint(x: 0.5, y: 0.35), endRadiusFraction: 0.7)
      Image(systemName: "camera").font(.system(size: 72, weight: .thin)).foregroundStyle(Color.ivoryFaint).opacity(0.6)
    }
  }
}
