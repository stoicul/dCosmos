// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "dCosmos",
    platforms: [
        .macOS(.v13)
    ],
    products: [
        .library(name: "dCosmosCore", targets: ["dCosmosCore"]),
        .executable(name: "dCosmos", targets: ["dCosmos"]),
    ],
    dependencies: [],
    targets: [
        .target(
            name: "dCosmosCore",
            path: "Sources/dCosmosCore"
        ),
        .executableTarget(
            name: "dCosmos",
            dependencies: ["dCosmosCore"],
            path: "Sources/dCosmos"
        ),
        .testTarget(
            name: "dCosmosTests",
            dependencies: ["dCosmosCore"],
            path: "Tests/dCosmosTests"
        ),
    ]
)
