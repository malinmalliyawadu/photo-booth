#if targetEnvironment(simulator)
  import BoothKit
  import QuartzCore
  import UIKit

  /// Counts the frames the main thread misses, screen by screen, into the
  /// file at `BOOTH_FRAMES`: the first second and a half of a screen, which is
  /// its transition, apart from the rest of it. It sees what the app holds up,
  /// not what the GPU does, so a real iPad still has the last word.
  final class FrameMeter {
    static let shared = ProcessInfo.processInfo.environment["BOOTH_FRAMES"].map { FrameMeter(path: $0) }

    private let path: String
    private var link: CADisplayLink?
    private var screen = "launch", since = 0.0, last = 0.0, arriving = true
    private var round = 1, frames = 0, missed = 0, worst = 0.0

    private init(path: String) {
      self.path = path
      FileManager.default.createFile(atPath: path, contents: nil)
      let link = CADisplayLink(target: self, selector: #selector(tick))
      link.add(to: .main, forMode: .common)
      self.link = link
      since = CACurrentMediaTime()
    }

    func enter(_ name: String) {
      guard name != screen else { return }
      report()
      (screen, since, arriving) = (name, CACurrentMediaTime(), true)
    }

    @objc private func tick(_ link: CADisplayLink) {
      let now = CACurrentMediaTime()
      defer { last = now }
      guard last > 0 else { return }
      let gap = now - last
      frames += 1
      worst = max(worst, gap)
      missed += max(0, Int((gap / link.duration).rounded()) - 1)
      if arriving, now - since > 1.5 {
        report()
        arriving = false
      }
    }

    /// With `BOOTH_WALK` set, goes once round the kiosk by itself, so two builds are measured on the same walk.
    /// `BOOTH_WALK=3` picks the third layout.
    func walk(_ model: KioskModel) async {
      guard let choice = ProcessInfo.processInfo.environment["BOOTH_WALK"].flatMap(Int.init) else { return }
      func rest(_ seconds: Double) async { try? await Task.sleep(for: .seconds(seconds)) }
      func session(in phase: Phase) async -> Session? {
        for _ in 0..<300 {
          if let session = model.snapshot?.session, session.phase == phase { return session }
          await rest(0.1)
        }
        return nil
      }
      while model.snapshot == nil { await rest(0.1) }
      // Twice: the first guest of the evening waits for things no other guest does.
      for round in 1...2 {
        self.round = round
        await rest(3)
        model.begin()
        await rest(3)
        guard let layouts = model.snapshot.map(KioskState.layouts), layouts.indices.contains(choice - 1) else { return }
        let layout = layouts[choice - 1]
        model.pick(layout)
        await rest(3)
        await model.start(layout.id, props: PropsWorn("crown"), poses: planPoses(shots: layout.shotCount, people: 3).map(\.id))
        guard let review = await session(in: .review) else { return }
        await rest(5)
        for filter in ["mono", "vintage"] {
          await model.command(review, "filter", ["filter": filter])
          await rest(1)
        }
        await model.command(review, "accept")
        guard let delivered = await session(in: .delivering) else { return }
        await rest(4)
        await model.command(delivered, "finish")
        await rest(2)
        model.openCopies()
        await rest(3)
        model.backToAttract()
        await rest(3)
      }
      enter("end")
    }

    private func report() {
      let line = String(format: "%d %@ %@: %d drawn, %d missed (%.1f%%), worst %.0f ms\n", round, screen, arriving ? "arriving" : "settled", frames, missed, 100 * Double(missed) / Double(max(1, frames + missed)), worst * 1000)
      if let file = FileHandle(forWritingAtPath: path) {
        file.seekToEndOfFile()
        file.write(Data(line.utf8))
        try? file.close()
      }
      (frames, missed, worst) = (0, 0, 0)
    }
  }
#endif
