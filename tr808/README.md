# TR-808 · Rhythm Composer

[离线网页](../dist/TR-808.html) · [Mac 应用](../dist/TR-808.app) · [VST3](../dist/TR-808.vst3) · [试听](../dist/TR-808%20-%20Demo.wav) · [Blender 工程](../dist/TR-808.blend) · [完整下载](../dist/TR-808%20Delivery.zip)

![TR-808 三维模型](../dist/previews/TR-808%20hero.png)

点左下角 **START / STOP** 或按空格播放。点白色乐器键试听，点彩色键编辑鼓点。按 B 打开步进矩阵。完整操作、MIDI 映射和参考资料见[使用说明](../dist/TR-808%20使用说明.txt)。

## 项目结构

- `dsp/drums.h` 是无采样的 16 音色合成引擎，供原生音频和 WebAssembly 共用。
- `web/engine.ts` 在音频线程内按采样位置触发鼓点，同时用于离线 WAV 导出。网页使用 AudioWorklet，必要时切换到 ScriptProcessor。
- `web/presets.ts` 包含内置节奏、MIDI 映射和 JSON 验证。两个段落各用 12 个 16 位掩码记录 11 个声部及一条全局重音轨，最低位对应第一步。
- `web/Silk.tsx` 定义面板坐标和丝印。`model/instrument.py` 构建 Blender 工程，单独输出不带动态标识的正交底图。网页叠加刻度、指针和 LED。
- `native/` 包含 VST3 实现、原生时钟和 WebKit 面板。独立版在 `app/` 使用 Core Audio 与 Core MIDI。插件支持宿主同步、MIDI、参数自动化和工程状态恢复。
- 参考 [Roland 规格](https://support.roland.com/hc/en-us/articles/201963539-TR-808-Technical-Specifications) 和[原版手册](https://cdn.roland.com/assets/media/pdf/TR-808_OM.pdf)设计。节奏输入简化为两个 16 步段落，加入数字速度显示与摇摆。声音采用信号建模，未进行实体机 A/B 比对。

## 从仓库根目录构建

需安装 npm 依赖、支持 wasm32 的 clang++ 和 wasm-ld。Mac 构建使用 Xcode 命令行工具。VST3 首次构建会在本仓库的 .build 下准备固定版本的 Steinberg SDK，需有 Git、CMake 和 Ninja。所有 808 任务均使用独立输出路径。

```sh
npm ci
npm run 808:check
npm run 808:build
npm run 808:demo
npx playwright install chromium webkit
npm run 808:test:ui
npm run 808:mac
npm run 808:vst3
dist/TR-808.app/Contents/MacOS/TR808 --self-test
.build/808/native/host --editor
npm run 808:package
```

网页、应用和插件的测试均使用静音或内存音频。插件脚本运行 Steinberg validator 和自带测试宿主，不向系统安装插件。

## 更新三维模型或外观

仓库已含构建网页所需的底图，日常编译无需运行 Blender。修改几何或丝印时用 Blender 5.2 和 cwebp 重新生成。

```sh
node tr808/print.mjs
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python-exit-code 1 -P tr808/model/instrument.py -- --width 3600 --samples 32 --save --render base,hero
cwebp -quiet -q 95 .build/808/model/base.png -o tr808/assets/deck.webp
/Applications/Blender.app/Contents/MacOS/Blender -b dist/TR-808.blend --python-exit-code 1 -P tr808/model/verify.py
npm run 808:build
```

模型包含导出的字体和丝印。在局部 Z 轴转动旋钮的父对象即可调整指针。Mac 图标由 `tr808/icon.swift` 生成。
