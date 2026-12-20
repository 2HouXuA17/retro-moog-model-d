#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .build/cache .build/app
if [ -z "${NO_WEB_BUILD:-}" ]; then node scripts/build.mjs; fi
mkdir -p "dist/Model D.app/Contents/"{MacOS,Resources}
app="dist/Model D.app/Contents"
if [[ ! -e assets/AppIcon.icns || scripts/icon.swift -nt assets/AppIcon.icns ]]; then
  xcrun swiftc -module-cache-path .build/cache scripts/icon.swift -o .build/icon
  .build/icon
  file assets/AppIcon.icns
fi
cp assets/AppIcon.icns "$app/Resources/AppIcon.icns"
cp "dist/Model D.html" "$app/Resources/instrument.html"
cp -R licenses "$app/Resources/"
cp native/Info.plist "$app/Info.plist"
printf 'APPL????' > "$app/PkgInfo"
clang++ -std=c++20 -O3 -ffp-contract=fast -fobjc-arc -fmodules-cache-path=.build/cache \
  -arch arm64 -arch x86_64 -mmacosx-version-min=13.0 \
  -framework Cocoa -framework UniformTypeIdentifiers -framework AVFoundation -framework WebKit \
  -framework CoreMIDI -framework AudioToolbox -framework CoreAudio \
  native/App.mm native/Panel.mm -o "$app/MacOS/ModelD"
plutil -lint "$app/Info.plist"
codesign --force --sign - "dist/Model D.app"
codesign --verify --strict --verbose=2 "dist/Model D.app"
file "$app/MacOS/ModelD"
