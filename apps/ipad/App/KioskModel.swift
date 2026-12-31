import BoothKit
import SwiftUI
import os

/// The kiosk's one model: the booth's latest snapshot, where a guest has
/// gone from the attract loop, and the commands. What happens next is
/// decided on the booth, or in BoothKit; this carries it out.
@Observable
final class KioskModel {
  static let addressKey = "booth_address"
  private static let log = Logger(subsystem: "photo.booth", category: "kiosk")

  private(set) var client: BoothClient?
  private(set) var snapshot: Snapshot?
  /// False while the event stream is down; the last snapshot stays on screen.
  private(set) var connected = true
  private(set) var state = KioskState()
  private(set) var busy = false
  var error: String?

  let images = ImageStore()
  let sounds = Sounds()
  let camera = BoothCamera()
  let follower = FaceFollower()
  let capture: CaptureController

  @ObservationIgnored private(set) var clock = BoothClock()
  @ObservationIgnored private var heardAt: Date?
  @ObservationIgnored private var lastTouch = ContinuousClock.now
  @ObservationIgnored private var askedToStay: Date?

  init() {
    capture = CaptureController(camera: camera, follower: follower)
    Artwork.warmUp()
    Task.detached(priority: .userInitiated) { LivePainter.warmUp() }
    Task { await FaceFinder.warmUp() }
    readAddress()
  }

  // MARK: The address

  /// The address from Settings, or for a debug build from `BOOTH_URL`.
  func readAddress() {
    var typed = UserDefaults.standard.string(forKey: Self.addressKey) ?? ""
    #if DEBUG
      if let override = ProcessInfo.processInfo.environment["BOOTH_URL"] { typed = override }
    #endif
    let address = boothAddress(typed)
    guard address != client?.base else { return }
    client = address.map(BoothClient.init)
    snapshot = nil
    heardAt = nil
    state = KioskState()
    clock = BoothClock()
    connected = true
    camera.enable(false, client: nil)
    capture.follow(nil, clock: clock, client: nil)
  }

  /// Checks that a booth answers there, then keeps it. Returns what is wrong, or nil.
  func connect(to typed: String) async -> String? {
    guard let address = boothAddress(typed) else { return "That doesn’t look like an address." }
    do {
      _ = try await BoothClient(base: address).snapshot()
    } catch is DecodingError {
      return "Something answered there, but it isn’t this booth."
    } catch is BoothClient.Refusal {
      return "Something answered there, but it isn’t this booth."
    } catch {
      return "No booth answered at \(address.host() ?? typed): \(error.localizedDescription)"
    }
    UserDefaults.standard.set(address.absoluteString, forKey: Self.addressKey)
    readAddress()
    return nil
  }

  func forgetAddress() {
    UserDefaults.standard.removeObject(forKey: Self.addressKey)
    readAddress()
  }

  // MARK: Following the booth

  /// Holds the event stream open for as long as the screen is up.
  func follow() async {
    guard let client else { return }
    var wait = 1.0
    while !Task.isCancelled {
      do {
        for try await next in client.snapshots() {
          receive(next)
          wait = 1
        }
      } catch {
        if Task.isCancelled { return }
        Self.log.notice("The event stream dropped: \(error.localizedDescription, privacy: .public)")
      }
      if Task.isCancelled { return }
      connected = false
      try? await Task.sleep(for: .seconds(wait))
      wait = min(5, wait * 1.5)
    }
  }

  private func receive(_ next: Snapshot) {
    connected = true
    clock.heard(next.at, received: .now)
    // Two can cross on their way here.
    if let heardAt, next.at < heardAt, heardAt.timeIntervalSince(next.at) < 60 { return }
    heardAt = next.at
    // Most only say the booth is still there. Those redraw nothing.
    var changed = next
    if let snapshot { changed.at = snapshot.at }
    if changed != snapshot {
      withAnimation(.scene) {
        snapshot = next
        state.follow(next)
      }
    }
    sounds.enabled = next.booth.sounds
    camera.enable(next.booth.usesIPadCamera, client: client)
    capture.follow(next.booth.usesIPadCamera ? next.session.map(CaptureView.init) : nil, clock: clock, client: client)
  }

  /// A guest who walks away from the picker, the props or the prints leaves the mirror for the next one.
  func watchForIdle() async {
    let limit = Duration.milliseconds(Catalogue.shared.timings.kioskIdleMs)
    while !Task.isCancelled {
      try? await Task.sleep(for: .seconds(1))
      if state.away != nil, snapshot?.session == nil, ContinuousClock.now - lastTouch > limit { backToAttract() }
    }
  }

  /// Any touch, anywhere. In the last stretch before a screen moves on it asks for the full time again, once per deadline.
  func touched() {
    lastTouch = .now
    guard let session = snapshot?.session, let deadline = session.timeoutAt, deadline != askedToStay,
      timeoutWarning(phase: session.phase, timeoutAt: deadline, now: clock.now()) != nil
    else { return }
    askedToStay = deadline
    // Refused once the screen has moved on, which is fine.
    Task { [client] in _ = try? await client?.post("/api/sessions/\(session.id)/still-here") }
  }

  // MARK: Going places

  private func go(_ change: (inout KioskState) -> Void) {
    lastTouch = .now
    error = nil
    withAnimation(.scene) { change(&state) }
  }

  func begin() {
    guard let snapshot else { return }
    var start: String?
    go { start = $0.begin(snapshot) }
    if let start { Task { await self.start(start) } }
  }

  func pick(_ template: Template) {
    guard let snapshot else { return }
    var now = false
    go { now = $0.pick(template.id, snapshot) }
    if now { Task { await start(template.id) } }
  }

  func openCopies() { go { $0.openCopies() } }
  func backToAttract() { go { $0.backToAttract() } }
  func dismissEnded() { go { $0.dismissEnded() } }
  func backFromReady() {
    guard let snapshot else { return }
    go { $0.backFromReady(snapshot) }
  }

  // MARK: Commands

  private struct Start: Encodable, Sendable {
    struct Guest: Encodable, Sendable { let code: String, name: String? }
    let templateId: String
    var prop: String?
    var mix: [[String]]?
    var poses: [String]?
    var guest: Guest?
  }

  func start(_ template: String, props: PropsWorn? = nil, poses: [String]? = nil, guest: (code: String, name: String?)? = nil) async {
    await command("/api/sessions", Start(templateId: template, prop: props?.prop, mix: props?.mix, poses: poses, guest: guest.map { .init(code: $0.code, name: $0.name) }))
  }

  /// One of a session's commands. True when the booth took it.
  @discardableResult
  func command(_ session: Session, _ name: String, _ body: (any Encodable & Sendable)? = nil) async -> Bool {
    await command("/api/sessions/\(session.id)/\(name)", body)
  }

  @discardableResult
  private func command(_ path: String, _ body: (any Encodable & Sendable)?) async -> Bool {
    guard let client else { return false }
    busy = true
    error = nil
    defer { busy = false }
    do {
      try await client.post(path, body)
      return true
    } catch let refusal as BoothClient.Refusal {
      error = refusal.message
    } catch {
      self.error = BoothClient.unreachable
    }
    return false
  }
}
