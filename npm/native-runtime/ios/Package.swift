// swift-tools-version: 5.9
import PackageDescription

// macOS only runs the transport contract tests; the UIKit host requires iOS.
let package = Package(
  name: "VizeNativeRuntime",
  platforms: [.iOS(.v16), .macOS(.v12)],
  products: [.library(name: "VizeNativeRuntime", targets: ["VizeNativeRuntime"])],
  targets: [
    .target(name: "VizeNativeRuntime", path: "Sources"),
    .testTarget(
      name: "NativeRuntimePacketTests", dependencies: ["VizeNativeRuntime"], path: "PacketTests"),
  ],
  swiftLanguageVersions: [.v5]
)
