#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
out=.build/808/app
page="${TR808_HTML:-dist/TR-808.html}"
app=dist/TR-808.app
dst="$app/Contents"
if [ ! -f "$page" ]; then
    echo "Build dist/TR-808.html first." >&2
    exit 1
fi
mkdir -p "$out" "$dst/MacOS" "$dst/Resources"
node tr808/native/default.mjs "$out/default.hpp"
cp tr808/assets/AppIcon.icns "$dst/Resources/AppIcon.icns"
cp "$page" "$dst/Resources/instrument.html"
cp -R licenses "$dst/Resources/"
cp tr808/app/Info.plist "$dst/Info.plist"
printf 'APPL????' > "$dst/PkgInfo"
clang++ -std=c++20 -O3 -ffp-contract=fast -fobjc-arc -I"$out" \
  -arch arm64 -arch x86_64 -mmacosx-version-min=13.0 \
  -framework Cocoa -framework UniformTypeIdentifiers -framework AVFoundation -framework WebKit \
  -framework CoreMIDI -framework AudioToolbox -framework CoreAudio \
  tr808/app/App.mm -o "$dst/MacOS/TR808"
plutil -lint "$dst/Info.plist"
codesign --force --sign - "$app"
codesign --verify --strict --verbose=2 "$app"
file "$dst/MacOS/TR808"
