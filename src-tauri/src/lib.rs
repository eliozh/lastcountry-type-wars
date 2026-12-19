use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tauri::{
    webview::PageLoadEvent, AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder,
    WindowEvent,
};

const MAIN_WINDOW_LABEL: &str = "main";
const GAME_WINDOW_LABEL: &str = "game";
const GAME_URL: &str = "https://lastcountry.social/chat/";
const TYPER_SCRIPT: &str = include_str!("typer_script.js");

const MIN_WPM: u32 = 20;
const MAX_WPM: u32 = 350;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineConfig {
    pub enabled: bool,
    pub wpm: u32,
    pub auto_arm: bool,
    pub auto_race: bool,
    pub show_hud: bool,
    pub game_open: bool,
}

impl Default for EngineConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            wpm: 120,
            auto_arm: true,
            auto_race: false,
            show_hud: true,
            game_open: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateConfigPayload {
    pub enabled: bool,
    pub wpm: u32,
    pub auto_arm: bool,
    pub auto_race: bool,
    pub show_hud: bool,
}

struct AppState(Mutex<EngineConfig>);

fn snapshot_config(app: &AppHandle, state: &AppState) -> EngineConfig {
    let mut cfg = state.0.lock().expect("config mutex poisoned");
    cfg.game_open = app.get_webview_window(GAME_WINDOW_LABEL).is_some();
    cfg.clone()
}

fn emit_config(app: &AppHandle, config: &EngineConfig) {
    let _ = app.emit_to(MAIN_WINDOW_LABEL, "config-updated", config);
}

fn push_config_to_game(app: &AppHandle, config: &EngineConfig) {
    if let Some(window) = app.get_webview_window(GAME_WINDOW_LABEL) {
        if let Ok(json) = serde_json::to_string(config) {
            let script = format!(
                "window.__TYPEWARS_TURBO__ && window.__TYPEWARS_TURBO__.setConfig({json});"
            );
            let _ = window.eval(&script);
        }
    }
}

#[tauri::command]
fn get_config(app: AppHandle, state: State<'_, AppState>) -> EngineConfig {
    snapshot_config(&app, &state)
}

#[tauri::command]
fn update_config(
    app: AppHandle,
    state: State<'_, AppState>,
    config: UpdateConfigPayload,
) -> EngineConfig {
    let updated = {
        let mut current = state.0.lock().expect("config mutex poisoned");
        current.enabled = config.enabled;
        current.wpm = config.wpm.clamp(MIN_WPM, MAX_WPM);
        current.auto_arm = config.auto_arm;
        current.auto_race = config.auto_race;
        current.show_hud = config.show_hud;
        current.game_open = app.get_webview_window(GAME_WINDOW_LABEL).is_some();
        current.clone()
    };

    push_config_to_game(&app, &updated);
    emit_config(&app, &updated);
    updated
}

#[tauri::command]
fn launch_game(app: AppHandle, state: State<'_, AppState>) -> Result<EngineConfig, String> {
    if let Some(existing) = app.get_webview_window(GAME_WINDOW_LABEL) {
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        let cfg = snapshot_config(&app, &state);
        push_config_to_game(&app, &cfg);
        emit_config(&app, &cfg);
        return Ok(cfg);
    }

    let url = GAME_URL
        .parse()
        .map_err(|err| format!("Invalid game URL: {err}"))?;

    let app_for_load = app.clone();
    let window = WebviewWindowBuilder::new(&app, GAME_WINDOW_LABEL, WebviewUrl::External(url))
        .title("LastCountry Type Wars")
        .inner_size(1080.0, 760.0)
        .min_inner_size(720.0, 520.0)
        .initialization_script(TYPER_SCRIPT)
        .on_page_load(move |webview, payload| {
            if matches!(payload.event(), PageLoadEvent::Finished) {
                if let Some(app_state) = app_for_load.try_state::<AppState>() {
                    let cfg = snapshot_config(&app_for_load, &app_state);
                    if let Ok(json) = serde_json::to_string(&cfg) {
                        let script = format!(
                            "window.__TYPEWARS_TURBO__ && window.__TYPEWARS_TURBO__.setConfig({json});"
                        );
                        let _ = webview.eval(&script);
                    }
                }
            }
        })
        .build()
        .map_err(|err| format!("Failed to create game window: {err}"))?;

    let app_for_event = app.clone();
    window.on_window_event(move |event| {
        if matches!(event, WindowEvent::Destroyed) {
            if let Some(app_state) = app_for_event.try_state::<AppState>() {
                let updated = {
                    let mut cfg = app_state.0.lock().expect("config mutex poisoned");
                    cfg.game_open = false;
                    cfg.clone()
                };
                emit_config(&app_for_event, &updated);
            }
        }
    });

    let updated = {
        let mut cfg = state.0.lock().expect("config mutex poisoned");
        cfg.game_open = true;
        cfg.clone()
    };

    emit_config(&app, &updated);
    Ok(updated)
}

