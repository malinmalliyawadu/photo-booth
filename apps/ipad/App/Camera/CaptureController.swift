import BoothKit
import Foundation
import Observation

/// Takes the photos in iPad mode. It does what `CapturePlanner` says of each
/// snapshot: waits for the countdown's zero, lights the screen, takes the
/// photo, finds the faces in it, and hands it over once the session is
/// waiting for it.
@Observable
final class CaptureController {
  enum Flash { case off, on, fading }

  private(set) var flash = Flash.off
  private(set) var error: String?

  /// How long the white screen lights the guests first: it is the flash, and the exposure needs a moment to settle on brighter faces.
  private static let flashLead = Duration.milliseconds(250)
  /// How long to wait for a first picture on a camera that just opened.
  private static let cameraWait = Duration.seconds(2)
  private static let sendRetry = Duration.milliseconds(600)
  private static let maxSends = 4

  private enum Taken {
    case photo(Data, faces: [Face]?)
    case failed(String)
  }

  @ObservationIgnored private let camera: BoothCamera
  @ObservationIgnored private var planner = CapturePlanner()
  @ObservationIgnored private var view: CaptureView?
  @ObservationIgnored private var taken: Taken?
  @ObservationIgnored private var sends = 0
  @ObservationIgnored private var timer: Task<Void, Never>?
  @ObservationIgnored private var clock = BoothClock()
  @ObservationIgnored private var client: BoothClient?

  init(camera: BoothCamera) { self.camera = camera }

  /// Call with every snapshot; `view` is nil when the iPad is not the camera or nobody is posing.
  func follow(_ view: CaptureView?, clock: BoothClock, client: BoothClient?) {
    self.view = view
    self.clock = clock
    self.client = client
    if view == nil { error = nil }
    step()
  }

  private func step() {
    let before = planner.episode
    let action = planner.update(view)
    let same = if let before, let now = planner.episode { before.isSame(as: now) } else { false }
    if !same {
      timer?.cancel()
      taken = nil
      sends = 0
    }
    guard let episode = planner.episode else { return }
    switch action {
    case .none: break
    case .arm(let at):
      let wait = at.timeIntervalSince(clock.now())
      timer = Task {
        try? await Task.sleep(for: .seconds(max(0, wait)), tolerance: .milliseconds(5))
        guard !Task.isCancelled, planner.beginTaking(episode) else { return }
        await take(episode)
      }
    case .take:
      timer?.cancel()
      Task { await take(episode) }
    case .send:
      Task { await send(episode) }
    }
  }

  private func take(_ episode: CaptureEpisode) async {
    flash = .on
    var next: Taken
    do {
      try? await Task.sleep(for: Self.flashLead)
      let jpeg = try await readyCamera().photo()
      next = .photo(jpeg, faces: nil)
      error = nil
    } catch {
      next = .failed(error.localizedDescription)
      self.error = error.localizedDescription
    }
    flash = .fading
    // Looked for in the very photo that was taken, so the props sit where the guests were.
    if case .photo(let jpeg, _) = next { next = .photo(jpeg, faces: await FaceFinder.faces(inJPEG: jpeg)) }
    guard planner.frameTaken(episode) else { return }
    taken = next
    step()
  }

  private func readyCamera() async throws -> any CameraEngine {
    let deadline = ContinuousClock.now + Self.cameraWait
    while !camera.isLive {
      guard ContinuousClock.now < deadline else { throw CameraFailure("the camera has no picture") }
      try await Task.sleep(for: .milliseconds(50))
    }
    return camera.engine
  }

  private func send(_ episode: CaptureEpisode) async {
    guard let taken, let client else { return }
    do {
      switch taken {
      case .photo(let jpeg, let faces): try await client.sendShot(jpeg, faces: faces, session: episode.session, shot: episode.shot)
      case .failed(let reason): try await client.post("/api/sessions/\(episode.session)/shots/\(episode.shot)/failed", ["reason": String(reason.prefix(200))])
      }
      return
    } catch let refusal as BoothClient.Refusal where refusal.status < 500 {
      // The session has moved on (cancelled, or the timeout retried the shot): this episode is over.
      return
    } catch {}
    sends += 1
    guard sends < Self.maxSends else {
      error = "The photo could not reach the booth"
      return
    }
    try? await Task.sleep(for: Self.sendRetry)
    if planner.sendFailed(episode) { step() }
  }
}
