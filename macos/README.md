# dCosmos — macOS Native Edition

Standalone pure **Swift 5.9+ / SwiftUI / AppKit** Systems Architecture & Living Documentation Observatory (`macOS 13+`) with **zero external Swift Package Manager dependencies** and **zero Rust/UniFFI coupling**.

## Build, Test & Install (on macOS)

```sh
cd macos
swift test
swift build
sh ./scripts/build_app.sh
sh ./scripts/install.sh
```

## CLI Modes

```sh
swift run dCosmos --doctor
swift run dCosmos --check
swift run dCosmos --sync
swift run dCosmos --mcp-stdio
```
