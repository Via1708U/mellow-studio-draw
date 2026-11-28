#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="$ROOT/dist/assets/gesture"
WASM="$TARGET/wasm"
VERSION="0.10.14"
BASE="https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@$VERSION"
MODEL="https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task"

mkdir -p "$WASM"
download(){
  local url="$1" dest="$2"
  printf '下载 %s\n' "$(basename "$dest")"
  curl --fail --location --retry 3 --connect-timeout 20 "$url" --output "$dest.tmp"
  test -s "$dest.tmp"
  mv "$dest.tmp" "$dest"
}

download "$BASE/vision_bundle.mjs" "$TARGET/vision_bundle.mjs"
for file in vision_wasm_internal.js vision_wasm_internal.wasm vision_wasm_nosimd_internal.js vision_wasm_nosimd_internal.wasm; do
  download "$BASE/wasm/$file" "$WASM/$file"
done
download "$MODEL" "$TARGET/hand_landmarker.task"
printf '手势资源已安装至 %s\n' "$TARGET"
