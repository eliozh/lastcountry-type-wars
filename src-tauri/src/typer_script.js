(() => {
  if (window.top !== window.self) return;
  if (window.__TYPEWARS_TURBO__) return;

  const state = {
    enabled: false,
    wpm: 120,
    jitterPct: 12,
    autoArm: true,
    showHud: true,
    status: "idle",
    typedChars: 0,
    lastDelayMs: 0,
  };

  let timerId = null;
  let wasLive = false;
  let allowStart = false;
  let observer = null;
  let hudHost = null;
  let hudElements = null;

  function clamp(value, min, max, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
  }

  function getElements() {
    const race = document.getElementById("race");
    const typebox = document.getElementById("typebox");
    const typeIn = document.getElementById("typeIn");
    const curWord = document.querySelector("#words span.w.cur");
    return { race, typebox, typeIn, curWord };
  }

  function isRaceLive() {
    const { race, typebox, typeIn, curWord } = getElements();
    if (!race || race.classList.contains("hidden")) return false;
    if (!typebox || !typebox.classList.contains("live") || typebox.classList.contains("done")) {
      return false;
    }
    if (!typeIn || typeIn.disabled) return false;
    if (!curWord) return false;
    return true;
  }

  function getTargetWord(curWord) {
    if (!curWord) return "";
    const chars = curWord.querySelectorAll(":scope > span:not(.extra)");
    if (chars.length > 0) {
      let text = "";
      for (const node of chars) {
        text += node.textContent || "";
      }
      return text;
    }
    const clone = curWord.cloneNode(true);
    clone.querySelectorAll(".extra").forEach((el) => el.remove());
    return (clone.textContent || "").trim();
  }

  function updateInputValue(input, nextValue) {
    if (document.activeElement !== input) {
      try {
        input.focus({ preventScroll: true });
      } catch {
        input.focus();
      }
    }
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
    if (descriptor && descriptor.set) {
      descriptor.set.call(input, nextValue);
    } else {
      input.value = nextValue;
    }
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function computeDelayMs() {
    const baseMs = 60000 / (state.wpm * 5);
    const jitter = state.jitterPct / 100;
    const factor = 1 + (Math.random() * 2 - 1) * jitter;
    return Math.max(8, Math.round(baseMs * factor));
  }

  function commonPrefixLength(a, b) {
    const limit = Math.min(a.length, b.length);
    let idx = 0;
    while (idx < limit && a[idx] === b[idx]) {
      idx += 1;
    }
    return idx;
  }

  function setStatus(nextStatus) {
    if (state.status !== nextStatus) {
      state.status = nextStatus;
      renderHud();
    }
  }

  function clearTimer() {
    if (timerId !== null) {
      window.clearTimeout(timerId);
      timerId = null;
    }
  }

  function schedule(delayMs) {
    clearTimer();
    timerId = window.setTimeout(tick, delayMs);
  }

  function tick() {
    timerId = null;
    const live = isRaceLive();

    if (wasLive && !live && !state.autoArm) {
      allowStart = false;
    }
    wasLive = live;

    if (!state.enabled) {
      setStatus("idle");
      return;
    }

    if (!live) {
      setStatus(state.autoArm || allowStart ? "armed" : "idle");
      schedule(120);
      return;
    }

    if (!allowStart && !state.autoArm) {
      setStatus("idle");
      schedule(150);
      return;
    }

    const { typeIn, curWord } = getElements();
    const target = getTargetWord(curWord);
    if (!typeIn || typeIn.disabled || !target) {
      setStatus("armed");
      schedule(80);
      return;
    }

    setStatus("typing");

    const current = typeIn.value || "";
    if (!target.startsWith(current)) {
      const prefixLen = commonPrefixLength(current, target);
      updateInputValue(typeIn, current.slice(0, prefixLen));
    } else if (current.length < target.length) {
      const nextChar = target[current.length];
      updateInputValue(typeIn, current + nextChar);
      state.typedChars += 1;
    } else {
      updateInputValue(typeIn, current + " ");
      state.typedChars += 1;
    }

    const delay = computeDelayMs();
    state.lastDelayMs = delay;
    schedule(delay);
  }

  function ensureHud() {
    if (!state.showHud) {
      if (hudHost) {
        hudHost.remove();
        hudHost = null;
        hudElements = null;
      }
      return;
    }

    if (!document.body) return;
    if (hudHost && document.body.contains(hudHost)) return;

    hudHost = document.createElement("div");
    hudHost.id = "typewars-turbo-hud-host";
    hudHost.style.cssText =
      "position:fixed;right:16px;bottom:16px;z-index:2147483647;pointer-events:auto;";

    const shadow = hudHost.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>
        .pill {
          display: inline-flex;
          align-items: center;
          gap: 10px;
          padding: 8px 12px;
          border-radius: 999px;
          background: rgba(11, 13, 18, 0.88);
          border: 1px solid rgba(255, 255, 255, 0.12);
          box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.06);
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
          color: #e5e7eb;
          font: 600 12px/1 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif;
          letter-spacing: 0.01em;
          user-select: none;
        }
        .dot {
          width: 8px;
          height: 8px;
          border-radius: 999px;
          background: #f59e0b;
          box-shadow: 0 0 0 3px rgba(245, 158, 11, 0.18);
          transition: background 160ms ease, box-shadow 160ms ease;
        }
        .dot.armed {
          background: #22d3ee;
          box-shadow: 0 0 10px rgba(34, 211, 238, 0.75);
        }
        .dot.typing {
          background: #34d399;
          box-shadow: 0 0 12px rgba(52, 211, 153, 0.9);
        }
        .label {
          min-width: 44px;
          color: #f9fafb;
        }
        .divider {
          width: 1px;
          height: 12px;
          background: rgba(255, 255, 255, 0.12);
        }
        .wpm {
          font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, monospace;
          font-variant-numeric: tabular-nums;
          color: #22d3ee;
        }
        button {
          appearance: none;
          border: 1px solid rgba(255, 255, 255, 0.14);
          background: rgba(255, 255, 255, 0.08);
          color: #f9fafb;
          border-radius: 999px;
          padding: 4px 10px;
          font: 600 11px/1 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif;
          cursor: pointer;
          transition: background 140ms ease, border-color 140ms ease;
        }
        button:hover {
          background: rgba(34, 211, 238, 0.18);
          border-color: rgba(34, 211, 238, 0.45);
        }
      </style>
      <div class="pill">
        <span class="dot" id="dot"></span>
        <span class="label" id="status">Idle</span>
        <span class="divider"></span>
        <span class="wpm" id="wpm">120 WPM</span>
        <button id="toggle" type="button">Resume</button>
      </div>
    `;

    const dot = shadow.getElementById("dot");
    const status = shadow.getElementById("status");
    const wpm = shadow.getElementById("wpm");
    const toggle = shadow.getElementById("toggle");

    toggle.addEventListener("click", () => {
      api.toggle();
    });

    hudElements = { dot, status, wpm, toggle };
    document.body.appendChild(hudHost);
    renderHud();
  }

  function renderHud() {
    if (!state.showHud) {
      if (hudHost) {
        hudHost.remove();
        hudHost = null;
        hudElements = null;
      }
      return;
    }

    if (!hudElements) {
      ensureHud();
      if (!hudElements) return;
    }

    hudElements.dot.className = "dot" + (state.status !== "idle" ? " " + state.status : "");
    hudElements.status.textContent =
      state.status === "typing" ? "Typing" : state.status === "armed" ? "Armed" : "Idle";
    hudElements.wpm.textContent = `${state.wpm} WPM`;
    hudElements.toggle.textContent = state.enabled ? "Pause" : "Resume";
  }

  function startObserver() {
    if (observer || !document.documentElement) return;
    observer = new MutationObserver(() => {
      if (state.showHud && (!hudHost || !document.body?.contains(hudHost))) {
        ensureHud();
      }
      if (state.enabled && timerId === null && isRaceLive() && (state.autoArm || allowStart)) {
        schedule(15);
      }
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "disabled"],
    });
  }

  const api = {
    setConfig(cfg = {}) {
      const prevEnabled = state.enabled;
      if (typeof cfg.enabled === "boolean") state.enabled = cfg.enabled;
      if (cfg.wpm !== undefined) state.wpm = clamp(cfg.wpm, 20, 350, state.wpm);
      if (cfg.jitterPct !== undefined) {
        state.jitterPct = clamp(cfg.jitterPct, 0, 40, state.jitterPct);
      }
      if (typeof cfg.autoArm === "boolean") state.autoArm = cfg.autoArm;
      if (typeof cfg.showHud === "boolean") state.showHud = cfg.showHud;

      if (state.enabled && !prevEnabled) {
        allowStart = true;
      }
      if (!state.enabled) {
        allowStart = false;
        clearTimer();
        setStatus("idle");
      } else {
        setStatus(isRaceLive() && (state.autoArm || allowStart) ? "typing" : "armed");
        schedule(20);
      }

      ensureHud();
      renderHud();
      return api.getState();
    },

    toggle() {
      return api.setConfig({ enabled: !state.enabled });
    },

    getState() {
      return {
        ...state,
        live: isRaceLive(),
      };
    },
  };

  window.__TYPEWARS_TURBO__ = api;

  function boot() {
    ensureHud();
    startObserver();
    if (state.enabled) {
      schedule(60);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();
