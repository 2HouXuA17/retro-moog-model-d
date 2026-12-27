# Model D 与 TR-808

两个乐器分别构建，均可离线使用。TR-808 的 [独立应用](dist/TR-808.app)、[离线网页](dist/TR-808.html)、[VST3](dist/TR-808.vst3)、[试听](dist/TR-808%20-%20Demo.wav) 和 [可编辑 Blender 模型](dist/TR-808.blend) 见 [鼓机说明与构建步骤](tr808/README.md)。

## Model D

一款独立开发的虚拟模拟合成器，面板和 Blender 模型参考 2022 年版 Minimoog Model D。成品包含 macOS 独立应用、VST3 插件、离线网页和可编辑 Blender 工程。

## 直接打开

- [离线网页](dist/Model%20D.html)
- [macOS 应用](dist/Model%20D.app)
- [VST3 插件](dist/Model%20D.vst3)
- [Blender 工程](dist/Model%20D.blend)
- [试听 WAV](dist/Model%20D%20-%20Demo.wav)
- [正面渲染](dist/previews/Model%20D%20front.png)
- [斜前渲染](dist/previews/Model%20D%20hero.png)

应用可双击运行。VST3 可以手动复制到 `~/Library/Audio/Plug-Ins/VST3/`，再重启宿主扫描插件。当前交付没有自动安装，也没有改动用户的 Ableton Live 工程。

## 演奏

电脑键盘 `A W S E D F T G Y H U J K O L P ; ' ] \` 对应琴键。`Z` 和 `X` 调八度，空格延音，反引号紧急停音。鼠标上下拖旋钮，Shift 微调，滚轮调节，双击回默认值，右键输入精确数值。

网页和独立应用支持音色试听、24 位 WAV 录音、音色保存与 JSON 导入导出。MIDI 输入支持音符、力度、弯音、调制轮、延音和触后。插件接收宿主音符、自动化和侧链输入，状态可随工程保存。

## 设计范围

DSP 使用三振荡器、PolyBLEP 波形、四级非线性 Moog 梯形滤波器、双包络、LFO、噪声、键盘跟踪、低音优先或高音优先或最后音符优先。它是独立的虚拟模拟实现，无法承诺与某一台实体机器逐元件或逐次演奏完全相同。真实硬件的元件公差、温度、键床回弹和外部设备都会改变结果。没有进行实体 A/B，也没有在用户的 Ableton Live 工程里代替用户操作。

Blender 工程含可编辑几何、材质、背板接线区、琴键、轮子和打包的高清丝印。模型来自原创程序化建模，不包含 Moog 官方资产。手册参考为 2022 年版，原始链接见 `dist/使用说明.txt`。

## 从源码构建

```sh
npm install
npm run check
npm test
npm run build
NO_WEB_BUILD=1 bash scripts/mac.sh
NO_WEB_BUILD=1 bash scripts/vst3.sh
```

应用和插件为本机 ad hoc 签名，不是 Apple 公证版本。
