import Foundation

/// A few photos in quick succession, so a blink in one is not the photo the
/// guests keep. The first is taken at once, as the only one used to be.
nonisolated enum Burst {
  private static let count = 3
  /// A blink is over in a third of a second, so three this far apart are not all in it.
  private static let gap = Duration.milliseconds(250)
  /// The later ones are a bonus: after this the guests wait for none of them.
  private static let limit = Duration.milliseconds(1500)

  private enum Event: Sendable {
    case exposed(Int)
    case photo(Int, Data)
    case failed(Int, any Error)
    case late
  }

  /// The photos that came in time, in the order they were taken; at least
  /// one, or it throws. `exposed` is called once, when the guests can move
  /// and the light can go down.
  @concurrent static func take(from camera: any CameraEngine, exposed done: @escaping @MainActor @Sendable () -> Void) async throws -> [Data] {
    let (events, sink) = AsyncStream.makeStream(of: Event.self)
    var tasks = (0..<count).map { n in
      Task {
        do {
          try await Task.sleep(for: gap * n)
          sink.yield(.photo(n, try await camera.photo { sink.yield(.exposed(n)) }))
        } catch {
          sink.yield(.failed(n, error))
        }
      }
    }
    tasks.append(Task {
      try? await Task.sleep(for: limit)
      sink.yield(.late)
    })
    defer { tasks.forEach { $0.cancel() } }

    var photos: [Int: Data] = [:]
    var exposed: Set<Int> = [], failed: Set<Int> = []
    var firstError: (any Error)?
    var late = false, lit = true
    for await event in events {
      switch event {
      // One taken as the light went down would be a dark photo.
      case .exposed(let n): if lit { exposed.insert(n) }
      case .photo(let n, let jpeg): if exposed.contains(n) { photos[n] = jpeg } else { failed.insert(n) }
      case .failed(let n, let error):
        failed.insert(n)
        firstError = firstError ?? error
      case .late: late = true
      }
      if lit, exposed.union(failed).count == count || (late && !exposed.isEmpty) {
        lit = false
        await done()
      }
      if photos.count + failed.count == count || (late && !photos.isEmpty) { break }
    }
    guard !photos.isEmpty else { throw firstError ?? CameraFailure("the camera did not answer") }
    return photos.sorted { $0.key < $1.key }.map(\.value)
  }
}
