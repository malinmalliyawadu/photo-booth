import Foundation

/// A look, worked out by core (`packages/core/src/filters.ts`): its colours
/// as steps, and what is drawn over the photo by place.
public struct Look: Decodable, Hashable, Sendable {
  public let steps: [LookStep]
  public let finish: Finish?
  public static let unchanged = Look(steps: [], finish: nil)
}

/// One step of a look on sRGB values from 0 to 1. The result is clamped
/// before the next step, as the browser and the compositor do.
public enum LookStep: Decodable, Hashable, Sendable {
  /// A 3 by 3 matrix, by rows, then the same number added to every channel.
  case matrix([Double], add: Double)
  /// A cubic for each channel, by its coefficients from the constant up.
  case curve([[Double]])

  private enum Key: CodingKey { case matrix, add, curve }

  public init(from decoder: any Decoder) throws {
    let step = try decoder.container(keyedBy: Key.self)
    self = if let curve = try step.decodeIfPresent([[Double]].self, forKey: .curve) {
      .curve(curve)
    } else {
      .matrix(try step.decode([Double].self, forKey: .matrix), add: try step.decode(Double.self, forKey: .add))
    }
  }
}

/// How much of each, from 0 to 1, in the order they are drawn: the photo's
/// own glow and the light leak screened over it, then the vignette and the grain.
public struct Finish: Decodable, Hashable, Sendable {
  public let glow, leak, vignette, grain: Double?
}

extension Look {
  public var withoutGlow: Look { Look(steps: steps, finish: finish.map { Finish(glow: nil, leak: $0.leak, vignette: $0.vignette, grain: $0.grain) }) }
}
