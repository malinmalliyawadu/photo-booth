import Foundation

public struct Pose: Decodable, Identifiable, Sendable {
  public let id: String
  public let title: String
  public let hint: String
  /// How many people it needs.
  public let people: Int
  /// 1 a classic, 2 playful, 3 wild.
  public let energy: Int

  /// Nil is "nobody looked": only what anyone can do is safe to suggest.
  func fits(_ headcount: Int?) -> Bool { people <= headcount ?? 1 }
}

/// The energy each shot asks for: the first a classic, the last wild.
public func energyLadder(shots: Int) -> [Int] {
  (0..<max(shots, 1)).map { 1 + Int((Double($0 * 2) / Double(max(shots - 1, 1))).rounded()) }
}

/// One idea per shot, climbing the ladder, no two the same while the
/// catalogue lasts. `random` is uniform on 0..<1.
public func planPoses(shots: Int, people: Int?, random: () -> Double = { .random(in: 0..<1) }) -> [Pose] {
  let suited = Catalogue.shared.poses.filter { $0.fits(people) }
  var used: Set<String> = []
  return energyLadder(shots: shots).map { energy in
    let fresh = suited.filter { !used.contains($0.id) }
    let rung = fresh.filter { $0.energy == energy }
    let pool = !rung.isEmpty ? rung : !fresh.isEmpty ? fresh : suited
    let pick = pool[min(pool.count - 1, Int(random() * Double(pool.count)))]
    used.insert(pick.id)
    return pick
  }
}
