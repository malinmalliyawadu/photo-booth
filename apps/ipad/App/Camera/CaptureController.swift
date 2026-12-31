import BoothKit
import Foundation
import Observation
import os

/// Takes the photos in iPad mode. It does what `CapturePlanner` says of each
/// snapshot: waits for the countdown's zero, lights the screen, takes a short
/// burst, keeps the frame with the fewest blinks, and hands it over with the
/// faces in it once the session is waiting for it.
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

  private static let log = Logger(subsystem: "photo.booth", category: "capture")

  @ObservationIgnored private let camera: BoothCamera
  @ObservationIgnored private let follower: FaceFollower
  @ObservationIgnored private let light = ScreenLight()
  @ObservationIgnored private var planner = CapturePlanner()
  @ObservationIgnored private var view: CaptureView?
  @ObservationIgnored private var taken: Taken?
  @ObservationIgnored private var sends = 0
  @ObservationIgnored private var timer: Task<Void, Never>?
  @ObservationIgnored private var clock = BoothClock()
  @ObservationIgnored private var client: BoothClient?

  init(camera: BoothCamera, follower: FaceFollower) {
    self.camera = camera
    self.follower = follower
  }

  /// Call with every snapshot; `view` is nil when the iPad is not the camera or nobody is posing.
  func follow(_ view: CaptureView?, clock: BoothClock, client: BoothClient?) {
    self.view = view
    self.clock = clock
    self.client = client
    if view == nil {
      error = nil
      lightsDown()
    }
    step()
  }

  /// The flash is over, or the app is leaving the screen, which must not keep the iPad at full brightness.
  func lightsDown() {
    light.down()
    if flash == .on { flash = .fading }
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
    light.up()
    let next: Taken
    do {
      try? await Task.sleep(for: Self.flashLead)
      let engine = try await readyCamera()
      await engine.settle()
      let photos = try await Burst.take(from: engine) { self.lightsDown() }
      error = nil
      next = await best(of: photos)
    } catch {
      next = .failed(error.localizedDescription)
      self.error = error.localizedDescription
    }
    lightsDown()
    guard planner.frameTaken(episode) else { return }
    taken = next
    step()
  }

  /// The frame to keep, with the faces found in that very frame, so the props sit where the guests were, and each in the seat they were followed in.
  private func best(of photos: [Data]) async -> Taken {
    let seen = await withTaskGroup(of: (Int, SeenPhoto?).self) { group in
      for (i, jpeg) in photos.enumerated() { group.addTask { (i, await FaceFinder.look(atJPEG: jpeg)) } }
      var seen = [SeenPhoto?](repeating: nil, count: photos.count)
      for await (i, photo) in group { seen[i] = photo }
      return seen
    }
    let kept = bestFrame(seen.map { $0?.frame })
    Self.log.info("Kept frame \(kept + 1, privacy: .public) of \(photos.count, privacy: .public)")
    return .photo(photos[kept], faces: seen[kept].map { follower.seated($0.faces) })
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
