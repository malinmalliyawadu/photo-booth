import Testing

@testable import BoothKit

struct CoupleTests {
  @Test(arguments: [
    ("Ana & Bo", "Ana", "Bo"), ("Ana and Bo", "Ana", "Bo"), ("  Ana  &  Bo ", "Ana", "Bo"), ("Mary Ann & Zoë", "Mary Ann", "Zoë"),
    ("Jean-Luc & Bo", "Jean-Luc", "Bo"),
  ])
  func `finds the two names`(event: String, first: String, second: String) {
    let names = coupleNames(event)
    #expect(names?.first == first)
    #expect(names?.second == second)
  }

  @Test(arguments: ["Photo booth", "Ana & Bo’s party", "Dinner and dancing", "Ana & Bo & Cy", "Ana &", "& Bo", "Ana & Bo 2027", ""])
  func `leaves anything else as it was typed`(event: String) { #expect(coupleNames(event) == nil) }
}
