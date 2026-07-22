# 🐉 许青·玄耀态 — 桌面宠物

**许青·玄耀态** 是一款基于 Electron 构建的 macOS 桌面宠物应用。宠物使用 PNG 序列帧动画在桌面上游走，支持待机、唤醒、睡眠三种状态，会随时间自动进入睡眠，点击后唤醒。

> 由 AI 生成并打包的 Electron 应用，使用 WebGL 色键（Chroma Key）实时抠像渲染。

---

## ✨ 特性

- 🖥️ **透明窗口浮于桌面** — 置顶显示，无边框，完全透明背景
- 🎭 **三种状态**：待机（Idle）、唤醒（Awake）、睡眠（Sleep）
- 🎬 **PNG 序列帧动画** — 每状态 241 帧，24fps 流畅播放
- ⏰ **自动睡眠** — 无操作 60 秒后自动进入睡眠状态
- 🖱️ **鼠标交互**
  - 单击 → 唤醒（睡眠状态下）或播放唤醒动画
  - 双击 → 睡眠 / 待机切换
  - 拖拽 → 任意拖动宠物位置
  - 右键 → 右键菜单（切换状态 / 调整尺寸 / 退出）
- ⌨️ **快捷键**
  - `1` — 待机
  - `2` — 唤醒
  - `3` — 睡眠
  - `r` — 重放当前动画
  - `d` — 调试信息窗口
- 📏 **三种尺寸** — 小（200×355）/ 中（300×533）/ 大（400×710）
- 🔧 **菜单栏托盘图标** — 显示/隐藏、切换状态、退出
- 🖼️ **WebGL 色键引擎** — 自动采样背景色，实时抠像，带溢出抑制

## 📦 安装

### 前提

- macOS 11.0+
- [Node.js](https://nodejs.org/) 18+
- npm

### 从源码运行

```bash
# 克隆仓库
git clone https://github.com/JZQiang/xuqing-desktop-pet.git
cd xuqing-desktop-pet

# 安装依赖
npm install

# 启动应用
npm start
```

### 下载打包应用

从 [Releases](../../releases) 页面下载最新的 `许青桌宠.app.zip`，解压后拖入「应用程序」文件夹即可。

> ⚠️ macOS 可能会提示「无法验证开发者」，请在「系统设置 → 隐私与安全性」中点击「仍要打开」。

## 🎮 使用方法

启动后，桌面右下角会出现一只桌宠。您可以通过以下方式交互：

| 操作 | 效果 |
|------|------|
| **单击** | 唤醒（睡眠时）或播放唤醒动画 |
| **双击** | 睡眠 ↔ 待机 切换 |
| **拖拽** | 移动宠物位置 |
| **右键** | 弹出菜单：切换状态 / 调整尺寸 / 退出 |
| **托盘图标** | 菜单栏点击 🐉 可显示/隐藏 |

## ⚙️ 配置

编辑 `config.json` 可自定义：

```json
{
  "petName": "许青·玄耀态",
  "windowSize": { "width": 300, "height": 533 },
  "behavior": {
    "sleepTimeout": 60,
    "clickToAwake": true,
    "doubleClickToSleep": true,
    "loopIdle": true,
    "loopSleep": true
  },
  "startup": {
    "x": null,
    "y": null,
    "marginFromEdge": 20
  }
}
```

| 参数 | 说明 |
|------|------|
| `sleepTimeout` | 无操作后自动睡眠的秒数 |
| `clickToAwake` | 是否启用单击唤醒 |
| `doubleClickToSleep` | 是否启用双击睡眠 |
| `loopIdle` / `loopSleep` | 状态动画是否循环播放 |
| `marginFromEdge` | 启动时距屏幕右下角边距 |

## 🗂️ 项目结构

```
xuqing-desktop-pet/
├── package.json           # 项目配置
├── config.json            # 宠物行为配置
├── assets/
│   ├── icon.icns          # 应用图标
│   ├── frames/            # PNG 序列帧（241帧/状态）
│   │   ├── idle/
│   │   ├── awake/
│   │   └── sleep/
│   └── frames/config.json  # 帧数配置
└── src/
    ├── main.js            # Electron 主进程
    ├── preload.js         # 预加载桥接
    ├── renderer.js        # 渲染进程（序列帧播放器）
    ├── chroma-key.js      # WebGL 色键抠像引擎
    └── index.html         # 应用界面
```

## 🔧 技术细节

- **帧动画** — 使用 Canvas 2D 绘制 PNG 序列帧，确保 100% 透明通道
- **色键抠像** — WebGL 2.0 Shader 实时 HSL 基色键抠像，Canvas 2D 回退方案
- **窗口管理** — Electron 透明窗口 + `floating` 级别置顶 + 多桌面可见
- **IPC** — `contextBridge` 安全桥接，主进程处理窗口拖拽/缩放/置顶

## 🏗️ 构建

```bash
# 使用 electron-builder 打包
npm run build
```

## 📄 许可

MIT License

---

> 由 AI 辅助生成 · 快亮家装饰 季中强
