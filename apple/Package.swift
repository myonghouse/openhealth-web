// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "OpenHealth",
    platforms: [.iOS(.v16), .macOS(.v13)],
    products: [.library(name: "OpenHealth", targets: ["OpenHealth"])],
    targets: [
        .binaryTarget(name: "COpenHealthCore", path: "Artifacts/COpenHealthCore.xcframework"),
        .target(name: "OpenHealth", dependencies: ["COpenHealthCore"]),
        .testTarget(name: "OpenHealthTests", dependencies: ["OpenHealth"])
    ]
)
