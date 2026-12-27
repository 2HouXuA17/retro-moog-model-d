#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .build/808
stage=$(mktemp -d .build/808/package.XXXXXX)
folder="$stage/TR-808"
mkdir -p "$folder/previews"
for ext in app vst3; do
  cmp dist/TR-808.html "dist/TR-808.$ext/Contents/Resources/instrument.html"
  codesign --verify --strict "dist/TR-808.$ext"
  ditto "dist/TR-808.$ext" "$folder/TR-808.$ext"
done
cp dist/TR-808.{html,blend} 'dist/TR-808 使用说明.txt' 'dist/TR-808 - Demo.wav' "$folder/"
cp 'dist/previews/TR-808 hero.png' "$folder/previews/"
ditto licenses "$folder/licenses"
ditto -c -k --norsrc --keepParent "$folder" "$stage/TR-808 Delivery.zip"
unzip -tq "$stage/TR-808 Delivery.zip"
cp "$stage/TR-808 Delivery.zip" dist/
