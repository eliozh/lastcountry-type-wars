# Type Wars Turbo

[English](README.md) | 简体中文

一个纯 **Rust + Tauri v2** 构建的跨平台（macOS、Windows、Linux）[LastCountry Type Wars](https://lastcountry.social/chat/) 桌面控制端，内置暗色模式控制面板、系统原生嵌入式 WebView 游戏窗口以及闭环 **PID 控制器**，可将实际打字速度精准稳定在你设定的目标 WPM。

零 Node、npm、Vite 或 Python 依赖，完全通过 [`mise`](https://mise.jdx.dev/) 与 Cargo 管理开发环境。

## 核心特性

- **实时 WPM 滑块（`20–350 WPM`）：** 内置速度预设（`Casual`、`Fast`、`Pro`、`Turbo`、`Hyper`），实时显示每秒字符数与单字符耗时。
- **闭环 PID 调速（`kp=0.85, ki=0.35, kd=0.12`）：** 实时采集实际 WPM（结合本地精确计时与页面 `#wpmMe` 读数），自动补偿浏览器定时器抖动与 DOM 重绘开销，配合积分抗饱和与微分低通滤波，平滑锁定目标速度、避免震荡。
- **自动连赛模式（Auto-Race Loop）：** 比赛结束后自动点击 `race again →`（或异常兜底退出）并进入下一场匹配，实现无人值守连续竞赛。
- **跨平台嵌入式 WebView 通信架构：** 自动调用各系统原生 WebView（macOS **WKWebView**、Windows **WebView2**、Linux **WebKitGTK**），在独立的 Tauri 窗口（`game`）中加载 `https://lastcountry.social/chat/`，由 Rust 后端通过 `initialization_script` 注入脚本并以单向 `eval` 实时同步配置，不向外部站点暴露任何 Tauri IPC 权限。
- **游戏内悬浮 HUD：** 基于 Shadow DOM 的右下角悬浮状态胶囊，实时展示 `实际 / 目标 WPM`、运行状态（`Idle`、`Armed`、`Typing`）及快捷暂停/恢复按钮。
- **独立控制台脚本：** 一键复制包含同等 PID 控制器与悬浮滑块面板的独立脚本，也可直接在任意浏览器 DevTools 控制台中运行。

## 通信架构

```
控制面板（main 窗口，纯静态 ui/）
  │  Tauri 全局 IPC（invoke / listen）
  ▼
Rust 后端（src-tauri/src/lib.rs）
  │  initialization_script + 单向 eval()
  ▼
游戏 WebView（game 窗口 -> https://lastcountry.social/chat/）
  │  typer_script.js 读取 #words span.w.cur 与 #wpmMe
  │  向 #typeIn 派发原生 input 事件（空格键提交单词）
  ▼
Type Wars 页面（走原生 WebSocket 流程）
```

## 下载预编译安装包

每次推送 `v*` 版本标签时，GitHub Actions 会自动编译并发布 **macOS（Apple Silicon & Intel）**、**Windows（x64）** 与 **Linux（x64）** 安装包至 [Releases](https://github.com/eliozh/lastcountry-type-wars/releases) 页面。

## 环境要求

- [mise](https://mise.jdx.dev/)（自动安装并管理 `mise.toml` 中锁定的 Rust 工具链）
- **macOS：** Xcode Command Line Tools
- **Windows：** Visual Studio C++ Build Tools 与 Microsoft Edge WebView2
- **Linux：** `libwebkit2gtk-4.1-dev`、`libappindicator3-dev`、`librsvg2-dev`、`patchelf`、`libssl-dev`

## 快速开始

```bash
# 通过 mise 安装锁定的 Rust 工具链
mise install

# 开发模式运行
mise run dev

# 仅执行代码检查
mise run check

# 构建 Release 优化二进制（src-tauri/target/release/type-wars-turbo）
mise run build
```

## 项目结构

```
.
├── mise.toml                 # 锁定的 Rust 工具链及 dev/build/check 任务
├── ui/                       # 纯静态前端（withGlobalTauri: true）
│   ├── index.html
│   ├── styles.css
│   └── app.js
└── src-tauri/                # 纯 Rust Tauri v2 后端
    ├── Cargo.toml
    ├── tauri.conf.json
    ├── capabilities/
    │   └── default.json      # 仅对 "main" 窗口开放 IPC 权限
    └── src/
        ├── main.rs
        ├── lib.rs            # 状态管理、IPC 命令与游戏窗口生命周期
        └── typer_script.js   # PID 闭环打字引擎与 Shadow DOM HUD
```
