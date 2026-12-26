#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export MACOSX_DEPLOYMENT_TARGET=13.0 IPHONEOS_DEPLOYMENT_TARGET=16.0
dest=apple/Artifacts
mkdir -p "$dest"
stage=$(mktemp -d "$dest/build.XXXXXX")
trap 'rm -rf "$stage"' EXIT
# Build the combined OpenHealth module from the same pinned sources used by WASM.
imaging=imaging/apple
mkdir -p "$stage/include"
cp apple/include/* "$imaging/include/OpenHealthImaging.h" "$stage/include/"
# Keep a single generated source and test file so removed bindings never linger.
cat "$imaging"/Sources/OpenHealthImaging/*.swift > "$stage/GeneratedImaging.swift"
sed -e 's/^import OpenHealthImaging$/import OpenHealth/' \
    -e 's|public/atlas/|imaging/public/atlas/|g' \
    "$imaging"/Tests/OpenHealthImagingTests/*.swift > "$stage/GeneratedImagingTests.swift"
grep -q '^import OpenHealth$' "$stage/GeneratedImagingTests.swift"
grep -q 'imaging/public/atlas/' "$stage/GeneratedImagingTests.swift"
mv "$stage/GeneratedImaging.swift" apple/Sources/OpenHealth/
mv "$stage/GeneratedImagingTests.swift" apple/Tests/OpenHealthTests/
args=()
for target in aarch64-apple-ios aarch64-apple-ios-sim aarch64-apple-darwin x86_64-apple-darwin; do
  cargo build --locked --manifest-path core/Cargo.toml --target-dir core/target --release --lib --target "$target"
  if [[ "$target" == *ios* ]]; then
    args+=(-library "$PWD/core/target/$target/release/libopenhealth_core.a" -headers "$PWD/$stage/include")
  fi
done
lipo -create core/target/{aarch64,x86_64}-apple-darwin/release/libopenhealth_core.a -output "$stage/libopenhealth_core.a"
xcodebuild -create-xcframework "${args[@]}" -library "$PWD/$stage/libopenhealth_core.a" \
  -headers "$PWD/$stage/include" -output "$PWD/$stage/COpenHealthCore.xcframework"
rm -rf "$dest/COpenHealthCore.xcframework"
mv "$stage/COpenHealthCore.xcframework" "$dest/"
for sdk in iphoneos iphonesimulator; do
  target=arm64-apple-ios16.0
  slice=ios-arm64
  if [[ "$sdk" == iphonesimulator ]]; then target+=-simulator; slice+=-simulator; fi
  xcrun swiftc -typecheck -target "$target" -sdk "$(xcrun --sdk "$sdk" --show-sdk-path)" \
    -I "$dest/COpenHealthCore.xcframework/$slice/Headers" apple/Sources/OpenHealth/*.swift
done
swift test --package-path apple
