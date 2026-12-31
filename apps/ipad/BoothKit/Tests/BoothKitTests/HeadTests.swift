import Foundation
import Testing

@testable import BoothKit

/// A face 100 px wide in the middle of a 1000 × 800 frame, tilted by `angle` about its eyes.
private let frame = Extent(width: 1000, height: 800)
private func face(tilted angle: Double = 0) -> Face {
  let dx = 20 * cos(angle), dy = 20 * sin(angle)
  func at(_ x: Double, _ y: Double) -> FacePoint { FacePoint(x: x / 1000, y: y / 800) }
  return Face(box: Crop(x: 0.45, y: 0.4, width: 0.1, height: 0.15), eyes: (at(500 - dx, 400 - dy), at(500 + dx, 400 + dy)), nose: at(500, 420), mouth: at(500, 445), score: 0.9)
}

/// The people in the frame, from what is a person at each of its pixels, on a mask of another shape.
private func people(_ isPerson: (Double, Double) -> Bool) -> PeopleMask {
  let (w, h) = (1024, 768)
  return PeopleMask(width: w, height: h, values: (0..<w * h).map { i in
    isPerson((Double(i % w) + 0.5) / Double(w) * 1000, (Double(i / w) + 0.5) / Double(h) * 800) ? 255 : 0
  })
}

/// A head 90 px wide with its top 65 px over the eyes, square so its width is the same at every height.
private func head(_ x: Double, _ y: Double) -> Bool { abs(x - 500) < 45 && y > 335 }

struct HeadTests {
  @Test func `measures a head in widths of its face`() throws {
    let found = try #require(measureHead(face(), in: people(head), frame: frame))
    #expect(abs(found.width - 0.9) < 0.03 && abs(found.top - 0.65) < 0.02)
  }

  @Test func `measures a tilted head as it does a level one`() throws {
    let a = 0.4
    let tilted = people { x, y in head(500 + (x - 500) * cos(a) + (y - 400) * sin(a), 400 - (x - 500) * sin(a) + (y - 400) * cos(a)) }
    let found = try #require(measureHead(face(tilted: a), in: tilted, frame: frame))
    #expect(abs(found.width - 0.9) < 0.03 && abs(found.top - 0.65) < 0.02)
  }

  @Test func `goes by the free side when a neighbour's head is against the other`() throws {
    let found = try #require(measureHead(face(), in: people { x, y in head(x, y) || (x > 500 && x < 700 && y > 335) }, frame: frame))
    #expect(abs(found.width - 0.9) < 0.03)
  }

  @Test func `does not guess`() {
    // Neighbours on both sides, somebody taller right behind, nobody there, and a head off the top of the frame.
    #expect(measureHead(face(), in: people { x, y in head(x, y) || (abs(x - 500) < 200 && y > 335) }, frame: frame) == nil)
    #expect(measureHead(face(), in: people { x, y in head(x, y) || (abs(x - 500) < 30 && y > 200) }, frame: frame) == nil)
    #expect(measureHead(face(), in: people { _, _ in false }, frame: frame) == nil)
    var high = face()
    high.eyes = high.eyes.map { FacePoint(x: $0.x, y: 0.05) }
    #expect(measureHead(high, in: people { x, _ in abs(x - 500) < 45 }, frame: frame) == nil)
  }

  @Test func `goes with the photo`() throws {
    var found = face()
    found.head = Head(width: 0.912345, top: 0.61)
    let sent = try JSONDecoder().decode([Face].self, from: Data(try #require(facesHeader([found])).utf8))
    #expect(sent.first?.head == Head(width: 0.9123, top: 0.61))
  }
}
