import UIKit

/// The iPad's own brightness, all the way up while the white screen is the
/// flash, and back to where the attendant had it after.
final class ScreenLight {
  private var before: (screen: UIScreen, brightness: CGFloat)?

  func up() {
    guard before == nil else { return }
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    guard let screen = (scenes.first { $0.activationState == .foregroundActive } ?? scenes.first)?.screen else { return }
    before = (screen, screen.brightness)
    screen.brightness = 1
  }

  func down() {
    guard let before else { return }
    before.screen.brightness = before.brightness
    self.before = nil
  }
}
