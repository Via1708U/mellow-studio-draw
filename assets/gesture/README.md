# 手势画室本机资源

`gesture-studio.js` 使用 MediaPipe Tasks Vision 的浏览器端 Hand Landmarker；资源在浏览器内运行，不上传摄像头画面。

在项目根目录运行：

```sh
bash scripts/fetch-gesture-assets.sh
```

将下载以下固定版本资源到本目录：

- `@mediapipe/tasks-vision` 0.10.14 的 `vision_bundle.mjs` 与 WASM 运行时。
- MediaPipe Hand Landmarker `float16/1` 模型。

下载地址、版本与安装逻辑见 `scripts/fetch-gesture-assets.sh`。MediaPipe Tasks Vision 和 Hand Landmarker 模型遵循 Apache-2.0；使用前请随项目的第三方声明一并保留。
