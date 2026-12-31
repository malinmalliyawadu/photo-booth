import AVFoundation

/// The booth's three sounds, synthesised to the web kiosk's own formulas
/// (`kiosk/sounds.ts`): a tick for each second of the countdown, a shutter,
/// and a two-note chime when the photos are in and when the print is out.
///
/// Made and played on a queue of their own: starting the audio takes several
/// frames, and the first tick is the moment the viewfinder is growing.
nonisolated final class Sounds: @unchecked Sendable {
  /// The attendant's switch in Setup.
  @MainActor var enabled = true

  private static let rate = 48_000.0
  private let queue = DispatchQueue(label: "photo.booth.sounds", qos: .userInteractive)

  // Only touched on `queue`.
  private var kit: Kit?

  private struct Kit {
    let engine = AVAudioEngine(), player = AVAudioPlayerNode()
    let format = AVAudioFormat(standardFormatWithSampleRate: Sounds.rate, channels: 1)!
    let tick = Sounds.tick(last: false), lastTick = Sounds.tick(last: true), shutter = Sounds.shutter(), chime = Sounds.chime()

    init() {
      engine.attach(player)
      engine.connect(player, to: engine.mainMixerNode, format: format)
    }

    func start() -> Bool {
      if engine.isRunning { return true }
      // `.playback`, so the ringer switch does not silence the booth.
      try? AVAudioSession.sharedInstance().setCategory(.playback, options: .mixWithOthers)
      try? AVAudioSession.sharedInstance().setActive(true)
      return (try? engine.start()) != nil
    }
  }

  init() {
    queue.async { [self] in
      let kit = Kit()
      _ = kit.start()
      self.kit = kit
    }
  }

  @MainActor func tick(last: Bool) { play(last ? \.lastTick : \.tick) }
  @MainActor func shutter() { play(\.shutter) }
  @MainActor func chime() { play(\.chime) }

  @MainActor private func play(_ sound: KeyPath<Kit, [Float]> & Sendable) {
    guard enabled else { return }
    queue.async { [self] in
      guard let kit, kit.start() else { return }
      let samples = kit[keyPath: sound]
      guard let buffer = AVAudioPCMBuffer(pcmFormat: kit.format, frameCapacity: AVAudioFrameCount(samples.count)), let channel = buffer.floatChannelData?[0] else { return }
      for (i, sample) in samples.enumerated() { channel[i] = sample }
      buffer.frameLength = AVAudioFrameCount(samples.count)
      kit.player.scheduleBuffer(buffer, at: nil, options: .interrupts)
      kit.player.play()
    }
  }

  // MARK: The synthesis

  private static func render(_ seconds: Double, _ sample: (Double) -> Double) -> [Float] {
    (0..<Int(seconds * rate)).map { Float(sample(Double($0) / rate)) }
  }

  /// Up to `peak` by `attack` seconds, then falling away to nothing at `end`, as Web Audio's exponential ramp does.
  private static func envelope(_ t: Double, attack: Double, peak: Double, end: Double) -> Double {
    if t < 0 || t > end { return 0 }
    if t < attack { return peak * t / attack }
    return peak * pow(0.0005 / peak, (t - attack) / (end - attack))
  }

  private static func tick(last: Bool) -> [Float] {
    let frequency = last ? 1318.0 : 880
    return render(0.3) { t in sin(2 * .pi * frequency * t) * envelope(t, attack: 0.004, peak: last ? 0.22 : 0.14, end: last ? 0.28 : 0.12) }
  }

  private static func chime() -> [Float] {
    render(1.2) { t in
      [(784.0, 0.0), (988, 0.13)].reduce(0) { sum, note in
        let at = t - note.1
        let tail = envelope(at, attack: 0.012, peak: 0.09, end: 0.9)
        return sum + [-4.0, 4].reduce(0) { $0 + sin(2 * .pi * note.0 * pow(2, $1 / 1200) * at) * tail }
      }
    }
  }

  /// A click, and a burst of noise through a band-pass (RBJ's biquad, which Web Audio's is).
  private static func shutter() -> [Float] {
    let w = 2 * .pi * 2800 / rate
    let alpha = sin(w) / (2 * 0.7)
    let (b0, a1, a2) = (alpha / (1 + alpha), -2 * cos(w) / (1 + alpha), (1 - alpha) / (1 + alpha))
    var (x1, x2, y1, y2) = (0.0, 0.0, 0.0, 0.0)
    var phase = 0.0
    return render(0.12) { t in
      let x = Double.random(in: -1...1)
      let y = b0 * (x - x2) - a1 * y1 - a2 * y2
      (x2, x1, y2, y1) = (x1, x, y1, y)
      phase += 2200 * pow(400.0 / 2200, min(1, t / 0.03)) / rate
      let click = t < 0.035 ? (phase.truncatingRemainder(dividingBy: 1) < 0.5 ? 1.0 : -1) * 0.12 * pow(0.0005 / 0.12, t / 0.035) : 0
      return click + y * envelope(t, attack: 0.008, peak: 0.35, end: 0.11)
    }
  }
}
