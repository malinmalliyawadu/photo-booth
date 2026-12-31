import Foundation
import Testing

@testable import BoothKit

private func guest(_ x: Double, _ eyes: Double?) -> BurstFrame.Guest {
  .init(box: Crop(x: x, y: 0.4, width: 0.08, height: 0.1), eyes: eyes)
}
private func frame(_ guests: BurstFrame.Guest..., quality: Double? = 0.5) -> BurstFrame { BurstFrame(guests: guests, quality: quality) }

struct BurstTests {
  @Test func `passes over a blink`() {
    #expect(bestFrame([frame(guest(0.2, 0.3), guest(0.6, 0.1)), frame(guest(0.21, 0.29), guest(0.61, 0.32))]) == 1)
    #expect(bestFrame([frame(guest(0.2, 0.1), quality: 0.9), frame(guest(0.2, 0.3), quality: 0.2)]) == 1, "open eyes beat a sharper face")
  }

  @Test func `keeps the frame with the fewest blinks when every one has some`() {
    let a = frame(guest(0.1, 0.1), guest(0.4, 0.1), guest(0.7, 0.3))
    let b = frame(guest(0.1, 0.3), guest(0.4, 0.3), guest(0.7, 0.1))
    #expect(bestFrame([a, b]) == 1)
    #expect(bestFrame([b, a]) == 0)
  }

  @Test func `measures each guest against themselves`() {
    // Narrow eyes throughout are not a blink, whoever stands beside them.
    #expect(bestFrame([frame(guest(0.2, 0.15), guest(0.6, 0.35)), frame(guest(0.2, 0.16), guest(0.6, 0.36))]) == 0)
  }

  @Test func `keeps everyone in the picture`() {
    #expect(bestFrame([frame(guest(0.2, 0.3)), frame(guest(0.2, 0.3), guest(0.6, 0.3))]) == 1)
    #expect(bestFrame([frame(guest(0.2, nil)), frame(guest(0.2, 0.3))]) == 0, "eyes nobody could make out are not shut")
  }

  @Test func `takes the earliest unless a later one is clearly better`() {
    #expect(bestFrame([frame(guest(0.2, 0.3), quality: 0.5), frame(guest(0.2, 0.3), quality: 0.53)]) == 0)
    #expect(bestFrame([frame(guest(0.2, 0.3), quality: 0.5), frame(guest(0.2, 0.3), quality: 0.7)]) == 1)
    #expect(bestFrame([frame(guest(0.2, 0.3), quality: nil), frame(guest(0.2, 0.3), quality: 0.7)]) == 0, "no mark is not a bad mark")
    #expect(bestFrame([frame(quality: nil), frame(quality: nil)]) == 0, "nobody in the picture")
  }

  @Test func `copes with frames nobody could look at`() {
    #expect(bestFrame([nil]) == 0)
    #expect(bestFrame([nil, nil]) == 0)
    #expect(bestFrame([nil, frame(guest(0.2, 0.3))]) == 1)
  }

  @Test func `reads an eye the same on a tilted head`() throws {
    let eye = [(0.0, 0.0), (0.5, 0.15), (1, 0), (0.5, -0.15)]
    let tilted = eye.map { FacePoint(x: $0.0 * cos(0.4) - $0.1 * sin(0.4), y: $0.0 * sin(0.4) + $0.1 * cos(0.4)) }
    #expect(abs(try #require(eyeOpenness(eye.map { FacePoint(x: $0.0, y: $0.1) })) - 0.3) < 1e-9)
    #expect(abs(try #require(eyeOpenness(tilted)) - 0.3) < 1e-9)
    #expect(eyeOpenness([]) == nil)
  }
}
