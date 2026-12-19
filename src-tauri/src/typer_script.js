(() => {
  if (window.top !== window.self) return;
  if (window.__TYPEWARS_TURBO__) return;

  const state = {
    enabled: false,
    wpm: 120,
    autoArm: true,
    autoRace: false,
    showHud: true,
    status: "idle",
    typedChars: 0,
    actualWpm: 0,
    effectiveWpm: 120,
    lastDelayMs: 0,
  };

  let timerId = null;
  let wasLive = false;
  let allowStart = false;
  let observer = null;
  let hudHost = null;
  let hudElements = null;

  // Closed-loop PID pacing state (smooth, zero-fluctuation rate locking)
  const PID = {
    kp: 0.85,
    ki: 0.35,
    kd: 0.12,
    raceStartMs: 0,
    raceTypedChars: 0,
    lastMs: 0,
    integral: 0,
    prevError: 0,
    filteredDeriv: 0,
  };

  // Auto-race transition guards
  let doneAtMs = 0;
  let resShownAtMs = 0;
  let autoActionCooldownUntil = 0;

  function clamp(value, min, max, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
  }

  function resetPid(resetRace = false) {
    PID.integral = 0;
    PID.prevError = 0;
    PID.filteredDeriv = 0;
    PID.lastMs = performance.now();
    state.effectiveWpm = state.wpm;
    if (resetRace) {
      PID.raceStartMs = 0;
      PID.raceTypedChars = 0;
      state.actualWpm = 0;
    }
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

  function readDomWpm() {
    const el = document.getElementById("wpmMe");
    if (!el) return null;
    const match = (el.textContent || "").match(/\d+/);
    if (!match) return null;
    const n = Number(match[0]);
    return Number.isFinite(n) && n > 0 ? n : null;
  }

  function measureActualWpm(now) {
    if (!PID.raceStartMs || PID.raceTypedChars <= 0) return 0;
    const elapsedMs = Math.max(now - PID.raceStartMs, 250);
    const clockWpm = (PID.raceTypedChars / 5) / (elapsedMs / 60000);
    if (elapsedMs >= 2200) {
      const domWpm = readDomWpm();
      if (domWpm !== null) {
        return domWpm * 0.75 + clockWpm * 0.25;
      }
    }
    return clockWpm;
  }

  function computeDelayMs() {
    const now = performance.now();
    const target = state.wpm;
    let effective = target;

    if (PID.raceStartMs > 0 && PID.raceTypedChars >= 3 && now - PID.raceStartMs >= 300) {
      const actual = measureActualWpm(now);
      state.actualWpm = Math.round(actual);

      const dt = Math.max(0.005, Math.min(0.5, (now - PID.lastMs) / 1000));
      PID.lastMs = now;

      const error = target - actual;
      const maxIntegral = target * 0.6;
      PID.integral = Math.max(-maxIntegral, Math.min(maxIntegral, PID.integral + error * dt));

      const rawDeriv = (error - PID.prevError) / dt;
      PID.filteredDeriv = PID.filteredDeriv * 0.7 + rawDeriv * 0.3;
      PID.prevError = error;

      const adjustment = PID.kp * error + PID.ki * PID.integral + PID.kd * PID.filteredDeriv;
      const minEff = Math.max(15, target * 0.45);
      const maxEff = Math.min(550, target * 1.85);
      effective = Math.max(minEff, Math.min(maxEff, target + adjustment));
    } else {
      PID.lastMs = now;
      if (PID.raceStartMs > 0 && PID.raceTypedChars > 0) {
        state.actualWpm = Math.round(measureActualWpm(now));
      }
    }

    state.effectiveWpm = Math.round(effective);
    return Math.max(4, Math.round(60000 / (effective * 5)));
  }

  function tryAutoRace(now) {
    if (!state.enabled || !state.autoRace) return false;
    if (now < autoActionCooldownUntil) return false;

    const race = document.getElementById("race");
    const typebox = document.getElementById("typebox");
    const raceRes = document.getElementById("raceRes");
    const lobby = document.getElementById("lobby");
    const wait = document.getElementById("wait");

    // Already queuing for next match
    if (wait && !wait.classList.contains("hidden")) {
      doneAtMs = 0;
      resShownAtMs = 0;
      return false;
    }

    const onRace = race && !race.classList.contains("hidden");
    const resVisible = onRace && raceRes && !raceRes.classList.contains("hidden");

    if (resVisible) {
      if (!resShownAtMs) resShownAtMs = now;
      if (now - resShownAtMs >= 1000) {
        const againBtn =
          raceRes.querySelector(".rbtns button.btn.lime") ||
          Array.from(raceRes.querySelectorAll(".rbtns button")).find((b) =>
            (b.textContent || "").toLowerCase().includes("race again"),
          );
        if (againBtn && !againBtn.disabled) {
          againBtn.click();
          resShownAtMs = 0;
          doneAtMs = 0;
          autoActionCooldownUntil = now + 2500;
          return true;
        }
      }
      return false;
    }

    resShownAtMs = 0;

    // Fallback if race ended (#typebox.done) but results never appeared
    if (onRace && typebox && typebox.classList.contains("done")) {
      if (!doneAtMs) doneAtMs = now;
      if (now - doneAtMs >= 5000) {
        const leaveBtn = document.getElementById("raceLeave");
        if (leaveBtn) {
          leaveBtn.click();
          doneAtMs = 0;
          autoActionCooldownUntil = now + 2000;
          return true;
        }
      }
      return false;
    }

    doneAtMs = 0;

    // On lobby screen with Auto-Race armed -> queue into Type Wars
    if (lobby && !lobby.classList.contains("hidden")) {
      const warsGo = document.getElementById("warsGo");
      if (warsGo && !warsGo.disabled) {
        warsGo.click();
        autoActionCooldownUntil = now + 2500;
        return true;
      }
    }

    return false;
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
    const now = performance.now();
    const live = isRaceLive();

    if (wasLive && !live) {
      resetPid(true);
      doneAtMs = now;
      if (!state.autoArm && !state.autoRace) {
        allowStart = false;
      }
    } else if (!wasLive && live) {
      resetPid(true);
      PID.raceStartMs = now;
      doneAtMs = 0;
      resShownAtMs = 0;
    }
    wasLive = live;

    if (!state.enabled) {
      setStatus("idle");
      return;
    }

    if (!live) {
      tryAutoRace(now);
      setStatus(state.autoArm || state.autoRace || allowStart ? "armed" : "idle");
      schedule(120);
      return;
    }

    if (!allowStart && !state.autoArm && !state.autoRace) {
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

    if (!PID.raceStartMs) {
      PID.raceStartMs = now;
      PID.lastMs = now;
    }

    const current = typeIn.value || "";
    if (!target.startsWith(current)) {
      const prefixLen = commonPrefixLength(current, target);
      updateInputValue(typeIn, current.slice(0, prefixLen));
    } else if (current.length < target.length) {
      const nextChar = target[current.length];
      updateInputValue(typeIn, current + nextChar);
      state.typedChars += 1;
      PID.raceTypedChars += 1;
    } else {
      updateInputValue(typeIn, current + " ");
      state.typedChars += 1;
      PID.raceTypedChars += 1;
    }

    const delay = computeDelayMs();
    state.lastDelayMs = delay;
    renderHud();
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
        .badge {
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 0.04em;
          padding: 3px 6px;
          border-radius: 999px;
          background: rgba(52, 211, 153, 0.16);
          color: #34d399;
          border: 1px solid rgba(52, 211, 153, 0.35);
        }
        .badge[hidden] {
          display: none;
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
        <span class="badge" id="autoBadge" hidden>AUTO</span>
        <button id="toggle" type="button">Resume</button>
      </div>
    `;

    const dot = shadow.getElementById("dot");
    const status = shadow.getElementById("status");
    const wpm = shadow.getElementById("wpm");
    const autoBadge = shadow.getElementById("autoBadge");
    const toggle = shadow.getElementById("toggle");

    toggle.addEventListener("click", () => {
      api.toggle();
    });

    hudElements = { dot, status, wpm, autoBadge, toggle };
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
    hudElements.wpm.textContent =
      state.status === "typing" && state.actualWpm > 0
        ? `${state.actualWpm} / ${state.wpm} WPM`
        : `${state.wpm} WPM`;
    hudElements.autoBadge.hidden = !state.autoRace;
    hudElements.toggle.textContent = state.enabled ? "Pause" : "Resume";
  }

  function startObserver() {
    if (observer || !document.documentElement) return;
    observer = new MutationObserver(() => {
      if (state.showHud && (!hudHost || !document.body?.contains(hudHost))) {
        ensureHud();
      }
      if (
        state.enabled &&
        timerId === null &&
        isRaceLive() &&
        (state.autoArm || state.autoRace || allowStart)
      ) {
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
      const prevWpm = state.wpm;
      if (typeof cfg.enabled === "boolean") state.enabled = cfg.enabled;
      if (cfg.wpm !== undefined) state.wpm = clamp(cfg.wpm, 20, 350, state.wpm);
      if (typeof cfg.autoArm === "boolean") state.autoArm = cfg.autoArm;
      if (typeof cfg.autoRace === "boolean") state.autoRace = cfg.autoRace;
      if (typeof cfg.showHud === "boolean") state.showHud = cfg.showHud;

      if (state.wpm !== prevWpm) {
        resetPid(false);
      }

      if (state.enabled && !prevEnabled) {
        allowStart = true;
      }
      if (!state.enabled) {
        allowStart = false;
        clearTimer();
        setStatus("idle");
      } else {
        setStatus(
          isRaceLive() && (state.autoArm || state.autoRace || allowStart) ? "typing" : "armed",
        );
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
