#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p .build/808
"${WASM_CXX:-clang++}" -std=c++20 -O3 -ffp-contract=fast -fno-exceptions -fno-rtti \
  -ffreestanding -fvisibility=hidden -nostdlib -target wasm32-unknown-unknown \
  -c tr808/dsp/wasm.cpp -o .build/808/drums.o
wasm-ld --export=__wasm_call_ctors --no-entry --strip-all --export-dynamic --export-memory \
  --initial-memory=131072 --max-memory=131072 .build/808/drums.o -o .build/808/drums.wasm
