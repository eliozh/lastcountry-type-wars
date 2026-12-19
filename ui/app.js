(() => {
  'use strict';

  const WPM_MIN = 20;
  const WPM_MAX = 350;
  const JITTER_MIN = 0;
  const JITTER_MAX = 40;

  const DEFAULT_CONFIG = {
    enabled: false,
    wpm: 120,
    jitterPct: 12,
    autoArm: true,
    showHud: true,
    gameOpen: false,
  };

  const COPY_ICON_SVG =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<rect width="14" height="14" x="8" y="8" rx="2" ry="2" />' +
    '<path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" /></svg>';

  const CHECK_ICON_SVG =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M20 6 9 17l-5-5" /></svg>';

  const KEYWORDS = new Set([
    'const', 'let', 'var', 'function', 'return', 'if', 'else', 'new',
    'true', 'false', 'null', 'undefined', 'typeof', 'for', 'of', 'in',
    'async', 'await', 'try', 'catch', 'this',
  ]);

  const BUILTINS = new Set([
    'window', 'document', 'console', 'Math', 'Array', 'Object',
    'Event', 'Number', 'String', 'setTimeout', 'clearTimeout', 'JSON',
  ]);

  const TOKEN_RE =
    /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|\b(?:const|let|var|function|return|if|else|new|true|false|null|undefined|typeof|for|of|in|async|await|try|catch|this)\b|\b(?:window|document|console|Math|Array|Object|Event|Number|String|setTimeout|clearTimeout|JSON)\b|\b\d+(?:\.\d+)?\b)/g;

  // --- Tauri v2 global IPC with seamless browser preview fallback ---
  function getTauri() {
    const t = typeof window !== 'undefined' ? window.__TAURI__ : null;
    if (t && t.core && typeof t.core.invoke === 'function') {
      return t;
    }
    return null;
  }

  let previewState = { ...DEFAULT_CONFIG };
  const previewListeners = new Set();

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, Math.round(Number(val) || 0)));
  }

  function buildPreviewStandaloneScript(cfg) {
    return [
      '// Type Wars Turbo — Standalone Console Script (lastcountry.social/chat)',
      '(() => {',
      '  const CFG = {',
      '    enabled: ' + Boolean(cfg.enabled) + ',',
      '    wpm: ' + cfg.wpm + ',',
      '    jitterPct: ' + cfg.jitterPct + ',',
      '    autoArm: ' + Boolean(cfg.autoArm) + ',',
      '    showHud: ' + Boolean(cfg.showHud) + ',',
      '  };',
      '',
      '  let timer = null;',
      '',
      '  function getActiveWord() {',
      "    const cur = document.querySelector('#words span.w.cur');",
      "    if (!cur) return '';",
      "    return Array.from(cur.querySelectorAll('span:not(.extra)'))",
      "      .map((s) => s.textContent || '')",
      "      .join('');",
      '  }',
      '',
      '  function nextDelayMs() {',
      '    const base = 60000 / (Math.max(20, Math.min(350, CFG.wpm)) * 5);',
      '    const variance = (CFG.jitterPct / 100) * (Math.random() * 2 - 1);',
      '    return Math.max(6, Math.round(base * (1 + variance)));',
      '  }',
      '',
      '  function tick() {',
      "    const box = document.getElementById('typebox');",
      "    const input = document.getElementById('typeIn');",
      "    const live = box && box.classList.contains('live') && !box.classList.contains('done');",
      '',
      '    if (CFG.enabled && live && input && !input.disabled) {',
      '      const target = getActiveWord();',
      '      if (target) {',
      "        const cur = input.value || '';",
      '        const nextVal = !target.startsWith(cur)',
      '          ? target[0]',
      '          : cur.length < target.length',
      '            ? cur + target[cur.length]',
      "            : cur + ' ';",
      '        input.focus();',
      '        input.value = nextVal;',
      "        input.dispatchEvent(new Event('input', { bubbles: true }));",
      '      }',
      '      timer = setTimeout(tick, nextDelayMs());',
      '      return;',
      '    }',
      '    timer = setTimeout(tick, 45);',
      '  }',
      '',
      '  if (window.__TYPEWARS_TURBO__ && window.__TYPEWARS_TURBO__.stop) {',
      '    window.__TYPEWARS_TURBO__.stop();',
      '  }',
      '  window.__TYPEWARS_TURBO__ = {',
      '    setConfig: (patch) => Object.assign(CFG, patch),',
      '    getState: () => ({ ...CFG }),',
      '    stop: () => clearTimeout(timer),',
      '  };',
      '',
      '  if (CFG.showHud) {',
      "    let hud = document.getElementById('tw-turbo-hud');",
      '    if (!hud) {',
      "      hud = document.createElement('div');",
      "      hud.id = 'tw-turbo-hud';",
      "      hud.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:99999;background:rgba(11,13,18,0.92);color:#e2e8f0;border:1px solid rgba(34,211,238,0.35);border-radius:12px;padding:10px 14px;font:600 12px/1.3 system-ui,sans-serif;backdrop-filter:blur(12px);display:flex;align-items:center;gap:10px;box-shadow:0 12px 32px rgba(0,0,0,0.45)';",
      '      hud.innerHTML =',
      '        \'<span id="tw-dot" style="width:8px;height:8px;border-radius:99px;background:#f59e0b"></span>\' +',
      '        \'<span id="tw-lbl">TURBO \' + CFG.wpm + \' WPM</span>\' +',
      '        \'<input id="tw-rng" type="range" min="20" max="350" step="5" value="\' + CFG.wpm + \'" style="width:90px;accent-color:#22d3ee" />\' +',
      '        \'<button id="tw-btn" style="background:#22d3ee;color:#061218;border:0;border-radius:7px;padding:4px 9px;font:700 11px system-ui;cursor:pointer">\' +',
      "        (CFG.enabled ? 'Pause' : 'Arm') + '</button>';",
      '      document.body.appendChild(hud);',
      "      hud.querySelector('#tw-rng').addEventListener('input', (e) => {",
      '        CFG.wpm = Number(e.target.value);',
      "        hud.querySelector('#tw-lbl').textContent = 'TURBO ' + CFG.wpm + ' WPM';",
      '      });',
      "      hud.querySelector('#tw-btn').addEventListener('click', () => {",
      '        CFG.enabled = !CFG.enabled;',
      "        hud.querySelector('#tw-btn').textContent = CFG.enabled ? 'Pause' : 'Arm';",
      "        hud.querySelector('#tw-dot').style.background = CFG.enabled ? '#34d399' : '#f59e0b';",
      '      });',
      '    }',
      '  }',
      '',
      '  tick();',
      "  console.log('%c[Type Wars Turbo] Loaded @ ' + CFG.wpm + ' WPM', 'color:#22d3ee;font-weight:700');",
      '})();',
    ].join('\n');
  }

  function emitPreview(next) {
    previewState = { ...next };
    previewListeners.forEach((cb) => cb({ ...previewState }));
    return { ...previewState };
  }

  const ipc = {
    isNative() {
      return getTauri() !== null;
    },
    async getConfig() {
      const t = getTauri();
      if (t) return t.core.invoke('get_config');
      return { ...previewState };
    },
    async updateConfig(config) {
      const t = getTauri();
      if (t) return t.core.invoke('update_config', { config });
      return emitPreview({
        ...previewState,
        enabled: Boolean(config.enabled),
        wpm: clamp(config.wpm, WPM_MIN, WPM_MAX),
        jitterPct: clamp(config.jitterPct, JITTER_MIN, JITTER_MAX),
        autoArm: Boolean(config.autoArm),
        showHud: Boolean(config.showHud),
      });
    },
    async launchGame() {
      const t = getTauri();
      if (t) return t.core.invoke('launch_game');
      return emitPreview({ ...previewState, gameOpen: true });
    },
    async closeGame() {
      const t = getTauri();
      if (t) return t.core.invoke('close_game');
      return emitPreview({ ...previewState, gameOpen: false });
    },
    async generateStandaloneScript() {
      const t = getTauri();
      if (t) return t.core.invoke('generate_standalone_script');
      return buildPreviewStandaloneScript(previewState);
    },
    async onConfigUpdated(handler) {
      const t = getTauri();
      if (t && t.event && typeof t.event.listen === 'function') {
        return t.event.listen('config-updated', (event) => handler(event.payload));
      }
      previewListeners.add(handler);
      return () => previewListeners.delete(handler);
    },
  };

  // --- Helpers ---
  function getSpeedTier(wpm) {
    if (wpm < 85) return { id: 'human', label: 'Human' };
    if (wpm < 145) return { id: 'competitive', label: 'Competitive' };
    if (wpm < 220) return { id: 'pro', label: 'Esports' };
    return { id: 'superhuman', label: 'Superhuman' };
  }

  function getTimingMetrics(wpm, jitterPct) {
    const safeWpm = clamp(wpm, WPM_MIN, WPM_MAX);
    const charsPerSec = (safeWpm * 5) / 60;
    const msPerChar = 60000 / (safeWpm * 5);
    const spread = clamp(jitterPct, JITTER_MIN, JITTER_MAX) / 100;
    return {
      charsPerSec,
      msPerChar,
      minMs: Math.max(4, Math.round(msPerChar * (1 - spread))),
      maxMs: Math.round(msPerChar * (1 + spread)),
    };
  }

  function escapeHtml(str) {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function highlightLine(line) {
    let out = '';
    let lastIndex = 0;
    TOKEN_RE.lastIndex = 0;
    let match;

    while ((match = TOKEN_RE.exec(line)) !== null) {
      if (match.index > lastIndex) {
        out += escapeHtml(line.slice(lastIndex, match.index));
      }
      const text = match[0];
      let cls = '';
      if (text.startsWith('//') || text.startsWith('/*')) {
        cls = 'tok-comment';
      } else if (text.startsWith("'") || text.startsWith('"') || text.startsWith('`')) {
        cls = 'tok-string';
      } else if (KEYWORDS.has(text)) {
        cls = 'tok-keyword';
      } else if (BUILTINS.has(text)) {
        cls = 'tok-builtin';
      } else if (/^\d/.test(text)) {
        cls = 'tok-number';
      }

      if (cls) {
        out += '<span class="' + cls + '">' + escapeHtml(text) + '</span>';
      } else {
        out += escapeHtml(text);
      }
      lastIndex = match.index + text.length;
    }

    if (lastIndex < line.length) {
      out += escapeHtml(line.slice(lastIndex));
    }
    return out || '&nbsp;';
  }

  // --- DOM refs ---
  const el = {
    shell: document.getElementById('app-shell'),
    connPill: document.getElementById('conn-pill'),
    connLabel: document.getElementById('conn-label'),
    tabBar: document.querySelector('.tab-bar'),
    tabController: document.getElementById('tab-controller'),
    tabScript: document.getElementById('tab-script'),
    panelController: document.getElementById('panel-controller'),
    panelScript: document.getElementById('panel-script'),
    errorBanner: document.getElementById('error-banner'),
    masterCard: document.getElementById('master-card'),
    statusOrb: document.getElementById('status-orb'),
    masterState: document.getElementById('master-state'),
    masterSub: document.getElementById('master-sub'),
    toggleEnabled: document.getElementById('toggle-enabled'),
    btnLaunch: document.getElementById('btn-launch'),
    btnLaunchLabel: document.getElementById('btn-launch-label'),
    btnClose: document.getElementById('btn-close'),
    tierBadge: document.getElementById('tier-badge'),
    tierLabel: document.getElementById('tier-label'),
    wpmValue: document.getElementById('wpm-value'),
    metricCps: document.getElementById('metric-cps'),
    metricMs: document.getElementById('metric-ms'),
    sliderWpm: document.getElementById('slider-wpm'),
    presetChips: Array.from(document.querySelectorAll('.preset-chip')),
    rangeWindow: document.getElementById('range-window'),
    jitterBadge: document.getElementById('jitter-badge'),
    sliderJitter: document.getElementById('slider-jitter'),
    toggleAutoArm: document.getElementById('toggle-auto-arm'),
    toggleShowHud: document.getElementById('toggle-show-hud'),
    scriptWpm: document.getElementById('script-wpm'),
    scriptJitter: document.getElementById('script-jitter'),
    btnCopy: document.getElementById('btn-copy'),
    copyIcon: document.getElementById('copy-icon'),
    btnCopyLabel: document.getElementById('btn-copy-label'),
    btnRefresh: document.getElementById('btn-refresh'),
    refreshIcon: document.getElementById('refresh-icon'),
    codeLines: document.getElementById('code-lines'),
    codeBody: document.getElementById('code-body'),
    syncDot: document.getElementById('sync-dot'),
    runtimeLabel: document.getElementById('runtime-label'),
    footerSummary: document.getElementById('footer-summary'),
  };

  // --- App State ---
  let state = { ...DEFAULT_CONFIG };
  let activeTab = 'controller';
  let scriptCode = '';
  let syncTimer = null;
  let copyTimer = null;
  let errorTimer = null;

  function showError(msg) {
    el.errorBanner.textContent = msg;
    el.errorBanner.hidden = false;
    if (errorTimer) window.clearTimeout(errorTimer);
    errorTimer = window.setTimeout(() => {
      el.errorBanner.hidden = true;
    }, 4000);
  }

  function renderSwitch(btn, on, ariaLabel) {
    btn.classList.toggle('on', Boolean(on));
    btn.setAttribute('aria-checked', String(Boolean(on)));
    if (ariaLabel) btn.setAttribute('aria-label', ariaLabel);
  }

  function render() {
    const armed = Boolean(state.enabled);
    const open = Boolean(state.gameOpen);
    const tier = getSpeedTier(state.wpm);
    const metrics = getTimingMetrics(state.wpm, state.jitterPct);
    const wpmFill = ((state.wpm - WPM_MIN) / (WPM_MAX - WPM_MIN)) * 100;
    const jitterFill = ((state.jitterPct - JITTER_MIN) / (JITTER_MAX - JITTER_MIN)) * 100;

    // Theme mood
    el.shell.classList.toggle('is-armed', armed);
    el.shell.classList.toggle('is-idle', !armed);

    // Header connection pill
    el.connPill.classList.toggle('is-open', open);
    el.connPill.classList.toggle('is-closed', !open);
    el.connLabel.textContent = open ? 'Game Open' : 'Game Closed';

    // Master card
    el.masterCard.classList.toggle('card-armed', armed);
    el.statusOrb.classList.toggle('is-armed', armed);
    el.statusOrb.classList.toggle('is-idle', !armed);
    el.masterState.textContent = armed ? 'Auto-Typer Armed' : 'Auto-Typer Disarmed';
    el.masterSub.textContent = armed
      ? open
        ? 'Live engine primed · typing on active race'
        : 'Armed · launch game window to begin'
      : 'Standby · manual keyboard input active';
    renderSwitch(el.toggleEnabled, armed, armed ? 'Disarm auto-typer' : 'Arm auto-typer');

    // Launch / Close buttons
    el.btnLaunchLabel.textContent = open ? 'Focus Game Window' : 'Launch Game Window';
    el.btnClose.hidden = !open;

    // Hero speed readout
    el.tierBadge.className = 'tier-badge tier-' + tier.id;
    el.tierLabel.textContent = tier.label;
    el.wpmValue.textContent = String(state.wpm);
    el.metricCps.textContent = metrics.charsPerSec.toFixed(1);
    el.metricMs.textContent = String(Math.round(metrics.msPerChar));

    if (document.activeElement !== el.sliderWpm) {
      el.sliderWpm.value = String(state.wpm);
    }
    el.sliderWpm.style.setProperty('--fill', wpmFill.toFixed(2) + '%');

    // Presets
    el.presetChips.forEach((chip) => {
      const target = Number(chip.getAttribute('data-wpm'));
      chip.classList.toggle('active', state.wpm === target);
    });

    // Jitter & behavior
    el.rangeWindow.textContent = metrics.minMs + '–' + metrics.maxMs + ' ms';
    el.jitterBadge.textContent = '±' + state.jitterPct + '%';
    if (document.activeElement !== el.sliderJitter) {
      el.sliderJitter.value = String(state.jitterPct);
    }
    el.sliderJitter.style.setProperty('--fill', jitterFill.toFixed(2) + '%');

    renderSwitch(el.toggleAutoArm, state.autoArm);
    renderSwitch(el.toggleShowHud, state.showHud);

    // Script header metrics
    el.scriptWpm.textContent = state.wpm + ' WPM';
    el.scriptJitter.textContent = '±' + state.jitterPct + '%';

    // Footer
    el.footerSummary.textContent =
      state.wpm + ' WPM · ±' + state.jitterPct + '% · ' + (armed ? 'ARMED' : 'IDLE');
  }

  function renderCode(code) {
    scriptCode = code || '';
    const lines = scriptCode.split('\n');
    el.codeLines.textContent = scriptCode ? lines.length + ' lines' : '—';

    const html = lines
      .map(
        (line, idx) =>
          '<div class="code-line">' +
          '<span class="code-ln" aria-hidden="true">' + (idx + 1) + '</span>' +
          '<span class="code-content">' + highlightLine(line) + '</span>' +
          '</div>',
      )
      .join('');
    el.codeBody.innerHTML = html;
  }

  function toPayload(cfg) {
    return {
      enabled: Boolean(cfg.enabled),
      wpm: clamp(cfg.wpm, WPM_MIN, WPM_MAX),
      jitterPct: clamp(cfg.jitterPct, JITTER_MIN, JITTER_MAX),
      autoArm: Boolean(cfg.autoArm),
      showHud: Boolean(cfg.showHud),
    };
  }

  async function flushUpdate(payload) {
    try {
      const updated = await ipc.updateConfig(payload);
      state = { ...updated };
      render();
      if (activeTab === 'script') {
        void loadScript();
      }
    } catch (err) {
      showError('Sync failed: ' + String(err));
    }
  }

  function applyPatch(patch, debounceMs) {
    state = { ...state, ...patch };
    render();
    const payload = toPayload(state);

    if (syncTimer) {
      window.clearTimeout(syncTimer);
      syncTimer = null;
    }

    if (debounceMs && debounceMs > 0) {
      syncTimer = window.setTimeout(() => {
        syncTimer = null;
        void flushUpdate(payload);
      }, debounceMs);
    } else {
      void flushUpdate(payload);
    }
  }

  async function loadScript() {
    el.refreshIcon.classList.add('spin');
    el.btnRefresh.disabled = true;
    try {
      const code = await ipc.generateStandaloneScript();
      renderCode(code);
    } catch (err) {
      showError('Script generation failed: ' + String(err));
    } finally {
      el.refreshIcon.classList.remove('spin');
      el.btnRefresh.disabled = false;
    }
  }

  function setTab(tab) {
    activeTab = tab;
    const isScript = tab === 'script';
    el.tabBar.classList.toggle('is-script', isScript);
    el.tabController.classList.toggle('active', !isScript);
    el.tabScript.classList.toggle('active', isScript);
    el.tabController.setAttribute('aria-selected', String(!isScript));
    el.tabScript.setAttribute('aria-selected', String(isScript));
    el.panelController.hidden = isScript;
    el.panelScript.hidden = !isScript;

    if (isScript) {
      void loadScript();
    }
  }

  async function copyScript() {
    if (!scriptCode) return;
    try {
      await navigator.clipboard.writeText(scriptCode);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = scriptCode;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }

    el.btnCopy.classList.add('is-copied');
    el.copyIcon.innerHTML = CHECK_ICON_SVG;
    el.btnCopyLabel.textContent = 'Copied!';

    if (copyTimer) window.clearTimeout(copyTimer);
    copyTimer = window.setTimeout(() => {
      el.btnCopy.classList.remove('is-copied');
      el.copyIcon.innerHTML = COPY_ICON_SVG;
      el.btnCopyLabel.textContent = 'Copy Script';
    }, 1800);
  }

  // --- Bind events ---
  el.tabController.addEventListener('click', () => setTab('controller'));
  el.tabScript.addEventListener('click', () => setTab('script'));

  el.toggleEnabled.addEventListener('click', () => {
    applyPatch({ enabled: !state.enabled }, 0);
  });

  el.toggleAutoArm.addEventListener('click', () => {
    applyPatch({ autoArm: !state.autoArm }, 0);
  });

  el.toggleShowHud.addEventListener('click', () => {
    applyPatch({ showHud: !state.showHud }, 0);
  });

  el.sliderWpm.addEventListener('input', (e) => {
    applyPatch({ wpm: Number(e.target.value) }, 35);
  });

  el.sliderJitter.addEventListener('input', (e) => {
    applyPatch({ jitterPct: Number(e.target.value) }, 35);
  });

  el.presetChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      const wpm = Number(chip.getAttribute('data-wpm'));
      applyPatch({ wpm }, 0);
    });
  });

  el.btnLaunch.addEventListener('click', async () => {
    el.btnLaunch.disabled = true;
    try {
      const updated = await ipc.launchGame();
      state = { ...updated };
      render();
    } catch (err) {
      showError('Could not open game: ' + String(err));
    } finally {
      el.btnLaunch.disabled = false;
    }
  });

  el.btnClose.addEventListener('click', async () => {
    el.btnClose.disabled = true;
    try {
      const updated = await ipc.closeGame();
      state = { ...updated };
      render();
    } catch (err) {
      showError('Could not close game: ' + String(err));
    } finally {
      el.btnClose.disabled = false;
    }
  });

  el.btnCopy.addEventListener('click', () => {
    void copyScript();
  });

  el.btnRefresh.addEventListener('click', () => {
    void loadScript();
  });

  // --- Boot ---
  async function init() {
    el.runtimeLabel.textContent = ipc.isNative() ? 'Tauri IPC Connected' : 'Browser Preview Mode';
    render();

    try {
      const initial = await ipc.getConfig();
      state = { ...initial };
      el.syncDot.classList.add('ok');
      render();
    } catch (err) {
      showError('Failed to read config: ' + String(err));
    }

    try {
      await ipc.onConfigUpdated((next) => {
        if (!next) return;
        state = { ...next };
        el.syncDot.classList.add('ok');
        render();
        if (activeTab === 'script') {
          void loadScript();
        }
      });
    } catch {
      // Ignore listener errors in standalone browser preview
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => void init());
  } else {
    void init();
  }
})();
