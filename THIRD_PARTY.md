# Third-party notices

- Fabric.js 6.6.1 — MIT. https://github.com/fabricjs/fabric.js
- supabase-js 2.119.2 — MIT. https://github.com/supabase/supabase-js (bundled locally as assets/supabase.min.js)
- ONNX Runtime Web 1.20.1 — MIT. https://github.com/microsoft/onnxruntime
- U²-NetP model — upstream U-2-Net, Apache-2.0. https://github.com/xuebinqin/U-2-Net
  Model distributed by rembg: https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx
  Expected MD5: 8e83ca70e441ab06c318d82300c84806

The cutout implementation follows the ImageNet normalization and mask normalization used by the rembg U2NetP session. It is a lightweight salient-foreground model, not a guarantee of perfect matting for hair, transparent subjects or complex scenes.

Paper collage illustrations were generated for this project using the built-in image generation tool. Rain, ocean and mellow music are original synthesized audio assets, not recordings or third-party music.


## Manrope
Self-hosted variable font from google/fonts, SIL Open Font License. License: assets/fonts/OFL.txt. Retained as a legacy asset; the current interface uses LXGW WenKai.

## Phosphor Icons
Interface icons from phosphor-icons/core, MIT license. License: assets/icons/LICENSE.

## LXGW WenKai / 霞鹜文楷
The interface uses self-hosted LXGW WenKai Regular, distributed by @fontsource/lxgw-wenkai 5.3.0. Font version 1.311. Copyright 2021–2023 LXGW; based on Fontworks Klee. SIL Open Font License 1.1 permits commercial use and embedding. The original license is bundled at assets/fonts/wenkai/OFL.txt.
Upstream: https://github.com/lxgw/LxgwWenKai
Only WOFF2 font format references were retained in the web stylesheet; font binaries are unmodified.

## MediaPipe Tasks Vision / Hand Landmarker
手势画室在用户主动开启摄像头后，使用浏览器端 MediaPipe Tasks Vision 识别手部关键点。运行时资源通过 `scripts/fetch-gesture-assets.sh` 下载到 `assets/gesture/`，固定版本为 `@mediapipe/tasks-vision` 0.10.14，模型为 Hand Landmarker float16/1。它们遵循 Apache-2.0。来源：https://github.com/google-ai-edge/mediapipe 和 https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task
