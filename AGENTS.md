# AGENTS.md

Collaboration guidelines, contracts, and invariants for working on **Type Wars Turbo**.

## 1. IPC Contract (`ui/app.js` ↔ `src-tauri/src/lib.rs`)

- **`EngineConfig` (`#[serde(rename_all = "camelCase")]`):**
  - `enabled: bool`
  - `wpm: u32` (clamped to `20..=350`)
  - `autoArm: bool`
  - `autoRace: bool`
  - `showHud: bool`
  - `gameOpen: bool`
- **Tauri Commands:**
  - `get_config() -> EngineConfig`
  - `update_config(config: UpdateConfigPayload) -> EngineConfig`
  - `launch_game() -> EngineConfig`
  - `close_game() -> EngineConfig`
  - `generate_standalone_script() -> String`
- **Events:**
  - Rust emits `"config-updated"` with `EngineConfig` to the `"main"` window whenever config or game window state changes.
- **Browser Preview Fallback:**
  - Keep `ui/app.js` working gracefully outside Tauri when `'__TAURI_INTERNALS__' in window` is false.

## 2. Type Wars DOM & PID Pacing Invariants (`lastcountry.social/chat/`)

- **Active Race Selectors:**
  - `#race:not(.hidden)`
  - `#typebox.live:not(.done)`
  - `#typeIn:not(:disabled)`
  - `#words span.w.cur` — extract target word text from `:scope > span:not(.extra)` (ignoring `.extra` overtyped characters).
- **Input & Submission Rules:**
  - Type character-by-character into `#typeIn` using the native `HTMLInputElement.prototype.value` setter and `new Event("input", { bubbles: true })`.
  - Submit completed words strictly with spacebar (`" "`); never use `Enter` or paste/drop events.
  - Keep automation strictly client-side via DOM events—never forge WebSocket packets (`rp`/`rend`) or attempt to bypass server-side checks.
- **Closed-Loop PID Pacing:**
  - Maintain PID speed control (`kp=0.85, ki=0.35, kd=0.12`) with anti-windup integral clamping and low-pass derivative filtering.
  - Measure real WPM using race clock precision from the start, blending in the live `#wpmMe` readout (75% DOM / 25% clock) once past the game's 2-second startup clamp (`>= 2200ms`).
  - Reset PID state on race start/end transitions and when target `wpm` changes.
- **Auto-Race Loop (`autoRace`):**
  - When armed and `autoRace` is enabled, automatically click `#raceRes .rbtns button.btn.lime` (`"race again →"`) after a brief beat once results appear, fall back to `#raceLeave` if `#typebox.done` stalls without results, and click `#warsGo` on `#lobby` to queue the next race.
- **Script Parity:**
  - Keep `src-tauri/src/typer_script.js` and the standalone console script template in `src-tauri/src/lib.rs` in sync whenever typing or PID logic changes.

## 3. Git, Docs & Workspace Hygiene

- Always use **Conventional Commits** (`feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, etc.) and commit cleanly at logical milestones.
- Keep the working tree clean—do not leave temporary files, debug artifacts, or stray scripts behind.
- Keep `README.md` (English) and `README.zh-CN.md` (Simplified Chinese) synchronized whenever user-facing features or behavior change.

## 4. Swarm Workflow Convention

- Default to `gemini-helium-high` for swarm workers unless specified otherwise.
- Assign strictly disjoint file ownership (e.g., `src-tauri/` vs. `ui/`) when workers share a workspace.
- Run a verification pass (build + IPC/DOM contract audit) before finalizing and committing changes.

## 5. Versioning & Release Convention

- Keep `src-tauri/Cargo.toml` (`package.version`) and `src-tauri/tauri.conf.json` (`version`) strictly synchronized using **Semantic Versioning** (`MAJOR.MINOR.PATCH`).
- Automatically bump the version whenever necessary before committing notable changes:
  - `PATCH` (`0.2.x`) for bug fixes and minor adjustments
  - `MINOR` (`0.x.0`) for new user-facing features or workflow additions
  - `MAJOR` (`x.0.0`) for breaking IPC or architectural changes
- Pushing a version tag (`vX.Y.Z`) automatically triggers `.github/workflows/release.yml` to compile and publish installers for macOS (Apple Silicon & Intel), Windows, and Linux to GitHub Releases.
