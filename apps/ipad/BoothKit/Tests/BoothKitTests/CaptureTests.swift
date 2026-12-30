import Foundation
import Testing

@testable import BoothKit

private let t1 = Date(timeIntervalSince1970: 1000)
private let t2 = Date(timeIntervalSince1970: 1006)

private func view(_ phase: Phase, shot: Int = 1, endsAt: Date? = nil) -> CaptureView {
  CaptureView(id: "abc123", phase: phase, shot: shot, countdownEndsAt: phase == .countdown ? endsAt ?? t1 : nil)
}
private func episode(_ stage: CaptureEpisode.Stage, shot: Int = 1, endsAt: Date? = t1) -> CaptureEpisode {
  CaptureEpisode(session: "abc123", shot: shot, endsAt: endsAt, stage: stage)
}

struct CaptureTests {
  @Test func `walks a whole shot`() throws {
    var plan = CapturePlanner()
    let r1 = plan.update(view(.countdown))
    #expect(r1 == .arm(t1))
    let armed = try #require(plan.episode)
    let r2 = plan.update(view(.countdown))
    #expect(r2 == .none)
    let r3 = plan.beginTaking(armed)
    #expect(r3)
    let r4 = plan.beginTaking(armed)
    #expect(!r4, "a second timer takes nothing")
    let r5 = plan.frameTaken(armed)
    #expect(r5)
    let r6 = plan.update(view(.countdown))
    #expect(r6 == .none, "held until the booth is waiting for it")
    let r7 = plan.update(view(.capturing))
    #expect(r7 == .send)
    let r8 = plan.update(view(.capturing))
    #expect(r8 == .none)
    let r9 = plan.sendFailed(armed)
    #expect(r9)
    let r10 = plan.update(view(.capturing))
    #expect(r10 == .send, "sent again after a blip")
  }

  @Test func `re-arms for a retry and for the next shot`() {
    var plan = CapturePlanner(episode: episode(.sent))
    let r11 = plan.update(view(.countdown, endsAt: t2))
    #expect(r11 == .arm(t2))
    plan = CapturePlanner(episode: episode(.sent))
    let r12 = plan.update(view(.countdown, shot: 2, endsAt: t2))
    #expect(r12 == .arm(t2))
    #expect(plan.episode == episode(.armed, shot: 2, endsAt: t2))
  }

  @Test func `takes the frame at once when capturing comes first`() {
    var plan = CapturePlanner(episode: episode(.armed))
    let r13 = plan.update(view(.capturing))
    #expect(r13 == .take)
    #expect(plan.episode?.stage == .taking)
    plan = CapturePlanner()
    let r14 = plan.update(view(.capturing, shot: 3))
    #expect(r14 == .take)
    #expect(plan.episode == episode(.taking, shot: 3, endsAt: nil))
  }

  @Test func `drops a frame nobody wants any more`() {
    var plan = CapturePlanner(episode: episode(.armed, endsAt: t2))
    let r15 = plan.frameTaken(episode(.taking))
    #expect(!r15)
    let r16 = plan.sendFailed(episode(.sent))
    #expect(!r16)
    plan = CapturePlanner(episode: episode(.held))
    let r17 = plan.update(view(.composing))
    #expect(r17 == .none)
    #expect(plan.episode == nil)
    let r18 = plan.update(nil)
    #expect(r18 == .none)
  }
}
