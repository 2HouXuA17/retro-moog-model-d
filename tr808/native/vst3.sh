#!/bin/bash
# Uses the same pinned Steinberg SDK checkout as the other instrument.
set -euo pipefail
cd "$(dirname "$0")/../.."
sdk=.build/vst3sdk
lib=.build/sdk/lib/Release
bin=.build/sdk/bin/Release
dir=tr808/native
out=.build/808/native
page="${TR808_HTML:-dist/TR-808.html}"
mkdir -p "$out"
if [ ! -f "$page" ]; then
    echo "Build dist/TR-808.html first." >&2
    exit 1
fi
if [ ! -f "$sdk/public.sdk/source/main/macmain.cpp" ]; then
    if [ ! -d "$sdk/.git" ]; then git clone --no-checkout https://github.com/steinbergmedia/vst3sdk.git "$sdk"; fi
    git -C "$sdk" checkout --detach 3cdf9ca5d1f5b1b21e0a86832aa4abe55607bd96
    git -C "$sdk" submodule update --init --depth 1 --jobs 4 base cmake pluginterfaces public.sdk
fi
if [ ! -x "$bin/validator" ] || [ ! -x "$bin/moduleinfotool" ] || [ ! -f "$lib/libsdk.a" ] || [ ! -f "$lib/libsdk_hosting.a" ]; then
    cmake -S "$sdk" -B .build/sdk -G Ninja -DCMAKE_BUILD_TYPE=Release -DCMAKE_OSX_DEPLOYMENT_TARGET=13.0 \
      '-DCMAKE_OSX_ARCHITECTURES=arm64;x86_64' -DSMTG_ENABLE_VST3_PLUGIN_EXAMPLES=OFF -DSMTG_ENABLE_VST3_HOSTING_EXAMPLES=ON \
      -DSMTG_ENABLE_VSTGUI_SUPPORT=OFF -DSMTG_CREATE_PLUGIN_LINK=OFF -DSMTG_RUN_VST_VALIDATOR=OFF
    cmake --build .build/sdk --target sdk validator moduleinfotool -j 6
fi
node "$dir/default.mjs"
plugin=dist/TR-808.vst3
dst="$plugin/Contents"
mkdir -p "$dst/MacOS" "$dst/Resources"
cp "$dir/Plugin.plist" "$dst/Info.plist"
cp "$page" "$dst/Resources/instrument.html"
cp -R licenses "$dst/Resources/"
clang++ -std=c++20 -O3 -ffp-contract=fast -fvisibility=hidden -fobjc-arc -mmacosx-version-min=13.0 \
  -arch arm64 -arch x86_64 -DRELEASE=1 -DNDEBUG=1 -I"$sdk" -I"$out" -bundle \
  -framework AppKit -framework WebKit -framework UniformTypeIdentifiers -framework CoreFoundation -framework Foundation \
  -Wl,-exported_symbols_list,"$sdk/public.sdk/source/main/macexport.exp" \
  "$dir/Plugin.mm" "$sdk/public.sdk/source/main/macmain.cpp" "$sdk/public.sdk/source/vst/vstsinglecomponenteffect.cpp" \
  -L"$lib" -lsdk -lsdk_common -lbase -lpluginterfaces -o "$dst/MacOS/TR808"
codesign --force --sign - "$plugin"
"$bin/moduleinfotool" -create -version 1.0.0 -path "$PWD/$plugin" -output "$dst/Resources/moduleinfo.json"
codesign --force --sign - "$plugin"
codesign --verify --strict --verbose=2 "$plugin"
"$bin/moduleinfotool" -validate -path "$PWD/$plugin"
"$bin/validator" "$PWD/$plugin" > "$out/validator.log" 2>&1 || { tail -45 "$out/validator.log"; exit 1; }
tail -6 "$out/validator.log"
clang++ -std=c++20 -fobjc-arc -DRELEASE=1 -O2 -I"$sdk" -mmacosx-version-min=13.0 \
 "$dir/host.mm" "$sdk/public.sdk/source/common/memorystream.cpp" \
 -L"$lib" -lsdk_hosting -lsdk_common -lbase -lpluginterfaces -framework Cocoa -framework WebKit -o "$out/host"
"$out/host"
