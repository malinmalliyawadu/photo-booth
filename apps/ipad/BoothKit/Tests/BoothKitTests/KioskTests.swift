import Foundation
import Testing

@testable import BoothKit

/// A snapshot as the booth writes it, extra fields and all.
private let wire = """
  {"at":"2026-10-08T10:00:00.123Z",
   "booth":{"eventName":"Ana & Bo","paused":false,"cameraMode":"ipad","countdownSeconds":5,"sounds":true,"paperLeft":18,"paperTraySize":18,"inkLeft":36,"inkCassetteSize":36,"lockedTemplateId":null,"filters":["colour","mono"],"props":["crown","jetpack"],"guestCopyLimit":1,"poseIdeas":true},
   "components":{"printer":{"status":"ok","detail":"Ready","seenAt":"2026-10-08T10:00:00.000Z"}},
   "templates":[{"id":"t1","name":"Two","width":1748,"height":1181,"orientation":"landscape","slots":[{"x":1,"y":2,"width":3,"height":4,"shot":1}],"shotCount":1,"active":true,"sortOrder":1,"warnings":[],"deleted":false,"overlayUrl":"/o.png","screenUrl":"/s.png"},
                {"id":"t2","name":"Off","width":1181,"height":1748,"orientation":"portrait","slots":[],"shotCount":1,"active":false,"sortOrder":2,"warnings":[],"deleted":true,"overlayUrl":"/o.png","screenUrl":"/s.png"}],
   "session":null,"recent":[SESSION],
   "queue":{"pendingSync":0,"pendingPrints":0,"failed":0},
   "qr":{"kind":"on","template":"https://g.example/{id}","host":"g.example"},"guests":{"kind":"off"}}
  """
private let sessionWire = """
  {"id":"abc123","number":1,"templateId":"t1","filter":"colour","prop":"none","mirrored":false,"poses":null,"guestName":null,"tagged":false,"phase":"done","shot":1,"shotCount":1,"takenCount":1,"countdownSeconds":5,"countdownEndsAt":null,"timeoutAt":null,"redo":false,"print":"printed","reason":null,"printCount":1,"guestCopies":0,
   "shots":[{"shot":1,"url":"/media/1.jpg","width":4032,"height":3024,"faces":[{"box":{"x":0.4,"y":0.2,"width":0.1,"height":0.1},"eyes":[{"x":0.43,"y":0.3},{"x":0.47,"y":0.3}],"nose":{"x":0.45,"y":0.33},"mouth":{"x":0.45,"y":0.36},"score":0.9}]}],
   "compositeUrl":"/c.jpg","webUrl":"/w.jpg","thumbUrl":"/t.jpg","syncedAt":null,"createdAt":"2026-10-08T09:00:00.000Z","finishedAt":null,"deleted":false}
  """

private func snapshot() throws -> Snapshot { try Snapshot.decode(Data(wire.replacing("SESSION", with: sessionWire).utf8)) }

struct KioskTests {
  @Test func `reads the booth's snapshot`() throws {
    let s = try snapshot()
    #expect(abs(s.at.timeIntervalSince1970 - 1_791_453_600.123) < 0.0005)
    #expect(s.recent[0].shots[0].faces?.count == 1)
    #expect(s.qr.link(session: "x") == "https://g.example/x")
    #expect(s.guests.activeHost == nil)
  }

  @Test func `a phase from a newer booth still decodes`() throws {
    let s = try Snapshot.decode(Data(wire.replacing("SESSION", with: sessionWire.replacing("\"done\"", with: "\"dancing\"")).utf8))
    #expect(s.recent[0].phase == .unknown)
  }

  @Test func `walks from the attract loop to getting ready and back`() throws {
    let s = try snapshot()
    var kiosk = KioskState()
    kiosk.follow(s)
    #expect(kiosk.screen(s) == .attract)
    let r19 = kiosk.begin(s)
    #expect(r19 == nil)
    #expect(kiosk.screen(s) == .picker)
    #expect(KioskState.layouts(s).map(\.id) == ["t1"])
    let r20 = kiosk.pick("t1", s)
    #expect(r20 == false)
    #expect(kiosk.screen(s) == .ready(s.templates[0]))
    kiosk.backFromReady(s)
    #expect(kiosk.screen(s) == .picker)
  }

