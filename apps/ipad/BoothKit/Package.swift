// swift-tools-version: 6.2
import PackageDescription

/// The kiosk's decisions, with no screen, camera or network in them: what
/// `packages/core` is to the web booth. Tested on the Mac with `pnpm ipad:test`.
let package = Package(
  name: "BoothKit",
  platforms: [.iOS(.v18), .macOS(.v15)],
  products: [.library(name: "BoothKit", targets: ["BoothKit"])],
  targets: [
    .target(name: "BoothKit", resources: [.process("Resources")]),
    .testTarget(name: "BoothKitTests", dependencies: ["BoothKit"], resources: [.process("Fixtures")]),
  ]
)
