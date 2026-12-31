import Foundation
import Testing

@testable import BoothKit

/// Core's own answers, written out by `pnpm ipad:assets`: what the web
/// kiosk draws, and the compositor prints, this app must work out alike.
private struct Parity: Decodable {
  struct Cover: Decodable { let frame, slot: Extent, crop: Crop }
  struct Viewfinder: Decodable { let frame: Extent, slots: [Slot], shot: Int, crop: Crop }
  struct Placement: Decodable { let frame: Extent, face: Face, prop: String, placed: PropPlacement? }
  struct CloseUp: Decodable { let frame: Extent, face: Face, aspect: Double, crop: Crop }
  struct LookCase: Decodable {
    struct Pixel: Decodable { let before, after: [Double] }
    let id: String, pixels: [Pixel]
  }
  struct Tracking: Decodable {
    struct Tracked: Decodable { let id, seat: Int, face: Face, seenAt: Double }
    let at: Double, detected: [Face], tracked: [Tracked]
  }
  struct Seating: Decodable { let followed: [Tracking.Tracked], faces, seated: [Face] }
  struct Wearing: Decodable { let prop: String, mix: [[String]]?, seat: Int?, index, shot: Int, wears: String }
  struct Ladder: Decodable { let shots: Int, ladder: [Int] }
  struct Plan: Decodable { let people: Int?, shots: Int, random: Double, plan: [String] }
  struct Copy: Decodable { let booth: CopyBooth, session: CopySession, now: Date, refusal: String?, paused: String?, printsPaused: Bool }
  struct Timeout: Decodable { let phase: Phase, timeoutAt: Date?, now: Date, left: Int? }
  struct Code: Decodable { let text, host: String, code: String? }
  struct Link: Decodable { let template, id, link: String }

  let coverCrop: [Cover], viewfinder: [Viewfinder], placement: [Placement], faceCrop: [CloseUp], looks: [LookCase]
  let tracking: [Tracking], seating: [Seating], wearing: [Wearing], ladders: [Ladder], poses: [Plan], copies: [Copy], timeouts: [Timeout], codes: [Code], links: [Link]

  static func load() throws -> Parity {
    let url = try #require(Bundle.module.url(forResource: "parity", withExtension: "json"))
    return try JSONDecoder.booth.decode(Parity.self, from: Data(contentsOf: url))
  }
}

private func close(_ a: Double, _ b: Double) -> Bool { abs(a - b) < 1e-6 }
private func close(_ a: Crop, _ b: Crop) -> Bool { close(a.x, b.x) && close(a.y, b.y) && close(a.width, b.width) && close(a.height, b.height) }

private func close(_ a: Head?, _ b: Head?) -> Bool {
  guard let a, let b else { return a == nil && b == nil }
  return close(a.width, b.width) && close(a.top, b.top)
}

struct ParityTests {
  private let core: Parity
  init() throws { core = try Parity.load() }

  @Test func `crops a photo as the layout does`() {
    for c in core.coverCrop { #expect(close(coverCrop(frame: c.frame, slot: c.slot), c.crop)) }
    for c in core.viewfinder { #expect(close(viewfinderCrop(frame: c.frame, slots: c.slots, shot: c.shot), c.crop)) }
    for c in core.faceCrop { #expect(close(faceCrop(c.face, frame: c.frame, aspect: c.aspect), c.crop)) }
  }

  @Test func `puts every prop where the print has it`() throws {
    for c in core.placement {
      let prop = try #require(Catalogue.shared.prop(c.prop))
      let placed = placeProp(prop, on: c.face, frame: c.frame)
      guard let want = c.placed, let placed else {
        #expect(c.placed == nil && placed == nil)
        continue
      }
      #expect(placed.view == want.view, "\(c.prop)")
      #expect(close(placed.x, want.x) && close(placed.y, want.y) && close(placed.width, want.width) && close(placed.height, want.height) && close(placed.angle, want.angle), "\(c.prop)")
    }
  }

  @Test func `applies every look as the print has it`() throws {
    for look in core.looks {
      let steps = try #require(Catalogue.shared.filter(look.id)).look.steps
      for pixel in look.pixels {
        var rgb = pixel.before.map { $0 / 255 }
        for step in steps {
          rgb = (0..<3).map { r in
            let value =
              switch step {
              case .matrix(let m, let add): m[r * 3] * rgb[0] + m[r * 3 + 1] * rgb[1] + m[r * 3 + 2] * rgb[2] + add
              case .curve(let channels): channels[r].reversed().reduce(0) { $0 * rgb[r] + $1 }
              }
            return min(1, max(0, value))
          }
        }
        #expect(zip(rgb, pixel.after).allSatisfy { abs($0 * 255 - $1) <= 1 }, "\(look.id) of \(pixel.before)")
      }
    }
  }

  @Test func `follows faces from frame to frame`() {
    var tracker = FaceTracker()
    for step in core.tracking {
      tracker.update(step.detected, now: step.at)
      #expect(tracker.faces.map(\.id) == step.tracked.map(\.id))
      #expect(tracker.faces.map(\.seat) == step.tracked.map(\.seat))
      for (got, want) in zip(tracker.faces, step.tracked) {
        #expect(close(got.face.box, want.face.box) && close(got.face.eyes[0].x, want.face.eyes[0].x) && close(got.face.mouth.y, want.face.mouth.y) && got.seenAt == want.seenAt)
        #expect(close(got.face.head, want.face.head))
        #expect(got.face.turn == want.face.turn)
      }
    }
  }

  @Test func `gives each guest in a mix what the print does`() {
    for c in core.seating {
      let tracker = FaceTracker(following: c.followed.map { TrackedFace(id: $0.id, seat: $0.seat, face: $0.face, seenAt: $0.seenAt) })
      let seated = tracker.seated(c.faces)
      #expect(seated.map(\.seat) == c.seated.map(\.seat))
      #expect(zip(seated, c.seated).allSatisfy { close($0.head, $1.head) })
    }
    for c in core.wearing { #expect(PropsWorn(c.prop, mix: c.mix).wears(c.seat, index: c.index, shot: c.shot) == c.wears) }
  }

  @Test func `plans the same pose ideas`() {
    for c in core.ladders { #expect(energyLadder(shots: c.shots) == c.ladder) }
    for c in core.poses { #expect(planPoses(shots: c.shots, people: c.people, random: { c.random }).map(\.id) == c.plan) }
  }

  @Test func `refuses copies in the booth's words`() {
    for c in core.copies {
      #expect(c.booth.refusal(c.session, now: c.now) == c.refusal)
      #expect(c.booth.copiesPaused == c.paused)
      #expect(c.booth.printsPaused == c.printsPaused)
    }
  }

  @Test func `warns, reads codes and links as core does`() {
    for c in core.timeouts { #expect(timeoutWarning(phase: c.phase, timeoutAt: c.timeoutAt, now: c.now) == c.left) }
    for c in core.codes { #expect(guestCode(c.text, host: c.host) == c.code, "\(c.text)") }
    for c in core.links { #expect(sessionLink(template: c.template, id: c.id) == c.link) }
  }
}