  @Test func `a prop this app cannot draw is not offered`() throws {
    #expect(KioskState.Offers(try snapshot()).props == ["crown"])
    #expect(propChoices(["crown", "jetpack"]).map(\.id) == ["none", "crown"])
  }

  @Test func `a locked layout with nothing to try starts at once`() throws {
    var s = try snapshot()
    s.booth.lockedTemplateId = "t1"
    s.booth.props = []
    s.booth.poseIdeas = false
    var kiosk = KioskState()
    let r21 = kiosk.begin(s)
    #expect(r21 == "t1")
    #expect(KioskState.progress(s, at: .review) == (2, 3))
  }

  @Test func `a mix gives each guest another prop in every photo, and again changes the first`() {
    let offered = ["crown", "shades", "veil"]
    var worn = PropsWorn.dealt(offered + [Prop.none], shots: 3)
    for _ in 0..<50 {
      #expect(worn.isMix && worn.mix?.map { $0.sorted() } == [offered, offered, offered])
      for seat in 0..<3 { #expect(Set((1...3).map { worn.wears(seat, index: 0, shot: $0) }).count == 3) }
      let next = PropsWorn.dealt(offered, shots: 3, after: worn)
      #expect(next.mix?.first?.first != worn.mix?.first?.first)
      worn = next
    }
  }

  @Test func `another camera has no props to try`() throws {
    var s = try snapshot()
    s.booth.cameraMode = "fake"
    #expect(KioskState.Offers(s).props.isEmpty)
    #expect(KioskState.Offers(s).poseIdeas)
  }

  @Test func `a session follows its phases and opens the review on the print once`() throws {
    var s = try snapshot()
    var session = s.recent[0]
    var kiosk = KioskState()
    _ = kiosk.begin(s)
    for phase in [Phase.countdown, .capturing, .review] {
      session.phase = phase
      session.timeoutAt = phase == .review ? s.at.addingTimeInterval(60) : nil
      s.session = session
      kiosk.follow(s)
    }
    #expect(kiosk.away == nil)
    #expect(kiosk.screen(s) == .review(session, s.templates[0]))
    #expect(kiosk.reveals(session))

    var opened = KioskState()
    opened.follow(s)
    #expect(!opened.reveals(session), "an app opened on the review goes to the choices")
  }

  @Test(arguments: [(1, true), (0, false)]) func `says how a failed session ended, until dismissed`(taken: Int, safe: Bool) throws {
    var s = try snapshot()
    var session = s.recent[0]
    session.phase = .composing
    s.session = session
    var kiosk = KioskState()
    kiosk.follow(s)
    session.phase = .failed
    session.takenCount = taken
    s.session = nil
    s.recent = [session]
    kiosk.follow(s)
    #expect(kiosk.screen(s) == .ended(photosSafe: safe))
    kiosk.dismissEnded()
    #expect(kiosk.screen(s) == .attract)
  }

  @Test func `copies are offered while there is a print and a card`() throws {
    var s = try snapshot()
    #expect(KioskState.offersCopies(s))
    var kiosk = KioskState()
    kiosk.openCopies()
    s.booth.paperLeft = 2
    kiosk.follow(s)
    #expect(!KioskState.offersCopies(s))
    #expect(kiosk.screen(s) == .copies, "a guest already browsing stays")
    s.booth.guestCopyLimit = 0
    kiosk.follow(s)
    #expect(kiosk.screen(s) == .attract)
  }

  @Test func `paused waits for the session to end`() throws {
    var s = try snapshot()
    s.booth.paused = true
    #expect(KioskState().screen(s) == .paused)
    var session = s.recent[0]
    session.phase = .delivering
    s.session = session
    #expect(KioskState().screen(s) == .deliver(session, s.templates[0]))
  }
}

struct WireTests {
  @Test func `puts events together however the bytes arrive`() {
    let bytes = Data(": keepalive 1\n\nevent: state\r\ndata: {\"é\":1}\n\ndata: a\ndata: b\n\nevent: state\ndata: cut".utf8)
    for size in [1, 3, 7, bytes.count] {
      var parser = EventParser()
      var events: [EventParser.Event] = []
      for start in stride(from: 0, to: bytes.count, by: size) { events += parser.feed(bytes[start..<min(start + size, bytes.count)]) }
      #expect(events == [.init(name: "state", data: Data("{\"é\":1}".utf8)), .init(name: "message", data: Data("a\nb".utf8))])
    }
  }

