import BoothKit
import Foundation
import Observation

/// The front camera, held open for as long as the booth is in iPad mode, so
/// its exposure has settled long before a guest taps, and the permission
/// prompt comes to the attendant, not mid-countdown. It reopens itself, and
/// tells the booth how it is every few seconds: the admin page is the
/// attendant's only window into the iPad.
@Observable
final class BoothCamera {
  struct Health: Equatable {
    enum Status: String { case ok, warn, error }
    var status: Status
    var detail: String
    static let opening = Health(status: .warn, detail: "Opening the front camera")
  }

  private(set) var health = Health.opening
  /// Frames are coming.
  private(set) var isLive = false
  /// A live frame's size; a stand-in of the right shape until one comes.
  private(set) var frame = Extent(width: 4, height: 3)

  @ObservationIgnored let engine: any CameraEngine
  var hub: FrameHub { engine.hub }

  private static let retry = Duration.seconds(5)
  private static let report = Duration.seconds(5)
  /// A photo smaller than this prints soft in a postcard slot.
  private static let smallest = 1280.0 * 720

  @ObservationIgnored private var tasks: [Task<Void, Never>] = []
  @ObservationIgnored private var client: BoothClient?

  init() {
    #if targetEnvironment(simulator)
      engine = SimulatedCamera()
    #else
      engine = FrontCamera()
    #endif
  }

  func enable(_ on: Bool, client: BoothClient?) {
    self.client = client
    guard on == tasks.isEmpty else { return }
    tasks.forEach { $0.cancel() }
    tasks = []
    isLive = false
    guard on else { return }
    health = .opening
    tasks = [Task { await hold() }, Task { await reportHealth() }]
  }

  private func hold() async {
    while !Task.isCancelled {
      do {
        var opened = Health.opening
        for try await event in engine.events() {
          switch event {
          case .opened(let name, let photo):
            opened = Self.describe(name, photo)
            set(opened)
          case .framing(let size):
            frame = size
            isLive = true
          case .interrupted:
            isLive = false
            set(Health(status: .warn, detail: "The camera is interrupted (Control Centre, a call or a locked screen)"))
          case .resumed:
            isLive = true
            set(opened)
          }
        }
      } catch {
        set(Health(status: .error, detail: error.localizedDescription))
      }
      if Task.isCancelled { return }
      isLive = false
      try? await Task.sleep(for: Self.retry)
    }
  }

  private static func describe(_ name: String, _ photo: Extent) -> Health {
    let size = "\(name) at \(Int(photo.width))×\(Int(photo.height))"
    return photo.width * photo.height < smallest ? Health(status: .warn, detail: "\(size): too small for a sharp print") : Health(status: .ok, detail: size)
  }

  private func set(_ next: Health) {
    guard next != health else { return }
    health = next
    Task { await send() }
  }

  private func reportHealth() async {
    while !Task.isCancelled {
      await send()
      try? await Task.sleep(for: Self.report)
    }
  }

  /// If the booth cannot be reached, the admin page shows the camera as stale.
  private func send() async { try? await client?.reportCamera(status: health.status.rawValue, detail: health.detail) }
}
