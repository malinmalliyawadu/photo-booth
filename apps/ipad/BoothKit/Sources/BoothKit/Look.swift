import Foundation

/// A look as adjustments on the camera's frame, each a CSS filter function
/// of the same name (`packages/core/src/filters.ts`).
public struct Look: Decodable, Hashable, Sendable {
  public let grayscale, sepia, saturate, contrast, brightness: Double
  public static let unchanged = Look(grayscale: 0, sepia: 0, saturate: 1, contrast: 1, brightness: 1)
}

/// One step of a look on sRGB values from 0 to 1: a 3 by 3 matrix, by
/// rows, then the same number added to every channel. The result is
/// clamped before the next step, as the browser and the compositor do.
public struct LookStep: Hashable, Sendable {
  public let matrix: [Double]
  public let add: Double

  fileprivate init(_ matrix: [Double]) {
    self.matrix = matrix
    add = 0
  }
  fileprivate init(slope: Double, add: Double) {
    matrix = [slope, 0, 0, 0, slope, 0, 0, 0, slope]
    self.add = add
  }
}

extension Look {
  /// The steps in the order the CSS applies them, unchanged ones left out.
  public var steps: [LookStep] {
    var steps: [LookStep] = []
    if grayscale != 0 {
      let a = 1 - min(1, max(0, grayscale))
      steps.append(LookStep([
        0.2126 + 0.7874 * a, 0.7152 - 0.7152 * a, 0.0722 - 0.0722 * a,
        0.2126 - 0.2126 * a, 0.7152 + 0.2848 * a, 0.0722 - 0.0722 * a,
        0.2126 - 0.2126 * a, 0.7152 - 0.7152 * a, 0.0722 + 0.9278 * a,
      ]))
    }
    if sepia != 0 {
      let a = 1 - min(1, max(0, sepia))
      steps.append(LookStep([
        0.393 + 0.607 * a, 0.769 - 0.769 * a, 0.189 - 0.189 * a,
        0.349 - 0.349 * a, 0.686 + 0.314 * a, 0.168 - 0.168 * a,
        0.272 - 0.272 * a, 0.534 - 0.534 * a, 0.131 + 0.869 * a,
      ]))
    }
    if saturate != 1 {
      let s = max(0, saturate)
      steps.append(LookStep([
        0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s,
        0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s,
        0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s,
      ]))
    }
    if contrast != 1 {
      let c = max(0, contrast)
      steps.append(LookStep(slope: c, add: 0.5 - 0.5 * c))
    }
    if brightness != 1 { steps.append(LookStep(slope: max(0, brightness), add: 0)) }
    return steps
  }
}
