import Foundation

/// The two names in an event called after a couple, "Ana & Bo" or "Ana and
/// Bo", which the kiosk sets as a wordmark. Anything more than two names
/// ("Ana & Bo’s party", "Dinner and dancing") is nil, and set as it is typed.
public func coupleNames(_ event: String) -> (first: String, second: String)? {
  let words = event.split(whereSeparator: \.isWhitespace).map(String.init)
  guard let joint = words.firstIndex(where: { $0 == "&" || $0.lowercased() == "and" }) else { return nil }
  let sides = [words[..<joint], words[(joint + 1)...]]
  // A first name, or a double one: more than that is a sentence.
  func isName(_ word: String) -> Bool { word.first?.isUppercase == true && word.allSatisfy { $0.isLetter || $0 == "-" } && word.lowercased() != "and" }
  guard sides.allSatisfy({ (1...2).contains($0.count) && $0.allSatisfy(isName) }) else { return nil }
  return (sides[0].joined(separator: " "), sides[1].joined(separator: " "))
}
