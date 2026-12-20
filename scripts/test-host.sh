#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
clang++ -std=c++20 -fobjc-arc -DRELEASE=1 -O2 -I.build/vst3sdk -mmacosx-version-min=13.0 \
 tests/host.mm .build/vst3sdk/public.sdk/source/common/memorystream.cpp \
 -L.build/sdk/lib/Release -lsdk_hosting -lsdk_common -lbase -lpluginterfaces -framework Cocoa -framework WebKit -o .build/test-host
.build/test-host
