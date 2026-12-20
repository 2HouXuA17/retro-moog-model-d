#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .build
node scripts/parameters.mjs
CXX="${WASM_CXX:-clang++}"
"$CXX" -std=c++20 -O3 -ffp-contract=fast -fno-exceptions -fno-rtti -ffreestanding -fvisibility=hidden -nostdlib -target wasm32-unknown-unknown -c dsp/wasm.cpp -o .build/wasm.o
wasm-ld --export=__wasm_call_ctors --no-entry --strip-all --export-dynamic --export-memory --initial-memory=262144 --max-memory=262144 .build/wasm.o -o .build/model.wasm
