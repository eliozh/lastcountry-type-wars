# Type Wars Turbo

English | [简体中文](README.zh-CN.md)

A pure **Rust + Tauri v2** cross-platform desktop application (macOS, Windows, Linux) for [LastCountry Type Wars](https://lastcountry.social/chat/) featuring a dark-mode control panel, an embedded native WebView game window, and a closed-loop **PID controller** that keeps actual typing speed locked to your target WPM.

Zero Node, npm, Vite, or Python dependencies—managed purely with [`mise`](https://mise.jdx.dev/) and Cargo.

## Features

- **Real-Time WPM Slider (`20–350 WPM`)** with speed presets (`Casual`, `Fast`, `Pro`, `Turbo`, `Hyper`) and live chars/sec + ms/char readouts.
- **Closed-Loop PID Pacing (`kp=0.85, ki=0.35, kd=0.12`):** Continuously measures actual WPM (blending race clock precision with the game's live `#wpmMe` readout) to compensate for browser timer clamping and DOM repaint overhead, using anti-windup clamping and derivative filtering.
- **Auto-Race Loop:** Automatically exits finished races (`race again →` / fallback `#raceLeave`) and queues directly into the next Type Wars match for hands-free continuous runs.
- **Cross-Platform Embedded WebView Bridge:** Uses each OS's native webview (**WKWebView** on macOS, **WebView2** on Windows, **WebKitGTK** on Linux) to host `https://lastcountry.social/chat/` in a dedicated Tauri window (`game`) with one-way `initialization_script` + `eval` config updates—no remote Tauri IPC permissions exposed to external origins.
- **In-Game Floating HUD:** Shadow DOM pill displaying live `actual / target WPM`, status (`Idle`, `Armed`, `Typing`), and quick Pause/Resume.
- **Standalone Console Script:** One-click copyable script with the same PID controller and floating slider UI for running directly in any browser DevTools console.

## Architecture

```
Control Panel (main window, static ui/)
  │  Tauri global IPC (invoke / listen)
  ▼
Rust Backend (src-tauri/src/lib.rs)
  │  initialization_script + one-way eval()
  ▼
Game WebView (game window -> https://lastcountry.social/chat/)
  │  typer_script.js reads #words span.w.cur & #wpmMe
  │  dispatches native input events on #typeIn (spacebar submits words)
  ▼
Type Wars App (normal game WebSocket flow)
```

## Download Prebuilt Releases

Prebuilt installers for **macOS (Apple Silicon & Intel)**, **Windows (x64)**, and **Linux (x64)** are built and published automatically on every `v*` tag via GitHub Actions on the [Releases](https://github.com/eliozh/lastcountry-type-wars/releases) page.

## Prerequisites

- [mise](https://mise.jdx.dev/) (automatically manages the pinned Rust toolchain in `mise.toml`)
- **macOS:** Xcode Command Line Tools
- **Windows:** Visual Studio C++ Build Tools & Microsoft Edge WebView2
- **Linux:** `libwebkit2gtk-4.1-dev`, `libappindicator3-dev`, `librsvg2-dev`, `patchelf`, `libssl-dev`

## Quick Start

```bash
# Install the pinned Rust toolchain via mise
mise install

# Run in development mode
mise run dev

# Type-check only
mise run check

# Build optimized release binary (src-tauri/target/release/type-wars-turbo)
mise run build
```

## Project Structure

```
.
├── mise.toml                 # Pinned Rust toolchain & dev/build/check tasks
├── ui/                       # Pure static frontend (withGlobalTauri: true)
│   ├── index.html
│   ├── styles.css
│   └── app.js
└── src-tauri/                # Pure Rust Tauri v2 backend
    ├── Cargo.toml
    ├── tauri.conf.json
    ├── capabilities/
    │   └── default.json      # Scoped strictly to "main" window
    └── src/
        ├── main.rs
        ├── lib.rs            # State, IPC commands, game window lifecycle
        └── typer_script.js   # PID-paced DOM typer + Shadow DOM HUD
```