  @Test func `tells the time by the booth's clock`() {
    let t = Date(timeIntervalSince1970: 1000)
    var clock = BoothClock()
    #expect(clock.offset == 0)
    clock.heard(t.addingTimeInterval(-0.08), received: t)
    #expect(clock.offset == 0, "the network, not the clock")
    clock = BoothClock()
    clock.heard(t.addingTimeInterval(-5), received: t)  // a snapshot read a while ago
    clock.heard(t.addingTimeInterval(2.9), received: t)
    clock.heard(t.addingTimeInterval(2.7), received: t)
    #expect(abs(clock.offset - 2.9) < 0.001)
    for _ in 0..<20 { clock.heard(t.addingTimeInterval(-0.05), received: t) }
    #expect(clock.offset == 0, "the iPad's clock was put right")
  }

  @Test(arguments: [
    ("booth.tail1.ts.net", "https://booth.tail1.ts.net"),
    (" https://booth.example/admin/setup?x=1 ", "https://booth.example"),
    ("http://localhost:3200/", "http://localhost:3200"),
  ]) func `reads the address the attendant typed`(typed: String, url: String) {
    #expect(boothAddress(typed)?.absoluteString == url)
  }

  @Test(arguments: ["", "   ", "two words", "ftp://booth.example", "https://"]) func `refuses what is not an address`(typed: String) {
    #expect(boothAddress(typed) == nil)
  }

  @Test func `faces go over the wire as the booth reads them`() throws {
    let face = Face(box: Crop(x: 0.123456, y: 0, width: 0.1, height: 0.1), eyes: (FacePoint(x: 0.6, y: 0.1), FacePoint(x: 0.4, y: 0.1)), nose: FacePoint(x: 0.5, y: 0.2), mouth: FacePoint(x: 0.5, y: 0.3), score: 1.0000001)
    let header = try #require(facesHeader([face]))
    let back = try JSONDecoder().decode([Face].self, from: Data(header.utf8))
    #expect(back[0].box.x == 0.1235)
    #expect(back[0].eyes[0].x == 0.4, "the eye on the frame's left first")
    #expect(back[0].score == 1)
  }
}

struct GuestTagTests {
  @Test func `asks about a code once and carries its name`() {
    var tag = GuestTag()
    let r22 = tag.saw("a")
    #expect(r22 == "a")
    let r23 = tag.saw("a")
    #expect(r23 == nil)
    #expect(tag.forSession?.code == "a", "the countdown does not wait for the name")
    tag.settle("a", .known("The Smiths"))
    #expect(tag.isTagged)
    #expect(tag.forSession?.name == "The Smiths")
  }

  @Test func `the last code held up wins`() {
    var tag = GuestTag()
    _ = tag.saw("a")
    let r24 = tag.saw("b")
    #expect(r24 == "b")
    tag.settle("a", .known("Too late"))
    #expect(tag.status == .checking)
    tag.settle("b", .unknown)
    #expect(tag.forSession == nil)
  }

  @Test func `a name taken off stays off while the card is still in view`() {
    var tag = GuestTag()
    _ = tag.saw("a")
    tag.settle("a", .unavailable)
    tag.clear()
    let r25 = tag.saw("a")
    #expect(r25 == nil)
    let r26 = tag.saw(nil)
    #expect(r26 == nil)
    let r27 = tag.saw("a")
    #expect(r27 == "a")
  }
}