#[tauri::command]
fn close_game(app: AppHandle, state: State<'_, AppState>) -> Result<EngineConfig, String> {
    if let Some(window) = app.get_webview_window(GAME_WINDOW_LABEL) {
        let _ = window.close();
    }

    let updated = {
        let mut cfg = state.0.lock().expect("config mutex poisoned");
        cfg.game_open = false;
        cfg.clone()
    };

    emit_config(&app, &updated);
    Ok(updated)
}

#[tauri::command]
fn generate_standalone_script(state: State<'_, AppState>) -> String {
    let cfg = state.0.lock().expect("config mutex poisoned").clone();
    let wpm = cfg.wpm.clamp(MIN_WPM, MAX_WPM).to_string();
    let auto_arm = if cfg.auto_arm { "true" } else { "false" };
    let auto_race = if cfg.auto_race { "true" } else { "false" };

    const TEMPLATE: &str = r##"(() => {
  if (window.__TYPEWARS_STANDALONE__?.destroy) {
    window.__TYPEWARS_STANDALONE__.destroy();
  }

  const state = {
    enabled: false,
    wpm: __WPM__,
    autoArm: __AUTO_ARM__,
    autoRace: __AUTO_RACE__,
    status: "idle",
    actualWpm: 0,
  };

  let timer = null;
  let wasLive = false;
  let allowStart = false;
  let doneAtMs = 0;
  let resShownAtMs = 0;
  let cooldownUntil = 0;

  const pid = {
    kp: 0.85, ki: 0.35, kd: 0.12,
    startMs: 0, chars: 0, lastMs: 0,
    integral: 0, prevErr: 0, deriv: 0,
  };

  const resetPid = (resetRace = false) => {
    pid.integral = 0;
    pid.prevErr = 0;
    pid.deriv = 0;
    pid.lastMs = performance.now();
    if (resetRace) {
      pid.startMs = 0;
      pid.chars = 0;
      state.actualWpm = 0;
    }
  };

  const isLive = () => {
    const race = document.getElementById("race");
    const box = document.getElementById("typebox");
    const input = document.getElementById("typeIn");
    const cur = document.querySelector("#words span.w.cur");
    return Boolean(
      race && !race.classList.contains("hidden") &&
      box && box.classList.contains("live") && !box.classList.contains("done") &&
      input && !input.disabled &&
      cur
    );
  };

  const getWord = () => {
    const cur = document.querySelector("#words span.w.cur");
    if (!cur) return "";
    const chars = cur.querySelectorAll(":scope > span:not(.extra)");
    if (chars.length > 0) return Array.from(chars, (c) => c.textContent || "").join("");
    const clone = cur.cloneNode(true);
    clone.querySelectorAll(".extra").forEach((el) => el.remove());
    return (clone.textContent || "").trim();
  };

  const setVal = (input, val) => {
    if (document.activeElement !== input) input.focus({ preventScroll: true });
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    if (setter) setter.call(input, val);
    else input.value = val;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };

  const measureWpm = (now) => {
    if (!pid.startMs || pid.chars <= 0) return 0;
    const el = Math.max(now - pid.startMs, 250);
    const clockWpm = (pid.chars / 5) / (el / 60000);
    if (el >= 2200) {
      const m = (document.getElementById("wpmMe")?.textContent || "").match(/\d+/);
      if (m && Number(m[0]) > 0) return Number(m[0]) * 0.75 + clockWpm * 0.25;
    }
    return clockWpm;
  };

  const nextDelayMs = () => {
    const now = performance.now();
    const target = state.wpm;
    let eff = target;
    if (pid.startMs > 0 && pid.chars >= 3 && now - pid.startMs >= 300) {
      const actual = measureWpm(now);
      state.actualWpm = Math.round(actual);
      const dt = Math.max(0.005, Math.min(0.5, (now - pid.lastMs) / 1000));
      pid.lastMs = now;
      const err = target - actual;
      const lim = target * 0.6;
      pid.integral = Math.max(-lim, Math.min(lim, pid.integral + err * dt));
      pid.deriv = pid.deriv * 0.7 + ((err - pid.prevErr) / dt) * 0.3;
      pid.prevErr = err;
      const adj = pid.kp * err + pid.ki * pid.integral + pid.kd * pid.deriv;
      eff = Math.max(Math.max(15, target * 0.45), Math.min(Math.min(550, target * 1.85), target + adj));
    } else {
      pid.lastMs = now;
    }
    return Math.max(4, Math.round(60000 / (eff * 5)));
  };

  const tryAutoRace = (now) => {
    if (!state.enabled || !state.autoRace || now < cooldownUntil) return;
    const wait = document.getElementById("wait");
    if (wait && !wait.classList.contains("hidden")) { doneAtMs = 0; resShownAtMs = 0; return; }
    const race = document.getElementById("race");
    const box = document.getElementById("typebox");
    const res = document.getElementById("raceRes");
    const onRace = race && !race.classList.contains("hidden");
    if (onRace && res && !res.classList.contains("hidden")) {
      if (!resShownAtMs) resShownAtMs = now;
      if (now - resShownAtMs >= 1000) {
        const btn = res.querySelector(".rbtns button.btn.lime") ||
          Array.from(res.querySelectorAll(".rbtns button")).find((b) => (b.textContent || "").toLowerCase().includes("race again"));
        if (btn && !btn.disabled) { btn.click(); resShownAtMs = 0; doneAtMs = 0; cooldownUntil = now + 2500; }
      }
      return;
    }
    resShownAtMs = 0;
    if (onRace && box && box.classList.contains("done")) {
      if (!doneAtMs) doneAtMs = now;
      if (now - doneAtMs >= 5000) { document.getElementById("raceLeave")?.click(); doneAtMs = 0; cooldownUntil = now + 2000; }
      return;
    }
    doneAtMs = 0;
    const lobby = document.getElementById("lobby");
    if (lobby && !lobby.classList.contains("hidden")) {
      const go = document.getElementById("warsGo");
      if (go && !go.disabled) { go.click(); cooldownUntil = now + 2500; }
    }
  };

  const host = document.createElement("div");
  host.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483647;";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `
    <style>
      .card {
        width: 248px;
        padding: 12px 14px;
        border-radius: 14px;
        background: rgba(11, 13, 18, 0.92);
        border: 1px solid rgba(255, 255, 255, 0.12);
        box-shadow: 0 16px 40px rgba(0, 0, 0, 0.55);
        backdrop-filter: blur(14px);
        color: #f3f4f6;
        font: 500 12px/1.3 -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
      }
      .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .title { font-weight: 700; letter-spacing: 0.04em; font-size: 11px; color: #22d3ee; }
      .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-variant-numeric: tabular-nums; }
      .meta { color: #9ca3af; font-size: 11px; margin-top: 8px; }
      input[type="range"] { width: 100%; accent-color: #22d3ee; margin: 4px 0 2px; }
      label.chk { display: flex; align-items: center; gap: 6px; margin-top: 8px; color: #d1d5db; font-size: 11px; cursor: pointer; }
      .actions { display: flex; gap: 8px; margin-top: 10px; }
      button {
        flex: 1;
        border: 1px solid rgba(255, 255, 255, 0.14);
        border-radius: 8px;
        padding: 6px 10px;
        font-weight: 600;
        font-size: 12px;
        cursor: pointer;
        color: #f9fafb;
        background: rgba(255, 255, 255, 0.08);
      }
      button.primary { background: #0891b2; border-color: #22d3ee; }
      button.primary.active { background: #059669; border-color: #34d399; }
      button.close { flex: 0 0 auto; padding: 2px 7px; font-size: 13px; border-radius: 6px; }
    </style>
    <div class="card">
      <div class="row">
        <span class="title">TYPE WARS TURBO</span>
        <button class="close" id="close" title="Close">×</button>
      </div>
      <div class="row meta">
        <span>Target Speed</span>
        <span class="mono" id="wpmVal">${state.wpm} WPM</span>
      </div>
      <input id="wpm" type="range" min="20" max="350" step="5" value="${state.wpm}" />
      <label class="chk">
        <input id="autoRace" type="checkbox" ${state.autoRace ? "checked" : ""} />
        <span>Auto-Race (auto next match)</span>
      </label>
      <div class="actions">
        <button class="primary" id="toggle">Start</button>
      </div>
      <div class="row meta">
        <span>Status</span>
        <span class="mono" id="status">Idle</span>
      </div>
    </div>
  `;
  document.body.appendChild(host);

  const elWpm = root.getElementById("wpm");
  const elWpmVal = root.getElementById("wpmVal");
  const elAutoRace = root.getElementById("autoRace");
  const elToggle = root.getElementById("toggle");
  const elStatus = root.getElementById("status");
  const elClose = root.getElementById("close");

  const render = () => {
    elWpmVal.textContent =
      state.status === "typing" && state.actualWpm > 0
        ? `${state.actualWpm} / ${state.wpm} WPM`
        : `${state.wpm} WPM`;
    elToggle.textContent = state.enabled ? "Pause" : "Start";
    elToggle.classList.toggle("active", state.enabled);
    elStatus.textContent =
      state.status === "typing" ? "Typing" : state.status === "armed" ? "Armed" : "Idle";
  };

  const stopTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const tick = () => {
    timer = null;
    const now = performance.now();
    const live = isLive();
    if (wasLive && !live) {
      resetPid(true);
      doneAtMs = now;
      if (!state.autoArm && !state.autoRace) allowStart = false;
    } else if (!wasLive && live) {
      resetPid(true);
      pid.startMs = now;
      doneAtMs = 0;
      resShownAtMs = 0;
    }
    wasLive = live;

    if (!state.enabled) {
      state.status = "idle";
      render();
      return;
    }
    if (!live || (!allowStart && !state.autoArm && !state.autoRace)) {
      if (!live) tryAutoRace(now);
      state.status = state.autoArm || state.autoRace || allowStart ? "armed" : "idle";
      render();
      timer = setTimeout(tick, 120);
      return;
    }

    const input = document.getElementById("typeIn");
    const target = getWord();
    if (!input || !target) {
      state.status = "armed";
      render();
      timer = setTimeout(tick, 80);
      return;
    }

    if (!pid.startMs) { pid.startMs = now; pid.lastMs = now; }
    state.status = "typing";
    const cur = input.value || "";
    if (!target.startsWith(cur)) {
      let p = 0;
      while (p < cur.length && p < target.length && cur[p] === target[p]) p += 1;
      setVal(input, cur.slice(0, p));
    } else if (cur.length < target.length) {
      setVal(input, cur + target[cur.length]);
      pid.chars += 1;
    } else {
      setVal(input, cur + " ");
      pid.chars += 1;
    }
    const nextDelay = nextDelayMs();
    render();
    timer = setTimeout(tick, nextDelay);
  };

  elWpm.addEventListener("input", () => {
    state.wpm = Number(elWpm.value);
    resetPid(false);
    render();
  });
  elAutoRace.addEventListener("change", () => {
    state.autoRace = elAutoRace.checked;
  });
  elToggle.addEventListener("click", () => {
    state.enabled = !state.enabled;
    allowStart = state.enabled;
    stopTimer();
    if (state.enabled) tick();
    else {
      state.status = "idle";
      render();
    }
  });

  const destroy = () => {
    state.enabled = false;
    stopTimer();
    host.remove();
    delete window.__TYPEWARS_STANDALONE__;
  };

  elClose.addEventListener("click", destroy);
  window.__TYPEWARS_STANDALONE__ = { destroy, state };
  render();
})();"##;

    TEMPLATE
        .replace("__WPM__", &wpm)
        .replace("__AUTO_ARM__", auto_arm)
        .replace("__AUTO_RACE__", auto_race)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppState(Mutex::new(EngineConfig::default())))
        .on_window_event(|window, event| {
            if window.label() == MAIN_WINDOW_LABEL && matches!(event, WindowEvent::Destroyed) {
                if let Some(game) = window.app_handle().get_webview_window(GAME_WINDOW_LABEL) {
                    let _ = game.close();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_config,
            update_config,
            launch_game,
            close_game,
            generate_standalone_script
        ])
        .run(tauri::generate_context!())
        .expect("error while running Type Wars Turbo");
}
