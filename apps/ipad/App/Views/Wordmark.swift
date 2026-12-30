import BoothKit
import SwiftUI

/// The event's name. A couple's is their wordmark, as their invitation
/// engraves it: wide Marcellus capitals either side of a gold ampersand from
/// another fount. Any other name is set as the attendant typed it.
struct Wordmark: View {
  let name: String
  /// As big as it goes, and the room it has: a long name steps down to fit.
  let size: CGFloat
  let width: CGFloat
  /// The second name under the first, where the space is taller than it is wide.
  var stacked = false

  /// Letter spacing, and the ampersand's size, in ems of the names.
  private static let tracking = 0.12
  private static let joint = 1.12

  var body: some View {
    if let couple = coupleNames(name) {
      let (first, second) = (couple.first.uppercased(), couple.second.uppercased())
      let ampersand = Self.joint * Ampersand.width + 0.3
      let widest = stacked ? max(Self.measure(first), Self.measure(second) + ampersand) : Self.measure(first) + Self.measure(second) + ampersand + 0.3
      let em = min(size, width / widest)
      let rows = stacked ? AnyLayout(VStackLayout(alignment: .leading, spacing: em * 0.06)) : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: em * 0.3))
      rows {
        capitals(first, em)
        HStack(alignment: .firstTextBaseline, spacing: em * 0.3) {
          let points = em * Self.joint
          Ampersand().fill(Color.goldBright)
            .frame(width: points * Ampersand.width, height: points * Ampersand.height)
            .alignmentGuide(.firstTextBaseline) { $0.height - points * Ampersand.descent }
          capitals(second, em)
        }
      }
      .fixedSize()
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(name)
      .accessibilityAddTraits(.isStaticText)
    } else {
      Text(name)
        .font(.display(size))
        .lineSpacing(-size * 0.1)
        .minimumScaleFactor(0.5)
        .frame(maxWidth: width, alignment: .leading)
    }
  }

  private func capitals(_ text: String, _ em: CGFloat) -> some View {
    // The last letter's spacing would push what follows away.
    Text(text).font(.display(em)).tracking(em * Self.tracking).padding(.trailing, -em * Self.tracking).lineLimit(1)
  }

  /// A name's width in ems.
  private static func measure(_ text: String) -> CGFloat {
    let font = UIFont(name: Font.displayName, size: 100) ?? .systemFont(ofSize: 100)
    return (text as NSString).size(withAttributes: [.font: font, .kern: 100 * tracking]).width / 100 - tracking
  }
}

/// EB Garamond Italic's ampersand (SIL Open Font License), the one glyph of
/// it the wordmark needs, in thousandths of its em.
private nonisolated struct Ampersand: Shape {
  static let (width, height, descent) = (0.820, 0.734, 0.015)

  func path(in r: CGRect) -> Path {
    let place = CGAffineTransform(translationX: -90, y: -719).concatenating(CGAffineTransform(scaleX: r.width / 820, y: -r.height / 734))
      .concatenating(CGAffineTransform(translationX: r.minX, y: r.minY))
    return Self.outline.applying(place)
  }

  private static let outline: Path = {
    var path = Path()
    path.move(to: CGPoint(x: 413, y: -15))
    for q in curves { path.addQuadCurve(to: CGPoint(x: q.2, y: q.3), control: CGPoint(x: q.0, y: q.1)) }
    path.closeSubpath()
    return path
  }()

  /// Each curve's control point, then its end.
  private static let curves: [(Double, Double, Double, Double)] = [
    (318, -15, 245, 19), (172, 52, 131, 112), (90, 171, 90, 249), (90, 322, 117, 379), (143, 435, 189, 468),
    (234, 500, 290, 499), (340, 498, 370, 476), (399, 453, 399, 416), (399, 391, 386, 371), (373, 351, 351, 340),
    (328, 328, 299, 328), (254, 328, 220, 354), (186, 380, 167, 427), (147, 473, 147, 534), (147, 586, 174, 628),
    (201, 670, 245, 695), (289, 719, 340, 718), (384, 717, 410, 696), (436, 674, 436, 636), (436, 616, 424, 604),
    (412, 591, 392, 591), (381, 591, 371, 601), (360, 611, 360, 621), (360, 638, 350, 648), (339, 658, 322, 658),
    (289, 658, 261, 641), (233, 624, 216, 594), (199, 564, 199, 525), (199, 368, 297, 368), (324, 368, 340, 382),
    (356, 396, 356, 419), (356, 439, 337, 452), (318, 464, 287, 464), (222, 464, 184, 415), (146, 366, 146, 289),
    (146, 231, 173, 181), (200, 130, 264, 99), (327, 68, 436, 68), (531, 68, 594, 104), (657, 140, 688, 199),
    (719, 257, 719, 322), (719, 382, 692, 420), (665, 458, 595, 458), (561, 458, 543, 439), (524, 420, 524, 391),
    (524, 372, 533, 358), (542, 343, 563, 343), (574, 343, 579, 349), (584, 354, 588, 361), (593, 369, 599, 377),
    (605, 385, 619, 385), (642, 385, 653, 373), (663, 361, 662, 343), (661, 321, 644, 303), (627, 285, 601, 285),
    (549, 285, 518, 314), (486, 343, 486, 391), (486, 428, 507, 459), (528, 489, 563, 508), (598, 526, 641, 526),
    (684.5, 526.5, 728, 527), (799, 528, 834, 554), (869, 579, 869, 630), (869, 656, 855, 673), (840, 689, 817, 689),
    (809, 689, 804, 684), (798, 678, 798, 671), (798, 664, 802, 658), (805, 652, 813, 650), (821, 648, 825, 641),
    (828, 634, 828, 627), (828, 613, 816, 603), (804, 593, 787, 593), (763, 593, 748, 608), (733, 623, 733, 647),
    (733, 667, 745, 683), (756, 698, 777, 707), (797, 716, 822, 716), (862, 716, 886, 687), (910, 657, 910, 607),
    (910, 562, 888, 529), (866, 495, 827, 477), (787, 459, 732, 459), (724, 459, 721, 456), (718, 452, 722, 446),
    (742, 412, 750, 379), (757, 346, 757, 300), (757, 208, 713, 137), (669, 65, 592, 25), (514, -15, 413, -15),
  ]
}
