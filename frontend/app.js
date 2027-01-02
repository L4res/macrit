(() => {
  "use strict";

  const app = document.getElementById("app");
  const modalRoot = document.getElementById("modal-root");
  const toastRoot = document.getElementById("toast-root");

  const GITHUB_REPO_URL = "https://github.com/L4res/macrit";
  const OPEN_SOURCE_URL = GITHUB_REPO_URL;
  const BUY_ME_A_COFFEE_URL = "https://buymeacoffee.com/aleque";

  const I18N = window.MacritI18n || {};
  const Notices = window.MacritNotices || {};
  const PanelResize = window.MacritPanelResize || null;
  const DeviceIncremental = window.MacritDeviceIncremental;
  const MouseLayout = window.MacritMouseLayout;
  const HomeCards = window.MacritHomeCards;
  const ExportProfile = window.MacritExportProfile || {};
  const ProfilePrograms = window.MacritProfilePrograms || null;
  const PauseShortcut = window.MacritPauseShortcut || null;
  const SpecialKeys = window.MacritSpecialKeys;
  const MacroTypeIcons = window.MacritMacroTypeIcons || null;
  const DEFAULT_LANGUAGE = "pt-BR";
  const LANGUAGE_STORAGE_KEY = "macrit.language";
  const SUPPORTED_LANGUAGES = [
    { id: "pt-BR", native: "Português" },
    { id: "es", native: "Español" },
    { id: "en", native: "English" },
  ];

  function readStoredLanguage() {
    try {
      const saved = localStorage.getItem(LANGUAGE_STORAGE_KEY);
      if (SUPPORTED_LANGUAGES.some((language) => language.id === saved)) return saved;
    } catch {
      /* localStorage indisponível */
    }
    return DEFAULT_LANGUAGE;
  }

  function translateFor(language, key, vars) {
    const dict = I18N[language] || {};
    const fallback = I18N[DEFAULT_LANGUAGE] || {};
    let text = dict[key];
    if (text === undefined) text = fallback[key];
    if (text === undefined) return key;
    if (vars) {
      text = text.replace(/\{(\w+)\}/g, (match, name) =>
        Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match,
      );
    }
    return text;
  }

  const tauri = window.__TAURI__;
  if (!tauri) {
    const language = readStoredLanguage();
    app.innerHTML = `<div style="padding:40px;font-family:sans-serif;color:var(--on-surface)">${translateFor(language, "app.openInTauri")}</div>`;
    return;
  }
  const invoke = tauri.core.invoke;

  const MACRO_TYPES = {
    once: {
      labelKey: "macroType.once.label",
      shortKey: "macroType.once.short",
      descKey: "macroType.once.desc",
    },
    whilePressed: {
      labelKey: "macroType.whilePressed.label",
      shortKey: "macroType.whilePressed.short",
      descKey: "macroType.whilePressed.desc",
    },
    toggle: {
      labelKey: "macroType.toggle.label",
      shortKey: "macroType.toggle.short",
      descKey: "macroType.toggle.desc",
    },
  };

  function macroTypeKey(type) {
    return MacroTypeIcons ? MacroTypeIcons.normalizeType(type) : "once";
  }

  function macroTypeIconMarkup(type, cls = "") {
    return MacroTypeIcons ? MacroTypeIcons.markup(type, cls) : "";
  }

  const SYSTEM_ACTIONS = {
    lock: { labelKey: "system.lock.label", icon: "lock", descKey: "system.lock.desc" },
    shutdown: {
      labelKey: "system.shutdown.label",
      icon: "power_settings_new",
      descKey: "system.shutdown.desc",
    },
    restart: { labelKey: "system.restart.label", icon: "restart_alt", descKey: "system.restart.desc" },
    suspend: { labelKey: "system.suspend.label", icon: "bedtime", descKey: "system.suspend.desc" },
    taskManager: {
      labelKey: "system.taskManager.label",
      icon: "task_alt",
      descKey: "system.taskManager.desc",
    },
    screenshot: {
      labelKey: "system.screenshot.label",
      icon: "screenshot",
      descKey: "system.screenshot.desc",
    },
  };

  const MOUSE_KEYS = { M1: "M1", M2: "M2", M3: "M3", M4: "M4", M5: "M5" };

  function mouseKeyLabel(id) {
    return t(`mouse.${id}`);
  }

  const MOUSE_EVENT_BUTTONS = {
    0: "M1",
    1: "M3",
    2: "M2",
    3: "M4",
    4: "M5",
  };

  // Fixed order, darkest to lightest, filled column by column (5 rows x 3 columns).
  const THEMES = [
    { id: "default", nameKey: "themes.default" },
    { id: "rubro", nameKey: "themes.rubro" },
    { id: "brasa", nameKey: "themes.brasa" },
    { id: "madrugada", nameKey: "themes.madrugada" },
    { id: "oceano", nameKey: "themes.oceano" },
    { id: "night", nameKey: "themes.night" },
    { id: "floresta", nameKey: "themes.floresta" },
    { id: "deserto", nameKey: "themes.deserto" },
    { id: "celta", nameKey: "themes.celta" },
    { id: "doce", nameKey: "themes.doce" },
    { id: "pastel", nameKey: "themes.pastel" },
    { id: "rosa", nameKey: "themes.rosa" },
    { id: "pessego", nameKey: "themes.pessego" },
    { id: "pistache", nameKey: "themes.pistache" },
    { id: "flashbang", nameKey: "themes.flashbang" },
  ];
  const LIGHT_THEMES = ["flashbang", "pastel", "doce", "pessego", "rosa", "pistache"];
  const THEME_STORAGE_KEY = "macrit.theme";

  const DEFAULT_KEYBOARD_SIZE = "100";
  const DEFAULT_KEYBOARD_LAYOUT = "abnt2";
  const KEYBOARD_LAYOUT_DATA = globalThis.MacritKeyboardLayout;

  const KEYBOARD_SIZES = [
    { id: "100", labelKey: "keyboardSize.100" },
    { id: "80", labelKey: "keyboardSize.80" },
    { id: "60", labelKey: "keyboardSize.60" },
  ];

  const KEYBOARD_LAYOUTS = [
    { id: "abnt2", labelKey: "keyboardLayout.abnt2" },
    { id: "usQwerty", labelKey: "keyboardLayout.usQwerty" },
    { id: "latinAmericanQwerty", labelKey: "keyboardLayout.latinAmericanQwerty" },
  ];

  function themeLabel(theme) {
    return t(theme.nameKey);
  }

  function t(key, vars) {
    return translateFor(S.language, key, vars);
  }

  const S = {
    theme: "default",
    language: DEFAULT_LANGUAGE,
    profiles: [],
    activeProfileId: "default",
    manualProfileId: "",
    macros: [],
    bindings: [],
    enginePaused: false,
    recording: false,
    device: "mouse",
    selectedType: "once",
    search: "",
    dragMacroId: null,
    suppressMacroClickUntil: 0,
    suppressClickUntil: 0,
    editor: null,
    closeToTray: false,
    startWithWindows: false,
    autoSwitchProfiles: true,
    pauseShortcut: { ctrl: true, alt: false, shift: true, key: "KeyM" },
    pauseHotkeyStatus: { failed: false, shortcut: null, error: null, signature: "" },
    pauseHotkeyToastSignature: "",
    recordingShortcut: { ctrl: true, alt: false, shift: true, key: "KeyG" },
    recordingHotkeyStatus: { failed: false, shortcut: null, error: null, signature: "" },
    recordingHotkeyToastSignature: "",
    soundVolume: 50,
    soundLastVolume: 50,
    macroSoundVolume: 50,
    macroSoundLastVolume: 50,
    profileSoundVolume: 50,
    profileSoundLastVolume: 50,
    recordingSoundVolume: 50,
    recordingSoundLastVolume: 50,
    shownWarnings: new Set(),
    appVersion: "",
    updateDialogOpen: false,
    updateCheckStarted: false,
  };

  let recordingTimer = null;
  let editorRecordingStopPending = false;
  let pauseCommandPending = false;
  let pauseShortcutCaptureTimer = null;
  let pauseShortcutUiToken = 0;
  const emptyShortcutUi = () => ({
    mode: "idle",
    pressed: null,
    error: null,
    candidate: null,
    warnings: [],
    conflicts: [],
    pendingReset: false,
  });
  let pauseShortcutUi = emptyShortcutUi();
  let recordingShortcutUi = emptyShortcutUi();
  let updateProgressListening = false;
  let viewTransitionActive = null;
  let pendingUpdate = null;
  let appRenderReady = false;
  let leftPanelPreferred = PanelResize
    ? PanelResize.readStoredWidth()
    : 360;
  let leftPanelWidth = leftPanelPreferred;
  let leftPanelSaveTimer = null;
  let activeResizerCleanup = null;
  let exportInProgress = false;
  let deviceView = null;
  let canvasSwapToken = 0;
  let mouseStageObserver = null;
  let suppressProfileClickUntil = 0;
  let suppressProfileMenuCloseUntil = 0;
  const keyElementSignatures = new WeakMap();
  const macroItemSignatures = new WeakMap();

  S.theme = readStoredTheme();
  applyTheme(S.theme, false);
  S.language = readStoredLanguage();
  applyLanguage(S.language, false);
  syncLeftPanelWidth();
  // The very first language sync can rename the initial profile created on a
  // brand-new installation. Boot awaits it before reading the state.
  const initialLanguageSync = invoke("set_ui_language", { language: S.language }).catch(() => {});

  const listenEnginePaused = tauri.event?.listen;
  if (typeof listenEnginePaused === "function") {
    listenEnginePaused("engine-paused", (event) => {
      if (pauseCommandPending) return;
      const paused = !!event.payload;
      if (paused === S.enginePaused) return;
      S.enginePaused = paused;
      if (!S.editor) syncPauseIndicators();
      toast(
        paused
          ? t("device.enginePausedEvent", { shortcut: pauseShortcutLabel() })
          : t("device.engineResumedEvent", { shortcut: pauseShortcutLabel() }),
      );
    }).catch(() => {});
    listenEnginePaused("profile-switched", async (event) => {
      const payload = event?.payload || {};
      try {
        await loadState();
      } catch {
        return;
      }
      refreshProfileUi();
      if (payload.switched) {
        const name = payload.profileName || profileDisplayName();
        toast(t("device.autoSwitched", { name }));
      }
    }).catch(() => {});
    listenEnginePaused("recording-shortcut-started", (event) => {
      handleShortcutRecordingStarted(event?.payload || {});
    }).catch(() => {});
    listenEnginePaused("recording-shortcut-stopped", (event) => {
      handleShortcutRecordingStopped(event?.payload || {});
    }).catch(() => {});
    listenEnginePaused("recording-shortcut-error", (event) => {
      const reason = event?.payload?.reason;
      toast(t(reason === "noProfile" ? "recording.error.noProfile" : "recording.error.blocked"), "error");
    }).catch(() => {});
  }

  /* ------------------------------------------------------------------ */
  /* Helpers                                                            */
  /* ------------------------------------------------------------------ */

  function esc(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function applyLeftPanelWidth(width) {
    leftPanelWidth = width;
    if (!PanelResize) return;
    document.documentElement.style.setProperty("--left-panel-width", `${width}px`);
    const handle = document.querySelector(".device-resizer");
    if (handle) {
      handle.setAttribute("aria-valuenow", String(width));
      handle.setAttribute("aria-valuemin", String(PanelResize.MIN_WIDTH));
      handle.setAttribute("aria-valuemax", String(PanelResize.maxWidth(window.innerWidth)));
    }
  }

  // Reapplies the limits for the current window without touching the stored
  // preference; used on startup and whenever the window is resized.
  function syncLeftPanelWidth() {
    if (!PanelResize) {
      applyLeftPanelWidth(leftPanelPreferred);
      return leftPanelWidth;
    }
    const effective = PanelResize.clampWidth(leftPanelPreferred, window.innerWidth);
    applyLeftPanelWidth(effective);
    return effective;
  }

  function setLeftPanelPreference(width, persist = false) {
    if (PanelResize) leftPanelPreferred = PanelResize.clampToBounds(width);
    else leftPanelPreferred = width;
    const effective = PanelResize
      ? PanelResize.clampWidth(leftPanelPreferred, window.innerWidth)
      : leftPanelPreferred;
    applyLeftPanelWidth(effective);
    if (persist && PanelResize) PanelResize.saveWidth(leftPanelPreferred);
    return effective;
  }

  function scheduleLeftPanelSave() {
    if (!PanelResize) return;
    if (leftPanelSaveTimer !== null) clearTimeout(leftPanelSaveTimer);
    leftPanelSaveTimer = setTimeout(() => {
      leftPanelSaveTimer = null;
      PanelResize.saveWidth(leftPanelPreferred);
    }, 150);
  }

  function resetLeftPanelWidth() {
    if (leftPanelSaveTimer !== null) {
      clearTimeout(leftPanelSaveTimer);
      leftPanelSaveTimer = null;
    }
    if (!PanelResize) return;
    setLeftPanelPreference(PanelResize.DEFAULT_WIDTH, true);
  }

  function prefersReducedMotion() {
    return Boolean(
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    );
  }

  // Whole-screen swaps (language/profile) keep the old screen painted while
  // the new one is ready. Without View Transitions the swap is synchronous,
  // so it never paints an empty frame. A transition is never started over an
  // open modal and is forcefully skipped if it does not finish within 1s, so
  // its old snapshot can never stay on top of the app blocking clicks.
  function isAnyModalOpen() {
    return modalRoot.childElementCount > 0 || Boolean(modalRoot.querySelector("dialog[open]"));
  }

  // The backend pauses profile auto-switching while any modal/settings dialog
  // or the macro editor is open (recording and shortcut capture are already
  // tracked by the engine itself).
  let autoSwitchBlockedSent = null;
  let recordingContextSent = null;
  function autoSwitchShouldBlock() {
    const hash = location.hash || "#/home";
    return isAnyModalOpen() || hash.startsWith("#/editor");
  }
  function syncRecordingContext() {
    const hash = location.hash || "#/home";
    const editorOpen = hash.startsWith("#/editor");
    const modalOpen = isAnyModalOpen();
    const signature = `${editorOpen ? 1 : 0}:${modalOpen ? 1 : 0}`;
    if (signature === recordingContextSent) return;
    recordingContextSent = signature;
    invoke("set_recording_context", {
      editorOpen,
      modalOpen,
    }).catch(() => {});
  }
  function syncAutoSwitchBlocked() {
    syncRecordingContext();
    const blocked = autoSwitchShouldBlock();
    if (blocked === autoSwitchBlockedSent) return;
    autoSwitchBlockedSent = blocked;
    invoke("set_auto_switch_blocked", { blocked }).catch(() => {});
  }

  function finishViewTransition(entry) {
    if (!entry) return;
    if (entry.timer !== null) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
    if (viewTransitionActive === entry) viewTransitionActive = null;
    schedulePendingUpdate();
  }

  function cancelActiveViewTransition() {
    const entry = viewTransitionActive;
    if (!entry) return;
    viewTransitionActive = null;
    if (entry.timer !== null) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
    try {
      if (entry.transition && typeof entry.transition.skipTransition === "function") {
        entry.transition.skipTransition();
      }
    } catch {
      /* transição já encerrada */
    }
    schedulePendingUpdate();
  }

  function withScreenTransition(mutate) {
    if (
      typeof document.startViewTransition !== "function" ||
      prefersReducedMotion() ||
      isAnyModalOpen()
    ) {
      mutate();
      schedulePendingUpdate();
      return;
    }
    if (viewTransitionActive) cancelActiveViewTransition();
    let transition;
    try {
      transition = document.startViewTransition(mutate);
    } catch {
      mutate();
      schedulePendingUpdate();
      return;
    }
    const entry = { transition, timer: null };
    viewTransitionActive = entry;
    entry.timer = setTimeout(() => {
      if (viewTransitionActive !== entry) return;
      cancelActiveViewTransition();
    }, 1000);
    if (transition.finished && typeof transition.finished.then === "function") {
      transition.finished.then(
        () => finishViewTransition(entry),
        () => finishViewTransition(entry),
      );
    } else {
      // Sem promessa de término: libera no próximo ciclo para não prender a UI.
      finishViewTransition(entry);
    }
  }

  function teardownDeviceView() {
    canvasSwapToken += 1;
    if (activeResizerCleanup) {
      activeResizerCleanup();
      activeResizerCleanup = null;
    }
    if (mouseStageObserver) {
      mouseStageObserver.disconnect();
      mouseStageObserver = null;
    }
    deviceView = null;
  }

  function setTextIfChanged(el, text) {
    if (el && el.textContent !== text) el.textContent = text;
  }

  function setAttrIfChanged(el, name, value) {
    if (el && el.getAttribute(name) !== value) el.setAttribute(name, value);
  }

  function setClassIfChanged(el, name, on) {
    if (el && el.classList.contains(name) !== Boolean(on)) {
      el.classList.toggle(name, Boolean(on));
    }
  }

  function icon(name, cls = "") {
    return `<span class="material-symbols-outlined ${cls}" aria-hidden="true">${name}</span>`;
  }

  const SVG_ICON_PATHS = {
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    appearance:
      '<path d="M12 3a9 9 0 1 0 0 18h1.4a2 2 0 0 0 1.4-3.4 2 2 0 0 1 1.4-3.4H18a3 3 0 0 0 3-3A9 9 0 0 0 12 3z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7.5" r="1"/><circle cx="14" cy="7.5" r="1"/><circle cx="16.5" cy="11" r="1"/>',
    general:
      '<path d="M4 7h10M18 7h2M4 12h4M12 12h8M4 17h12M20 17h0"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="17" r="2"/>',
    shortcutSound:
      '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01M10 10h.01M13 10h.01M16 10h.01M7 14h10"/>',
    play: '<path d="M8 5l11 7-11 7z"/>',
    import_export: '<path d="M8 6v16M16 6v16M4 12h16M12 4l-4 4 4 4M20 12l-4 4 4 4"/>',
    export_profile:
      '<path d="M5.5 6V3a1 1 0 0 1 1-1h8l5 5v14a1 1 0 0 1-1 1h-12a1 1 0 0 1-1-1v-3"/><path d="M14.5 2v5h5"/><path d="M12.5 12H2.5M5.5 9l-3 3 3 3"/>',
    delete:
      '<path d="M5 7h14"/><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/><path d="M7 7l1 12a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1l1-12"/><path d="M10 11v6M14 11v6"/>',
    edit: '<path d="M4 20l1-5L16 4l4 4L9 19l-5 1z"/><path d="M14 6l4 4"/>',
    folder_open:
      '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1H3z"/><path d="M3 10h18l-2 9H5z"/>',
    link_off:
      '<path d="M9 15l6-6"/><path d="M10.5 6.5l1.8-1.8a3.5 3.5 0 0 1 5 5l-1.8 1.8"/><path d="M13.5 17.5l-1.8 1.8a3.5 3.5 0 0 1-5-5l1.8-1.8"/><path d="M4 4l16 16"/>',
    bug: '<path d="M8 2l1.88 1.88"/><path d="M14.12 3.88L16 2"/><path d="M9 7.13v-1a3.003 3.003 0 1 1 6 0v1"/><path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6"/><path d="M12 20v-9"/><path d="M6.53 9C4.6 8.8 3 7.1 3 5"/><path d="M6 13H2"/><path d="M3 21c0-2.1 1.7-3.9 3.8-4"/><path d="M20.97 5c0 2.1-1.6 3.8-3.5 4"/><path d="M22 13h-4"/><path d="M17.2 17c2.1.1 3.8 1.9 3.8 4"/>',
  };

  function iconSvg(name, cls = "", strokeWidth = "2") {
    return `<svg class="icon-svg ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${SVG_ICON_PATHS[name]}</svg>`;
  }

  function infoIcon() {
    return icon("info");
  }

  const NOTICE_FOCUS_TARGETS = {
    profilesTip: ".device-card",
    dragHint: "#macro-search",
  };

  function noticeIsVisible(id) {
    if (!S.appVersion) return false;
    return !Notices.isNoticeDismissed(id, S.appVersion);
  }

  function noticeDismissButtonMarkup(id) {
    const label = esc(t("notice.dismiss"));
    return `<button type="button" class="btn btn-icon notice-dismiss" data-dismiss-notice="${esc(id)}" aria-label="${label}" title="${label}">${iconSvg("close")}</button>`;
  }

  function bindNoticeDismiss() {
    document.querySelectorAll("[data-dismiss-notice]").forEach((button) => {
      button.addEventListener("click", (event) => {
        const id = button.dataset.dismissNotice;
        const notice = button.closest(".notice-dismissable");
        if (!notice || notice.dataset.dismissing === "true") return;
        notice.dataset.dismissing = "true";
        // Keyboard activation has detail 0: move focus to a nearby control
        // instead of letting it fall back to <body>. Mouse clicks keep focus.
        const focusTarget =
          event.detail === 0
            ? document.querySelector(NOTICE_FOCUS_TARGETS[id] || "__none__")
            : null;
        Notices.dismissNotice(id, S.appVersion);
        const finish = () => {
          if (!notice.isConnected) return;
          notice.remove();
          if (focusTarget && document.contains(focusTarget)) focusTarget.focus();
        };
        const reducedMotion =
          window.matchMedia &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (reducedMotion) {
          finish();
          return;
        }
        let finished = false;
        const done = () => {
          if (finished) return;
          finished = true;
          finish();
        };
        notice.classList.add("notice-leaving");
        notice.addEventListener("transitionend", (transitionEvent) => {
          if (transitionEvent.target === notice) done();
        });
        setTimeout(done, 150);
      });
    });
  }

  function reorderArrowsIcon() {
    return `<svg class="macro-grip-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="miter" stroke-linecap="butt" aria-hidden="true" focusable="false"><path d="M7 3v16M2 14l5 5 5-5"/><path d="M17 21V5M12 10l5-5 5 5"/></svg>`;
  }

  function logoMarkup() {
    return `<img class="brand-logo" src="assets/logo.png" alt="Macrit" draggable="false" />`;
  }

  function brand(subtitle = t("app.subtitle")) {
    return `<div class="brand">
      ${logoMarkup()}
      <div class="brand-copy">
        <span class="brand-name">MACRIT</span>
        <span class="brand-subtitle">${esc(subtitle)}</span>
      </div>
    </div>`;
  }

  function activeProfile() {
    return S.profiles.find((p) => p.id === S.activeProfileId) || null;
  }

  function profileDisplayName() {
    return activeProfile()?.name || t("device.noProfile");
  }

  function refreshProfileUi() {
    if (String(location.hash || "").startsWith("#/editor")) {
      return;
    }
    if (isHomeRoute() && document.getElementById("home-screen")) {
      updateHome();
      return;
    }
    if (deviceView && deviceView.root && deviceView.root.isConnected) {
      refreshDeviceView();
      return;
    }
    render();
  }

  function keyboardSettings() {
    const profile = activeProfile();
    return {
      size: KEYBOARD_SIZES.some((item) => item.id === profile?.keyboardSize)
        ? profile.keyboardSize
        : DEFAULT_KEYBOARD_SIZE,
      layout: KEYBOARD_LAYOUTS.some((item) => item.id === profile?.keyboardLayout)
        ? profile.keyboardLayout
        : DEFAULT_KEYBOARD_LAYOUT,
    };
  }

  function macrosForCurrent() {
    return S.macros;
  }

  function macroById(id) {
    return S.macros.find((m) => m.id === id) || null;
  }

  function bindingFor(device, key) {
    return (
      S.bindings.find(
        (b) =>
          b.device === device &&
          b.buttonId === key &&
          b.profileId === S.activeProfileId,
      ) || null
    );
  }

  function bindingState(device, key) {
    const b = bindingFor(device, key);
    if (!b) return { kind: "default" };
    if (b.disabled) return { kind: "disabled", binding: b };
    const macro = macroById(b.macroId);
    if (!macro) return { kind: "default" };
    return { kind: "macro", binding: b, macro };
  }

  function statusLabel(device) {
    const activeBindings = S.bindings.filter(
      (b) => !b.disabled && b.macroId && b.device === device,
    ).length;
    return `${(activeProfile()?.name || t("status.profile")).toUpperCase()} • ${activeBindings} ${
      activeBindings === 1 ? t("status.buttonsActive.one") : t("status.buttonsActive.many")
    }`;
  }

  function keyLabel(id, layout = keyboardSettings().layout) {
    return KEYBOARD_LAYOUT_DATA.keyLabel(id, layout, t);
  }

  function keyFullLabel(id, layout = keyboardSettings().layout) {
    if (id === "PrintScreen") return t("key.printScreenFull");
    if (id === "AltLeft") return t("key.altFull");
    if (id === "AltRight") {
      return layout === "abnt2" || layout === "latinAmericanQwerty"
        ? keyLabel(id, layout)
        : t("key.altRightFull");
    }
    return keyLabel(id, layout);
  }

  function defaultPauseShortcut() {
    return PauseShortcut
      ? { ...PauseShortcut.DEFAULT }
      : { ctrl: true, alt: false, shift: true, key: "KeyM" };
  }

  function defaultRecordingShortcut() {
    return PauseShortcut && PauseShortcut.DEFAULT_RECORDING
      ? { ...PauseShortcut.DEFAULT_RECORDING }
      : { ctrl: true, alt: false, shift: true, key: "KeyG" };
  }

  function normalizeShortcutWith(value, fallback) {
    if (PauseShortcut) return PauseShortcut.normalize(value, fallback);
    const source = value && typeof value === "object" ? value : {};
    return {
      ctrl: source.ctrl === true,
      alt: source.alt === true,
      shift: source.shift === true,
      key: typeof source.key === "string" && source.key ? source.key : fallback.key,
    };
  }

  function normalizePauseShortcut(value) {
    return normalizeShortcutWith(value, defaultPauseShortcut());
  }

  function normalizeRecordingShortcut(value) {
    return normalizeShortcutWith(value, defaultRecordingShortcut());
  }

  function isDefaultPauseShortcut(value) {
    if (PauseShortcut) return PauseShortcut.isDefault(value, defaultPauseShortcut());
    const normalized = normalizePauseShortcut(value);
    const fallback = defaultPauseShortcut();
    return (
      normalized.ctrl === fallback.ctrl &&
      normalized.alt === fallback.alt &&
      normalized.shift === fallback.shift &&
      normalized.key === fallback.key
    );
  }

  function isDefaultRecordingShortcut(value) {
    if (PauseShortcut) return PauseShortcut.isDefault(value, defaultRecordingShortcut());
    const normalized = normalizeRecordingShortcut(value);
    const fallback = defaultRecordingShortcut();
    return (
      normalized.ctrl === fallback.ctrl &&
      normalized.alt === fallback.alt &&
      normalized.shift === fallback.shift &&
      normalized.key === fallback.key
    );
  }

  function shortcutKeyLabel(id) {
    if (!id) return "";
    if (PauseShortcut && PauseShortcut.isMouseButton(id)) return mouseKeyLabel(id);
    return keyLabel(id);
  }
  const pauseShortcutKeyLabel = shortcutKeyLabel;

  function formatShortcut(value, normalize) {
    const shortcut = normalize(value);
    if (PauseShortcut) return PauseShortcut.format(shortcut, shortcutKeyLabel);
    const parts = [];
    if (shortcut.ctrl) parts.push("Ctrl");
    if (shortcut.alt) parts.push("Alt");
    if (shortcut.shift) parts.push("Shift");
    if (shortcut.key) parts.push(shortcutKeyLabel(shortcut.key));
    return parts.join(" + ");
  }

  function shortcutPartsFor(value, normalize) {
    const shortcut = normalize(value);
    if (PauseShortcut) return PauseShortcut.parts(shortcut, shortcutKeyLabel);
    const parts = [];
    if (shortcut.ctrl) parts.push("Ctrl");
    if (shortcut.alt) parts.push("Alt");
    if (shortcut.shift) parts.push("Shift");
    if (shortcut.key) parts.push(shortcutKeyLabel(shortcut.key));
    return parts;
  }

  function formatPauseShortcut(value) {
    return formatShortcut(value, normalizePauseShortcut);
  }

  function formatRecordingShortcut(value) {
    return formatShortcut(value, normalizeRecordingShortcut);
  }

  function pauseShortcutParts(value) {
    return shortcutPartsFor(value, normalizePauseShortcut);
  }

  function recordingShortcutParts(value) {
    return shortcutPartsFor(value, normalizeRecordingShortcut);
  }

  function shortcutKeycapsMarkup(parts) {
    return parts
      .map(
        (part, index) =>
          `${index ? `<span class="shortcut-key-sep" aria-hidden="true">+</span>` : ""}<kbd class="shortcut-keycap">${esc(part)}</kbd>`,
      )
      .join("");
  }

  function pauseShortcutLabel() {
    return formatPauseShortcut(S.pauseShortcut);
  }

  function recordingShortcutLabel() {
    return formatRecordingShortcut(S.recordingShortcut);
  }

  function shortcutBlocksBindingValue(shortcut, normalize, device, buttonId) {
    const value = normalize(shortcut);
    if (PauseShortcut) return PauseShortcut.blocksBinding(value, device, buttonId);
    const shortcutDevice = /^M[1-5]$/.test(value.key) ? "mouse" : "keyboard";
    return shortcutDevice === device && value.key === buttonId;
  }

  function pauseShortcutBlocksBinding(device, buttonId) {
    return shortcutBlocksBindingValue(S.pauseShortcut, normalizePauseShortcut, device, buttonId);
  }

  function recordingShortcutBlocksBinding(device, buttonId) {
    return shortcutBlocksBindingValue(
      S.recordingShortcut,
      normalizeRecordingShortcut,
      device,
      buttonId,
    );
  }

  function shortcutBlockedBindingKind(device, buttonId) {
    if (pauseShortcutBlocksBinding(device, buttonId)) return "pause";
    if (recordingShortcutBlocksBinding(device, buttonId)) return "recording";
    return null;
  }

  function translateShortcutMessage(message) {
    if (!message) return "";
    const raw = typeof message === "string" ? message : message?.message || "";
    if (raw.startsWith("i18n:")) return t(raw.slice(5));
    if (
      raw.startsWith("pauseShortcut.") ||
      raw.startsWith("recordingShortcut.") ||
      raw.startsWith("error.") ||
      raw.startsWith("settings.")
    ) {
      return t(raw);
    }
    return raw || t("error.unexpected");
  }
  const translatePauseShortcutMessage = translateShortcutMessage;

  function refreshPauseShortcutLabels() {
    const shortcut = pauseShortcutLabel();
    document.querySelectorAll("#toggle-pause").forEach((button) => {
      setAttrIfChanged(button, "title", t("device.pauseTooltip", { shortcut }));
    });
    document.querySelectorAll(".step-delay-infinite").forEach((el) => {
      setAttrIfChanged(el, "title", t("editor.infiniteTooltip", { shortcut }));
    });
  }

  function hotkeyStatusFromBackend(status, normalize, errorKey) {
    if (status && status.failed && status.shortcut) {
      const shortcut = normalize(status.shortcut);
      return {
        failed: true,
        shortcut,
        error: status.error || errorKey,
        signature: `${shortcut.ctrl ? 1 : 0}${shortcut.alt ? 1 : 0}${shortcut.shift ? 1 : 0}:${shortcut.key}`,
      };
    }
    return { failed: false, shortcut: null, error: null, signature: "" };
  }

  const SHORTCUT_KINDS = {
    pause: {
      id: "pause",
      stateField: "pauseShortcut",
      statusField: "pauseHotkeyStatus",
      toastField: "pauseHotkeyToastSignature",
      normalize: normalizePauseShortcut,
      defaultShortcut: defaultPauseShortcut,
      isDefault: isDefaultPauseShortcut,
      format: formatPauseShortcut,
      parts: pauseShortcutParts,
      applyCommand: "apply_pause_shortcut",
      resetCommand: "reset_pause_shortcut",
      statusCommand: "pause_hotkey_status",
      errorKey: "pauseShortcut.errorRegisterFailed",
      savedKey: "settings.pauseShortcut.saved",
      resetSavedKey: "settings.pauseShortcut.resetSaved",
      confirmTitleKey: "settings.pauseShortcut.confirmTitle",
      conflictIntroKey: "pauseShortcut.conflictIntro",
    },
    recording: {
      id: "recording",
      stateField: "recordingShortcut",
      statusField: "recordingHotkeyStatus",
      toastField: "recordingHotkeyToastSignature",
      normalize: normalizeRecordingShortcut,
      defaultShortcut: defaultRecordingShortcut,
      isDefault: isDefaultRecordingShortcut,
      format: formatRecordingShortcut,
      parts: recordingShortcutParts,
      applyCommand: "apply_recording_shortcut",
      resetCommand: "reset_recording_shortcut",
      statusCommand: "recording_hotkey_status",
      errorKey: "recordingShortcut.errorRegisterFailed",
      savedKey: "settings.recordingShortcut.saved",
      resetSavedKey: "settings.recordingShortcut.resetSaved",
      confirmTitleKey: "settings.recordingShortcut.confirmTitle",
      conflictIntroKey: "recordingShortcut.conflictIntro",
    },
  };

  function pauseHotkeyFailureMessage(status) {
    return t(status.error || "pauseShortcut.errorRegisterFailed", {
      shortcut: formatPauseShortcut(status.shortcut),
    });
  }

  function recordingHotkeyFailureMessage(status) {
    return t(status.error || "recordingShortcut.errorRegisterFailed", {
      shortcut: formatRecordingShortcut(status.shortcut),
    });
  }

  function hotkeyFailureMessage(kind, status) {
    return kind === "recording"
      ? recordingHotkeyFailureMessage(status)
      : pauseHotkeyFailureMessage(status);
  }

  function applyHotkeyStatus(kind, status, toastOnFailure) {
    const meta = SHORTCUT_KINDS[kind];
    const next = hotkeyStatusFromBackend(status, meta.normalize, meta.errorKey);
    S[meta.statusField] = next;
    if (next.failed && toastOnFailure && next.signature !== S[meta.toastField]) {
      S[meta.toastField] = next.signature;
      toast(hotkeyFailureMessage(kind, next), "error");
    } else if (!next.failed) {
      S[meta.toastField] = "";
    }
    renderShortcutUi(kind);
  }

  function applyPauseHotkeyStatus(status, toastOnFailure) {
    applyHotkeyStatus("pause", status, toastOnFailure);
  }

  async function fetchHotkeyStatus(kind) {
    try {
      return await invoke(SHORTCUT_KINDS[kind].statusCommand);
    } catch {
      return null;
    }
  }

  async function fetchPauseHotkeyStatus() {
    return fetchHotkeyStatus("pause");
  }

  async function refreshHotkeyStatus(kind, options = {}) {
    const status = await fetchHotkeyStatus(kind);
    if (!status) return;
    applyHotkeyStatus(kind, status, Boolean(options.toastOnFailure));
  }

  async function refreshPauseHotkeyStatus(options = {}) {
    await refreshHotkeyStatus("pause", options);
  }

  function scheduleHotkeyStatusRefresh(kind, attempts = 6) {
    const check = async (remaining) => {
      const status = await fetchHotkeyStatus(kind);
      if (!status) return;
      if (status.failed) {
        applyHotkeyStatus(kind, status, true);
        return;
      }
      if (remaining > 1) {
        setTimeout(() => check(remaining - 1), 50);
        return;
      }
      applyHotkeyStatus(kind, status, false);
    };
    setTimeout(() => check(attempts), 50);
  }

  function schedulePauseHotkeyStatusRefresh(attempts = 6) {
    scheduleHotkeyStatusRefresh("pause", attempts);
  }

  function basename(path) {
    if (!path) return "";
    const parts = String(path).split(/[\\/]/);
    return parts[parts.length - 1] || path;
  }

  function truncateMiddle(value, max = 54) {
    const text = String(value || "");
    if (text.length <= max) return text;
    const side = Math.floor((max - 1) / 2);
    return `${text.slice(0, side)}…${text.slice(-side)}`;
  }

  function deviceFromHash(hash) {
    if (!String(hash || "").startsWith("#/device/")) return null;
    return hash.endsWith("keyboard") ? "keyboard" : "mouse";
  }

  function promptCreateProfileForDevice(device) {
    if (isAnyModalOpen()) return;
    openProfileDialog({
      afterCreate: () => nav(`#/device/${device}`),
    });
  }

  function redirectHomeWithoutProfile(targetDevice = null) {
    if (location.hash !== "#/home") {
      try {
        history.replaceState(null, "", "#/home");
      } catch {
        location.hash = "#/home";
        return;
      }
    }
    if (document.getElementById("home-screen")) updateHome();
    else renderHome();
    if (targetDevice) promptCreateProfileForDevice(targetDevice);
    else openProfileDialog();
  }

  function nav(hash) {
    if (S.profiles.length === 0) {
      const device = deviceFromHash(hash);
      if (device) {
        promptCreateProfileForDevice(device);
        return;
      }
      if (String(hash).startsWith("#/editor")) {
        redirectHomeWithoutProfile();
        return;
      }
    }
    if (location.hash === hash) {
      render();
    } else {
      location.hash = hash;
      syncAutoSwitchBlocked();
    }
  }

  function translateBackendError(message) {
    // The backend sends stable codes for storage failures so they follow the
    // selected interface language instead of appearing only in Portuguese.
    if (typeof message === "string" && message.startsWith("i18n:")) {
      return t(message.slice(5));
    }
    return message;
  }

  async function api(command, args = {}) {
    try {
      return await invoke(command, args);
    } catch (error) {
      const raw = typeof error === "string" ? error : error?.message || t("error.unexpected");
      toast(translateBackendError(raw), "error");
      throw error;
    }
  }

  function openExternalUrl(url) {
    const opener = tauri.opener;
    if (opener && typeof opener.openUrl === "function") {
      opener.openUrl(url).catch(() => {});
      return;
    }
    invoke("plugin:opener|open_url", { url }).catch(() => {});
  }

  function normalizedVersion(version) {
    return String(version ?? "").trim().replace(/^v/i, "");
  }

  function versionLabel(version) {
    const clean = normalizedVersion(version);
    return clean ? `v${clean}` : "—";
  }

  function releaseUrl(version) {
    const clean = normalizedVersion(version);
    return clean ? `${GITHUB_REPO_URL}/releases/tag/v${clean}` : GITHUB_REPO_URL;
  }

  function bugReportUrl() {
    return `${GITHUB_REPO_URL}/issues/new`;
  }

  function hideToastPopover() {
    if (!toastRoot || typeof toastRoot.hidePopover !== "function") return;
    try {
      if (toastRoot.matches(":popover-open")) toastRoot.hidePopover();
    } catch {
      /* popover indisponível */
    }
  }

  // Keeps the live toast stack above whatever is currently in the top layer
  // (a <dialog> opened with showModal()), moving it to the top when needed.
  function raiseToastRoot() {
    if (!toastRoot || typeof toastRoot.showPopover !== "function") return;
    try {
      if (toastRoot.matches(":popover-open")) toastRoot.hidePopover();
      toastRoot.showPopover();
    } catch {
      try {
        toastRoot.removeAttribute("popover");
      } catch {
        /* sem suporte a popover */
      }
    }
  }

  function closeOpenMenus() {
    document.querySelectorAll(".menu").forEach((menu) => {
      menu.hidden = true;
    });
    document.querySelectorAll('.menu-wrap [aria-expanded="true"]').forEach((button) => {
      button.setAttribute("aria-expanded", "false");
    });
  }

  function toast(message, type = "success") {
    const el = document.createElement("div");
    el.className = `toast ${type === "error" ? "error" : ""}`;
    el.innerHTML = `${icon(type === "error" ? "error" : "check_circle")}<span>${esc(message)}</span>`;
    toastRoot.appendChild(el);
    raiseToastRoot();
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 160ms ease-out";
      setTimeout(() => {
        el.remove();
        if (!toastRoot.childElementCount) hideToastPopover();
      }, 180);
    }, 3200);
  }

  function themeById(id) {
    return THEMES.find((theme) => theme.id === id) || THEMES[0];
  }

  function readStoredTheme() {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (THEMES.some((theme) => theme.id === saved)) return saved;
    } catch {
      /* localStorage indisponível */
    }
    return "default";
  }

  function applyTheme(id, persist = true) {
    const theme = themeById(id);
    S.theme = theme.id;
    document.documentElement.setAttribute("data-theme", theme.id);
    const scheme = LIGHT_THEMES.includes(theme.id) ? "light" : "dark";
    document.documentElement.style.colorScheme = scheme;
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) meta.setAttribute("content", scheme);
    document
      .querySelectorAll("[data-theme-current-preview]")
      .forEach((el) => el.setAttribute("data-theme", theme.id));
    document
      .querySelectorAll("[data-theme-name]")
      .forEach((el) => (el.textContent = themeLabel(theme)));
    document.querySelectorAll("[data-theme-id]").forEach((btn) => {
      const active = btn.dataset.themeId === theme.id;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });
    if (!persist) return;
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme.id);
    } catch {
      /* localStorage indisponível */
    }
  }

  function settingsButtonMarkup() {
    return `<button type="button" class="btn btn-icon" id="open-settings" title="${esc(t("settings.open"))}" aria-label="${esc(t("settings.open"))}" aria-haspopup="dialog">
      ${icon("settings")}
    </button>`;
  }

  function shortcutSettingCardMarkup(kind) {
    const meta = SHORTCUT_KINDS[kind];
    const prefix = kind === "pause" ? "pause" : "recording";
    const shortcut = meta.normalize(S[meta.stateField]);
    const isDefault = meta.isDefault(shortcut);
    const valueLabel = meta.format(shortcut);
    return `<div class="settings-shortcut-item" data-shortcut-item="${kind}">
      <div class="settings-shortcut-card">
        <div class="settings-shortcut-copy">
          <span class="settings-toggle-title">${esc(t(`settings.${kind === "pause" ? "pauseShortcut" : "recordingShortcut"}.title`))}</span>
          <span class="settings-toggle-desc">${esc(t(`settings.${kind === "pause" ? "pauseShortcut" : "recordingShortcut"}.desc`))}</span>
        </div>
        <div class="settings-shortcut-row">
          <div class="settings-shortcut-value" id="${prefix}-shortcut-value" aria-label="${esc(valueLabel)}">${shortcutKeycapsMarkup(meta.parts(shortcut))}</div>
          <div class="settings-shortcut-actions">
            <button type="button" class="btn btn-sm" id="${prefix}-shortcut-change" data-shortcut-cancel="${kind}">${esc(t(`settings.${kind === "pause" ? "pauseShortcut" : "recordingShortcut"}.change`))}</button>
            <button type="button" class="btn btn-sm btn-ghost" id="${prefix}-shortcut-reset" ${isDefault ? "hidden" : ""}>${esc(t(`settings.${kind === "pause" ? "pauseShortcut" : "recordingShortcut"}.reset`))}</button>
          </div>
        </div>
      </div>
      <div class="settings-shortcut-feedback" id="${prefix}-shortcut-feedback" aria-live="polite" hidden></div>
    </div>`;
  }

  function pauseShortcutSettingMarkup() {
    return shortcutSettingCardMarkup("pause");
  }

  function recordingShortcutSettingMarkup() {
    return shortcutSettingCardMarkup("recording");
  }

  function shortcutsSettingMarkup() {
    return `<section class="settings-block" id="settings-shortcuts-section">
      <h3 class="settings-block-title">${esc(t("settings.shortcuts"))}</h3>
      ${pauseShortcutSettingMarkup()}
      ${recordingShortcutSettingMarkup()}
    </section>`;
  }

  const SETTINGS_AREAS = [
    { id: "appearance", labelKey: "settings.appearance", icon: "appearance" },
    { id: "general", labelKey: "settings.general", icon: "general" },
    { id: "shortcutSound", labelKey: "settings.shortcutsAndSounds", icon: "shortcutSound" },
  ];
  let settingsArea = "appearance";

  const SOUND_DEFAULT_VOLUME = 50;
  let soundSaveTimer = null;
  const soundTestTimers = { pause: null, macro: null, profile: null, recording: null };
  const soundTestIndices = { pause: 0, macro: 0, profile: 0, recording: 0 };

  // As linhas independentes de Notificações usam o mesmo componente.
  const SOUND_LINES = [
    {
      id: "pause",
      titleKey: "settings.sound.pause.title",
      descKey: "settings.sound.pause.desc",
      volumeField: "soundVolume",
      lastField: "soundLastVolume",
      testKinds: ["resume", "pause"],
      testMs: 600,
    },
    {
      id: "macro",
      titleKey: "settings.sound.macro.title",
      descKey: "settings.sound.macro.desc",
      volumeField: "macroSoundVolume",
      lastField: "macroSoundLastVolume",
      testKinds: ["macro_activate", "macro_deactivate"],
      testMs: 450,
    },
    {
      id: "profile",
      titleKey: "settings.sound.profile.title",
      descKey: "settings.sound.profile.desc",
      volumeField: "profileSoundVolume",
      lastField: "profileSoundLastVolume",
      testKinds: ["profile_switch"],
      testMs: 450,
    },
    {
      id: "recording",
      titleKey: "settings.sound.recording.title",
      descKey: "settings.sound.recording.desc",
      volumeField: "recordingSoundVolume",
      lastField: "recordingSoundLastVolume",
      testKinds: ["recording_start", "recording_stop"],
      testMs: 450,
    },
  ];

  function normalizeSoundVolume(value) {
    const n = Number(value);
    return Number.isInteger(n) && n >= 0 && n <= 100 ? n : SOUND_DEFAULT_VOLUME;
  }

  function normalizeSoundLastVolume(value) {
    const n = Number(value);
    return Number.isInteger(n) && n >= 1 && n <= 100 ? n : SOUND_DEFAULT_VOLUME;
  }

  function soundLineMarkup(line) {
    const volume = normalizeSoundVolume(S[line.volumeField]);
    const muted = volume === 0;
    const muteLabel = t(muted ? "settings.sound.unmute" : "settings.sound.mute");
    const id = (suffix) => `sound-${line.id}-${suffix}`;
    return `<div class="settings-sound-line" data-sound-line="${line.id}">
      <div class="settings-shortcut-copy">
        <span class="settings-toggle-title">${esc(t(line.titleKey))}</span>
        <span class="settings-toggle-desc">${esc(t(line.descKey))}</span>
      </div>
      <div class="settings-sound-row">
        <button type="button" class="btn btn-icon settings-sound-mute${muted ? " is-muted" : ""}" id="${id("mute")}" aria-label="${esc(muteLabel)}" aria-pressed="${muted ? "true" : "false"}" title="${esc(muteLabel)}">${icon(muted ? "volume_off" : "volume_up")}</button>
        <input type="range" class="settings-sound-range" id="${id("volume")}" min="0" max="100" step="1" value="${volume}" aria-label="${esc(t("settings.sound.volume"))}" aria-valuetext="${volume}%">
        <span class="settings-sound-value" id="${id("volume-value")}" aria-hidden="true">${volume}%</span>
        <button type="button" class="btn btn-icon settings-sound-test" id="${id("test")}" ${muted ? "disabled" : ""} title="${esc(muted ? t("settings.sound.testDisabledZero") : t("settings.sound.test"))}" aria-label="${esc(t("settings.sound.test"))}">${iconSvg("play")}</button>
      </div>
    </div>`;
  }

  function soundSettingMarkup() {
    return `<section class="settings-block" id="settings-sound-section">
      <h3 class="settings-block-title">${esc(t("settings.notification"))}</h3>
      <div class="settings-sound-list">${SOUND_LINES.map(soundLineMarkup).join("")}</div>
    </section>`;
  }

  function saveSoundSettings() {
    if (soundSaveTimer !== null) {
      clearTimeout(soundSaveTimer);
      soundSaveTimer = null;
    }
    return invoke("set_sound_settings", {
      soundVolume: S.soundVolume,
      soundLastVolume: S.soundLastVolume,
      macroSoundVolume: S.macroSoundVolume,
      macroSoundLastVolume: S.macroSoundLastVolume,
      profileSoundVolume: S.profileSoundVolume,
      profileSoundLastVolume: S.profileSoundLastVolume,
      recordingSoundVolume: S.recordingSoundVolume,
      recordingSoundLastVolume: S.recordingSoundLastVolume,
    }).catch(() => {});
  }

  function scheduleSoundSave() {
    if (soundSaveTimer !== null) clearTimeout(soundSaveTimer);
    soundSaveTimer = setTimeout(() => {
      soundSaveTimer = null;
      saveSoundSettings();
    }, 150);
  }

  function syncSoundControls(modal) {
    SOUND_LINES.forEach((line) => {
      const volume = normalizeSoundVolume(S[line.volumeField]);
      const muted = volume === 0;
      const id = (suffix) => `#sound-${line.id}-${suffix}`;
      const range = modal.querySelector(id("volume"));
      if (range) {
        if (Number(range.value) !== volume) range.value = String(volume);
        range.setAttribute("aria-valuetext", `${volume}%`);
      }
      const value = modal.querySelector(id("volume-value"));
      if (value) value.textContent = `${volume}%`;
      const mute = modal.querySelector(id("mute"));
      if (mute) {
        const label = t(muted ? "settings.sound.unmute" : "settings.sound.mute");
        mute.setAttribute("aria-label", label);
        mute.setAttribute("title", label);
        mute.setAttribute("aria-pressed", muted ? "true" : "false");
        mute.classList.toggle("is-muted", muted);
        mute.innerHTML = icon(muted ? "volume_off" : "volume_up");
      }
      const test = modal.querySelector(id("test"));
      if (test) {
        const playing = soundTestTimers[line.id] !== null;
        test.disabled = muted || playing;
        test.setAttribute(
          "title",
          muted
            ? t("settings.sound.testDisabledZero")
            : playing
              ? t("settings.sound.testPlaying")
              : t("settings.sound.test"),
        );
      }
    });
  }

  function applySoundVolume(modal, line, volume, { persist = "debounce" } = {}) {
    const next = normalizeSoundVolume(volume);
    S[line.volumeField] = next;
    if (next > 0) S[line.lastField] = next;
    syncSoundControls(modal);
    if (persist === "now") saveSoundSettings();
    else if (persist === "debounce") scheduleSoundSave();
  }

  function bindSoundSettings(modal) {
    SOUND_LINES.forEach((line) => {
      const id = (suffix) => `#sound-${line.id}-${suffix}`;
      const range = modal.querySelector(id("volume"));
      const mute = modal.querySelector(id("mute"));
      const test = modal.querySelector(id("test"));
      if (range) {
        range.addEventListener("input", () => {
          // Arrastar aplica na hora, sem tocar som.
          applySoundVolume(modal, line, Number(range.value), { persist: "debounce" });
        });
      }
      if (mute) {
        mute.addEventListener("click", () => {
          if (S[line.volumeField] > 0) {
            S[line.lastField] = S[line.volumeField];
            applySoundVolume(modal, line, 0, { persist: "now" });
          } else {
            applySoundVolume(modal, line, normalizeSoundLastVolume(S[line.lastField]), {
              persist: "now",
            });
          }
        });
      }
      if (test) {
        test.addEventListener("click", () => {
          if (S[line.volumeField] === 0 || soundTestTimers[line.id] !== null) return;
          const index = soundTestIndices[line.id];
          const kind = line.testKinds[index];
          soundTestIndices[line.id] = (index + 1) % line.testKinds.length;
          syncSoundControls(modal);
          soundTestTimers[line.id] = setTimeout(() => {
            soundTestTimers[line.id] = null;
            if (modal.isConnected) syncSoundControls(modal);
          }, line.testMs);
          invoke("test_sound", { kind }).catch(() => {});
          syncSoundControls(modal);
        });
      }
    });
  }

  function cleanupSoundUiOnClose() {
    SOUND_LINES.forEach((line) => {
      if (soundTestTimers[line.id] !== null) {
        clearTimeout(soundTestTimers[line.id]);
        soundTestTimers[line.id] = null;
      }
      soundTestIndices[line.id] = 0;
    });
    if (soundSaveTimer !== null) saveSoundSettings();
  }

  function settingsBodyMarkup() {
    const panel = (area, content) => `<div class="settings-area-panel" id="settings-panel-${area.id}" role="tabpanel" aria-labelledby="settings-tab-${area.id}" data-settings-panel="${area.id}"${area.id === settingsArea ? "" : " hidden"}>${content}</div>`;
    return `<div class="settings-panel" id="settings-panels">
      ${panel(SETTINGS_AREAS[0], appearanceSettingsMarkup())}
      ${panel(SETTINGS_AREAS[1], generalSettingsMarkup())}
      ${panel(SETTINGS_AREAS[2], shortcutsSettingMarkup() + soundSettingMarkup())}
    </div>`;
  }

  function appearanceSettingsMarkup() {
    const activeTheme = themeById(S.theme);
    const themeOptions = THEMES.map((theme) => {
      const active = theme.id === activeTheme.id;
      const label = themeLabel(theme);
      return `<button type="button" class="settings-theme-tile${active ? " active" : ""}" data-theme-id="${theme.id}" aria-pressed="${active ? "true" : "false"}" title="${esc(label)}">
        <span class="settings-theme-swatch" data-theme="${theme.id}" aria-hidden="true"><span class="settings-theme-swatch-bar"></span></span>
        <span class="theme-name">${esc(label)}</span>
      </button>`;
    }).join("");

    const activeLanguage = languageById(S.language);
    const languageOptions = SUPPORTED_LANGUAGES.map(
      (language) => `<button type="button" class="settings-segment${language.id === activeLanguage.id ? " active" : ""}" data-language-id="${language.id}" aria-pressed="${language.id === activeLanguage.id ? "true" : "false"}">${esc(language.native)}</button>`,
    ).join("");

    return `<section class="settings-block" id="settings-appearance-section">
        <div class="settings-theme-grid">${themeOptions}</div>
      </section>
      <section class="settings-block" id="settings-language-section">
        <h3 class="settings-block-title">${esc(t("settings.language"))}</h3>
        <div class="settings-segmented" role="group" aria-label="${esc(t("settings.language"))}">${languageOptions}</div>
      </section>`;
  }

  function generalSettingsMarkup() {
    const toggle = (key, titleKey, descKey, enabled) => `<div class="settings-toggle">
      <div class="settings-toggle-copy">
        <span class="settings-toggle-title">${esc(t(titleKey))}</span>
        <span class="settings-toggle-desc">${esc(t(descKey))}</span>
      </div>
      <button type="button" class="switch" role="switch" aria-checked="${enabled ? "true" : "false"}" data-setting-toggle="${key}" aria-label="${esc(t(titleKey))}"></button>
    </div>`;
    return `<section class="settings-block" id="settings-general-section">
      <div class="settings-toggle-list">
        ${toggle("autoSwitchProfiles", "settings.autoSwitchProfiles.title", "settings.autoSwitchProfiles.desc", S.autoSwitchProfiles)}
        ${toggle("startWithWindows", "settings.startWithWindows.title", "settings.startWithWindows.desc", S.startWithWindows)}
        ${toggle("closeToTray", "settings.closeToTray.title", "settings.closeToTray.desc", S.closeToTray)}
        <div class="settings-toggle settings-action-row">
          <div class="settings-toggle-copy">
            <span class="settings-toggle-title">${esc(t("settings.openDataFolder.title"))}</span>
            <span class="settings-toggle-desc">${esc(t("settings.openDataFolder.desc"))}</span>
          </div>
          <button type="button" class="btn btn-sm" id="settings-open-data-folder" title="${esc(t("settings.openDataFolder.title"))}">
            ${iconSvg("folder_open")}<span>${esc(t("settings.openDataFolder.open"))}</span>
          </button>
        </div>
      </div>
    </section>`;
  }

  function settingsNavMarkup(activeId) {
    return SETTINGS_AREAS.map((area) => {
      const active = area.id === activeId;
      return `<button type="button" class="settings-nav-item" role="tab" id="settings-tab-${area.id}" data-settings-area="${area.id}" aria-selected="${active ? "true" : "false"}" aria-controls="settings-panel-${area.id}" tabindex="${active ? "0" : "-1"}">${iconSvg(area.icon)}<span>${esc(t(area.labelKey))}</span></button>`;
    }).join("");
  }

  function setSettingsArea(areaId, modal = modalRoot.querySelector(".modal.settings-modal"), { focusTab = false } = {}) {
    const next = SETTINGS_AREAS.find((area) => area.id === areaId);
    if (!next || !modal) return;
    if (activeShortcutCaptureKind()) cancelActiveShortcutCaptureFromUi();
    settingsArea = next.id;
    modal.querySelectorAll("[data-settings-area]").forEach((tab) => {
      const active = tab.dataset.settingsArea === next.id;
      tab.setAttribute("aria-selected", active ? "true" : "false");
      tab.tabIndex = active ? 0 : -1;
      if (active && focusTab) tab.focus({ preventScroll: true });
    });
    modal.querySelectorAll("[data-settings-panel]").forEach((panel) => {
      panel.hidden = panel.dataset.settingsPanel !== next.id;
    });
    const title = modal.querySelector("#settings-area-title");
    if (title) title.textContent = t(next.labelKey);
    const panels = modal.querySelector("#settings-panels");
    if (panels) panels.scrollTop = 0;
  }

  function bindSettingsNav(modal) {
    const nav = modal.querySelector(".settings-nav");
    if (!nav) return;
    nav.addEventListener("keydown", (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const current = event.target.closest("[data-settings-area]");
      if (!current) return;
      const tabs = Array.from(nav.querySelectorAll("[data-settings-area]"));
      const index = tabs.indexOf(current);
      if (index < 0) return;
      let next = null;
      if (event.key === "ArrowDown" || event.key === "ArrowRight") {
        next = tabs[(index + 1) % tabs.length];
      } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
        next = tabs[(index - 1 + tabs.length) % tabs.length];
      } else if (event.key === "Home") {
        next = tabs[0];
      } else if (event.key === "End") {
        next = tabs[tabs.length - 1];
      }
      if (!next) return;
      event.preventDefault();
      setSettingsArea(next.dataset.settingsArea, modal, { focusTab: true });
    });
    nav.querySelectorAll("[data-settings-area]").forEach((tab) => {
      tab.addEventListener("click", () => setSettingsArea(tab.dataset.settingsArea, modal));
    });
  }

  function presentModalDialog(dialog) {
    if (!dialog) return;
    closeOpenMenus();
    cancelActiveViewTransition();
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      closeDialog();
    });
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) closeDialog();
    });
    if (typeof dialog.showModal === "function") {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {
          dialog.setAttribute("open", "");
        }
      }
    } else {
      dialog.setAttribute("open", "");
    }
    if (toastRoot.childElementCount) raiseToastRoot();
    syncAutoSwitchBlocked();
  }

  function openSettingsDialog() {
    stopShortcutPolling();
    cleanupSoundUiOnClose();
    resetPauseShortcutUi();
    resetRecordingShortcutUi();
    settingsArea = "appearance";
    dialogReturnFocus = document.activeElement;
    cancelActiveViewTransition();
    modalRoot.dataset.keepMenus = "false";
    const activeArea = SETTINGS_AREAS.find((area) => area.id === settingsArea) || SETTINGS_AREAS[0];
    modalRoot.innerHTML = `<dialog class="modal-backdrop" data-backdrop>
      <div class="modal settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <div class="settings-layout">
          <aside class="settings-sidebar">
            <h2 class="settings-sidebar-title" id="settings-title">${esc(t("settings.title"))}</h2>
            <div class="settings-nav" role="tablist" aria-orientation="vertical" aria-label="${esc(t("settings.title"))}">${settingsNavMarkup(settingsArea)}</div>
            <div class="settings-version-bar">
              <button type="button" class="settings-coffee" id="settings-buy-coffee" title="${esc(t("settings.support.tooltip"))}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 10h1.5a2.5 2.5 0 0 1 0 5H17M7.5 3v3M10.5 2v4M13.5 3v3"/></svg>
                <span class="settings-coffee-label">Buy Me a Coffee</span>
              </button>
              <div class="settings-version-links">
                <button type="button" class="settings-version-row" id="settings-version-link" title="${esc(t("settings.version.tooltip"))}" aria-label="${esc(t("settings.version.tooltip"))}">
                  <span class="settings-version-value">${esc(versionLabel(S.appVersion))}</span>
                  <span class="material-symbols-outlined settings-version-icon" aria-hidden="true">open_in_new</span>
                </button>
                <span class="settings-version-divider" aria-hidden="true"></span>
                <button type="button" class="settings-version-row settings-report-bug" id="settings-report-bug" aria-label="${esc(t("settings.reportBug"))}">
                  ${iconSvg("bug", "settings-report-bug-icon")}
                  <span class="settings-report-bug-label">${esc(t("settings.reportBug"))}</span>
                </button>
              </div>
            </div>
          </aside>
          <section class="settings-main" aria-labelledby="settings-area-title">
            <div class="settings-main-head">
              <h2 class="settings-area-title" id="settings-area-title">${esc(t(activeArea.labelKey))}</h2>
              <button type="button" class="icon-btn modal-close settings-close" data-close-dialog aria-label="${esc(t("common.close"))}" title="${esc(t("common.close"))}">
                ${iconSvg("close")}
              </button>
            </div>
            ${settingsBodyMarkup()}
          </section>
        </div>
      </div>
    </dialog>`;
    const settingsDialogEl = modalRoot.querySelector("dialog[data-backdrop]");
    presentModalDialog(settingsDialogEl);
    modalRoot.querySelectorAll("[data-close-dialog]").forEach((el) => el.addEventListener("click", closeDialog));
    const modal = modalRoot.querySelector(".modal.settings-modal");
    bindSettingsDialog(modal);
    refreshPauseHotkeyStatus({ toastOnFailure: false });
    refreshHotkeyStatus("recording", { toastOnFailure: false });
    const activeTab = modal.querySelector('[data-settings-area][aria-selected="true"]');
    if (activeTab) activeTab.focus({ preventScroll: true });
  }

  function bindSettingsButton() {
    const button = document.getElementById("open-settings");
    if (button) button.addEventListener("click", openSettingsDialog);
  }

  function bindSettingsDialog(modal) {
    bindSettingsNav(modal);
    modal.querySelectorAll("[data-theme-id]").forEach((option) => {
      option.addEventListener("click", () => {
        const theme = themeById(option.dataset.themeId);
        applyTheme(theme.id);
        toast(t("theme.applied", { name: themeLabel(theme) }));
      });
    });
    modal.querySelectorAll("[data-language-id]").forEach((option) => {
      option.addEventListener("click", () => applyLanguage(option.dataset.languageId));
    });
    modal.querySelectorAll("[data-setting-toggle]").forEach((button) => {
      button.addEventListener("click", () => toggleSystemSetting(button.dataset.settingToggle));
    });
    const openDataFolder = modal.querySelector("#settings-open-data-folder");
    if (openDataFolder) {
      openDataFolder.addEventListener("click", async () => {
        try {
          await api("open_data_folder");
          toast(t("settings.openDataFolder.opened"));
        } catch {
          /* toast já exibido */
        }
      });
    }
    const versionLink = modal.querySelector("#settings-version-link");
    if (versionLink) {
      versionLink.addEventListener("click", () => {
        if (!normalizedVersion(S.appVersion)) return;
        openExternalUrl(releaseUrl(S.appVersion));
      });
    }
    const reportBug = modal.querySelector("#settings-report-bug");
    if (reportBug) {
      reportBug.addEventListener("click", () => {
        openExternalUrl(bugReportUrl());
      });
    }
    const buyCoffee = modal.querySelector("#settings-buy-coffee");
    if (buyCoffee) {
      buyCoffee.addEventListener("click", () => {
        openExternalUrl(BUY_ME_A_COFFEE_URL);
      });
    }
    bindPauseShortcutSettings(modal);
    bindSoundSettings(modal);
  }

  function getShortcutUi(kind) {
    return kind === "recording" ? recordingShortcutUi : pauseShortcutUi;
  }

  function setShortcutUi(kind, value) {
    if (kind === "recording") recordingShortcutUi = value;
    else pauseShortcutUi = value;
  }

  function resetShortcutUi(kind) {
    setShortcutUi(kind, emptyShortcutUi());
  }

  function resetPauseShortcutUi() {
    resetShortcutUi("pause");
  }

  function resetRecordingShortcutUi() {
    resetShortcutUi("recording");
  }

  function activeShortcutCaptureKind() {
    if (pauseShortcutUi.mode === "capturing") return "pause";
    if (recordingShortcutUi.mode === "capturing") return "recording";
    return null;
  }

  function stopShortcutPolling() {
    pauseShortcutUiToken += 1;
    if (pauseShortcutCaptureTimer !== null) {
      clearTimeout(pauseShortcutCaptureTimer);
      pauseShortcutCaptureTimer = null;
    }
  }
  const stopPauseShortcutPolling = stopShortcutPolling;

  function cleanupShortcutUiOnClose() {
    const capturingKind = activeShortcutCaptureKind();
    stopShortcutPolling();
    resetPauseShortcutUi();
    resetRecordingShortcutUi();
    if (capturingKind) {
      invoke("cancel_pause_shortcut_capture").catch(() => {});
    }
  }
  const cleanupPauseShortcutUiOnClose = cleanupShortcutUiOnClose;

  function bindShortcutKindSettings(modal, kind) {
    const meta = SHORTCUT_KINDS[kind];
    const prefix = kind === "pause" ? "pause" : "recording";
    const change = modal.querySelector(`#${prefix}-shortcut-change`);
    if (change) {
      change.addEventListener("click", () => {
        if (getShortcutUi(kind).mode === "capturing") cancelActiveShortcutCaptureFromUi();
        else startShortcutCapture(kind);
      });
    }
    const reset = modal.querySelector(`#${prefix}-shortcut-reset`);
    if (reset) reset.addEventListener("click", () => resetShortcut(kind));
    const feedback = modal.querySelector(`#${prefix}-shortcut-feedback`);
    if (feedback) {
      feedback.addEventListener("click", (event) => {
        const button = event.target.closest("[data-shortcut-action]");
        if (!button) return;
        if (button.dataset.shortcutAction === "confirm") confirmShortcut(kind);
        else if (button.dataset.shortcutAction === "cancel") cancelShortcutConfirmation(kind);
      });
    }
    void meta;
  }

  function bindShortcutSettings(modal) {
    stopShortcutPolling();
    resetPauseShortcutUi();
    resetRecordingShortcutUi();
    renderShortcutUi("pause");
    renderShortcutUi("recording");
    bindShortcutKindSettings(modal, "pause");
    bindShortcutKindSettings(modal, "recording");
  }

  function bindPauseShortcutSettings(modal) {
    bindShortcutSettings(modal);
  }

  function shortcutConfirmationMarkup(kind) {
    const meta = SHORTCUT_KINDS[kind];
    const ui = getShortcutUi(kind);
    const warningItems = (ui.warnings || []).map((code) => `<li>${esc(t(code))}</li>`).join("");
    const conflictItems = (ui.conflicts || [])
      .map((conflict) =>
        `<li>${esc(
          t("pauseShortcut.conflictLine", {
            profile: conflict.profileName,
            macro: conflict.macroName,
          }),
        )}</li>`,
      )
      .join("");
    const title = esc(t(meta.confirmTitleKey));
    return `<div class="settings-shortcut-confirm" role="group" aria-label="${title}">
      <span class="settings-shortcut-confirm-title">${title}</span>
      ${warningItems ? `<ul class="settings-shortcut-warning-list">${warningItems}</ul>` : ""}
      ${conflictItems ? `<p class="settings-shortcut-conflict-intro">${esc(t(meta.conflictIntroKey))}</p><ul class="settings-shortcut-warning-list">${conflictItems}</ul>` : ""}
      <div class="settings-shortcut-confirm-actions">
        <button type="button" class="btn btn-sm btn-secondary" data-shortcut-action="cancel">${esc(t("common.cancel"))}</button>
        <button type="button" class="btn btn-sm btn-primary" data-shortcut-action="confirm">${esc(t("common.confirm"))}</button>
      </div>
    </div>`;
  }

  function renderShortcutUi(kind) {
    const meta = SHORTCUT_KINDS[kind];
    const prefix = kind === "pause" ? "pause" : "recording";
    const ui = getShortcutUi(kind);
    const valueEl = document.getElementById(`${prefix}-shortcut-value`);
    if (!valueEl) return;
    const shortcut = meta.normalize(S[meta.stateField]);
    const mode = ui.mode;
    const capturing = mode === "capturing";
    const busy = mode === "busy";
    const confirming = mode === "confirm";
    const pressedParts =
      capturing && PauseShortcut
        ? PauseShortcut.pressedParts(ui.pressed, shortcutKeyLabel)
        : [];
    const valueHtml = capturing
      ? `<span class="shortcut-capture-hint">${esc(t(`settings.${kind === "pause" ? "pauseShortcut" : "recordingShortcut"}.capturing`))}</span>
         <span class="shortcut-capture-pressed">${pressedParts.length ? shortcutKeycapsMarkup(pressedParts) : `<span class="shortcut-capture-empty">…</span>`}</span>`
      : shortcutKeycapsMarkup(meta.parts(shortcut));
    const valueSignature = `${capturing ? "capture" : "idle"}:${valueHtml}`;
    valueEl.classList.toggle("is-capturing", capturing);
    if (valueEl.dataset.shortcutHtml !== valueSignature) {
      valueEl.dataset.shortcutHtml = valueSignature;
      valueEl.innerHTML = valueHtml;
    }
    const capturingLabel = t(`settings.${kind === "pause" ? "pauseShortcut" : "recordingShortcut"}.capturing`);
    const valueLabel = capturing
      ? `${capturingLabel} ${pressedParts.join(" + ")}`.trim()
      : meta.format(shortcut);
    setAttrIfChanged(valueEl, "aria-label", valueLabel);
    if (capturing) setAttrIfChanged(valueEl, "role", "status");
    else valueEl.removeAttribute("role");
    const change = document.getElementById(`${prefix}-shortcut-change`);
    const reset = document.getElementById(`${prefix}-shortcut-reset`);
    if (change) {
      change.disabled = busy || confirming;
      setTextIfChanged(
        change,
        t(capturing ? "common.cancel" : `settings.${kind === "pause" ? "pauseShortcut" : "recordingShortcut"}.change`),
      );
      setAttrIfChanged(change, "aria-pressed", capturing ? "true" : "false");
    }
    if (reset) {
      reset.disabled = capturing || busy || confirming || meta.isDefault(shortcut);
      reset.hidden = meta.isDefault(shortcut);
    }
    const feedback = document.getElementById(`${prefix}-shortcut-feedback`);
    if (!feedback) return;
    let html = "";
    if (confirming) {
      html = shortcutConfirmationMarkup(kind);
    } else if (!busy && ui.error) {
      html = `<p class="shortcut-inline-error" role="alert">${esc(translateShortcutMessage(ui.error))}</p>`;
    } else if (!busy && S[meta.statusField]?.failed) {
      html = `<p class="shortcut-inline-error" role="alert">${esc(hotkeyFailureMessage(kind, S[meta.statusField]))}</p>`;
    }
    feedback.hidden = !html;
    if (feedback.dataset.shortcutHtml !== html) {
      feedback.dataset.shortcutHtml = html;
      feedback.innerHTML = html;
    }
  }

  function renderPauseShortcutUi() {
    renderShortcutUi("pause");
  }

  function scheduleShortcutPoll(token) {
    if (pauseShortcutCaptureTimer !== null) clearTimeout(pauseShortcutCaptureTimer);
    pauseShortcutCaptureTimer = setTimeout(async () => {
      pauseShortcutCaptureTimer = null;
      if (token !== pauseShortcutUiToken) return;
      const kind = activeShortcutCaptureKind();
      if (!kind) return;
      let status;
      try {
        status = await invoke("pause_shortcut_capture_status");
      } catch {
        if (token === pauseShortcutUiToken && activeShortcutCaptureKind()) {
          scheduleShortcutPoll(token);
        }
        return;
      }
      await processShortcutCaptureStatus(kind, status, token);
    }, 40);
  }
  const schedulePauseShortcutPoll = scheduleShortcutPoll;

  async function processShortcutCaptureStatus(kind, status, token) {
    if (token !== pauseShortcutUiToken) return;
    const ui = getShortcutUi(kind);
    if (ui.mode !== "capturing") return;
    if (!status) {
      scheduleShortcutPoll(token);
      return;
    }
    ui.pressed = status.pressed || null;
    if (status.active) {
      ui.error = status.error || null;
      renderShortcutUi(kind);
      scheduleShortcutPoll(token);
      return;
    }
    if (status.error && !status.candidate) {
      // Defensive: a validation error should keep capture active, but never
      // leave the UI spinning if the backend reports one after it ended.
      ui.error = status.error;
      renderShortcutUi(kind);
      scheduleShortcutPoll(token);
      return;
    }
    if (status.ended === "captured" && status.candidate) {
      ui.pressed = null;
      ui.error = null;
      await submitShortcutCandidate(kind, status.candidate, false, false, token);
      return;
    }
    resetShortcutUi(kind);
    renderShortcutUi(kind);
  }

  async function startShortcutCapture(kind) {
    const ui = getShortcutUi(kind);
    if (ui.mode === "capturing" || ui.mode === "busy" || activeShortcutCaptureKind()) return;
    stopShortcutPolling();
    const token = pauseShortcutUiToken;
    setShortcutUi(kind, {
      ...emptyShortcutUi(),
      mode: "capturing",
    });
    renderShortcutUi(kind);
    let status;
    try {
      status = await invoke("start_pause_shortcut_capture");
    } catch (error) {
      if (token !== pauseShortcutUiToken) return;
      const current = getShortcutUi(kind);
      current.mode = "idle";
      current.error = error?.message || String(error || "error.unexpected");
      renderShortcutUi(kind);
      return;
    }
    if (token !== pauseShortcutUiToken || getShortcutUi(kind).mode !== "capturing") return;
    await processShortcutCaptureStatus(kind, status, token);
  }

  function startPauseShortcutCapture() {
    return startShortcutCapture("pause");
  }

  function cancelActiveShortcutCaptureFromUi() {
    const kind = activeShortcutCaptureKind();
    if (!kind) return;
    stopShortcutPolling();
    resetShortcutUi(kind);
    renderShortcutUi(kind);
    invoke("cancel_pause_shortcut_capture").catch(() => {});
  }

  function cancelActivePauseShortcutCaptureFromUi() {
    cancelActiveShortcutCaptureFromUi();
  }

  async function submitShortcutCandidate(kind, shortcut, confirm, isReset, token) {
    const meta = SHORTCUT_KINDS[kind];
    const ui = getShortcutUi(kind);
    ui.mode = "busy";
    ui.error = null;
    ui.candidate = meta.normalize(shortcut);
    renderShortcutUi(kind);
    let result;
    try {
      result = isReset
        ? await api(meta.resetCommand, { confirm: Boolean(confirm) })
        : await api(meta.applyCommand, { shortcut: ui.candidate, confirm: Boolean(confirm) });
    } catch (error) {
      if (token === pauseShortcutUiToken) {
        const current = getShortcutUi(kind);
        current.mode = "idle";
        current.error =
          error?.message || (typeof error === "string" ? error : "error.unexpected");
        current.candidate = null;
        current.warnings = [];
        current.conflicts = [];
        renderShortcutUi(kind);
      }
      return;
    }
    if (result && result.saved) {
      S[meta.stateField] = meta.normalize(result.shortcut);
      S[meta.statusField] = { failed: false, shortcut: null, error: null, signature: "" };
      S[meta.toastField] = "";
      if (kind === "pause") refreshPauseShortcutLabels();
    }
    if (token !== pauseShortcutUiToken) return;
    if (!result) {
      resetShortcutUi(kind);
      renderShortcutUi(kind);
      return;
    }
    if (!result.saved) {
      const current = getShortcutUi(kind);
      current.mode = "confirm";
      current.candidate = meta.normalize(result.shortcut);
      current.warnings = result.warnings || [];
      current.conflicts = result.conflicts || [];
      current.pendingReset = Boolean(isReset);
      current.pressed = null;
      current.error = null;
      renderShortcutUi(kind);
      return;
    }
    resetShortcutUi(kind);
    renderShortcutUi(kind);
    toast(t(isReset ? meta.resetSavedKey : meta.savedKey));
    scheduleHotkeyStatusRefresh(kind);
  }

  async function submitPauseShortcutCandidate(shortcut, confirm, isReset, token) {
    return submitShortcutCandidate("pause", shortcut, confirm, isReset, token);
  }

  async function resetShortcut(kind) {
    const meta = SHORTCUT_KINDS[kind];
    const ui = getShortcutUi(kind);
    if (ui.mode === "capturing" || ui.mode === "busy" || ui.mode === "confirm") return;
    stopShortcutPolling();
    const token = pauseShortcutUiToken;
    setShortcutUi(kind, {
      ...emptyShortcutUi(),
      mode: "busy",
      candidate: meta.defaultShortcut(),
      pendingReset: true,
    });
    renderShortcutUi(kind);
    await submitShortcutCandidate(kind, meta.defaultShortcut(), false, true, token);
  }

  async function resetPauseShortcut() {
    return resetShortcut("pause");
  }

  function confirmShortcut(kind) {
    const meta = SHORTCUT_KINDS[kind];
    const ui = getShortcutUi(kind);
    if (ui.mode !== "confirm") return;
    const token = pauseShortcutUiToken;
    const shortcut = ui.candidate || meta.normalize(S[meta.stateField]);
    const isReset = ui.pendingReset;
    submitShortcutCandidate(kind, shortcut, true, isReset, token);
  }

  function confirmPauseShortcut() {
    confirmShortcut("pause");
  }

  function cancelShortcutConfirmation(kind) {
    if (getShortcutUi(kind).mode !== "confirm") return;
    resetShortcutUi(kind);
    renderShortcutUi(kind);
  }

  function cancelPauseShortcutConfirmation() {
    cancelShortcutConfirmation("pause");
  }

  function updateProgressElements(modal) {
    return {
      panel: modal.querySelector("[data-update-progress]"),
      fill: modal.querySelector("[data-update-progress-fill]"),
      label: modal.querySelector("[data-update-progress-label]"),
      now: modal.querySelector("[data-update-now]"),
      later: modal.querySelector("[data-update-later]"),
    };
  }

  function setUpdateProgress(modal, percent, labelKey, vars) {
    const elements = updateProgressElements(modal);
    if (!elements.panel) return;
    elements.panel.hidden = false;
    const value = Math.max(0, Math.min(100, Number(percent) || 0));
    if (elements.fill) elements.fill.style.width = `${value}%`;
    if (elements.label) elements.label.textContent = t(labelKey, vars);
  }

  function listenUpdateProgress() {
    if (updateProgressListening) return;
    updateProgressListening = true;
    if (typeof tauri.event?.listen !== "function") return;
    tauri.event
      .listen("update-download-progress", (event) => {
        const modal = modalRoot.querySelector(".update-dialog");
        if (!modal) return;
        const payload = event.payload || {};
        const percent = typeof payload.percent === "number" ? payload.percent : null;
        setUpdateProgress(
          modal,
          percent ?? 0,
          percent === null ? "update.downloadingUnknown" : "update.downloading",
          { percent: percent ?? 0 },
        );
      })
      .catch(() => {});
    tauri.event
      .listen("update-download-finished", () => {
        const modal = modalRoot.querySelector(".update-dialog");
        if (modal) setUpdateProgress(modal, 100, "update.installing");
      })
      .catch(() => {});
  }

  async function refreshAppVersion() {
    try {
      S.appVersion = await invoke("get_app_version");
      const value = document.querySelector(".settings-version-value");
      if (value) value.textContent = versionLabel(S.appVersion);
    } catch {
      /* a versão é apenas informativa */
    }
  }

  async function checkForUpdates() {
    if (S.updateCheckStarted) return;
    S.updateCheckStarted = true;
    try {
      const update = await invoke("check_for_update");
      if (update) showUpdateDialog(update);
    } catch {
      /* sem internet ou erro na verificação: falha em silêncio */
    }
  }

  function showUpdateDialog(update) {
    if (!update || S.updateDialogOpen) return;
    // The popup only appears after the first render, with no view transition
    // running and no other modal open. Otherwise it waits for the right moment.
    if (!appRenderReady || viewTransitionActive || isAnyModalOpen()) {
      pendingUpdate = update;
      return;
    }
    pendingUpdate = null;
    presentUpdateDialog(update);
  }

  function schedulePendingUpdate() {
    if (!pendingUpdate) return;
    setTimeout(flushPendingUpdate, 0);
  }

  function flushPendingUpdate() {
    if (!pendingUpdate || !appRenderReady || viewTransitionActive || isAnyModalOpen()) return;
    const update = pendingUpdate;
    pendingUpdate = null;
    presentUpdateDialog(update);
  }

  function presentUpdateDialog(update) {
    if (S.updateDialogOpen) return;
    S.updateDialogOpen = true;
    const notes = String(update.notes || "").trim();
    const modal = openDialog({
      title: t("update.title"),
      body: `<div class="update-dialog">
        <p class="update-message">${esc(t("update.message", { current: update.currentVersion, version: update.version }))}</p>
        <div class="update-versions">
          <div class="update-version-card">
            <span class="update-version-label">${esc(t("update.current"))}</span>
            <span class="update-version-value">v${esc(update.currentVersion)}</span>
          </div>
          <span class="update-version-arrow" aria-hidden="true">${icon("arrow_forward")}</span>
          <div class="update-version-card new">
            <span class="update-version-label">${esc(t("update.new"))}</span>
            <span class="update-version-value">v${esc(update.version)}</span>
          </div>
        </div>
        ${notes ? `<div class="update-notes"><span class="update-notes-title">${esc(t("update.notesTitle"))}</span><p>${esc(notes)}</p></div>` : ""}
        <div class="update-progress" data-update-progress hidden>
          <div class="update-progress-track" role="progressbar" aria-label="${esc(t("update.progressAria"))}">
            <div class="update-progress-fill" data-update-progress-fill></div>
          </div>
          <span class="update-progress-label" data-update-progress-label></span>
        </div>
        <div class="modal-error" data-update-error></div>
      </div>`,
      footer: `<button type="button" class="btn btn-ghost" data-update-later>${esc(t("update.later"))}</button>
        <button type="button" class="btn btn-primary" data-update-now>${esc(t("update.now"))}</button>`,
    });

    modal.querySelector("[data-update-later]").addEventListener("click", closeDialog);
    modal
      .querySelector("[data-update-now]")
      .addEventListener("click", () => startUpdate(modal));
  }

  async function startUpdate(modal) {
    const elements = updateProgressElements(modal);
    const error = modal.querySelector("[data-update-error]");
    if (!elements.now || !elements.panel) return;
    elements.now.disabled = true;
    elements.later.disabled = true;
    error?.classList.remove("show");
    setUpdateProgress(modal, 0, "update.preparing");
    try {
      await invoke("install_update");
      setUpdateProgress(modal, 100, "update.installing");
    } catch (err) {
      const message = typeof err === "string" ? err : err?.message || "";
      const key =
        message === "update-install-failed" ? "update.installError" : "update.downloadError";
      if (error) {
        error.textContent = t(key);
        error.classList.add("show");
      }
      elements.now.disabled = false;
      elements.now.textContent = t("update.retry");
      elements.later.disabled = false;
      elements.later.textContent = t("update.continue");
      if (elements.label) elements.label.textContent = "";
    }
  }

  function syncSettingsToggles() {
    const values = {
      autoSwitchProfiles: S.autoSwitchProfiles,
      startWithWindows: S.startWithWindows,
      closeToTray: S.closeToTray,
    };
    document.querySelectorAll("[data-setting-toggle]").forEach((button) => {
      const enabled = Boolean(values[button.dataset.settingToggle]);
      button.setAttribute("aria-checked", enabled ? "true" : "false");
    });
  }

  async function toggleSystemSetting(key) {
    const next = {
      closeToTray: S.closeToTray,
      startWithWindows: S.startWithWindows,
      autoSwitchProfiles: S.autoSwitchProfiles,
    };
    next[key] = !next[key];
    try {
      const state = await api("set_settings", {
        closeToTray: next.closeToTray,
        startWithWindows: next.startWithWindows,
        autoSwitchProfiles: next.autoSwitchProfiles,
      });
      S.closeToTray = !!state.closeToTray;
      S.startWithWindows = !!state.startWithWindows;
      S.autoSwitchProfiles = state.autoSwitchProfiles !== false;
    } catch {
      /* o toast de erro já foi exibido */
    }
    syncSettingsToggles();
  }

  function languageById(id) {
    return SUPPORTED_LANGUAGES.find((language) => language.id === id) || SUPPORTED_LANGUAGES[0];
  }

  function applyLanguage(id, persist = true) {
    const language = languageById(id);
    S.language = language.id;
    document.documentElement.lang = language.id;
    document.title = t("app.title");
    if (!persist) return;
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, language.id);
    } catch {
      /* localStorage indisponível */
    }
    const reopenSettings = Boolean(document.querySelector(".settings-panel"));
    withScreenTransition(() => {
      teardownDeviceView();
      closeDialog();
      render();
      if (reopenSettings) openSettingsDialog();
    });
    invoke("set_ui_language", { language: language.id }).catch(() => {});
    toast(t("language.applied", { name: t(`language.${language.id}`) }));
  }

  async function loadState() {
    const state = await invoke("get_state");
    S.profiles = state.profiles || [];
    S.activeProfileId = state.activeProfileId || "";
    S.manualProfileId = state.manualProfileId || "";
    S.macros = state.macros || [];
    S.bindings = state.bindings || [];
    S.enginePaused = !!state.enginePaused;
    S.recording = !!state.recording;
    S.closeToTray = !!state.closeToTray;
    S.startWithWindows = !!state.startWithWindows;
    S.autoSwitchProfiles = state.autoSwitchProfiles !== false;
    S.pauseShortcut = normalizePauseShortcut(state.pauseShortcut);
    S.recordingShortcut = normalizeRecordingShortcut(state.recordingShortcut);
    S.soundVolume = normalizeSoundVolume(state.soundVolume);
    S.soundLastVolume = normalizeSoundLastVolume(state.soundLastVolume);
    S.macroSoundVolume = normalizeSoundVolume(state.macroSoundVolume);
    S.macroSoundLastVolume = normalizeSoundLastVolume(state.macroSoundLastVolume);
    S.profileSoundVolume = normalizeSoundVolume(state.profileSoundVolume);
    S.profileSoundLastVolume = normalizeSoundLastVolume(state.profileSoundLastVolume);
    S.recordingSoundVolume = normalizeSoundVolume(state.recordingSoundVolume);
    S.recordingSoundLastVolume = normalizeSoundLastVolume(state.recordingSoundLastVolume);
    (state.warnings || []).forEach((warning) => {
      const key = `${warning.code}:${warning.name || ""}`;
      if (S.shownWarnings.has(key)) return;
      S.shownWarnings.add(key);
      toast(t(`warning.${warning.code}`, { name: warning.name || "" }), "error");
    });
  }

  /* ------------------------------------------------------------------ */
  /* Dialogs                                                            */
  /* ------------------------------------------------------------------ */

  let dialogReturnFocus = null;

  function openDialog({ title, subtitle = "", body = "", footer = "", wide = false, dialogClass = "", keepMenus = false }) {
    cancelActiveViewTransition();
    modalRoot.dataset.keepMenus = keepMenus ? "true" : "false";
    modalRoot.innerHTML = `<dialog class="modal-backdrop" data-backdrop>
      <div class="modal ${wide ? "wide" : ""} ${dialogClass}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="modal-head">
          <div>
            <h2>${esc(title)}</h2>
            ${subtitle ? `<p>${esc(subtitle)}</p>` : ""}
          </div>
          <button type="button" class="icon-btn modal-close" data-close-dialog aria-label="${esc(t("common.close"))}">
            ${iconSvg("close")}
          </button>
        </div>
        <div class="modal-body">${body}</div>
        <div class="modal-footer">${footer}</div>
      </div>
    </dialog>`;
    const dialogEl = modalRoot.querySelector("dialog[data-backdrop]");
    presentModalDialog(dialogEl);
    modalRoot
      .querySelectorAll("[data-close-dialog]")
      .forEach((el) => el.addEventListener("click", closeDialog));
    return modalRoot.querySelector(".modal");
  }

  function closeDialog() {
    cleanupPauseShortcutUiOnClose();
    cleanupSoundUiOnClose();
    S.updateDialogOpen = false;
    const openDialogEl = modalRoot.querySelector("dialog[open]");
    if (openDialogEl) {
      try {
        openDialogEl.close();
      } catch {
        /* diálogo já fechado */
      }
    }
    modalRoot.innerHTML = "";
    delete modalRoot.dataset.keepMenus;
    const target = dialogReturnFocus;
    dialogReturnFocus = null;
    if (target && target.isConnected && typeof target.focus === "function") {
      target.focus({ preventScroll: true });
    }
    setTimeout(reportPauseShortcutFocus, 0);
    schedulePendingUpdate();
    syncAutoSwitchBlocked();
  }

  function errorBox(el, message) {
    const box = el.querySelector(".modal-error");
    if (!box) return;
    box.textContent = message;
    box.classList.add("show");
  }

  function profileProgramsMarkup() {
    return `<div class="field profile-programs-field">
        <span class="profile-programs-title">${esc(t("profileDialog.programsLabel"))}</span>
        <p class="field-hint">${esc(t("profileDialog.programsHint"))}</p>
        <ul class="program-list" data-program-list hidden></ul>
        <p class="program-empty" data-program-empty>${esc(t("profileDialog.programsEmpty"))}</p>
        <div class="program-actions">
          <button type="button" class="btn btn-sm" id="pick-profile-program">${icon("folder_open")} <span>${esc(t("profileDialog.pickProgram"))}</span></button>
          <button type="button" class="btn btn-sm" id="open-profile-programs" aria-expanded="false" aria-controls="open-programs-panel">${icon("list")} <span>${esc(t("profileDialog.openPrograms"))}</span></button>
        </div>
        <div class="open-programs-panel" id="open-programs-panel" data-open-programs hidden>
          <div class="open-programs-toolbar">
            <input type="search" class="input open-programs-search" data-open-programs-search placeholder="${esc(t("profileDialog.openProgramsSearch"))}" aria-label="${esc(t("profileDialog.openProgramsSearch"))}" autocomplete="off" />
            <button type="button" class="btn btn-sm" data-open-programs-refresh>${icon("restart_alt")} <span>${esc(t("profileDialog.openProgramsRefresh"))}</span></button>
          </div>
          <p class="program-empty open-programs-status" data-open-programs-status hidden></p>
          <ul class="open-programs-list" data-open-programs-list hidden></ul>
        </div>
        <div class="program-conflicts" data-program-conflicts role="alert" hidden></div>
      </div>`;
  }

  function openProfileFormDialog({ profile = null, afterCreate = null } = {}) {
    const editing = Boolean(profile);
    const nameInputId = editing ? "rename-profile-name" : "new-profile-name";
    const submitId = editing ? "confirm-rename-profile" : "confirm-create-profile";
    const defaultSubmitLabel = editing ? t("common.save") : t("profileDialog.create");
    const duplicateLabel = editing ? t("profile.renameAnyway") : t("profileDialog.createAnyway");
    const duplicateWarningKey = editing
      ? "profile.renameDuplicateWarning"
      : "profileDialog.duplicateWarning";
    const keyboardFields = editing
      ? ""
      : `<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:14px">
          <div class="field">
            <label class="field-label" for="new-profile-keyboard-size">${esc(t("keyboard.profileSize"))}</label>
            <select id="new-profile-keyboard-size" class="select">
              ${KEYBOARD_SIZES.map((item) => `<option value="${esc(item.id)}" ${item.id === DEFAULT_KEYBOARD_SIZE ? "selected" : ""}>${esc(t(item.labelKey))}</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <label class="field-label" for="new-profile-keyboard-layout">${esc(t("keyboard.profileLayout"))}</label>
            <select id="new-profile-keyboard-layout" class="select">
              ${KEYBOARD_LAYOUTS.map((item) => `<option value="${esc(item.id)}" ${item.id === DEFAULT_KEYBOARD_LAYOUT ? "selected" : ""}>${esc(t(item.labelKey))}</option>`).join("")}
            </select>
          </div>
        </div>`;
    const modal = openDialog({
      title: editing ? t("profile.renameTitle") : t("profileDialog.title"),
      subtitle: editing ? t("profile.renameSubtitle") : t("profileDialog.subtitle"),
      body: `<div class="field">
          <label class="field-label" for="${nameInputId}">${esc(t("profileDialog.nameLabel"))}</label>
          <input id="${nameInputId}" class="input" maxlength="40" ${editing ? `value="${esc(profile.name)}"` : `placeholder="${esc(t("profileDialog.namePlaceholder"))}"`} autocomplete="off" />
        </div>
        ${keyboardFields}
        ${profileProgramsMarkup()}
        <div class="modal-error" role="alert"></div>`,
      footer: `<button type="button" class="btn btn-secondary" data-close-dialog>${esc(t("common.cancel"))}</button>
        <button type="button" class="btn btn-primary" id="${submitId}">${editing ? "" : `${icon("add")} `}<span>${esc(defaultSubmitLabel)}</span></button>`,
      keepMenus: editing,
    });

    const input = modal.querySelector(`#${nameInputId}`);
    const sizeSelect = modal.querySelector("#new-profile-keyboard-size");
    const layoutSelect = modal.querySelector("#new-profile-keyboard-layout");
    const submitButton = modal.querySelector(`#${submitId}`);
    const programList = modal.querySelector("[data-program-list]");
    const programEmpty = modal.querySelector("[data-program-empty]");
    const conflictBox = modal.querySelector("[data-program-conflicts]");
    const pickButton = modal.querySelector("#pick-profile-program");
    const openProgramsButton = modal.querySelector("#open-profile-programs");
    const openProgramsPanel = modal.querySelector("[data-open-programs]");
    const openProgramsSearch = modal.querySelector("[data-open-programs-search]");
    const openProgramsRefresh = modal.querySelector("[data-open-programs-refresh]");
    const openProgramsList = modal.querySelector("[data-open-programs-list]");
    const openProgramsStatus = modal.querySelector("[data-open-programs-status]");
    const programIcons = new Map();
    const programIconsRequested = new Set();
    let openPrograms = [];
    let openProgramsLoading = false;
    let openProgramsFailed = false;
    let openProgramsRequest = 0;
    let duplicateAcknowledged = false;
    let conflictAcknowledged = false;
    let busy = false;
    let programs = ProfilePrograms.sanitizePrograms(
      editing && Array.isArray(profile.programs) ? profile.programs : [],
    );
    const resetAcks = () => {
      duplicateAcknowledged = false;
      conflictAcknowledged = false;
      conflictBox.hidden = true;
      conflictBox.innerHTML = "";
      submitButton.textContent = defaultSubmitLabel;
    };
    const recomputeSubmitLabel = () => {
      if (conflictAcknowledged) {
        submitButton.textContent = t("profileDialog.moveProgram");
      } else if (duplicateAcknowledged) {
        submitButton.textContent = duplicateLabel;
      } else {
        submitButton.textContent = defaultSubmitLabel;
      }
    };
    const programIconMarkup = (source) =>
      source
        ? `<img class="program-icon-img" src="${esc(source)}" alt="" draggable="false" />`
        : icon("launch");
    const renderPrograms = () => {
      programList.hidden = programs.length === 0;
      programEmpty.hidden = programs.length > 0;
      programList.innerHTML = programs
        .map((program, index) => {
          const name = ProfilePrograms.displayName(program);
          const removeLabel = t("profileDialog.removeProgram");
          const source = programIcons.get(ProfilePrograms.normalizePathKey(program));
          return `<li class="program-item">
            <span class="program-item-icon">${programIconMarkup(source)}</span>
            <span class="program-item-name" title="${esc(program)}">${esc(name)}</span>
            <button type="button" class="icon-btn program-remove" data-remove-program="${index}" title="${esc(removeLabel)}" aria-label="${esc(removeLabel)}">${iconSvg("close")}</button>
          </li>`;
        })
        .join("");
    };
    const loadProgramIcons = async (paths) => {
      const missing = [];
      for (const path of paths || []) {
        const key = ProfilePrograms.normalizePathKey(path);
        if (!key || programIcons.has(key) || programIconsRequested.has(key)) continue;
        programIconsRequested.add(key);
        missing.push(path);
      }
      if (!missing.length) return;
      try {
        const result = await invoke("program_icons", { paths: missing });
        for (const path of missing) {
          const key = ProfilePrograms.normalizePathKey(path);
          const source = result && typeof result[path] === "string" ? result[path] : "";
          programIcons.set(key, source);
        }
      } catch {
        for (const path of missing) {
          programIcons.set(ProfilePrograms.normalizePathKey(path), "");
        }
      }
      if (modal.isConnected) renderPrograms();
    };
    const renderOpenPrograms = () => {
      const filtered = ProfilePrograms.filterOpenPrograms(openPrograms, openProgramsSearch.value);
      openProgramsList.innerHTML = filtered
        .map((item, index) => {
          const readable = Boolean(item.path);
          const reason = readable
            ? ""
            : item.reason === "unreadable"
              ? t("profileDialog.openProgramsUnreadable")
              : t("profileDialog.openProgramsError");
          return `<li class="open-program-row">
            <button type="button" class="open-program-item" data-open-program="${index}" ${readable ? "" : "disabled"}>
              <span class="program-item-icon">${programIconMarkup(item.icon)}</span>
              <span class="open-program-copy">
                <span class="open-program-name">${esc(item.name)}</span>
                <span class="open-program-title">${esc(item.title)}</span>
                ${readable ? "" : `<span class="open-program-reason">${esc(reason)}</span>`}
              </span>
            </button>
          </li>`;
        })
        .join("");
      let message = "";
      if (openProgramsLoading) message = t("profileDialog.openProgramsLoading");
      else if (openProgramsFailed) message = t("profileDialog.openProgramsError");
      else if (!filtered.length) message = t("profileDialog.openProgramsEmpty");
      openProgramsStatus.hidden = !message;
      openProgramsStatus.textContent = message;
      openProgramsList.hidden = Boolean(message);
    };
    const loadOpenPrograms = async () => {
      const request = ++openProgramsRequest;
      openProgramsLoading = true;
      openProgramsFailed = false;
      renderOpenPrograms();
      try {
        const result = await invoke("list_open_programs");
        if (request !== openProgramsRequest) return;
        openPrograms = Array.isArray(result) ? result : [];
        for (const item of openPrograms) {
          if (item?.path && typeof item.icon === "string" && item.icon) {
            programIcons.set(ProfilePrograms.normalizePathKey(item.path), item.icon);
          }
        }
      } catch {
        if (request !== openProgramsRequest) return;
        openPrograms = [];
        openProgramsFailed = true;
      } finally {
        if (request === openProgramsRequest) {
          openProgramsLoading = false;
          renderOpenPrograms();
        }
      }
    };
    const setOpenProgramsVisible = (visible) => {
      openProgramsPanel.hidden = !visible;
      openProgramsButton.setAttribute("aria-expanded", visible ? "true" : "false");
      if (visible) {
        loadOpenPrograms();
        setTimeout(() => openProgramsSearch.focus(), 0);
      } else {
        openProgramsRequest += 1;
        openProgramsLoading = false;
      }
    };
    const findConflicts = async () => {
      if (!programs.length) return [];
      try {
        const result = await invoke("profile_program_conflicts", {
          programs,
          excludeProfileId: editing ? profile.id : null,
        });
        return Array.isArray(result) ? result : [];
      } catch {
        const conflicts = [];
        for (const program of programs) {
          const owner = S.profiles.find(
            (item) =>
              item.id !== (editing ? profile.id : null) &&
              ProfilePrograms.sanitizePrograms(item.programs || []).some((linked) =>
                ProfilePrograms.sameProgramPath(linked, program),
              ),
          );
          if (owner) {
            conflicts.push({ program, profileId: owner.id, profileName: owner.name });
          }
        }
        return conflicts;
      }
    };
    const submit = async () => {
      const name = input.value.trim();
      if (!name) {
        errorBox(modal, t("profileDialog.nameRequired"));
        input.focus();
        return;
      }
      const duplicate = S.profiles.some(
        (item) =>
          (!editing || item.id !== profile.id) &&
          item.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
      );
      if (duplicate && !duplicateAcknowledged) {
        duplicateAcknowledged = true;
        errorBox(modal, t(duplicateWarningKey, { name }));
        recomputeSubmitLabel();
        return;
      }
      const conflicts = await findConflicts();
      if (conflicts.length && !conflictAcknowledged) {
        conflictAcknowledged = true;
        conflictBox.innerHTML = conflicts
          .map((conflict) => {
            const programName = ProfilePrograms.displayName(conflict.program);
            return `<p class="program-conflict"><strong title="${esc(conflict.program)}">${esc(programName)}</strong><span>${esc(t("profileDialog.programConflictWarning", { profile: conflict.profileName }))}</span></p>`;
          })
          .join("");
        conflictBox.hidden = false;
        recomputeSubmitLabel();
        return;
      }
      if (busy) return;
      busy = true;
      try {
        if (editing) {
          await api("update_profile", { profileId: profile.id, name, programs });
        } else {
          await api("create_profile", {
            name,
            keyboardSize: sizeSelect.value,
            keyboardLayout: layoutSelect.value,
            programs,
          });
        }
        closeDialog();
        await loadState();
        if (editing) {
          toast(t("profile.updatedToast", { name }));
        } else {
          toast(t("profileDialog.created", { name }));
        }
        if (typeof afterCreate === "function") afterCreate();
        else refreshAfterStateChange();
      } catch {
        /* toast já exibido */
      } finally {
        busy = false;
      }
    };
    renderPrograms();
    loadProgramIcons(programs);
    openProgramsButton.addEventListener("click", () => {
      setOpenProgramsVisible(openProgramsPanel.hidden);
    });
    openProgramsSearch.addEventListener("input", renderOpenPrograms);
    openProgramsRefresh.addEventListener("click", loadOpenPrograms);
    openProgramsList.addEventListener("click", (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const button = target?.closest("[data-open-program]");
      if (!button || button.disabled) return;
      const filtered = ProfilePrograms.filterOpenPrograms(openPrograms, openProgramsSearch.value);
      const item = filtered[Number(button.dataset.openProgram)];
      if (!item?.path) return;
      programs = ProfilePrograms.addProgram(programs, item.path);
      const iconKey = ProfilePrograms.normalizePathKey(item.path);
      if (!programIcons.has(iconKey)) programIcons.set(iconKey, item.icon || "");
      resetAcks();
      renderPrograms();
      setOpenProgramsVisible(false);
    });
    pickButton.addEventListener("click", async () => {
      try {
        const picked = await api("pick_executable");
        if (!picked) return;
        programs = ProfilePrograms.addProgram(programs, picked);
        resetAcks();
        renderPrograms();
        loadProgramIcons([picked]);
      } catch {
        /* toast já exibido */
      }
    });
    programList.addEventListener("click", (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const remove = target?.closest("[data-remove-program]");
      if (!remove) return;
      programs = ProfilePrograms.removeProgram(programs, Number(remove.dataset.removeProgram));
      resetAcks();
      renderPrograms();
    });
    submitButton.addEventListener("click", submit);
    modal.querySelector("[data-close-dialog]").addEventListener("click", closeDialog);
    input.addEventListener("input", () => {
      resetAcks();
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") submit();
    });
    setTimeout(() => {
      input.focus();
      if (editing) input.select();
    }, 30);
  }

  function openProfileDialog({ afterCreate = null } = {}) {
    openProfileFormDialog({ profile: null, afterCreate });
  }

  function confirmAction({
    title,
    message,
    confirmLabel = t("common.confirm"),
    danger = false,
    focusCancel = false,
    keepMenus = false,
    onConfirm,
  }) {
    const modal = openDialog({
      title,
      body: `<p style="margin:0;font-size:13px;line-height:1.6;color:var(--on-surface-variant)">${esc(message)}</p>`,
      footer: `<button type="button" class="btn btn-secondary" data-close-dialog>${esc(t("common.cancel"))}</button>
        <button type="button" class="btn ${danger ? "btn-danger" : "btn-primary"}" id="confirm-action">${esc(confirmLabel)}</button>`,
      keepMenus,
    });
    const cancelButton = modal.querySelector(".modal-footer [data-close-dialog]");
    cancelButton.addEventListener("click", closeDialog);
    if (focusCancel) setTimeout(() => cancelButton.focus(), 30);
    modal.querySelector("#confirm-action").addEventListener("click", async () => {
      closeDialog();
      await onConfirm();
    });
  }

  function openDeleteProfileDialog(profile) {
    confirmAction({
      title: t("profile.deleteTitle"),
      message: t("profile.deleteMessage", { name: profile.name }),
      confirmLabel: t("profile.delete"),
      danger: true,
      focusCancel: true,
      keepMenus: true,
      onConfirm: async () => {
        try {
          await api("delete_profile", { profileId: profile.id });
          await loadState();
          toast(t("profile.deletedToast"));
          if (S.profiles.length === 0) {
            S.editor = null;
            if (isHomeRoute() && document.getElementById("home-screen")) {
              updateHome();
            } else if (location.hash !== "#/home") {
              location.hash = "#/home";
            } else {
              render();
            }
          } else {
            refreshAfterStateChange();
          }
        } catch {
          /* toast já exibido */
        }
      },
    });
  }

  function openRenameProfileDialog(profile) {
    openProfileFormDialog({ profile });
  }

  function importIssueText(issue) {
    return t(issue.code, {
      field: issue.field || "",
      name: issue.name || "",
    });
  }

  function showImportIssues(issues) {
    const items = issues
      .slice(0, 3)
      .map((issue) => `<li>${esc(importIssueText(issue))}</li>`)
      .join("");
    const modal = openDialog({
      title: t("import.invalidTitle"),
      body: `<ul class="import-issues">${items}</ul>`,
      footer: `<button type="button" class="btn btn-secondary" data-close-dialog>${esc(t("common.close"))}</button>`,
    });
    const closeButton = modal.querySelector("[data-close-dialog]");
    setTimeout(() => closeButton.focus(), 30);
  }

  async function openImportProfileDialog() {
    let outcome;
    try {
      outcome = await invoke("pick_import_profile");
    } catch (error) {
      const raw =
        typeof error === "string" ? error : error?.message || t("error.unexpected");
      toast(translateBackendError(raw), "error");
      return;
    }
    if (!outcome || outcome.canceled) return;
    if (outcome.issues?.length) {
      showImportIssues(outcome.issues);
      return;
    }
    if (outcome.preview) openImportPreviewDialog(outcome.preview);
  }

  function openImportPreviewDialog(preview) {
    const launches = (preview.launches || [])
      .map(
        (item) => `<li class="import-sensitive-item">
          <span class="import-sensitive-icon">${icon("launch")}</span>
          <span class="import-sensitive-copy">
            <strong>${esc(item.macroName)}</strong>
            <span class="import-sensitive-path" title="${esc(item.path)}">${esc(item.path)}</span>
          </span>
          ${item.exists ? "" : `<span class="import-missing">${esc(t("import.launchMissing"))}</span>`}
        </li>`,
      )
      .join("");
    const systems = (preview.systemActions || [])
      .map(
        (item) => `<li class="import-sensitive-item">
          <span class="import-sensitive-icon">${icon("settings_power")}</span>
          <span class="import-sensitive-copy">
            <strong>${esc(t(`system.${item.action}.label`))}</strong>
            <span class="import-sensitive-path">${esc(item.macroName)}</span>
          </span>
        </li>`,
      )
      .join("");
    const sensitiveMarkup = launches || systems
      ? `<div class="import-sensitive">
          <div class="import-section-title">${esc(t("import.sensitiveTitle"))}</div>
          ${launches ? `<div class="import-sensitive-title">${icon("launch")}${esc(t("import.launchTitle"))}</div><ul class="import-sensitive-list">${launches}</ul>` : ""}
          ${systems ? `<div class="import-sensitive-title">${icon("settings_power")}${esc(t("import.systemTitle"))}</div><ul class="import-sensitive-list">${systems}</ul>` : ""}
        </div>`
      : `<p class="import-empty">${esc(t("import.noSensitive"))}</p>`;
    const normalizedMarkup = (preview.normalized || [])
      .map((entry) => {
        const [code, count] = String(entry).split(":");
        const key =
          count === undefined
            ? `import.normalized.${code}`
            : `import.normalized.${code}.${Number(count) === 1 ? "one" : "many"}`;
        return `<p class="import-normalized">${icon("info")}<span>${esc(t(key, { count }))}</span></p>`;
      })
      .join("");
    const programConflicts = Array.isArray(preview.programConflicts)
      ? preview.programConflicts
      : [];
    const programConflictsMarkup = programConflicts.length
      ? `<div class="import-program-conflicts">
          <div class="import-sensitive-title">${icon("warning")}${esc(t("import.programConflictsTitle"))}</div>
          <ul class="import-program-conflict-list">
            ${programConflicts
              .map((conflict) => {
                const program = ProfilePrograms.displayName(conflict.program);
                return `<li title="${esc(conflict.program)}">${esc(t("import.programConflictItem", { program, profile: conflict.profileName }))}</li>`;
              })
              .join("")}
          </ul>
        </div>`
      : "";

    const modal = openDialog({
      title: t("import.title"),
      subtitle: t("import.subtitle"),
      wide: true,
      body: `<div class="field">
          <label class="field-label" for="import-profile-name">${esc(t("profileDialog.nameLabel"))}</label>
          <input id="import-profile-name" class="input" maxlength="40" value="${esc(preview.name)}" autocomplete="off" />
        </div>
        <div class="import-summary">
          <div class="import-summary-item"><span>${esc(t("import.macros"))}</span><strong>${preview.macroCount}</strong></div>
          <div class="import-summary-item"><span>${esc(t("import.bindings"))}</span><strong>${preview.bindingCount}</strong></div>
          <div class="import-summary-item"><span>${esc(t("import.keyboard"))}</span><strong>${esc(t("import.keyboardValue", { size: t(`keyboardSize.${preview.keyboardSize}`), layout: t(`keyboardLayout.${preview.keyboardLayout}`) }))}</strong></div>
        </div>
        ${normalizedMarkup}
        ${programConflictsMarkup}
        ${sensitiveMarkup}
        <div class="import-warning">${icon("shield")}<span>${esc(t("import.trustWarning"))}</span></div>
        <div class="modal-error" role="alert"></div>`,
      footer: `<button type="button" class="btn btn-secondary" data-close-dialog>${esc(t("common.cancel"))}</button>
        <button type="button" class="btn btn-primary" id="confirm-import-profile">${icon("upload_file")} ${esc(t("import.import"))}</button>`,
    });

    const input = modal.querySelector("#import-profile-name");
    const submitButton = modal.querySelector("#confirm-import-profile");
    const cancelButton = modal.querySelector(".modal-footer [data-close-dialog]");
    let duplicateAcknowledged = false;
    const submit = async () => {
      const name = input.value.trim();
      if (!name) {
        errorBox(modal, t("profileDialog.nameRequired"));
        input.focus();
        return;
      }
      const duplicate = S.profiles.some(
        (profile) => profile.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
      );
      if (duplicate && !duplicateAcknowledged) {
        duplicateAcknowledged = true;
        errorBox(modal, t("import.duplicateWarning", { name }));
        submitButton.innerHTML = `${icon("upload_file")} ${esc(t("import.importAnyway"))}`;
        return;
      }
      try {
        await api("confirm_import_profile", { token: preview.token, name });
        closeDialog();
        await loadState();
        toast(t("import.importedToast", { name }));
        refreshAfterStateChange();
      } catch {
        /* toast já exibido */
      }
    };
    submitButton.addEventListener("click", submit);
    input.addEventListener("input", () => {
      duplicateAcknowledged = false;
      submitButton.innerHTML = `${icon("upload_file")} ${esc(t("import.import"))}`;
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") submit();
    });
    setTimeout(() => cancelButton.focus(), 30);
  }

  /* ------------------------------------------------------------------ */
  /* Exportar perfil                                                    */
  /* ------------------------------------------------------------------ */

  function focusProfileButton() {
    const button = document.getElementById("profile-menu-btn");
    if (button) button.focus({ preventScroll: true });
  }

  async function exportProfile() {
    if (exportInProgress) return;
    const profile = activeProfile();
    if (!profile) return;

    const launchPaths = ExportProfile.profileLaunchPaths(S.macros, profile.id);
    const programPaths = ExportProfile.profileProgramPaths(profile);
    if (launchPaths.length > 0 || programPaths.length > 0) {
      const proceed = await openExportPrivacyDialog({ launchPaths, programPaths });
      if (!proceed) {
        focusProfileButton();
        return;
      }
    }

    exportInProgress = true;
    try {
      const outcome = await api("export_profile", {
        profileId: profile.id,
        exportedName: null,
      });
      if (outcome && !outcome.canceled && outcome.fileName) {
        toast(t("export.exportedToast", { file: outcome.fileName }));
      }
      focusProfileButton();
      refreshAfterStateChange();
    } catch {
      /* toast já exibido */
      focusProfileButton();
    } finally {
      exportInProgress = false;
    }
  }

  function openExportPrivacyDialog({ launchPaths = [], programPaths = [] } = {}) {
    return new Promise((resolve) => {
      let settled = false;
      const settle = (value) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      const hasLaunches = launchPaths.length > 0;
      const hasPrograms = programPaths.length > 0;
      const profile = activeProfile();
      const affectedMacros = new Set();
      for (const macro of S.macros) {
        if (profile && macro.profile_id !== profile.id) continue;
        if (macro.actions.some((action) => action.kind === "launch")) {
          affectedMacros.add(macro.id);
        }
      }
      const count = affectedMacros.size;
      const shown = launchPaths.slice(0, 3);
      const shownPrograms = programPaths.slice(0, 3);
      const title = !hasLaunches && hasPrograms
        ? t("export.privacyTitlePrograms")
        : t("export.privacyTitle");
      const subtitle = hasLaunches && hasPrograms
        ? t("export.privacyIntroBoth")
        : hasPrograms && !hasLaunches
          ? t("export.privacyIntroPrograms")
          : t("export.privacyIntro");
      const launchesSection = hasLaunches
        ? `<p style="margin:0;font-size:13px">${esc(t(
            count === 1 ? "export.privacyCount.one" : "export.privacyCount.many",
            { count },
          ))}</p>
          <ul class="import-sensitive-list">
            ${shown
              .map(
                (path) =>
                  `<li><span title="${esc(path)}">${esc(
                    ExportProfile.truncateMiddle(path, 60),
                  )}</span></li>`,
              )
              .join("")}
          </ul>`
        : "";
      const programsSection = hasPrograms
        ? `<div class="export-privacy-programs">
            <p class="export-privacy-section-title">${esc(t("export.privacyProgramsTitle"))}</p>
            <p style="margin:0;font-size:13px">${esc(t(
              programPaths.length === 1
                ? "export.privacyCountPrograms.one"
                : "export.privacyCountPrograms.many",
              { count: programPaths.length },
            ))}</p>
            <ul class="import-sensitive-list">
              ${shownPrograms
                .map(
                  (programPath) =>
                    `<li><span title="${esc(programPath)}">${esc(
                      ExportProfile.truncateMiddle(programPath, 60),
                    )}</span></li>`,
                )
                .join("")}
            </ul>
          </div>`
        : "";
      const modal = openDialog({
        title,
        subtitle,
        body: `<div class="field">
            ${launchesSection}
            ${programsSection}
          </div>`,
        footer: `<button type="button" class="btn btn-secondary" data-close-dialog>${esc(t("common.cancel"))}</button>
          <button type="button" class="btn btn-primary" id="export-privacy-continue">${esc(t("export.exportAnyway"))}</button>`,
      });
      const observer = new MutationObserver(() => {
        if (!modal.isConnected && !settled) {
          settled = true;
          resolve(false);
        }
      });
      observer.observe(modalRoot, { childList: true });
      modal.querySelector("#export-privacy-continue").addEventListener("click", () => {
        settle(true);
        closeDialog();
      });
      modal.querySelectorAll("[data-close-dialog]").forEach((button) => {
        button.addEventListener("click", () => closeDialog());
      });
      setTimeout(() => {
        const cancelButton = modal.querySelector(".modal-footer [data-close-dialog]");
        if (cancelButton) cancelButton.focus();
      }, 30);
    });
  }

  /* ------------------------------------------------------------------ */
  /* Home                                                               */
  /* ------------------------------------------------------------------ */

  function profilesMenuSignature() {
    return JSON.stringify({
      active: S.activeProfileId,
      language: S.language,
      profiles: S.profiles.map((profile) => [profile.id, profile.name]),
    });
  }

  function profilesMenuContentSignature() {
    return JSON.stringify({
      language: S.language,
      profiles: S.profiles.map((profile) => [profile.id, profile.name]),
    });
  }

  function profileRowMarkup(profile) {
    const active = profile.id === S.activeProfileId;
    const chip = t("device.profileChip", { name: profile.name });
    return `<div class="profile-row${active ? " active" : ""}" data-profile-row="${esc(profile.id)}">
      <button type="button" class="menu-item profile-select ${active ? "active" : ""}" data-profile-id="${esc(profile.id)}" aria-label="${esc(chip)}">
        ${icon("person")}
        <span class="profile-row-text"><span class="profile-row-name">${esc(profile.name)}</span></span>
        <span class="profile-row-check">${active ? icon("check") : ""}</span>
      </button>
      <button type="button" class="icon-btn profile-rename" data-rename-profile="${esc(profile.id)}" title="${esc(t("profile.renameTooltip"))}" aria-label="${esc(t("profile.renameTooltip"))}">
        ${iconSvg("edit")}
      </button>
      <button type="button" class="icon-btn danger profile-delete" data-delete-profile="${esc(profile.id)}" title="${esc(t("profile.deleteTooltip"))}" aria-label="${esc(t("profile.deleteTooltip"))}">
        ${iconSvg("delete")}
      </button>
    </div>`;
  }

  function profileMenuItemsMarkup() {
    const items = S.profiles.map(profileRowMarkup).join("");
    const active = activeProfile();
    const exportLabel = active
      ? t("device.exportProfileTooltip", { name: active.name })
      : t("device.exportProfile");
    return `<div class="menu-label" data-profile-menu-label>${esc(t("device.profileMenu"))}</div>
      <div class="profile-menu-list">${items}</div>
      <div class="menu-sep"></div>
      <button type="button" class="menu-item" style="color:var(--primary)" data-open-profile>
        ${icon("add")}<span style="font-weight:600">${esc(t("device.createNewProfile"))}</span>
      </button>
      <button type="button" class="menu-item" style="color:var(--primary)" data-import-profile>
        ${icon("upload_file")}<span style="font-weight:600">${esc(t("device.importProfile"))}</span>
      </button>
      <button type="button" class="menu-item" style="color:var(--primary)" data-export-profile ${active ? "" : "disabled"}
        title="${esc(exportLabel)}" aria-label="${esc(exportLabel)}">
        ${iconSvg("export_profile", "", "1.8")}<span style="font-weight:600">${esc(t("device.exportProfile"))}</span>
      </button>`;
  }

  function updateProfileRow(row, profile) {
    const active = profile.id === S.activeProfileId;
    setClassIfChanged(row, "active", active);
    const select = row.querySelector("[data-profile-id]");
    if (select) {
      setClassIfChanged(select, "active", active);
      setAttrIfChanged(select, "data-profile-id", profile.id);
      setAttrIfChanged(select, "aria-label", t("device.profileChip", { name: profile.name }));
    }
    setTextIfChanged(row.querySelector(".profile-row-name"), profile.name);
    const check = row.querySelector(".profile-row-check");
    if (check) {
      const hasCheck = Boolean(check.querySelector(".material-symbols-outlined"));
      if (hasCheck !== active) check.innerHTML = active ? icon("check") : "";
    }
    const rename = row.querySelector("[data-rename-profile]");
    if (rename) setAttrIfChanged(rename, "data-rename-profile", profile.id);
    const del = row.querySelector("[data-delete-profile]");
    if (del) setAttrIfChanged(del, "data-delete-profile", profile.id);
  }

  function syncProfileMenu(menu) {
    if (!menu) return;
    bindProfileMenu(menu);
    let list = menu.querySelector(".profile-menu-list");
    if (!list) {
      menu.innerHTML = profileMenuItemsMarkup();
      list = menu.querySelector(".profile-menu-list");
      menu.dataset.profileSignature = profilesMenuSignature();
      menu.dataset.profileContentSignature = profilesMenuContentSignature();
      return;
    }
    const desired = new Map(S.profiles.map((profile) => [profile.id, profile]));
    const existing = new Map();
    Array.from(list.children).forEach((child) => {
      const id = child.dataset?.profileRow;
      if (id && desired.has(id) && !existing.has(id)) existing.set(id, child);
      else child.remove();
    });
    S.profiles.forEach((profile, index) => {
      let row = existing.get(profile.id);
      if (!row) {
        const template = document.createElement("template");
        template.innerHTML = profileRowMarkup(profile).trim();
        row = template.content.firstElementChild;
      } else {
        updateProfileRow(row, profile);
      }
      const currentAt = list.children[index] || null;
      if (currentAt !== row) list.insertBefore(row, currentAt);
    });
    setTextIfChanged(menu.querySelector("[data-profile-menu-label]"), t("device.profileMenu"));
    const active = activeProfile();
    const exportButton = menu.querySelector("[data-export-profile]");
    if (exportButton) {
      exportButton.disabled = !active;
      const exportLabel = active
        ? t("device.exportProfileTooltip", { name: active.name })
        : t("device.exportProfile");
      setAttrIfChanged(exportButton, "title", exportLabel);
      setAttrIfChanged(exportButton, "aria-label", exportLabel);
    }
    menu.dataset.profileSignature = profilesMenuSignature();
    menu.dataset.profileContentSignature = profilesMenuContentSignature();
  }

  function bindProfileMenu(menu) {
    if (!menu || menu.dataset.profileMenuBound === "1") return;
    menu.dataset.profileMenuBound = "1";
    menu.addEventListener("click", (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      if (Date.now() < suppressProfileClickUntil) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const open = target.closest("[data-open-profile]");
      if (open) {
        openProfileDialog();
        return;
      }
      const importButton = target.closest("[data-import-profile]");
      if (importButton) {
        menu.hidden = true;
        openImportProfileDialog();
        return;
      }
      const exportButton = target.closest("[data-export-profile]");
      if (exportButton) {
        if (exportButton.disabled) return;
        menu.hidden = true;
        exportProfile();
        return;
      }
      const rename = target.closest("[data-rename-profile]");
      if (rename) {
        event.stopPropagation();
        const profile = S.profiles.find((p) => p.id === rename.dataset.renameProfile);
        if (!profile) return;
        menu.hidden = true;
        openRenameProfileDialog(profile);
        return;
      }
      const del = target.closest("[data-delete-profile]");
      if (del) {
        event.stopPropagation();
        const profile = S.profiles.find((p) => p.id === del.dataset.deleteProfile);
        if (!profile) return;
        openDeleteProfileDialog(profile);
        return;
      }
      const select = target.closest("[data-profile-id]");
      if (select) {
        const id = select.dataset.profileId;
        if (id === S.activeProfileId) {
          menu.hidden = true;
          return;
        }
        (async () => {
          try {
            await api("select_profile", { profileId: id });
            await loadState();
            menu.hidden = true;
            toast(t("device.profileSelected", { name: profileDisplayName() }));
            refreshAfterStateChange();
          } catch {
            /* toast já exibido */
          }
        })();
      }
    });
    menu.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      if (target.closest("[data-rename-profile], [data-delete-profile]")) return;
      const row = target.closest(".profile-row");
      if (!row || !menu.contains(row)) return;
      beginProfileDrag(event, row);
    });
  }

  const PROFILE_DRAG_THRESHOLD = 5;

  async function saveProfileOrder(orderedIds) {
    try {
      await api("reorder_profiles", { orderedIds });
      await loadState();
      if (isHomeRoute() && document.getElementById("home-screen")) updateHome();
      else refreshAfterStateChange();
    } catch {
      /* toast já exibido */
    }
  }

  function beginProfileDrag(event, row) {
    if (event.button !== 0) return;
    const profileId = row.dataset.profileRow;
    const profile = S.profiles.find((p) => p.id === profileId);
    if (!profile) return;
    const list = row.closest(".profile-menu-list");
    if (!list) return;
    const startX = event.clientX;
    const startY = event.clientY;
    const pointerId = event.pointerId;
    let dragging = false;
    let ghost = null;
    let dropTarget = null;
    let dropAfter = false;
    let lastX = startX;
    let lastY = startY;
    let scrollDirection = 0;
    let scrollFrame = null;
    let stopWatchingAbort = null;

    const clearDrop = () => {
      if (dropTarget) dropTarget.classList.remove("drop-before", "drop-after");
      dropTarget = null;
      dropAfter = false;
    };

    const setDrop = (target, after) => {
      if (target === dropTarget && after === dropAfter) return;
      clearDrop();
      dropTarget = target;
      dropAfter = after;
      target.classList.add(after ? "drop-after" : "drop-before");
    };

    const updateDropTarget = () => {
      if (!dragging) return;
      const rect = list.getBoundingClientRect();
      if (
        lastX < rect.left ||
        lastX > rect.right ||
        lastY < rect.top ||
        lastY > rect.bottom
      ) {
        clearDrop();
        return;
      }
      const items = Array.from(list.querySelectorAll(".profile-row")).filter(
        (el) => el !== row,
      );
      if (!items.length) {
        clearDrop();
        return;
      }
      const before = items.find((el) => {
        const itemRect = el.getBoundingClientRect();
        return lastY < itemRect.top + itemRect.height / 2;
      });
      if (before) setDrop(before, false);
      else setDrop(items[items.length - 1], true);
    };

    function scrollTick() {
      scrollFrame = null;
      if (!dragging || !scrollDirection) return;
      const before = list.scrollTop;
      list.scrollTop += scrollDirection * 12;
      if (list.scrollTop === before) {
        scrollDirection = 0;
      } else {
        updateDropTarget();
      }
      if (scrollDirection && scrollFrame === null) {
        scrollFrame = requestAnimationFrame(scrollTick);
      }
    }

    const updateAutoScroll = () => {
      if (!dragging) {
        scrollDirection = 0;
        return;
      }
      const rect = list.getBoundingClientRect();
      const inside =
        lastX >= rect.left &&
        lastX <= rect.right &&
        lastY >= rect.top &&
        lastY <= rect.bottom;
      scrollDirection = inside
        ? lastY < rect.top + 28
          ? -1
          : lastY > rect.bottom - 28
            ? 1
            : 0
        : 0;
      if (scrollDirection && scrollFrame === null) {
        scrollFrame = requestAnimationFrame(scrollTick);
      }
    };

    const finishProfileDrag = () => {
      document.removeEventListener("pointermove", onProfileMove);
      document.removeEventListener("pointerup", onProfileUp);
      document.removeEventListener("pointercancel", onProfileUp);
      try {
        if (row.hasPointerCapture(pointerId)) row.releasePointerCapture(pointerId);
      } catch {
        /* captura já liberada */
      }
      if (stopWatchingAbort) stopWatchingAbort();
      stopWatchingAbort = null;
      if (scrollFrame !== null) cancelAnimationFrame(scrollFrame);
      scrollFrame = null;
      scrollDirection = 0;
      clearDrop();
      if (ghost) ghost.remove();
      ghost = null;
      row.classList.remove("dragging");
      if (
        row.contains(document.activeElement) &&
        document.activeElement instanceof HTMLElement
      ) {
        document.activeElement.blur();
      }
      document.body.classList.remove("profile-dragging");
      dragging = false;
    };

    const onProfileMove = (moveEvent) => {
      if (!dragging) {
        if (
          Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) <
          PROFILE_DRAG_THRESHOLD
        ) {
          return;
        }
        dragging = true;
        try {
          row.setPointerCapture(moveEvent.pointerId);
        } catch {
          /* captura opcional */
        }
        row.classList.add("dragging");
        document.body.classList.add("profile-dragging");
        ghost = createDragGhost(profile.name, moveEvent.clientX, moveEvent.clientY);
      }
      moveEvent.preventDefault();
      lastX = moveEvent.clientX;
      lastY = moveEvent.clientY;
      if (ghost) positionDragGhost(ghost, lastX, lastY);
      updateDropTarget();
      updateAutoScroll();
    };

    const onProfileUp = (upEvent) => {
      const droppedTarget = dropTarget;
      const droppedAfter = dropAfter;
      const wasDragging = dragging;
      finishProfileDrag();
      if (!wasDragging) return;
      upEvent.preventDefault();
      suppressProfileClickUntil = Date.now() + 250;
      suppressProfileMenuCloseUntil = Date.now() + 250;
      if (!droppedTarget) return;
      const rows = Array.from(list.querySelectorAll(".profile-row"));
      const ids = rows.map((el) => el.dataset.profileRow);
      const from = ids.indexOf(profileId);
      const targetId = droppedTarget.dataset.profileRow;
      if (from < 0 || !targetId) return;
      ids.splice(from, 1);
      let insertAt = ids.indexOf(targetId);
      if (insertAt < 0) return;
      if (droppedAfter) insertAt += 1;
      if (insertAt === from) return;
      ids.splice(insertAt, 0, profileId);
      saveProfileOrder(ids);
    };

    stopWatchingAbort = watchDragAbort(() => {
      if (dragging) {
        suppressProfileClickUntil = Date.now() + 250;
        suppressProfileMenuCloseUntil = Date.now() + 250;
      }
      finishProfileDrag();
    });
    document.addEventListener("pointermove", onProfileMove, { passive: false });
    document.addEventListener("pointerup", onProfileUp);
    document.addEventListener("pointercancel", onProfileUp);
  }

  const homeCardSignatures = new WeakMap();

  function homeProfilesTipVisible() {
    if (!HomeCards) return false;
    return HomeCards.shouldShowProfilesTip({
      profiles: S.profiles,
      appVersion: S.appVersion,
      dismissed: Notices.isNoticeDismissed("profilesTip", S.appVersion),
    });
  }

  function homeNoteMarkup() {
    return `<div class="home-note notice-dismissable" id="home-profiles-tip">
      ${infoIcon()}
      <span>${esc(t("device.homeNote"))}</span>
      ${noticeDismissButtonMarkup("profilesTip")}
    </div>`;
  }

  function homeCardModels() {
    return HomeCards.buildCardModels({
      bindings: S.bindings,
      macros: S.macros,
      profileId: S.activeProfileId,
      keyboardLayout: keyboardSettings().layout,
      t,
    });
  }

  function homeKeyboardPreviewMarkup(preview) {
    const keys = preview.keys
      .map((key) => {
        const classes = `home-key${key.active ? " is-active" : ""}`;
        const fontSize = HomeCards.keyFontSize(key.label);
        return `<span class="${classes}" style="font-size:${fontSize}px" title="${esc(key.label)}">${esc(key.label)}</span>`;
      })
      .join("");
    const more =
      preview.more > 0
        ? `<span class="home-key home-key-more" title="${esc(preview.legend.moreLabel || "")}">+${preview.more}</span>`
        : "";
    const tight =
      preview.keys.length >= 6 &&
      (preview.more > 0 ||
        preview.keys.some((key) => Array.from(String(key.label ?? "")).length >= 4));
    const keysClass = `home-keys${tight ? " is-tight" : ""}`;
    let legend = "";
    if (preview.legend.kind === "single") {
      const full = `${preview.legend.keyLabel} · ${preview.legend.macroFullName}`;
      legend = `<span class="home-preview-legend" title="${esc(full)}"><strong class="home-preview-accent">${esc(preview.legend.keyLabel)}</strong> · <span class="home-preview-name">${esc(preview.legend.macroName)}</span></span>`;
    } else {
      legend = `<span class="home-preview-legend">${esc(preview.legend.text)}</span>`;
    }
    return `<div class="${keysClass}">${keys}${more}</div>${legend}`;
  }

  function homeMousePreviewMarkup(preview) {
    const highlighted = preview.highlighted || {};
    const svg = HomeCards.mousePreviewSvgMarkup(highlighted);
    const lines = preview.lines
      .map((line) => {
        if (line.kind === "single") {
          const full = `${line.button} · ${line.macroFullName}`;
          return `<span class="home-preview-legend" title="${esc(full)}"><strong class="home-preview-accent">${esc(line.button)}</strong> · <span class="home-preview-name">${esc(line.macroName)}</span></span>`;
        }
        if (line.kind === "multiButtons") {
          const buttons = line.buttons
            .map((button) => `<strong class="home-preview-accent">${esc(button)}</strong>`)
            .join(" · ");
          return `<span class="home-preview-legend">${buttons}</span>`;
        }
        if (line.kind === "count") {
          return `<span class="home-preview-sub">${esc(line.text)}</span>`;
        }
        return `<span class="home-preview-legend">${esc(line.text)}</span>`;
      })
      .join("");
    return `${svg}<div class="home-mouse-text">${lines}</div>`;
  }

  function homeCardMarkup(device, model) {
    const isKeyboard = device === "keyboard";
    const title = t(isKeyboard ? "device.keyboard" : "device.mouse");
    const description = t(
      isKeyboard ? "home.keyboardDescription" : "home.mouseDescription",
    );
    const action = t(
      isKeyboard ? "device.configureKeyboard" : "device.configureMouse",
    );
    const preview = isKeyboard
      ? homeKeyboardPreviewMarkup(model.preview)
      : homeMousePreviewMarkup(model.preview);
    return `<button type="button" class="device-card" data-nav="#/device/${device}" data-home-card="${device}" aria-label="${esc(model.ariaLabel)}">
      <div class="device-card-head">
        <span class="device-icon-box">${icon(isKeyboard ? "keyboard" : "mouse")}</span>
        <h2>${esc(title)}</h2>
        <span class="device-count-badge${model.count > 0 ? " is-active" : ""}" data-home-badge>${esc(model.badgeText)}</span>
      </div>
      <p class="device-card-desc">${esc(description)}</p>
      <div class="home-preview" data-home-preview="${device}">${preview}</div>
      <div class="device-card-foot">
        <span>${esc(action)}</span>
        ${icon("arrow_forward")}
      </div>
    </button>`;
  }

  function updateHomeNotice(screen) {
    const content = screen.querySelector(".home-content");
    if (!content) return;
    const existing = document.getElementById("home-profiles-tip");
    const show = homeProfilesTipVisible();
    if (show && !existing) {
      content.insertAdjacentHTML("beforeend", homeNoteMarkup());
      bindNoticeDismiss();
    } else if (!show && existing) {
      existing.remove();
    }
  }

  // Atualiza a tela inicial montada sem recriar a casca nem os cards que não
  // mudaram. Usada por ações locais (trocar/criar/importar/apagar/renomear
  // perfil) em vez de um render completo.
  function updateHome() {
    const screen = document.getElementById("home-screen");
    if (!screen || !HomeCards) return false;
    const name = profileDisplayName();
    setTextIfChanged(screen.querySelector("[data-home-profile-name]"), name);
    setAttrIfChanged(
      screen.querySelector("#profile-menu-btn"),
      "aria-label",
      t("device.profileChip", { name }),
    );
    const menu = screen.querySelector("#profile-menu");
    if (
      menu &&
      (!menu.hidden ||
        menu.dataset.profileContentSignature !== profilesMenuContentSignature())
    ) {
      syncProfileMenu(menu);
    }
    const models = homeCardModels();
    screen.querySelectorAll("[data-home-card]").forEach((card) => {
      const device = card.dataset.homeCard;
      const model = models[device];
      if (!model) return;
      const signature = HomeCards.modelSignature(model);
      if (homeCardSignatures.get(card) === signature) return;
      homeCardSignatures.set(card, signature);
      setAttrIfChanged(card, "aria-label", model.ariaLabel);
      const badge = card.querySelector("[data-home-badge]");
      if (badge) {
        setTextIfChanged(badge, model.badgeText);
        badge.classList.toggle("is-active", model.count > 0);
      }
      const preview = card.querySelector("[data-home-preview]");
      if (preview) {
        preview.innerHTML =
          device === "keyboard"
            ? homeKeyboardPreviewMarkup(model.preview)
            : homeMousePreviewMarkup(model.preview);
      }
    });
    updateHomeNotice(screen);
    return true;
  }

  function isHomeRoute() {
    const hash = location.hash || "#/home";
    return !hash.startsWith("#/device/") && !hash.startsWith("#/editor");
  }

  function refreshAfterStateChange() {
    if (isHomeRoute() && document.getElementById("home-screen")) {
      updateHome();
      return;
    }
    withScreenTransition(() => render());
  }

  function renderHome() {
    teardownDeviceView();
    const name = profileDisplayName();
    const models = homeCardModels();
    const notice = homeProfilesTipVisible() ? homeNoteMarkup() : "";

    app.innerHTML = `<div class="screen" id="home-screen">
      <header class="topbar">
        ${brand()}
        <div class="topbar-actions">
          ${settingsButtonMarkup()}
          <div class="menu-wrap">
            <button type="button" class="btn profile-btn" id="profile-menu-btn" aria-haspopup="menu" aria-expanded="false" aria-label="${esc(t("device.profileChip", { name }))}">
              ${icon("person")}
              <span class="profile-btn-name" data-home-profile-name>${esc(name)}</span>
              ${icon("expand_more")}
            </button>
            <div class="menu" id="profile-menu" hidden>
              ${profileMenuItemsMarkup()}
            </div>
          </div>
        </div>
      </header>

      <main class="home-main">
        <div class="home-inner">
          <div class="home-content">
            <header class="home-heading">
              <h1>${esc(t("home.title"))}</h1>
              <p>${esc(t("home.subtitle"))}</p>
            </header>

            <section class="device-grid">
              ${homeCardMarkup("keyboard", models.keyboard)}
              ${homeCardMarkup("mouse", models.mouse)}
            </section>

            ${notice}
          </div>
        </div>
      </main>

      <footer class="home-footer">
        <span class="home-footer-text">${esc(t("app.footerNote.before"))}<a class="home-footer-link" href="${esc(OPEN_SOURCE_URL)}" target="_blank" rel="noopener noreferrer">${esc(t("app.footerNote.link"))}</a>${esc(t("app.footerNote.after"))}</span>
      </footer>
    </div>`;

    bindSettingsButton();
    const footerLink = document.querySelector(".home-footer-link");
    if (footerLink) {
      footerLink.addEventListener("click", (event) => {
        event.preventDefault();
        openExternalUrl(OPEN_SOURCE_URL);
      });
    }
    const menuBtn = document.getElementById("profile-menu-btn");
    const menu = document.getElementById("profile-menu");
    menuBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      const opening = menu.hidden;
      if (opening) syncProfileMenu(menu);
      menu.hidden = !menu.hidden;
      menuBtn.setAttribute("aria-expanded", String(!menu.hidden));
    });
    menu.dataset.profileSignature = profilesMenuSignature();
    menu.dataset.profileContentSignature = profilesMenuContentSignature();
    bindProfileMenu(menu);
    document.querySelectorAll("[data-home-card]").forEach((card) => {
      homeCardSignatures.set(
        card,
        HomeCards.modelSignature(models[card.dataset.homeCard]),
      );
    });
    document.querySelectorAll("[data-nav]").forEach((el) =>
      el.addEventListener("click", () => nav(el.dataset.nav)),
    );
    bindNoticeDismiss();
  }

  /* ------------------------------------------------------------------ */
  /* Device screen                                                      */
  /* ------------------------------------------------------------------ */

  function deviceName(device) {
    return device === "keyboard" ? t("device.keyboard") : t("device.mouse");
  }

  function deviceIcon(device) {
    return device === "keyboard" ? "keyboard" : "mouse";
  }

  function isLockedKeyboardKey(id) {
    return Boolean(KEYBOARD_LAYOUT_DATA && KEYBOARD_LAYOUT_DATA.isLockedKey && KEYBOARD_LAYOUT_DATA.isLockedKey(id));
  }

  function lockedKeyTooltip() {
    return t("keyboard.fnLockedTooltip");
  }

  function deviceButtonLabel(id) {
    return S.device === "mouse" ? mouseKeyLabel(id) : keyLabel(id);
  }

  function macroBadgeText(device, buttonId) {
    if (device === "mouse") return buttonId;
    return KEYBOARD_LAYOUT_DATA.keyBadgeLabel(buttonId, keyboardSettings().layout, t);
  }

  function macroBadgesMarkup(macro) {
    const byDevice = {};
    S.bindings.forEach((binding) => {
      if (
        binding.profileId === S.activeProfileId &&
        !binding.disabled &&
        binding.macroId === macro.id &&
        !byDevice[binding.device]
      ) {
        byDevice[binding.device] = binding;
      }
    });
    const badges = ["keyboard", "mouse"]
      .filter((device) => byDevice[device])
      .map((device) => {
        const binding = byDevice[device];
        const fullLabel =
          device === "mouse" ? mouseKeyLabel(binding.buttonId) : keyFullLabel(binding.buttonId);
        return `<span class="macro-badge assigned" title="${esc(fullLabel)}" aria-label="${esc(fullLabel)}"><span class="macro-badge-label">${esc(
          macroBadgeText(device, binding.buttonId),
        )}</span></span>`;
      });
    if (!badges.length) {
      return `<span class="macro-badges"><span class="macro-badge empty" aria-hidden="true">—</span></span>`;
    }
    return `<span class="macro-badges">${badges.join("")}</span>`;
  }

  function fitMacroBadgeLabels(root) {
    if (!root) return;
    root.querySelectorAll(".macro-badge.assigned").forEach((badge) => {
      const label = badge.querySelector(".macro-badge-label");
      if (!label || label.dataset.fitDone === "1") return;
      if (!badge.isConnected || badge.clientWidth === 0) return;
      label.style.fontSize = "";
      let size = parseFloat(getComputedStyle(label).fontSize) || 9.5;
      const minSize = 9;
      let guard = 0;
      while (label.scrollWidth > label.clientWidth && size > minSize && guard < 40) {
        size = Math.max(minSize, size - 0.5);
        label.style.fontSize = `${size}px`;
        guard += 1;
      }
      label.dataset.fitDone = "1";
    });
  }

  function macroHasBindings(macro) {
    return S.bindings.some(
      (binding) =>
        binding.profileId === S.activeProfileId &&
        binding.macroId === macro.id &&
        !binding.disabled,
    );
  }

  function macroItemMarkup(macro) {
    const type = MACRO_TYPES[macro.macroType] || MACRO_TYPES.once;
    const typeLabel = t(type.labelKey);
    const stepLabel = t(
      macro.actions.length === 1 ? "macro.steps.one" : "macro.steps.many",
      { count: macro.actions.length },
    );
    const metaLabel = `${typeLabel} — ${stepLabel}`;
    const linked = macroHasBindings(macro);
    return `<div class="macro-item" role="button" tabindex="0" draggable="false" data-macro-id="${esc(macro.id)}" title="${esc(t("macro.dragHint"))}" aria-label="${esc(`${macro.name} — ${metaLabel} — ${t("macro.dragHint")}`)}">
      ${macroBadgesMarkup(macro)}
      <span class="macro-info">
        <span class="macro-name" title="${esc(macro.name)}">${esc(macro.name)}</span>
        <span class="macro-meta" title="${esc(metaLabel)}" aria-label="${esc(metaLabel)}">${macroTypeIconMarkup(macro.macroType, "macro-type-icon")}<span class="macro-meta-text">${esc(stepLabel)}</span></span>
      </span>
      <span class="macro-actions">
        ${linked ? `<button type="button" class="icon-btn" data-unbind-macro="${esc(macro.id)}" title="${esc(t("macro.unbind"))}" aria-label="${esc(t("macro.unbind"))}">${iconSvg("link_off")}</button>` : ""}
        <button type="button" class="icon-btn danger" data-delete-macro="${esc(macro.id)}" title="${esc(t("macro.delete"))}" aria-label="${esc(t("macro.delete"))}">${iconSvg("delete")}</button>
      </span>
    </div>`;
  }

  function macroItemUiSignature(macro) {
    return `${DeviceIncremental.macroItemSignature(
      macro,
      S.bindings,
      S.activeProfileId,
    )}|${keyboardSettings().layout}`;
  }

  function macroListEmptyMarkup(query) {
    return `<div class="empty-list">
        ${icon("bolt")}
        ${query ? esc(t("macro.emptySearch")) : t("macro.emptyDevice")}
      </div>`;
  }

  async function resetButtonBinding(device, buttonId) {
    try {
      await api("reset_binding", { device, buttonId });
      await loadState();
      return true;
    } catch {
      return false;
    }
  }

  async function unbindMacroBindings(macroId) {
    const bindings = S.bindings.filter(
      (binding) =>
        binding.profileId === S.activeProfileId && binding.macroId === macroId,
    );
    if (!bindings.length) return;
    try {
      for (const binding of bindings) {
        await api("reset_binding", {
          device: binding.device,
          buttonId: binding.buttonId,
        });
      }
      await loadState();
      toast(t("macro.unboundToast"));
      refreshDeviceView();
    } catch {
      /* toast já exibido */
    }
  }

  function bindMacroItemActions(item) {
    const unbind = item.querySelector("[data-unbind-macro]");
    if (unbind && !unbind.dataset.boundAction) {
      unbind.dataset.boundAction = "1";
      unbind.addEventListener("click", async (event) => {
        event.stopPropagation();
        event.preventDefault();
        await unbindMacroBindings(unbind.dataset.unbindMacro);
      });
    }
    const del = item.querySelector("[data-delete-macro]");
    if (del && !del.dataset.boundAction) {
      del.dataset.boundAction = "1";
      del.addEventListener("click", (event) => {
        event.stopPropagation();
        event.preventDefault();
        const macro = macroById(del.dataset.deleteMacro);
        if (!macro) return;
        confirmAction({
          title: t("macro.deleteTitle"),
          message: t("macro.deleteMessage", { name: macro.name }),
          confirmLabel: t("common.delete"),
          danger: true,
          onConfirm: async () => {
            try {
              await api("delete_macro", { id: macro.id });
              await loadState();
              toast(t("macro.deletedToast"));
              refreshDeviceView();
            } catch {
              /* toast já exibido */
            }
          },
        });
      });
    }
  }

  function bindMacroListItem(item) {
    item.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      if (event.target.closest("button")) return;
      beginMacroDrag(event, item);
    });
    item.addEventListener("click", (event) => {
      if (event.target.closest("button")) return;
      if (Date.now() < S.suppressMacroClickUntil) return;
      nav(`#/editor?device=${S.device}&id=${encodeURIComponent(item.dataset.macroId)}`);
    });
    item.addEventListener("keydown", (event) => {
      if (event.target !== item) return;
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      if (Date.now() < S.suppressMacroClickUntil) return;
      nav(`#/editor?device=${S.device}&id=${encodeURIComponent(item.dataset.macroId)}`);
    });
    bindMacroItemActions(item);
  }

  function bindMacroList() {
    document.querySelectorAll(".macro-item").forEach((item) => {
      if (!item.dataset.boundMacroItem) {
        item.dataset.boundMacroItem = "1";
        bindMacroListItem(item);
      }
    });
  }

  function createMacroItemElement(macro) {
    const template = document.createElement("template");
    template.innerHTML = macroItemMarkup(macro).trim();
    const item = template.content.firstElementChild;
    bindMacroListItem(item);
    item.dataset.boundMacroItem = "1";
    macroItemSignatures.set(item, macroItemUiSignature(macro));
    return item;
  }

  function updateMacroItemElement(item, macro) {
    const type = MACRO_TYPES[macro.macroType] || MACRO_TYPES.once;
    const typeLabel = t(type.labelKey);
    const stepLabel = t(
      macro.actions.length === 1 ? "macro.steps.one" : "macro.steps.many",
      { count: macro.actions.length },
    );
    const metaLabel = `${typeLabel} — ${stepLabel}`;
    const linked = macroHasBindings(macro);

    const badges = item.querySelector(".macro-badges");
    if (badges) {
      const holder = document.createElement("span");
      holder.innerHTML = macroBadgesMarkup(macro).trim();
      const nextBadges = holder.firstElementChild;
      if (nextBadges && nextBadges.outerHTML !== badges.outerHTML) {
        badges.replaceWith(nextBadges);
        fitMacroBadgeLabels(item);
      }
    }

    const name = item.querySelector(".macro-name");
    if (name) {
      setTextIfChanged(name, macro.name);
      setAttrIfChanged(name, "title", macro.name);
    }
    const meta = item.querySelector(".macro-meta");
    if (meta) {
      setAttrIfChanged(meta, "title", metaLabel);
      setAttrIfChanged(meta, "aria-label", metaLabel);
      const typeIcon = meta.querySelector(".macro-type-icon");
      const nextTypeKey = macroTypeKey(macro.macroType);
      if (typeIcon && typeIcon.dataset.macroType !== nextTypeKey) {
        const holder = document.createElement("span");
        holder.innerHTML = macroTypeIconMarkup(nextTypeKey, "macro-type-icon").trim();
        const nextIcon = holder.firstElementChild;
        if (nextIcon) typeIcon.replaceWith(nextIcon);
      }
      const metaText = meta.querySelector(".macro-meta-text");
      if (metaText) setTextIfChanged(metaText, stepLabel);
    }

    const ariaLabel = `${macro.name} — ${metaLabel} — ${t("macro.dragHint")}`;
    setAttrIfChanged(item, "aria-label", ariaLabel);

    const actions = item.querySelector(".macro-actions");
    if (actions) {
      const unbind = actions.querySelector("[data-unbind-macro]");
      if (linked && !unbind) {
        const template = document.createElement("template");
        template.innerHTML = `<button type="button" class="icon-btn" data-unbind-macro="${esc(macro.id)}" title="${esc(t("macro.unbind"))}" aria-label="${esc(t("macro.unbind"))}">${iconSvg("link_off")}</button>`;
        const button = template.content.firstElementChild;
        actions.prepend(button);
        bindMacroItemActions(item);
      } else if (!linked && unbind) {
        unbind.remove();
      }
    }
    macroItemSignatures.set(item, macroItemUiSignature(macro));
  }

  function renderMacroList() {
    const list = document.getElementById("macro-list");
    if (!list) return;
    const query = S.search.trim().toLowerCase();
    const macros = macrosForCurrent().filter((m) =>
      m.name.toLowerCase().includes(query),
    );
    if (!macros.length) {
      const stateKey = `empty:${query ? "search" : "device"}:${S.language}`;
      if (list.dataset.listState === stateKey) return;
      list.dataset.listState = stateKey;
      list.innerHTML = macroListEmptyMarkup(query);
      return;
    }
    if (list.dataset.listState) {
      delete list.dataset.listState;
      list.innerHTML = "";
    }

    const desiredIds = new Set(macros.map((macro) => macro.id));
    const existing = new Map();
    Array.from(list.children).forEach((child) => {
      const id = child.dataset?.macroId;
      if (id && desiredIds.has(id)) existing.set(id, child);
      else child.remove();
    });

    macros.forEach((macro, index) => {
      let item = existing.get(macro.id);
      const signature = macroItemUiSignature(macro);
      if (!item) {
        item = createMacroItemElement(macro);
        existing.set(macro.id, item);
      } else if (macroItemSignatures.get(item) !== signature) {
        updateMacroItemElement(item, macro);
      }
      const currentAt = list.children[index] || null;
      if (currentAt !== item) list.insertBefore(item, currentAt);
    });
    fitMacroBadgeLabels(list);
  }

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      const list = document.getElementById("macro-list");
      if (!list) return;
      list.querySelectorAll(".macro-badge-label").forEach((label) => {
        delete label.dataset.fitDone;
      });
      fitMacroBadgeLabels(list);
    });
  }

  const DRAG_GHOST_MARGIN = 8;
  const DRAG_GHOST_MAX_WIDTH_RATIO = 0.6;

  function positionDragGhost(ghost, clientX, clientY) {
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const margin = DRAG_GHOST_MARGIN;
    const maxWidth = Math.max(
      0,
      Math.min(viewportWidth - margin * 2, viewportWidth * DRAG_GHOST_MAX_WIDTH_RATIO),
    );
    ghost.style.maxWidth = `${maxWidth}px`;
    const rect = ghost.getBoundingClientRect();

    // Padrão: à direita e abaixo do cursor, sem cobrir o ponto em que ele está.
    let left = clientX + margin;
    if (left + rect.width > viewportWidth - margin) {
      left = clientX - rect.width - margin;
    }
    let top = clientY + margin;
    if (top + rect.height > viewportHeight - margin) {
      top = clientY - rect.height - margin;
    }

    left = Math.min(
      Math.max(left, margin),
      Math.max(margin, viewportWidth - margin - rect.width),
    );
    top = Math.min(
      Math.max(top, margin),
      Math.max(margin, viewportHeight - margin - rect.height),
    );

    ghost.style.left = `${left}px`;
    ghost.style.top = `${top}px`;
  }

  function createDragGhost(text, clientX, clientY) {
    const ghost = document.createElement("div");
    ghost.className = "drag-ghost";
    ghost.textContent = text;
    // Mede o elemento fora da área visível para não piscar no canto antes de posicionar.
    ghost.style.left = "-9999px";
    ghost.style.top = "-9999px";
    document.body.appendChild(ghost);
    positionDragGhost(ghost, clientX, clientY);
    return ghost;
  }

  function watchDragAbort(onAbort) {
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onAbort();
    };
    const onBlur = () => onAbort();
    document.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("blur", onBlur);
    };
  }

  const MACRO_DRAG_THRESHOLD = 5;

  function beginMacroDrag(event, item) {
    if (event.button !== 0) return;
    const macroId = item.dataset.macroId;
    const macro = macroById(macroId);
    if (!macro) return;

    const startX = event.clientX;
    const startY = event.clientY;
    const sidebar = item.closest(".device-sidebar");
    const canReorder = !S.search.trim();
    let dragging = false;
    let ghost = null;
    let hovered = null;
    let dropKey = null;
    let dropTarget = null;
    let dropAfter = false;
    let lastX = startX;
    let lastY = startY;
    let scrollDirection = 0;
    let scrollFrame = null;
    let stopWatchingAbort = null;

    const mouseStageRoot = () => document.querySelector(".mouse-stage");
    const setMouseDragUi = (key, forbidden, x, y, overMap) => {
      const stage = mouseStageRoot();
      if (!stage) return;
      const active = dragging && overMap;
      stage.classList.toggle("mouse-drop-mode", active);
      stage.querySelectorAll("[data-mouse-group]").forEach((node) => {
        const nodeKey = node.dataset.mouseGroup;
        const isValid = nodeKey !== "M1";
        node.classList.toggle("drop-ready", active && isValid);
        node.classList.toggle("drop-over", active && Boolean(key) && nodeKey === key);
        node.classList.toggle("drop-blocked", active && forbidden && nodeKey === "M1");
      });
      const hint = stage.querySelector(".mouse-drop-hint");
      if (hint) {
        if (active && (key || forbidden)) {
          hint.hidden = false;
          hint.textContent = forbidden
            ? t("mouse.dropM1Protected")
            : t("mouse.dropHint", { label: mouseKeyLabel(key), id: key });
          hint.style.left = `${x + 16}px`;
          hint.style.top = `${y + 16}px`;
        } else {
          hint.hidden = true;
          hint.textContent = "";
        }
      }
      document.body.style.cursor = active && forbidden ? "not-allowed" : "";
    };
    const clearMouseDragUi = () => {
      const stage = mouseStageRoot();
      if (stage) {
        stage.classList.remove("mouse-drop-mode");
        stage.querySelectorAll("[data-mouse-group]").forEach((node) => {
          node.classList.remove("drop-ready", "drop-over", "drop-blocked", "dragover");
        });
        const hint = stage.querySelector(".mouse-drop-hint");
        if (hint) {
          hint.hidden = true;
          hint.textContent = "";
        }
      }
      document.body.style.cursor = "";
    };

    const clearHover = () => {
      if (hovered) hovered.classList.remove("dragover");
      hovered = null;
      dropKey = null;
    };

    const clearDrop = () => {
      if (dropTarget) {
        dropTarget.classList.remove("drop-before", "drop-after");
      }
      dropTarget = null;
      dropAfter = false;
    };

    const setDrop = (target, after) => {
      if (target === dropTarget && after === dropAfter) return;
      clearDrop();
      dropTarget = target;
      dropAfter = after;
      target.classList.add(after ? "drop-after" : "drop-before");
    };

    const updateDropTarget = () => {
      const list = document.getElementById("macro-list");
      if (!list || !canReorder) {
        clearDrop();
        return;
      }
      const sidebarRect = (sidebar || list).getBoundingClientRect();
      if (
        lastX < sidebarRect.left ||
        lastX > sidebarRect.right ||
        lastY < sidebarRect.top ||
        lastY > sidebarRect.bottom
      ) {
        clearDrop();
        return;
      }
      const items = Array.from(list.querySelectorAll(".macro-item")).filter(
        (el) => el !== item,
      );
      if (!items.length) {
        clearDrop();
        return;
      }
      const beforeItem = items.find((el) => {
        const rect = el.getBoundingClientRect();
        return lastY < rect.top + rect.height / 2;
      });
      if (beforeItem) setDrop(beforeItem, false);
      else setDrop(items[items.length - 1], true);
    };

    function scrollTick() {
      scrollFrame = null;
      if (!dragging || !scrollDirection || !sidebar) return;
      const before = sidebar.scrollTop;
      sidebar.scrollTop += scrollDirection * 12;
      if (sidebar.scrollTop === before) {
        scrollDirection = 0;
      } else {
        updateDragFeedbacks();
      }
      if (scrollDirection && scrollFrame === null) {
        scrollFrame = requestAnimationFrame(scrollTick);
      }
    }

    const updateAutoScroll = () => {
      if (!sidebar || !dragging || !canReorder) {
        scrollDirection = 0;
        return;
      }
      const rect = sidebar.getBoundingClientRect();
      const inside =
        lastX >= rect.left &&
        lastX <= rect.right &&
        lastY >= rect.top &&
        lastY <= rect.bottom;
      scrollDirection = inside
        ? lastY < rect.top + 56
          ? -1
          : lastY > rect.bottom - 56
            ? 1
            : 0
        : 0;
      if (scrollDirection && scrollFrame === null) {
        scrollFrame = requestAnimationFrame(scrollTick);
      }
    };

    function updateDragFeedbacks() {
      const under = document.elementFromPoint(lastX, lastY);
      const deviceTarget = under ? under.closest("[data-device-key]") : null;
      const isMouse = S.device === "mouse";
      const stage = isMouse ? mouseStageRoot() : null;
      const overMap =
        Boolean(deviceTarget) || Boolean(stage && under && stage.contains(under));
      if (deviceTarget) {
        clearDrop();
        const key = deviceTarget.dataset.deviceKey;
        const lockedKeyboard =
          S.device === "keyboard" && Boolean(key) && isLockedKeyboardKey(key);
        const forbidden = (isMouse && key === "M1") || lockedKeyboard;
        const valid =
          !forbidden && !(isMouse && !["M2", "M3", "M4", "M5"].includes(key));
        const next = valid ? deviceTarget : null;
        if (next !== hovered) {
          if (hovered) hovered.classList.remove("dragover");
          hovered = next;
          if (hovered) hovered.classList.add("dragover");
        }
        dropKey = valid ? key : null;
        if (isMouse) {
          setMouseDragUi(dropKey, forbidden, lastX, lastY, true);
        } else {
          document.body.style.cursor = lockedKeyboard ? "not-allowed" : "";
        }
      } else {
        if (hovered) hovered.classList.remove("dragover");
        hovered = null;
        dropKey = null;
        if (isMouse) {
          setMouseDragUi(null, false, lastX, lastY, overMap);
        } else {
          document.body.style.cursor = "";
        }
        if (overMap) clearDrop();
        else if (canReorder) updateDropTarget();
        else clearDrop();
      }
      updateAutoScroll();
    }

    const finish = () => {
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointercancel", onUp);
      if (stopWatchingAbort) stopWatchingAbort();
      stopWatchingAbort = null;
      if (scrollFrame !== null) cancelAnimationFrame(scrollFrame);
      scrollFrame = null;
      scrollDirection = 0;
      clearHover();
      clearDrop();
      clearMouseDragUi();
      if (ghost) ghost.remove();
      ghost = null;
      item.classList.remove("dragging");
      if (document.activeElement === item) item.blur();
      document.body.classList.remove("macro-dragging");
      S.dragMacroId = null;
      dragging = false;
    };

    const onMove = (moveEvent) => {
      if (!dragging) {
        if (
          Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) <
          MACRO_DRAG_THRESHOLD
        ) {
          return;
        }
        dragging = true;
        S.dragMacroId = macroId;
        item.classList.add("dragging");
        document.body.classList.add("macro-dragging");
        ghost = createDragGhost(macro.name, moveEvent.clientX, moveEvent.clientY);
      }
      moveEvent.preventDefault();
      lastX = moveEvent.clientX;
      lastY = moveEvent.clientY;
      if (ghost) {
        positionDragGhost(ghost, lastX, lastY);
      }
      updateDragFeedbacks();
    };

    const onUp = async (upEvent) => {
      const droppedKey = dropKey;
      const droppedTarget = dropTarget;
      const droppedAfter = dropAfter;
      const wasDragging = dragging;
      finish();
      if (!wasDragging) return;
      // Evita que o clique disparado logo após soltar abra o editor da macro.
      S.suppressMacroClickUntil = Date.now() + 250;
      if (droppedKey) {
        upEvent.preventDefault();
        await bindMacroToKey(macroId, droppedKey);
        return;
      }
      if (!canReorder || !droppedTarget) return;
      const list = document.getElementById("macro-list");
      if (!list) return;
      const ids = Array.from(list.querySelectorAll(".macro-item")).map(
        (el) => el.dataset.macroId,
      );
      const from = ids.indexOf(macroId);
      const targetId = droppedTarget.dataset.macroId;
      if (from < 0 || !targetId) return;
      ids.splice(from, 1);
      let insertAt = ids.indexOf(targetId);
      if (insertAt < 0) return;
      if (droppedAfter) insertAt += 1;
      if (insertAt === from) return;
      ids.splice(insertAt, 0, macroId);
      saveMacroOrder(ids);
    };

    try {
      item.setPointerCapture(event.pointerId);
    } catch {
      /* captura opcional */
    }
    stopWatchingAbort = watchDragAbort(() => {
      if (dragging) S.suppressMacroClickUntil = Date.now() + 250;
      finish();
    });
    document.addEventListener("pointermove", onMove, { passive: false });
    document.addEventListener("pointerup", onUp);
    document.addEventListener("pointercancel", onUp);
  }

  async function saveMacroOrder(orderedIds) {
    try {
      await api("reorder_macros", { orderedIds });
      await loadState();
      renderMacroList();
    } catch {
      /* toast já exibido */
    }
  }

  function calloutClass(state) {
    if (state.kind === "macro") return "bound";
    if (state.kind === "disabled") return "disabled";
    return "";
  }

  function mouseSideFill(state) {
    return state.kind === "macro"
      ? "var(--svg-side-active)"
      : state.kind === "disabled"
        ? "var(--svg-side-disabled)"
        : "var(--svg-side-default)";
  }

  function mouseSideStroke(state) {
    return state.kind === "macro"
      ? "var(--svg-side-active-stroke)"
      : state.kind === "disabled"
        ? "var(--svg-side-disabled-stroke)"
        : "var(--outline-text)";
  }

  function mouseChipMarkup(key, name) {
    const unbindLabel = esc(t("macro.unbind"));
    return `<span class="callout-chip" title="${esc(name)}"><span class="callout-chip-name">${esc(name)}</span><button type="button" class="callout-chip-unbind" data-unbind-mouse="${key}" title="${unbindLabel}" aria-label="${unbindLabel}">${iconSvg("link_off")}</button></span>`;
  }

  function mouseCalloutInfo(key, state) {
    if (key === "M1") {
      return {
        title: t("mouse.m1LegendTitle"),
        subtitle: `<span class="callout-plain">${esc(t("mouse.m1LegendSubtitle"))}</span>`,
        aria: t("mouse.m1Aria"),
        cls: "locked",
      };
    }
    const label = mouseKeyLabel(key);
    const title = `${label} (${key})`;
    if (state.kind === "macro") {
      return {
        title,
        subtitle: mouseChipMarkup(key, state.macro.name),
        aria: t("mouse.ariaMacro", { label, id: key, macro: state.macro.name }),
        cls: "bound",
      };
    }
    if (state.kind === "disabled") {
      return {
        title,
        subtitle: `<span class="callout-plain">${esc(t("macro.infoDisabled"))}</span>`,
        aria: t("mouse.ariaDisabled", { label, id: key }),
        cls: "disabled",
      };
    }
    return {
      title,
      subtitle: `<span class="callout-plain">${esc(t("macro.infoNone"))}</span>`,
      aria: t("mouse.ariaNone", { label, id: key }),
      cls: "",
    };
  }

  function pixelStyle(rect) {
    return `left:${rect.x}px;top:${rect.y}px;width:${rect.width}px;height:${rect.height}px`;
  }

  function mouseLineStyle(button) {
    const { line, axis } = button;
    const thickness = MouseLayout.CONSTANTS.lineThickness;
    if (axis === "horizontal") {
      return `left:${Math.min(line.x1, line.x2)}px;top:${line.y1 - thickness / 2}px;width:${Math.abs(line.x2 - line.x1)}px;height:${thickness}px`;
    }
    return `left:${line.x1 - thickness / 2}px;top:${Math.min(line.y1, line.y2)}px;width:${thickness}px;height:${Math.abs(line.y2 - line.y1)}px`;
  }

  function mouseCalloutMarkup(button, state) {
    const info = mouseCalloutInfo(button.id, state);
    const ariaDisabled = button.locked ? ' aria-disabled="true"' : "";
    return `<div class="callout side-${button.side} ${info.cls}" role="button" tabindex="0" data-device-key="${button.id}" data-callout-key="${button.id}" data-mouse-group="${button.id}" aria-label="${esc(info.aria)}"${ariaDisabled} style="${pixelStyle(button.box)}">` +
      `<span class="callout-label"><strong>${esc(info.title)}</strong><small class="callout-sub">${info.subtitle}</small></span>` +
      `</div>`;
  }

  function mouseGroupMarkup(button) {
    const state =
      button.id === "M1" ? { kind: "default" } : bindingState("mouse", button.id);
    const cls = button.locked ? "locked" : calloutClass(state);
    const r = button.anchorRadius;
    const dot = button.locked
      ? ""
      : `<span class="mouse-dot" aria-hidden="true" data-mouse-group="${button.id}" style="left:${button.anchor.x - r}px;top:${button.anchor.y - r}px;width:${r * 2}px;height:${r * 2}px"></span>`;
    const hit = button.locked
      ? ""
      : `<span class="mouse-hit" aria-hidden="true" data-device-key="${button.id}" data-mouse-group="${button.id}" style="${pixelStyle(button.hitBox)}"></span>`;
    const lock = button.locked
      ? `<span class="m1-lock" data-device-key="M1" data-mouse-group="M1" data-mouse-hit="M1" aria-hidden="true" data-tooltip="${esc(t("mouse.m1CannotModifyTitle"))}" style="left:${button.anchor.x - r}px;top:${button.anchor.y - r}px;width:${r * 2}px;height:${r * 2}px">${icon("lock")}</span>`
      : "";
    return `<div class="mouse-callout-group ${cls}" data-mouse-group="${button.id}" data-callout-wrap-key="${button.id}">` +
      `<span class="mouse-line" aria-hidden="true" data-mouse-group="${button.id}" style="${mouseLineStyle(button)}"></span>` +
      `${dot}${hit}${mouseCalloutMarkup(button, state)}${lock}` +
      `</div>`;
  }

  function mouseViewMarkup() {
    const M = MouseLayout.MOUSE;
    const btn = MouseLayout.BY_ID;
    const stateFor = (key) =>
      key === "M1" ? { kind: "default" } : bindingState("mouse", key);
    const stateClass = (key) => {
      const state = stateFor(key);
      return key === "M1" ? "m1" : calloutClass(state);
    };
    const shapeStroke = "var(--outline-text)";
    const m4 = stateFor("M4");
    const m5 = stateFor("M5");
    return `<div class="mouse-stage">
      <div class="mouse-diagram">
        <svg viewBox="0 0 ${MouseLayout.VIEW.width} ${MouseLayout.VIEW.height}" class="mouse-svg" role="img" aria-label="${esc(t("mouse.diagramAria"))}">
          <rect x="${M.body.x}" y="${M.body.y}" width="${M.body.width}" height="${M.body.height}" rx="${M.body.rx}" fill="var(--svg-body)" stroke="var(--svg-body-stroke)" stroke-width="2"/>
          <path class="mouse-shape mouse-m1 ${stateClass("M1")}" data-mouse-group="M1" data-device-key="M1" d="${M.m1Path}" fill="var(--svg-m1)" stroke="${shapeStroke}" stroke-width="2" style="cursor:not-allowed">
            <title>${esc(t("mouse.m1CannotModifyTitle"))}</title>
          </path>
          <path class="mouse-shape mouse-m2 ${stateClass("M2")}" data-mouse-group="M2" data-device-key="M2" d="${M.m2Path}" fill="var(--svg-m2)" stroke="${shapeStroke}" stroke-width="2" style="cursor:pointer"/>
          <rect class="mouse-shape mouse-m3 ${stateClass("M3")}" data-mouse-group="M3" data-device-key="M3" x="${M.wheel.x}" y="${M.wheel.y}" width="${M.wheel.width}" height="${M.wheel.height}" rx="${M.wheel.rx}" fill="var(--svg-wheel)" stroke="${shapeStroke}" stroke-width="2" style="cursor:pointer"/>
          <rect class="mouse-shape mouse-m5 ${stateClass("M5")}" data-mouse-shape="M5" data-mouse-group="M5" data-device-key="M5" x="${M.sideM5.x}" y="${M.sideM5.y}" width="${M.sideM5.width}" height="${M.sideM5.height}" rx="${M.sideM5.rx}" fill="${mouseSideFill(m5)}" stroke="${mouseSideStroke(m5)}" stroke-width="2" style="cursor:pointer"/>
          <rect class="mouse-shape mouse-m4 ${stateClass("M4")}" data-mouse-shape="M4" data-mouse-group="M4" data-device-key="M4" x="${M.sideM4.x}" y="${M.sideM4.y}" width="${M.sideM4.width}" height="${M.sideM4.height}" rx="${M.sideM4.rx}" fill="${mouseSideFill(m4)}" stroke="${mouseSideStroke(m4)}" stroke-width="2" style="cursor:pointer"/>
        </svg>
        <div class="mouse-overlay">
          ${MouseLayout.BUTTONS.map((button) => mouseGroupMarkup(button)).join("")}
        </div>
      </div>
      <div class="mouse-drop-hint" hidden></div>
    </div>`;
  }

  // O mapa e seus rótulos ficam em frontend/keyboard-layout.js, compartilhado
  // com os testes. Aqui só consumimos a tabela e a função única de rótulos.
  const keyRowsForLayout = (layout) => KEYBOARD_LAYOUT_DATA.keyRowsForLayout(layout);
  const NAV_KEYS = KEYBOARD_LAYOUT_DATA.NAV_KEYS;
  const NUMPAD_KEYS = KEYBOARD_LAYOUT_DATA.NUMPAD_KEYS;

  function keyboardKeyMarkup(id, layout, style = "", extraClass = "") {
    const label = keyLabel(id, layout);
    const compactLabel =
      label.length > 5 || ["ScrollLock", "PrintScreen", "Pause"].includes(id);
    // Só o layout espanhol ajusta a fonte ao espaço real da tecla. Assim os
    // rótulos longos (Bloq Mayús, Impr Pant, Re Pág) nunca recebem reticências
    // e o ABNT2/US continuam com o desenho atual.
    const fitLabel = layout === "latinAmericanQwerty";
    const fit = KEYBOARD_LAYOUT_DATA.labelFit(label);
    const fitClass = fitLabel ? " key-fit" : "";
    const fitStyle = fitLabel ? `--label-chars:${fit.chars};` : "";
    const mainClass = `key-main${compactLabel ? " key-compact" : ""}`;
    const buttonStyle = `${style}${style ? ";" : ""}${fitStyle}`;
    if (isLockedKeyboardKey(id)) {
      const tooltip = lockedKeyTooltip();
      return `<button type="button" class="kb-key locked ${extraClass}${fitClass}" data-device-key="${esc(id)}" data-locked-key="true" aria-disabled="true" aria-label="${esc(`${label}: ${tooltip}`)}" data-tooltip="${esc(tooltip)}" style="${buttonStyle}">
      <span class="${mainClass}">${esc(label)}</span>
      <span class="key-lock" aria-hidden="true">${icon("lock")}</span>
    </button>`;
    }
    const state = bindingState("keyboard", id);
    const cls = state.kind === "macro" ? "bound" : state.kind === "disabled" ? "disabled" : "";
    const macroName = state.kind === "macro" ? state.macro.name : "";
    const title = `${label}${macroName ? ` — ${macroName}` : state.kind === "disabled" ? ` — ${t("macro.infoDisabled")}` : ""}`;
    return `<button type="button" class="kb-key ${cls} ${extraClass}${fitClass}" data-device-key="${esc(id)}" style="${buttonStyle}" title="${esc(title)}">
      <span class="${mainClass}">${esc(label)}</span>
      ${macroName ? `<span class="key-macro">${esc(macroName)}</span>` : ""}
    </button>`;
  }

  function keyboardViewMarkup() {
    const { size, layout } = keyboardSettings();
    // 60% keyboards have no dedicated F-row, navigation cluster or numpad.
    const layoutRows = keyRowsForLayout(layout);
    const visibleRows = size === "60" ? layoutRows.slice(1) : layoutRows;
    const mainRows = visibleRows.map((row) => {
      const keys = row
        .map(([id, units]) => {
          if (!id) {
            // O slot de 1,25u à direita do Caps precisa do mesmo box de uma tecla
            // para o Enter em L alinhar a base com o gap padrão. ABNT2 e espanhol
            // usam esse spacer; os espaços da fileira F continuam sem padding/borda.
            const spacerClass =
              KEYBOARD_LAYOUT_DATA.hasTallEnter(layout) && units === 1.25
                ? " kb-spacer-enter"
                : "";
            return `<span class="kb-spacer${spacerClass}" style="flex-grow:${units}" aria-hidden="true"></span>`;
          }
          const extraClass =
            KEYBOARD_LAYOUT_DATA.hasTallEnter(layout) && id === "Enter" ? "enter-key" : "";
          return keyboardKeyMarkup(id, layout, `flex-grow:${units}`, extraClass);
        })
        .join("");
      return `<div class="kb-row">${keys}</div>`;
    }).join("");

    const navKeys = NAV_KEYS.map(([id, col, row, colSpan = 1, rowSpan = 1]) =>
      keyboardKeyMarkup(
        id,
        layout,
        `grid-column:${col} / span ${colSpan};grid-row:${row} / span ${rowSpan}`,
      ),
    ).join("");

    const numpadKeys = NUMPAD_KEYS.map(([id, col, row, colSpan = 1, rowSpan = 1]) =>
      keyboardKeyMarkup(
        id,
        layout,
        `grid-column:${col} / span ${colSpan};grid-row:${row} / span ${rowSpan}`,
      ),
    ).join("");

    return `<div class="keyboard-wrap keyboard-${size}" style="grid-template-rows:repeat(${visibleRows.length},42px)">
      <div class="kb-main">${mainRows}</div>
      ${size === "60" ? "" : `<div class="kb-nav">${navKeys}</div>`}
      ${size === "100" ? `<div class="kb-numpad">${numpadKeys}</div>` : ""}
    </div>`;
  }

  function setMouseActiveKey(stage, key) {
    if (!stage) return;
    const current = stage.dataset.activeMouseKey || "";
    if (current === (key || "")) return;
    if (key) stage.dataset.activeMouseKey = key;
    else delete stage.dataset.activeMouseKey;
    stage.querySelectorAll("[data-mouse-group]").forEach((node) => {
      node.classList.toggle("is-active", node.dataset.mouseGroup === key);
    });
  }

  function bindMouseInteractions(root) {
    root.querySelectorAll(".mouse-stage [data-mouse-group]").forEach((node) => {
      if (node.dataset.mouseHoverBound) return;
      node.dataset.mouseHoverBound = "1";
      const key = node.dataset.mouseGroup;
      const stage = () => node.closest(".mouse-stage");
      node.addEventListener("pointerenter", () => setMouseActiveKey(stage(), key));
      node.addEventListener("pointerleave", (event) => {
        const to = event.relatedTarget;
        if (to && to.closest && to.closest(`[data-mouse-group="${key}"]`)) return;
        setMouseActiveKey(stage(), null);
      });
    });
    root.querySelectorAll(".mouse-stage .callout").forEach((callout) => {
      const key = callout.dataset.mouseGroup;
      const stage = () => callout.closest(".mouse-stage");
      callout.addEventListener("focus", () => setMouseActiveKey(stage(), key));
      callout.addEventListener("blur", (event) => {
        const to = event.relatedTarget;
        if (to && to.closest && to.closest(`[data-mouse-group="${key}"]`)) return;
        setMouseActiveKey(stage(), null);
      });
    });
  }

  function bindDeviceKeys(root = document) {
    bindMouseInteractions(root);
    if (!root.dataset || !root.dataset.mouseUnbindBound) {
      if (root.dataset) root.dataset.mouseUnbindBound = "1";
      root.addEventListener("click", async (event) => {
        const unbindButton =
          event.target && event.target.closest
            ? event.target.closest("[data-unbind-mouse]")
            : null;
        if (!unbindButton) return;
        event.preventDefault();
        event.stopPropagation();
        const key = unbindButton.dataset.unbindMouse;
        const state = bindingState("mouse", key);
        if (state.kind !== "macro") return;
        if (await resetButtonBinding("mouse", key)) {
          toast(t("macro.unboundToast"));
          refreshDeviceView();
        }
      });
    }
    root.querySelectorAll("[data-device-key]").forEach((el) => {
      const isLockedTarget = () =>
        (S.device === "keyboard" && isLockedKeyboardKey(el.dataset.deviceKey)) ||
        (S.device === "mouse" && el.dataset.deviceKey === "M1");
      el.addEventListener("dragover", (event) => {
        if (isLockedTarget()) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        el.classList.add("dragover");
      });
      el.addEventListener("dragleave", () => el.classList.remove("dragover"));
      el.addEventListener("drop", async (event) => {
        if (S.device === "keyboard" && isLockedKeyboardKey(el.dataset.deviceKey)) {
          event.preventDefault();
          el.classList.remove("dragover");
          return;
        }
        event.preventDefault();
        el.classList.remove("dragover");
        const macroId = event.dataTransfer.getData("text/plain") || S.dragMacroId;
        if (!macroId) return;
        await bindMacroToKey(macroId, el.dataset.deviceKey);
      });
      el.addEventListener("click", (event) => {
        if (event.target && event.target.closest && event.target.closest("[data-unbind-mouse]")) {
          return;
        }
        const key = el.dataset.deviceKey;
        if (S.device === "keyboard" && isLockedKeyboardKey(key)) {
          toast(lockedKeyTooltip(), "error");
          return;
        }
        if (S.device === "mouse") {
          const callout = root.querySelector
            ? root.querySelector(`.callout[data-callout-key="${key}"]`)
            : null;
          if (el.classList.contains("callout") && el.dataset.calloutKey === key) {
            if (key === "M1") {
              toast(t("device.m1CannotMacro"), "error");
              return;
            }
            openButtonDialog(key);
            return;
          }
          if (callout) callout.focus({ preventScroll: true });
          if (key === "M1") {
            toast(t("device.m1CannotMacro"), "error");
            return;
          }
          openButtonDialog(key);
          return;
        }
        openButtonDialog(key);
      });
      if (el.classList.contains("callout")) {
        el.addEventListener("keydown", (event) => {
          if (event.target && event.target.closest && event.target.closest("[data-unbind-mouse]")) {
            return;
          }
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          el.click();
        });
      }
    });
  }

  async function bindMacroToKey(macroId, buttonId) {
    if (S.device === "mouse" && buttonId === "M1") {
      toast(t("device.m1CannotMacro"), "error");
      return;
    }
    if (S.device === "keyboard" && isLockedKeyboardKey(buttonId)) {
      toast(lockedKeyTooltip(), "error");
      return;
    }
    const reservedKind = shortcutBlockedBindingKind(S.device, buttonId);
    if (reservedKind) {
      toast(
        t(
          reservedKind === "recording"
            ? "recordingShortcut.errorBindingReserved"
            : "pauseShortcut.errorBindingReserved",
        ),
        "error",
      );
      return;
    }
    const macro = macroById(macroId);
    if (!macro) return;
    try {
      await api("set_binding", { device: S.device, buttonId, macroId });
      await loadState();
      const label = deviceButtonLabel(buttonId);
      toast(t("device.boundToast", { macro: macro.name, label }));
      refreshDeviceView();
    } catch {
      /* toast já exibido */
    }
  }

  function openButtonDialog(buttonId) {
    if (S.device === "keyboard" && isLockedKeyboardKey(buttonId)) {
      toast(lockedKeyTooltip(), "error");
      return;
    }
    const label = deviceButtonLabel(buttonId);
    const state = bindingState(S.device, buttonId);
    const current =
      state.kind === "macro"
        ? state.macro.name
        : state.kind === "disabled"
          ? t("macro.infoDisabled")
          : t("button.default");
    const isM1 = S.device === "mouse" && buttonId === "M1";
    const active = document.activeElement;
    dialogReturnFocus =
      active && active.closest && active.closest(`.callout[data-callout-key="${buttonId}"]`)
        ? active.closest(`.callout[data-callout-key="${buttonId}"]`)
        : document.querySelector(`.callout[data-callout-key="${buttonId}"]`);
    const modal = openDialog({
      title: `${buttonId} — ${label}`,
      subtitle: t("button.current", { current }),
      body: `<div class="choice-list">
        <button type="button" class="choice" id="choice-select" ${isM1 ? "disabled" : ""}>
          ${icon("bolt")}
          <span><strong>${esc(t("button.selectMacro"))}</strong><small>${isM1 ? esc(t("button.selectMacroM1")) : esc(t("button.selectMacroDesc"))}</small></span>
          ${icon("chevron_right")}
        </button>
        <button type="button" class="choice" id="choice-reset">
          ${icon("restart_alt")}
          <span><strong>${esc(t("button.reset"))}</strong><small>${esc(t("button.resetDesc"))}</small></span>
        </button>
        <button type="button" class="choice danger" id="choice-disable" ${isM1 ? "disabled" : ""}>
          ${icon("block")}
          <span><strong>${esc(t("button.disable"))}</strong><small>${isM1 ? esc(t("button.disableM1")) : esc(t("button.disableDesc"))}</small></span>
        </button>
      </div>`,
      footer: `<button type="button" class="btn btn-secondary" data-close-dialog>${esc(t("common.close"))}</button>`,
    });

    modal.querySelector("[data-close-dialog]").addEventListener("click", closeDialog);
    modal.querySelector("#choice-select").addEventListener("click", () => {
      if (isM1) return;
      openMacroPicker(buttonId);
    });
    modal.querySelector("#choice-reset").addEventListener("click", async () => {
      if (!(await resetButtonBinding(S.device, buttonId))) return;
      closeDialog();
      toast(t("device.resetToast", { label }));
      refreshDeviceView();
    });
    const disable = modal.querySelector("#choice-disable");
    disable.addEventListener("click", async () => {
      if (isM1) return;
      try {
        await api("disable_binding", { device: S.device, buttonId });
        await loadState();
        closeDialog();
        toast(t("device.disabledToast", { label }));
        refreshDeviceView();
      } catch {
        /* toast já exibido */
      }
    });
  }

  function openMacroPicker(buttonId) {
    if (S.device === "mouse" && buttonId === "M1") {
      toast(t("device.m1CannotMacro"), "error");
      return;
    }
    if (S.device === "keyboard" && isLockedKeyboardKey(buttonId)) {
      toast(lockedKeyTooltip(), "error");
      return;
    }
    const reservedKind = shortcutBlockedBindingKind(S.device, buttonId);
    if (reservedKind) {
      toast(
        t(
          reservedKind === "recording"
            ? "recordingShortcut.errorBindingReserved"
            : "pauseShortcut.errorBindingReserved",
        ),
        "error",
      );
      return;
    }
    const macros = macrosForCurrent();
    const label = deviceButtonLabel(buttonId);
    if (!macros.length) {
      closeDialog();
      const modal = openDialog({
        title: t("button.pickerEmptyTitle"),
        subtitle: t("button.pickerEmptySubtitle", {
          device: deviceName(S.device).toLowerCase(),
          label,
        }),
        body: `<div class="empty-list" style="border:0">${icon("bolt")}${esc(t("button.pickerEmptyBody"))}</div>`,
        footer: `<button type="button" class="btn btn-secondary" data-close-dialog>${esc(t("common.cancel"))}</button>
          <button type="button" class="btn btn-primary" id="go-create">${icon("add")} ${esc(t("button.createMacro"))}</button>`,
      });
      modal.querySelector("[data-close-dialog]").addEventListener("click", closeDialog);
      modal.querySelector("#go-create").addEventListener("click", () => {
        closeDialog();
        nav(`#/editor?device=${S.device}&type=${S.selectedType}`);
      });
      return;
    }
    const modal = openDialog({
      title: t("button.pickerTitle"),
      subtitle: t("button.pickerSubtitle", { label }),
      wide: true,
      body: `<div class="choice-list">
        ${macros
          .map((macro) => {
            const type = MACRO_TYPES[macro.macroType] || MACRO_TYPES.once;
            const active = bindingState(S.device, buttonId);
            const selected = active.kind === "macro" && active.macro.id === macro.id;
            const stepLabel = t(
              macro.actions.length === 1 ? "macro.steps.one" : "macro.steps.many",
              { count: macro.actions.length },
            );
            return `<button type="button" class="choice ${selected ? "selected" : ""}" data-pick-macro="${esc(macro.id)}">
              ${macroTypeIconMarkup(macro.macroType, "choice-type-icon")}
              <span><strong>${esc(macro.name)}</strong><small>${esc(t(type.labelKey))} • ${esc(stepLabel)}</small></span>
              <span class="choice-end">${selected ? esc(t("button.pickerLinked")) : ""}</span>
            </button>`;
          })
          .join("")}
      </div>`,
      footer: `<button type="button" class="btn btn-secondary" data-close-dialog>${esc(t("common.cancel"))}</button>
        <button type="button" class="btn btn-danger" id="unbind">${icon("link_off")} ${esc(t("button.unbind"))}</button>`,
    });
    modal.querySelector("[data-close-dialog]").addEventListener("click", closeDialog);
    modal.querySelector("#unbind").addEventListener("click", async () => {
      try {
        await api("reset_binding", { device: S.device, buttonId });
        await loadState();
        closeDialog();
        refreshDeviceView();
      } catch {
        /* toast já exibido */
      }
    });
    modal.querySelectorAll("[data-pick-macro]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const macro = macroById(btn.dataset.pickMacro);
        if (!macro) return;
        try {
          await api("set_binding", { device: S.device, buttonId, macroId: macro.id });
          await loadState();
          closeDialog();
          toast(t("device.boundToast", { macro: macro.name, label }));
          refreshDeviceView();
        } catch {
          /* toast já exibido */
        }
      }),
    );
  }

  function keyboardOptionsMarkup() {
    const { size, layout } = keyboardSettings();
    return `<div class="keyboard-options">
      <label class="canvas-select">
        <span>${esc(t("keyboard.size"))}</span>
        <select id="keyboard-size-select" class="select" aria-label="${esc(t("keyboard.sizeAria"))}">
          ${KEYBOARD_SIZES.map((item) => `<option value="${esc(item.id)}" ${item.id === size ? "selected" : ""}>${esc(t(item.labelKey))}</option>`).join("")}
        </select>
      </label>
      <label class="canvas-select">
        <span>${esc(t("keyboard.layout"))}</span>
        <select id="keyboard-layout-select" class="select" aria-label="${esc(t("keyboard.layoutAria"))}">
          ${KEYBOARD_LAYOUTS.map((item) => `<option value="${esc(item.id)}" ${item.id === layout ? "selected" : ""}>${esc(t(item.labelKey))}</option>`).join("")}
        </select>
      </label>
    </div>`;
  }

  async function updateKeyboardSettings(patch) {
    const current = keyboardSettings();
    const next = {
      size: patch.size || current.size,
      layout: patch.layout || current.layout,
    };
    try {
      await api("update_profile_keyboard", {
        keyboardSize: next.size,
        keyboardLayout: next.layout,
      });
      await loadState();
      refreshDeviceView();
    } catch {
      /* toast já exibido */
    }
  }

  function bindDeviceResizer() {
    if (activeResizerCleanup) {
      activeResizerCleanup();
      activeResizerCleanup = null;
    }
    const handle = document.querySelector(".device-resizer");
    if (!handle || !PanelResize) return;

    let drag = null;
    let frame = null;
    let pendingWidth = null;

    const applyPending = () => {
      frame = null;
      if (pendingWidth === null) return;
      const width = pendingWidth;
      pendingWidth = null;
      leftPanelPreferred = PanelResize.clampToBounds(width);
      applyLeftPanelWidth(width);
    };

    const cancelFrame = () => {
      if (frame !== null) {
        cancelAnimationFrame(frame);
        frame = null;
      }
    };

    const endDrag = (save) => {
      if (!drag) return;
      const { pointerId, moved } = drag;
      cancelFrame();
      if (pendingWidth !== null) {
        const width = pendingWidth;
        pendingWidth = null;
        leftPanelPreferred = PanelResize.clampToBounds(width);
        applyLeftPanelWidth(width);
      }
      drag = null;
      document.body.classList.remove("panel-resizing");
      try {
        if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
      } catch {
        /* captura já liberada */
      }
      if (save && moved) PanelResize.saveWidth(leftPanelPreferred);
    };

    const onPointerDown = (event) => {
      if (event.button !== 0 || drag) return;
      drag = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startWidth: leftPanelWidth,
        moved: false,
      };
      document.body.classList.add("panel-resizing");
      try {
        handle.setPointerCapture(event.pointerId);
      } catch {
        /* captura opcional */
      }
    };

    const onPointerMove = (event) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      const dx = event.clientX - drag.startX;
      if (dx === 0) return;
      event.preventDefault();
      drag.moved = true;
      const next = PanelResize.clampWidth(drag.startWidth + dx, window.innerWidth);
      pendingWidth = next;
      if (frame === null) {
        frame = requestAnimationFrame(applyPending);
      }
    };

    const onPointerUp = (event) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      endDrag(true);
    };

    const onPointerCancel = (event) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      endDrag(false);
    };

    const onLostCapture = (event) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      endDrag(false);
    };

    const onBlur = () => endDrag(false);

    const onDoubleClick = (event) => {
      event.preventDefault();
      resetLeftPanelWidth();
    };

    const onKeyDown = (event) => {
      if (drag) return;
      if (event.key === "Enter") {
        event.preventDefault();
        resetLeftPanelWidth();
        return;
      }
      const next = PanelResize.stepWidth(
        leftPanelWidth,
        event.key,
        event.shiftKey,
        window.innerWidth,
      );
      if (next === null) return;
      event.preventDefault();
      if (next === leftPanelWidth) return;
      setLeftPanelPreference(next, false);
      scheduleLeftPanelSave();
    };

    handle.addEventListener("pointerdown", onPointerDown);
    handle.addEventListener("pointermove", onPointerMove);
    handle.addEventListener("pointerup", onPointerUp);
    handle.addEventListener("pointercancel", onPointerCancel);
    handle.addEventListener("lostpointercapture", onLostCapture);
    handle.addEventListener("dblclick", onDoubleClick);
    handle.addEventListener("keydown", onKeyDown);
    window.addEventListener("blur", onBlur);

    activeResizerCleanup = () => {
      cancelFrame();
      pendingWidth = null;
      drag = null;
      document.body.classList.remove("panel-resizing");
      handle.removeEventListener("pointerdown", onPointerDown);
      handle.removeEventListener("pointermove", onPointerMove);
      handle.removeEventListener("pointerup", onPointerUp);
      handle.removeEventListener("pointercancel", onPointerCancel);
      handle.removeEventListener("lostpointercapture", onLostCapture);
      handle.removeEventListener("dblclick", onDoubleClick);
      handle.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("blur", onBlur);
    };
  }

  function canvasHintText(device) {
    const bindingCount = S.bindings.filter(
      (b) => b.device === device && !b.disabled && b.macroId,
    ).length;
    return `${statusLabel(device)}${bindingCount ? ` • ${bindingCount} ${t(bindingCount === 1 ? "status.links.one" : "status.links.many")}` : ""}`;
  }

  function statusPillMarkup() {
    return `<span class="status-pill"><span class="status-dot ${S.enginePaused ? "default" : "live"}"></span><span class="status-text">${esc(S.enginePaused ? t("status.macrosPaused") : t("status.macrosActive"))}</span></span>`;
  }

  function pauseButtonInnerMarkup() {
    return `${S.enginePaused ? icon("play_arrow") : icon("pause")} ${esc(S.enginePaused ? t("device.resume") : t("device.pause"))}`;
  }

  function pauseButtonMarkup() {
    return `<button type="button" class="btn btn-sm" id="toggle-pause" data-pause-state="${S.enginePaused}" title="${esc(t("device.pauseTooltip", { shortcut: pauseShortcutLabel() }))}">${pauseButtonInnerMarkup()}</button>`;
  }

  function canvasViewMarkup(device) {
    return `<div class="canvas-head">
      <div class="canvas-title">${icon(deviceIcon(device))} ${esc(deviceName(device))}</div>
      <div class="canvas-head-actions">
        ${statusPillMarkup()}
        ${pauseButtonMarkup()}
      </div>
    </div>
    <div class="canvas-hint">${esc(canvasHintText(device))}</div>
    <div class="canvas-body ${device === "mouse" ? "mouse-body" : ""}">
      ${device === "mouse" ? mouseViewMarkup() : keyboardViewMarkup()}
    </div>
    <div class="canvas-foot">${device === "keyboard" ? keyboardOptionsMarkup() : ""}</div>`;
  }

  function fitMouseStage(view) {
    const stage = view?.querySelector(".mouse-stage");
    const diagram = stage?.querySelector(".mouse-diagram");
    if (!stage || !diagram) return;
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    if (!width || !height) return;
    const scale = MouseLayout.fitScale(width, height);
    const value = `scale(${scale})`;
    if (diagram.style.transform !== value) diagram.style.transform = value;
  }

  function setupMouseStage(view) {
    if (mouseStageObserver) {
      mouseStageObserver.disconnect();
      mouseStageObserver = null;
    }
    const stage = view?.querySelector(".mouse-stage");
    if (!stage) return;
    fitMouseStage(view);
    if (typeof ResizeObserver !== "undefined") {
      mouseStageObserver = new ResizeObserver(() => fitMouseStage(view));
      mouseStageObserver.observe(stage);
    }
  }

  function activeCanvasView() {
    return deviceView?.root?.querySelector(".canvas-stage .canvas-view:last-child") || null;
  }

  function updateTabButtons(device) {
    document.querySelectorAll("[data-device-tab]").forEach((btn) => {
      const active = btn.dataset.deviceTab === device;
      const className = `btn btn-sm ${active ? "btn-secondary" : "btn-ghost"}`;
      if (btn.className !== className) btn.className = className;
      const style = `border-color:${active ? "var(--outline)" : "transparent"}`;
      setAttrIfChanged(btn, "style", style);
    });
  }

  function syncPauseIndicators() {
    const view = deviceView && deviceView.root && deviceView.root.isConnected ? activeCanvasView() : null;
    if (!view) return;
    const head = view.querySelector(".canvas-head");
    if (!head) return;
    const pill = head.querySelector(".status-pill");
    if (pill) {
      const dot = pill.querySelector(".status-dot");
      const dotClass = `status-dot ${S.enginePaused ? "default" : "live"}`;
      if (dot && dot.className !== dotClass) dot.className = dotClass;
      const text = S.enginePaused ? t("status.macrosPaused") : t("status.macrosActive");
      setTextIfChanged(pill.querySelector(".status-text"), text);
    }
    const button = head.querySelector("#toggle-pause");
    if (button) {
      const paused = String(Boolean(S.enginePaused));
      if (button.dataset.pauseState !== paused) {
        button.dataset.pauseState = paused;
        button.innerHTML = pauseButtonInnerMarkup();
        setAttrIfChanged(button, "title", t("device.pauseTooltip", { shortcut: pauseShortcutLabel() }));
      }
    }
  }

  function updateKeyboardKeyElement(el, key) {
    if (isLockedKeyboardKey(key)) {
      el.classList.add("locked");
      return;
    }
    const layout = keyboardSettings().layout;
    const label = keyLabel(key, layout);
    const state = bindingState("keyboard", key);
    const bound = state.kind === "macro";
    const disabled = state.kind === "disabled";
    el.classList.toggle("bound", bound);
    el.classList.toggle("disabled", disabled);
    const macroName = bound ? state.macro.name : "";
    const title = `${label}${macroName ? ` — ${macroName}` : disabled ? ` — ${t("macro.infoDisabled")}` : ""}`;
    setAttrIfChanged(el, "title", title);
    let macroSpan = el.querySelector(".key-macro");
    if (macroName) {
      if (!macroSpan) {
        macroSpan = document.createElement("span");
        macroSpan.className = "key-macro";
        el.appendChild(macroSpan);
      }
      setTextIfChanged(macroSpan, macroName);
    } else if (macroSpan) {
      macroSpan.remove();
    }
  }

  function updateMouseCalloutElement(view, key) {
    const state = bindingState("mouse", key);
    const info = mouseCalloutInfo(key, state);
    const cls = info.cls;
    view.querySelectorAll(`.callout[data-callout-key="${key}"]`).forEach((element) => {
      element.classList.toggle("bound", cls === "bound");
      element.classList.toggle("disabled", cls === "disabled");
      const small = element.querySelector("small");
      if (small && small.innerHTML !== info.subtitle) small.innerHTML = info.subtitle;
      setAttrIfChanged(element, "aria-label", info.aria);
    });
    view.querySelectorAll(`.mouse-callout-group[data-callout-wrap-key="${key}"]`).forEach((wrapper) => {
      wrapper.classList.toggle("bound", cls === "bound");
      wrapper.classList.toggle("disabled", cls === "disabled");
    });
    if (key === "M4" || key === "M5") {
      const fill = mouseSideFill(state);
      const stroke = mouseSideStroke(state);
      view.querySelectorAll(`[data-mouse-shape="${key}"]`).forEach((shape) => {
        setAttrIfChanged(shape, "fill", fill);
        setAttrIfChanged(shape, "stroke", stroke);
      });
    } else if (key !== "M1") {
      view.querySelectorAll(`.mouse-shape[data-mouse-group="${key}"]`).forEach((shape) => {
        shape.classList.toggle("bound", cls === "bound");
        shape.classList.toggle("disabled", cls === "disabled");
      });
    }
  }

  function syncCanvasBindings(view, device) {
    if (!view) return;
    if (device === "keyboard") {
      const layout = keyboardSettings().layout;
      view.querySelectorAll(".kb-key[data-device-key]").forEach((button) => {
        const key = button.dataset.deviceKey;
        const signature = `${DeviceIncremental.bindingFingerprint(
          "keyboard",
          key,
          S.bindings,
          S.macros,
          S.activeProfileId,
        )}|${layout}`;
        if (keyElementSignatures.get(button) === signature) return;
        keyElementSignatures.set(button, signature);
        updateKeyboardKeyElement(button, key);
      });
    } else {
      for (const key of ["M1", "M2", "M3", "M4", "M5"]) {
        const signature = DeviceIncremental.bindingFingerprint(
          "mouse",
          key,
          S.bindings,
          S.macros,
          S.activeProfileId,
        );
        const marker = view.querySelector(`.callout[data-callout-key="${key}"]`);
        if (!marker) continue;
        if (keyElementSignatures.get(marker) === signature) continue;
        keyElementSignatures.set(marker, signature);
        updateMouseCalloutElement(view, key);
      }
    }
  }

  function syncKeyboardSelects(view) {
    const { size, layout } = keyboardSettings();
    const sizeSelect = view.querySelector("#keyboard-size-select");
    if (sizeSelect && sizeSelect.value !== size) sizeSelect.value = size;
    const layoutSelect = view.querySelector("#keyboard-layout-select");
    if (layoutSelect && layoutSelect.value !== layout) layoutSelect.value = layout;
  }

  function syncDeviceChrome() {
    if (!deviceView) return;
    const device = deviceView.device;
    const profileName = profileDisplayName();
    const profileChip = t("device.profileChip", { name: profileName });
    const subtitle = deviceView.root.querySelector(".topbar .brand-subtitle");
    setTextIfChanged(subtitle, `Macrit • ${deviceName(device)}`);
    const chip = deviceView.root.querySelector(".topbar .user-chip");
    const chipLabel = chip?.querySelector(".user-chip-label");
    if (chipLabel) {
      setTextIfChanged(chipLabel, profileChip);
      setAttrIfChanged(chip, "title", profileChip);
    }
    updateTabButtons(device);
    const hint = deviceView.root.querySelector(".device-sidebar [data-sidebar-hint]");
    if (hint) {
      setTextIfChanged(
        hint,
        t("device.sidebarHint", { device: deviceName(device).toLowerCase() }),
      );
    }
    const view = activeCanvasView();
    if (view) {
      const canvasHint = view.querySelector(".canvas-hint");
      setTextIfChanged(canvasHint, canvasHintText(device));
    }
  }

  async function toggleEnginePause() {
    pauseCommandPending = true;
    try {
      const state = await api("set_engine_paused", { paused: !S.enginePaused });
      S.enginePaused = !!state.enginePaused;
      toast(S.enginePaused ? t("device.macrosPausedToast") : t("device.macrosResumedToast"));
      syncPauseIndicators();
    } catch {
      /* toast já exibido */
    } finally {
      pauseCommandPending = false;
    }
  }

  function bindCanvasControls(view, device) {
    if (!view) return;
    const pause = view.querySelector("#toggle-pause");
    if (pause) pause.addEventListener("click", toggleEnginePause);
    if (device === "keyboard") {
      const sizeSelect = view.querySelector("#keyboard-size-select");
      if (sizeSelect) {
        sizeSelect.addEventListener("change", (event) => {
          updateKeyboardSettings({ size: event.target.value });
        });
      }
      const layoutSelect = view.querySelector("#keyboard-layout-select");
      if (layoutSelect) {
        layoutSelect.addEventListener("change", (event) => {
          updateKeyboardSettings({ layout: event.target.value });
        });
      }
    }
  }

  function finishCanvasSwap(stage) {
    const views = Array.from(stage.querySelectorAll(".canvas-view"));
    views.forEach((view, index) => {
      if (index < views.length - 1) {
        view.remove();
        return;
      }
      view.classList.remove("canvas-view-overlay", "canvas-view-leaving");
    });
  }

  function swapCanvasView(device, animate) {
    const stage = deviceView?.root?.querySelector(".canvas-stage");
    if (!stage) return;
    canvasSwapToken += 1;
    const token = canvasSwapToken;
    finishCanvasSwap(stage);
    const oldView = stage.querySelector(".canvas-view");
    const newView = document.createElement("div");
    newView.className = "canvas-view";
    newView.dataset.deviceView = device;
    newView.innerHTML = canvasViewMarkup(device);
    bindCanvasControls(newView, device);
    bindDeviceKeys(newView);
    setupMouseStage(newView);
    if (device === "keyboard") {
      const { size, layout } = keyboardSettings();
      deviceView.keyboardKey = `${size}:${layout}`;
    }

    if (!animate || prefersReducedMotion() || !oldView) {
      if (oldView) oldView.replaceWith(newView);
      else stage.appendChild(newView);
      return;
    }

    // Build the incoming view hidden underneath the old one, then fade the old
    // one out to reveal it: the canvas is never blank and its height is kept
    // by the old view until the transition finishes.
    newView.classList.add("canvas-view-overlay");
    stage.appendChild(newView);
    void newView.offsetHeight;
    void oldView.offsetHeight;
    oldView.classList.add("canvas-view-leaving");
    let finished = false;
    const done = () => {
      if (finished || token !== canvasSwapToken) return;
      finished = true;
      oldView.remove();
      newView.classList.remove("canvas-view-overlay");
    };
    oldView.addEventListener("transitionend", (event) => {
      if (event.target === oldView && event.propertyName === "opacity") done();
    });
    setTimeout(done, DeviceIncremental.TAB_TRANSITION_MS + 80);
  }

  function switchDeviceTab(device, { updateHash = false } = {}) {
    if (!deviceView || !deviceView.root.isConnected) {
      S.device = device;
      if (updateHash && location.hash !== `#/device/${device}`) {
        location.hash = `#/device/${device}`;
      } else {
        render();
      }
      return;
    }
    if (deviceView.device === device) {
      if (updateHash && location.hash !== `#/device/${device}`) {
        location.hash = `#/device/${device}`;
      }
      return;
    }
    const plan = DeviceIncremental.tabSwitchPlan(deviceView.device, device);
    const oldView = activeCanvasView();
    const active = document.activeElement;
    const refocusTab = !active || active === document.body || (oldView && oldView.contains(active));
    S.device = device;
    deviceView.device = device;
    updateTabButtons(device);
    syncDeviceChrome();
    swapCanvasView(device, plan.transition);
    if (refocusTab) {
      const tab = document.querySelector(`[data-device-tab="${device}"]`);
      if (tab) tab.focus({ preventScroll: true });
    }
    if (updateHash && location.hash !== `#/device/${device}`) {
      location.hash = `#/device/${device}`;
    }
  }

  function refreshDeviceView() {
    if (!deviceView || !deviceView.root.isConnected) {
      render();
      return;
    }
    const device = deviceView.device;
    if (device === "keyboard") {
      const { size, layout } = keyboardSettings();
      const keyboardKey = `${size}:${layout}`;
      if (deviceView.keyboardKey !== keyboardKey) {
        deviceView.keyboardKey = keyboardKey;
        const view = activeCanvasView();
        const body = view?.querySelector(".canvas-body");
        if (body) {
          body.innerHTML = keyboardViewMarkup();
          bindDeviceKeys(body);
        }
        if (view) syncKeyboardSelects(view);
      }
    }
    syncDeviceChrome();
    renderMacroList();
    const view = activeCanvasView();
    syncCanvasBindings(view, device);
    syncPauseIndicators();
  }

  function renderDevice() {
    const device = S.device;
    if (deviceView && deviceView.root && deviceView.root.isConnected) {
      if (deviceView.device !== device) {
        switchDeviceTab(device);
      } else {
        refreshDeviceView();
      }
      return;
    }
    teardownDeviceView();
    const profileName = profileDisplayName();
    const profileChip = t("device.profileChip", { name: profileName });
    const { size, layout } = keyboardSettings();

    app.innerHTML = `<div class="screen">
      <header class="topbar">
        ${brand(`Macrit • ${deviceName(device)}`)}
        <div class="topbar-actions">
          ${settingsButtonMarkup()}
          <div class="device-tabs" style="display:flex;align-items:center;background:var(--surface-lowest);border:1px solid var(--outline-variant);border-radius:3px;padding:3px;gap:3px">
            <button type="button" class="btn btn-sm ${device === "keyboard" ? "btn-secondary" : "btn-ghost"}" data-device-tab="keyboard" style="border-color:${device === "keyboard" ? "var(--outline)" : "transparent"}">${icon("keyboard")} ${esc(t("device.tabKeyboard"))}</button>
            <button type="button" class="btn btn-sm ${device === "mouse" ? "btn-secondary" : "btn-ghost"}" data-device-tab="mouse" style="border-color:${device === "mouse" ? "var(--outline)" : "transparent"}">${icon("mouse")} ${esc(t("device.tabMouse"))}</button>
          </div>
          <div class="user-chip" title="${esc(profileChip)}">${icon("person")}<span class="user-chip-label">${esc(profileChip)}</span></div>
          <button type="button" class="btn" data-nav="#/home">${icon("arrow_back")} ${esc(t("device.backHome"))}</button>
        </div>
      </header>

      <main class="device-layout">
        <aside class="device-sidebar">
          <button type="button" class="btn btn-primary" id="create-macro-btn">
            ${icon("add")} ${esc(t("device.createMacro"))}
          </button>

          <div class="search-row">
            ${icon("search")}
            <input id="macro-search" type="text" placeholder="${esc(t("device.searchPlaceholder"))}" value="${esc(S.search)}" autocomplete="off" />
          </div>

          <div id="macro-list" class="macro-list"></div>

          ${noticeIsVisible("dragHint") ? `<div class="sidebar-note notice-dismissable">
            <div class="sidebar-note-head">${infoIcon()}<span data-sidebar-hint>${esc(t("device.sidebarHint", { device: deviceName(device).toLowerCase() }))}</span></div>
            ${noticeDismissButtonMarkup("dragHint")}
          </div>` : ""}
        </aside>

        <div class="device-resizer" role="separator" aria-orientation="vertical" tabindex="0" aria-label="${esc(t("panel.resizeAria"))}" title="${esc(t("panel.resizeTooltip"))}" aria-valuemin="${PanelResize ? PanelResize.MIN_WIDTH : 300}" aria-valuemax="${PanelResize ? PanelResize.maxWidth(window.innerWidth) : 560}" aria-valuenow="${leftPanelWidth}"></div>

        <section class="device-canvas">
          <div class="canvas-stage">
            <div class="canvas-view" data-device-view="${device}">
              ${canvasViewMarkup(device)}
            </div>
          </div>
        </section>
      </main>
    </div>`;

    deviceView = {
      device,
      root: app.querySelector(".screen"),
      keyboardKey: `${size}:${layout}`,
    };

    bindSettingsButton();
    document.querySelectorAll("[data-device-tab]").forEach((btn) =>
      btn.addEventListener("click", () => {
        switchDeviceTab(btn.dataset.deviceTab, { updateHash: true });
      }),
    );
    document.querySelectorAll("[data-nav]").forEach((el) =>
      el.addEventListener("click", () => nav(el.dataset.nav)),
    );
    document.getElementById("create-macro-btn").addEventListener("click", () => {
      nav(`#/editor?device=${device}&type=once`);
    });
    const search = document.getElementById("macro-search");
    search.addEventListener("input", () => {
      S.search = search.value;
      renderMacroList();
    });

    renderMacroList();
    const view = activeCanvasView();
    bindCanvasControls(view, device);
    bindDeviceKeys(view);
    setupMouseStage(view);
    bindDeviceResizer();
    bindNoticeDismiss();
    syncPauseIndicators();
  }

  /* ------------------------------------------------------------------ */
  /* Editor                                                             */
  /* ------------------------------------------------------------------ */

  const DelayUnits = window.MacritDelayUnits;
  const RecordingPreview = window.MacritRecordingPreview;

  function delayFormat(ms, unit) {
    return DelayUnits.formatDelayValue(ms, unit, S.language);
  }

  function delayErrorText(reason) {
    return t(reason === "range" ? "editor.delayOutOfRange" : "editor.delayInvalid");
  }

  // Applies the shared infinite-delay rule to the editor actions. Used by the
  // type switcher, the editor opening, saving and the step-back reset, so the
  // invariant lives in one place (DelayUnits.normalizeInfiniteDelays).
  function applyInfiniteRuleToEditor(editor, options = {}) {
    const { notify = true } = options;
    const wasInfinite = editor.actions.map((action) => action && action.kind === "delayInfinite");
    const count = DelayUnits.normalizeInfiniteDelays(editor.type, editor.actions);
    if (count > 0 && editor.fixedDelay) {
      editor.actions.forEach((action, index) => {
        if (wasInfinite[index] && action.kind === "delay" && !editor.fixedDelayOriginal.has(action)) {
          editor.fixedDelayOriginal.set(action, { ms: action.ms, unit: action.unit });
        }
      });
      applyFixedDelayToActions(editor);
    }
    if (count > 0 && notify) {
      toast(
        t(count === 1 ? "editor.infiniteConverted.one" : "editor.infiniteConverted.many", { count }),
      );
    }
    return count;
  }

  function applyFixedDelayToActions(editor) {
    editor.actions.forEach((action) => {
      if (action.kind === "delay") {
        action.ms = editor.fixedDelayMs;
        action.unit = editor.fixedDelayUnit;
      }
    });
  }

  function rememberFixedDelayOriginals(editor) {
    editor.fixedDelayOriginal = new Map();
    editor.actions.forEach((action) => {
      if (action.kind === "delay") {
        editor.fixedDelayOriginal.set(action, {
          ms: action.ms,
          unit: DelayUnits.unitForAction(action),
        });
      }
    });
  }

  function restoreFixedDelayOriginals(editor) {
    editor.actions.forEach((action) => {
      if (action.kind === "delay" && editor.fixedDelayOriginal.has(action)) {
        const original = editor.fixedDelayOriginal.get(action);
        action.ms = original.ms;
        action.unit = original.unit;
      }
    });
    editor.fixedDelayOriginal = new Map();
  }

  function ensureEditor(params) {
    const id = params.get("id") || "";
    const device = params.get("device") === "keyboard" ? "keyboard" : "mouse";
    const type = MACRO_TYPES[params.get("type")] ? params.get("type") : "once";
    const key = `${device}:${id || "new"}:${type}`;
    if (S.editor && S.editor.key === key) return;

    if (id) {
      const macro = macroById(id);
      if (macro) {
        const actions = JSON.parse(JSON.stringify(macro.actions));
        // Defense in depth: the backend already normalizes profiles on load.
        DelayUnits.ensureDelayUnits(actions);
        DelayUnits.normalizeInfiniteDelays(macro.macroType, actions);
        DelayUnits.ensureDelayUnits(actions);
        S.editor = {
          key,
          id: macro.id,
          device,
          name: macro.name,
          type: macro.macroType,
          actions,
          original: {
            name: macro.name,
            type: macro.macroType,
            actions: JSON.parse(JSON.stringify(actions)),
          },
          dirty: false,
          recording: false,
          recordingPreview: [],
          followRecording: true,
          capture: null,
          fixedDelay: false,
          fixedDelayMs: 1,
          fixedDelayUnit: "ms",
          fixedDelayOriginal: new Map(),
        };
        return;
      }
    }
    S.editor = {
      key,
      id: null,
      device,
      name: "",
      type,
      actions: [],
      original: { name: "", type, actions: [] },
      dirty: false,
      recording: false,
      recordingPreview: [],
      followRecording: true,
      capture: null,
      fixedDelay: false,
      fixedDelayMs: 1,
      fixedDelayUnit: "ms",
      fixedDelayOriginal: new Map(),
    };
  }

  function stepIcon(action) {
    if (action.kind === "key") return "keyboard";
    if (action.kind === "mouse") return "mouse";
    if (action.kind === "delay" || action.kind === "delayInfinite") return "hourglass_empty";
    if (action.kind === "launch") return "launch";
    if (action.kind === "system") return "settings_power";
    if (action.kind === "scroll") return "swap_vert";
    return "bolt";
  }

  function scrollClicksLabel(count) {
    return t(Number(count) === 1 ? "editor.scrollClicks.one" : "editor.scrollClicks.many");
  }

  const DELAY_UNIT_LABEL_KEYS = {
    ms: "editor.unitMs",
    s: "editor.unitSeconds",
    min: "editor.unitMinutes",
    infinite: "editor.unitInfinite",
  };
  const DELAY_UNIT_NAME_KEYS = {
    ms: "editor.unitNameMs",
    s: "editor.unitNameSeconds",
    min: "editor.unitNameMinutes",
    infinite: "editor.unitNameInfinite",
  };

  function delayUnitLabel(unit) {
    return t(DELAY_UNIT_LABEL_KEYS[unit] || "editor.unitMs");
  }

  function delayUnitFullLabel(unit) {
    return t(DELAY_UNIT_NAME_KEYS[unit] || "editor.unitNameMs");
  }

  function delayUnitAriaLabel(unit) {
    return t("editor.delayUnitAriaLabel", { unit: delayUnitFullLabel(unit) });
  }

  function stepMarkup(action, index, blocked = false, readOnly = false) {
    let content = "";
    const capturing = !readOnly && S.editor?.capture?.index === index;
    if (action.kind === "key") {
      const label = capturing ? t("editor.press") : keyLabel(action.id);
      const direction = action.down ? t("editor.pressDown") : t("editor.release");
      const keyMarkup = readOnly
        ? `<span class="step-key static">${esc(label)}</span>`
        : `<button type="button" class="step-key ${capturing ? "capturing" : ""}" data-edit-key="${index}" title="${esc(`${keyFullLabel(action.id)} — ${t("editor.changeKeyTitle")}`)}">${esc(label)}</button>`;
      content = `<span class="step-icon">${icon("keyboard")}</span>
        ${keyMarkup}
        <span class="step-dir" title="${esc(direction)}">${icon(action.down ? "south" : "north")}</span>
        <span class="step-label" style="color:var(--on-surface-variant);font-size:10px">${esc(direction)}</span>`;
    } else if (action.kind === "mouse") {
      const label = capturing ? t("editor.press") : action.button || "M1";
      const direction = action.down ? t("editor.pressDown") : t("editor.release");
      const keyMarkup = readOnly
        ? `<span class="step-key static">${esc(label)}</span>`
        : `<button type="button" class="step-key ${capturing ? "capturing" : ""}" data-edit-key="${index}" title="${esc(t("editor.changeMouseTitle"))}">${esc(label)}</button>`;
      content = `<span class="step-icon">${icon("mouse")}</span>
        ${keyMarkup}
        <span class="step-dir" title="${esc(direction)}">${icon(action.down ? "south" : "north")}</span>
        <span class="step-label" style="color:var(--on-surface-variant);font-size:10px">${esc(action.label || t("editor.click"))} • ${esc(direction)}</span>`;
    } else if (action.kind === "delay" || action.kind === "delayInfinite") {
      const editor = S.editor;
      const isInfinite = action.kind === "delayInfinite";
      const isToggle = editor.type === "toggle";
      const locked = editor.fixedDelay && !isInfinite;
      const unit = isInfinite
        ? "infinite"
        : locked
          ? editor.fixedDelayUnit
          : DelayUnits.unitForAction(action);
      const displayMs = isInfinite ? null : locked ? editor.fixedDelayMs : action.ms;
      const unitTitle = !isToggle ? t("editor.infiniteOnlyToggle") : delayUnitAriaLabel(unit);
      const unitOptions = [
        { value: "ms", label: delayUnitLabel("ms"), disabled: false },
        { value: "s", label: delayUnitLabel("s"), disabled: false },
        { value: "min", label: delayUnitLabel("min"), disabled: false },
        { value: "infinite", label: delayUnitLabel("infinite"), disabled: !isToggle },
      ]
        .map(
          (option) =>
            `<option value="${option.value}" ${unit === option.value ? "selected" : ""} ${option.disabled ? "disabled" : ""}>${esc(option.label)}</option>`,
        )
        .join("");
      const field = isInfinite
        ? `<span class="step-delay-infinite" title="${esc(t("editor.infiniteTooltip", { shortcut: pauseShortcutLabel() }))}">∞</span>`
        : readOnly
          ? `<span class="step-delay-input step-readonly-field">${esc(delayFormat(displayMs, unit))}</span>`
          : `<input class="step-delay-input" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${esc(delayFormat(displayMs, unit))}" data-delay-index="${index}" aria-label="${esc(t("editor.delayAria"))}" ${locked ? "disabled" : ""} />`;
      const unitField = readOnly
        ? `<span class="step-unit-select step-readonly-select" title="${esc(unitTitle)}">${esc(delayUnitLabel(unit))}</span>`
        : `<select class="step-unit-select" data-delay-unit="${index}" aria-label="${esc(delayUnitAriaLabel(unit))}" title="${esc(unitTitle)}" ${locked ? "disabled" : ""}>${unitOptions}</select>`;
      const notes = [];
      if (isInfinite) {
        notes.push(`<span class="step-note step-note-infinite">${esc(t("editor.infiniteNextSteps"))}</span>`);
        if (editor.fixedDelay) {
          notes.push(`<span class="step-note">${esc(t("editor.infiniteFixedDelayNote"))}</span>`);
        }
      }
      content = `<span class="step-icon">${icon("hourglass_empty")}</span>
        ${field}
        ${unitField}
        <span class="step-label" style="color:var(--on-surface-variant);font-size:10px">${esc(t("editor.delay"))}</span>
        ${notes.join("")}`;
    } else if (action.kind === "launch") {
      content = `<span class="step-icon green">${icon("launch")}</span>
        <span class="step-key static" style="min-width:0;max-width:330px;justify-content:flex-start;overflow:hidden;text-overflow:ellipsis" title="${esc(action.path)}">${esc(basename(action.path))}</span>
        <span class="step-label" style="color:var(--on-surface-variant);font-size:10px" title="${esc(action.path)}">${esc(truncateMiddle(action.path, 40))}</span>`;
    } else if (action.kind === "system") {
      const sys = SYSTEM_ACTIONS[action.action] || { labelKey: "actions.system", icon: "settings_power" };
      content = `<span class="step-icon">${icon(sys.icon)}</span>
        <span class="step-label">${esc(t(sys.labelKey))}</span>`;
    } else if (action.kind === "scroll") {
      const down = action.direction === "down";
      const label = t(down ? "editor.scrollDown" : "editor.scrollUp");
      const clicks = Math.max(1, Number(action.clicks) || 1);
      const scrollButton = readOnly
        ? `<span class="step-key static">${esc(label)}</span>`
        : `<button type="button" class="step-key" data-toggle-scroll="${index}" title="${esc(t("editor.scrollToggleTitle"))}">${esc(label)}</button>`;
      const scrollField = readOnly
        ? `<span class="step-delay-input step-readonly-field">${clicks}</span>`
        : `<input class="step-delay-input" type="number" min="1" max="100000" value="${clicks}" data-scroll-index="${index}" aria-label="${esc(t("editor.scrollCountAria"))}" title="${esc(t("editor.scrollDistanceHint"))}" />`;
      content = `<span class="step-icon">${icon(down ? "south" : "north", "step-scroll-arrow")}</span>
        ${scrollButton}
        ${scrollField}
        <span class="step-unit">${esc(scrollClicksLabel(clicks))}</span>`;
    }
    const actions = readOnly
      ? ""
      : `<span class="step-actions">
        ${
          action.kind === "launch"
            ? `<button type="button" class="icon-btn" data-change-launch="${index}" title="${esc(t("editor.changeApp"))}" aria-label="${esc(t("editor.changeApp"))}">${iconSvg("folder_open")}</button>`
            : ""
        }
        <button type="button" class="icon-btn danger" data-remove-step="${index}" title="${esc(t("editor.removeStep"))}" aria-label="${esc(t("editor.removeStep"))}">${iconSvg("delete")}</button>
      </span>`;
    return `<div class="step${blocked ? " step-blocked" : ""}${readOnly ? " step-readonly" : ""}" draggable="false" data-step-index="${index}">
      <span class="step-no">${index + 1}</span>
      <span class="drag-handle" title="${esc(t("editor.dragReorder"))}">${reorderArrowsIcon()}</span>
      <span class="step-content">${content}</span>
      ${actions}
    </div>`;
  }

  function updateEditorFooterButtons() {
    const editor = S.editor;
    const clearBtn = document.getElementById("clear-steps");
    if (!editor || !clearBtn) return;
    const recording = !!editor.recording;
    const empty = !editor.actions.length;
    const disabled = recording || empty;
    const reason = recording
      ? t("editor.clearAllDisabledRecording")
      : empty
        ? t("editor.clearAllDisabledEmpty")
        : "";
    clearBtn.setAttribute("aria-disabled", disabled ? "true" : "false");
    clearBtn.title = disabled ? reason : t("editor.clearAll");
    clearBtn.setAttribute("aria-label", disabled ? `${t("editor.clearAll")} — ${reason}` : t("editor.clearAll"));
  }

  function renderSteps() {
    updateEditorFooterButtons();
    const timeline = document.getElementById("timeline");
    if (!timeline) return;
    const editor = S.editor;
    const readOnly = !!editor.recording;
    const preview = readOnly && Array.isArray(editor.recordingPreview) ? editor.recordingPreview : [];
    const actions = readOnly ? editor.actions.concat(preview) : editor.actions;
    if (!actions.length) {
      timeline.innerHTML = `<div class="timeline-empty">${icon("playlist_add")}${t("editor.emptyTimeline")}</div>`;
      return;
    }
    const firstInfinite = actions.findIndex((action) => action && action.kind === "delayInfinite");
    timeline.innerHTML = actions
      .map((action, index) =>
        stepMarkup(
          action,
          index,
          firstInfinite !== -1 && index > firstInfinite && action.kind !== "delayInfinite",
          readOnly,
        ),
      )
      .join("");
    if (readOnly) return;
    timeline.querySelectorAll("[data-remove-step]").forEach((btn) =>
      btn.addEventListener("click", () => {
        editor.actions.splice(Number(btn.dataset.removeStep), 1);
        editor.dirty = true;
        renderSteps();
      }),
    );
    timeline.querySelectorAll("[data-delay-index]").forEach((input) => {
      const index = Number(input.dataset.delayIndex);
      const action = editor.actions[index];
      if (!action || action.kind !== "delay") return;
      const unit = editor.fixedDelay ? editor.fixedDelayUnit : DelayUnits.unitForAction(action);
      const apply = (showError) => {
        const result = DelayUnits.evaluateDelayInput(input.value, unit);
        if (!result.valid) {
          input.classList.add("invalid");
          if (showError) {
            toast(delayErrorText(result.reason), "error");
            input.value = delayFormat(action.ms, unit);
            input.classList.remove("invalid");
          }
          return false;
        }
        input.classList.remove("invalid");
        action.ms = result.ms;
        editor.dirty = true;
        return true;
      };
      input.addEventListener("input", () => apply(false));
      input.addEventListener("change", () => {
        if (apply(true)) input.value = delayFormat(action.ms, unit);
      });
    });
    timeline.querySelectorAll("[data-delay-unit]").forEach((select) => {
      select.addEventListener("change", () => {
        const index = Number(select.dataset.delayUnit);
        const action = editor.actions[index];
        if (!action || editor.fixedDelay) return;
        const value = select.value;
        if (value === "infinite") {
          if (editor.type !== "toggle") {
            renderSteps();
            return;
          }
          editor.actions[index] = { kind: "delayInfinite" };
        } else if (action.kind === "delayInfinite") {
          editor.actions[index] = { kind: "delay", ms: 50, unit: value };
        } else if (action.kind === "delay") {
          // Changing the unit only changes how the duration is shown.
          action.unit = value;
        }
        editor.dirty = true;
        renderSteps();
      });
    });
    timeline.querySelectorAll("[data-scroll-index]").forEach((input) => {
      const applyScrollClicks = () => {
        const index = Number(input.dataset.scrollIndex);
        const action = editor.actions[index];
        if (!action || action.kind !== "scroll") return;
        const value = Math.max(1, Math.min(100_000, Math.round(Number(input.value) || 1)));
        action.clicks = value;
        editor.dirty = true;
        if (input.value !== String(value)) input.value = String(value);
        const unit = input.nextElementSibling;
        if (unit && unit.classList.contains("step-unit")) unit.textContent = scrollClicksLabel(value);
      };
      input.addEventListener("input", applyScrollClicks);
      input.addEventListener("change", applyScrollClicks);
    });
    timeline.querySelectorAll("[data-toggle-scroll]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const index = Number(btn.dataset.toggleScroll);
        const action = editor.actions[index];
        if (!action || action.kind !== "scroll") return;
        action.direction = action.direction === "down" ? "up" : "down";
        editor.dirty = true;
        renderSteps();
      }),
    );

    timeline.querySelectorAll("[data-change-launch]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const index = Number(btn.dataset.changeLaunch);
        const path = await api("pick_executable");
        if (path) {
          editor.actions[index].path = path;
          editor.dirty = true;
          renderSteps();
        }
      }),
    );

    timeline.querySelectorAll("[data-edit-key]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const index = Number(btn.dataset.editKey);
        const action = editor.actions[index];
        if (action && action.kind === "key" && SpecialKeys.isSpecialKey(action.id)) {
          openSpecialKeyDialog(index);
        } else {
          startKeyCapture(index);
        }
      }),
    );

    timeline.querySelectorAll(".step").forEach((row) => {
      row.addEventListener("pointerdown", (event) => beginStepReorder(event, row));
    });
  }

  function startKeyCapture(index) {
    const editor = S.editor;
    if (!editor || editor.recording) return;
    const action = editor.actions[index];
    if (!action || (action.kind !== "key" && action.kind !== "mouse")) return;
    editor.capture = { index };
    renderSteps();
    toast(t("editor.capturePrompt"));
  }

  function applyCapturedInput(id, label, isMouse) {
    const editor = S.editor;
    const capture = editor?.capture;
    if (!editor || !capture) return;
    const action = editor.actions[capture.index];
    if (!action) {
      editor.capture = null;
      renderSteps();
      return;
    }
    const down = !!action.down;
    editor.actions[capture.index] = isMouse
      ? { kind: "mouse", button: id, label, down }
      : { kind: "key", id, label, down };
    editor.capture = null;
    editor.dirty = true;
    renderSteps();
    toast(t("editor.captureChanged", { step: capture.index + 1, label }));
  }

  function beginStepReorder(event, row) {
    if (event.button !== 0) return;
    if (event.target.closest("button, input, select, .step-actions")) return;
    const editor = S.editor;
    if (!editor) return;
    const from = Number(row.dataset.stepIndex);
    if (Number.isNaN(from)) return;

    const startX = event.clientX;
    const startY = event.clientY;
    let dragging = false;
    let ghost = null;
    let hovered = null;
    let targetIndex = null;
    let stopWatchingAbort = null;

    const clearHover = () => {
      if (hovered) hovered.classList.remove("dragover");
      hovered = null;
      targetIndex = null;
    };

    const finish = () => {
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointercancel", onUp);
      if (stopWatchingAbort) stopWatchingAbort();
      stopWatchingAbort = null;
      clearHover();
      if (ghost) ghost.remove();
      ghost = null;
      row.classList.remove("dragging");
      document.body.classList.remove("step-dragging");
      dragging = false;
    };

    const onMove = (moveEvent) => {
      if (!dragging) {
        if (Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 6) {
          return;
        }
        dragging = true;
        row.classList.add("dragging");
        document.body.classList.add("step-dragging");
        ghost = createDragGhost(
          t("editor.dragStep", { step: from + 1 }),
          moveEvent.clientX,
          moveEvent.clientY,
        );
      }
      moveEvent.preventDefault();
      if (ghost) {
        positionDragGhost(ghost, moveEvent.clientX, moveEvent.clientY);
      }
      const under = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY);
      const target = under ? under.closest(".step") : null;
      const next = target && target !== row ? target : null;
      if (next !== hovered) {
        clearHover();
        hovered = next;
        if (hovered) {
          hovered.classList.add("dragover");
          targetIndex = Number(hovered.dataset.stepIndex);
        }
      }
    };

    const onUp = () => {
      const wasDragging = dragging;
      const to = targetIndex;
      finish();
      if (!wasDragging || to === null || Number.isNaN(to) || to === from) return;
      const [moved] = editor.actions.splice(from, 1);
      editor.actions.splice(to, 0, moved);
      editor.dirty = true;
      renderSteps();
    };

    try {
      row.setPointerCapture(event.pointerId);
    } catch {
      /* captura opcional */
    }
    stopWatchingAbort = watchDragAbort(finish);
    document.addEventListener("pointermove", onMove, { passive: false });
    document.addEventListener("pointerup", onUp);
    document.addEventListener("pointercancel", onUp);
  }

  function editorTypeMarkup() {
    return Object.entries(MACRO_TYPES)
      .map(([key, type]) => {
        const label = t(type.descKey || type.labelKey);
        return `<button type="button" class="type-icon-btn ${S.editor.type === key ? "selected" : ""}" data-editor-type="${key}" title="${esc(label)}" aria-label="${esc(label)}">${macroTypeIconMarkup(key, "type-icon-svg")}</button>`;
      })
      .join("");
  }

  function renderEditor() {
    teardownDeviceView();
    const editor = S.editor;
    const profileName = profileDisplayName();
    const profileChip = t("device.profileChip", { name: profileName });
    const typeInfo = MACRO_TYPES[editor.type];

    app.innerHTML = `<div class="screen">
      <header class="topbar">
        ${brand(t("editor.brand"))}
        <div class="topbar-actions">
          ${settingsButtonMarkup()}
          <div class="user-chip" title="${esc(profileChip)}">${icon("person")}<span class="user-chip-label">${esc(profileChip)}</span></div>
          <button type="button" class="btn" id="editor-back">${icon("arrow_back")} ${esc(t("editor.back"))}</button>
        </div>
      </header>

      <main class="editor-main">
        <div class="editor-inner">
          <section class="editor-head">
            <input id="macro-name" class="macro-name-input" type="text" maxlength="60" placeholder="${esc(t("editor.namePlaceholder"))}" value="${esc(editor.name)}" aria-label="${esc(t("editor.nameAria"))}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-autocomplete="none" />
            <div class="type-switcher">
              <span class="type-switcher-label">${esc(t("editor.typesLabel"))}</span>
              <div class="type-icon-row" id="editor-types">${editorTypeMarkup()}</div>
              <div class="type-caption">
                <span class="type-caption-label" id="type-label">${esc(t(typeInfo.labelKey))}</span>
                <span class="type-caption-desc" id="type-desc">${esc(t(typeInfo.descKey))}</span>
              </div>
            </div>
          </section>

          <section class="editor-timeline-wrap">
            <div class="editor-timeline-top">
              <div class="timeline-head">
                <h2>${esc(t("editor.heading"))}</h2>
              </div>

              <div class="editor-controls-row">
                <div class="fixed-delay-row">
                  <input type="checkbox" id="fixed-delay-toggle" aria-label="${esc(t("editor.fixedDelay"))}" ${editor.fixedDelay ? "checked" : ""} />
                  <span>${esc(t("editor.fixedDelay"))}</span>
                  <input id="fixed-delay-value" class="step-delay-input" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${esc(delayFormat(editor.fixedDelayMs, editor.fixedDelayUnit))}" aria-label="${esc(t("editor.fixedDelayAria"))}" ${editor.fixedDelay ? "" : "disabled"} />
                  <select id="fixed-delay-unit" class="step-unit-select fixed-delay-unit-select" aria-label="${esc(delayUnitAriaLabel(editor.fixedDelayUnit))}" title="${esc(delayUnitAriaLabel(editor.fixedDelayUnit))}" ${editor.fixedDelay ? "" : "disabled"}>
                    ${DelayUnits.FINITE_UNITS.map(
                      (unit) =>
                        `<option value="${unit}" ${editor.fixedDelayUnit === unit ? "selected" : ""}>${esc(delayUnitLabel(unit))}</option>`,
                    ).join("")}
                  </select>
                </div>

                <div class="timeline-toolbar">
                  <div class="menu-wrap">
                    <button type="button" class="btn btn-primary btn-icon" id="plus-btn" aria-label="${esc(t("editor.addAction"))}" aria-haspopup="menu" aria-expanded="false">${icon("add")}</button>
                    <div class="menu left" id="plus-menu" hidden>
                      <button type="button" class="menu-item" data-add="record">${icon("fiber_manual_record")}<span>${esc(t("editor.addRecord"))}</span></button>
                      <button type="button" class="menu-item" data-add="launch">${icon("launch")}<span>${esc(t("editor.addLaunch"))}</span></button>
                      <button type="button" class="menu-item" data-add="system">${icon("settings_power")}<span style="flex:1">${esc(t("editor.addSystem"))}</span>${icon("chevron_right")}</button>
                      <button type="button" class="menu-item" data-add="specialKey">${icon("keyboard")}<span style="flex:1">${esc(t("editor.addSpecialKey"))}</span>${icon("chevron_right")}</button>
                      <button type="button" class="menu-item" data-add="delay">${icon("timer")}<span style="flex:1">${esc(t("editor.addDelay"))}</span><span class="mono" style="font-size:10px;color:var(--on-surface-variant)">50ms</span></button>
                      <button type="button" class="menu-item" data-add="scroll" title="${esc(t("editor.scrollDistanceHint"))}">${icon("swap_vert")}<span style="flex:1">${esc(t("editor.addScroll"))}</span>${icon("unfold_more")}</button>
                    </div>
                  </div>
                  <button type="button" class="record-btn ${editor.recording ? "recording" : ""}" id="record-btn" tabindex="-1">
                    <span class="rec-dot"></span>
                    <span>${esc(editor.recording ? t("editor.stop") : t("editor.record"))}</span>
                  </button>
                </div>
              </div>
            </div>

            <div class="timeline-box">
              <div id="recording-banner"></div>
              <div class="timeline" id="timeline" tabindex="-1"></div>
            </div>
          </section>

          <footer class="editor-footer">
            <button type="button" class="btn btn-secondary editor-clear-btn" id="clear-steps">${esc(t("editor.clearAll"))}</button>
            <button type="button" class="btn btn-secondary" id="reset-macro">${esc(t("editor.stepBack"))}</button>
            <button type="button" class="btn btn-primary" id="save-macro">${esc(t("common.save"))}</button>
          </footer>
        </div>
      </main>
    </div>`;

    bindSettingsButton();
    const nameInput = document.getElementById("macro-name");
    nameInput.addEventListener("input", () => {
      editor.name = nameInput.value;
      editor.dirty = true;
    });
    nameInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        saveMacro();
      }
    });

    document.querySelectorAll("[data-editor-type]").forEach((btn) =>
      btn.addEventListener("click", () => {
        editor.type = btn.dataset.editorType;
        editor.dirty = true;
        document.querySelectorAll("[data-editor-type]").forEach((el) =>
          el.classList.toggle("selected", el === btn),
        );
        const typeLabel = document.getElementById("type-label");
        if (typeLabel) typeLabel.textContent = t(MACRO_TYPES[editor.type].labelKey);
        const typeDesc = document.getElementById("type-desc");
        if (typeDesc) typeDesc.textContent = t(MACRO_TYPES[editor.type].descKey);
        // The invariant is enforced here too so the list immediately reflects
        // the converted 50 ms delays and disabled Infinite option.
        applyInfiniteRuleToEditor(editor, { notify: true });
        renderSteps();
      }),
    );

    const plusBtn = document.getElementById("plus-btn");
    const plusMenu = document.getElementById("plus-menu");
    plusBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      plusMenu.hidden = !plusMenu.hidden;
      plusBtn.setAttribute("aria-expanded", String(!plusMenu.hidden));
    });

    document.querySelectorAll("[data-add]").forEach((item) =>
      item.addEventListener("click", async () => {
        plusMenu.hidden = true;
        const kind = item.dataset.add;
        if (kind === "delay") {
          const action = editor.fixedDelay
            ? { kind: "delay", ms: editor.fixedDelayMs, unit: editor.fixedDelayUnit }
            : { kind: "delay", ms: 50, unit: "ms" };
          editor.actions.push(action);
          if (editor.fixedDelay) {
            editor.fixedDelayOriginal.set(action, { ms: action.ms, unit: action.unit });
          }
          editor.dirty = true;
          renderSteps();
        } else if (kind === "launch") {
          const path = await api("pick_executable");
          if (path) {
            editor.actions.push({ kind: "launch", path });
            editor.dirty = true;
            renderSteps();
          }
        } else if (kind === "scroll") {
          editor.actions.push({ kind: "scroll", direction: "up", clicks: 1 });
          editor.dirty = true;
          renderSteps();
        } else if (kind === "system") {
          openSystemDialog();
        } else if (kind === "specialKey") {
          openSpecialKeyDialog();
        } else if (kind === "record") {
          startRecording();
        }
      }),
    );

    const recordBtn = document.getElementById("record-btn");
    // Impede que o botão Gravar/Parar receba foco. Caso ele ficasse focado,
    // uma tecla pressionada durante a gravação poderia acioná-lo (Parar) e
    // encerrar a captura logo na primeira tecla.
    recordBtn.addEventListener("mousedown", (event) => event.preventDefault());
    recordBtn.addEventListener("click", () => {
      // The click that presses "Parar" is a UI interaction, so it must not
      // become the last step of the macro. Keyboard stops (F9) keep every
      // captured action.
      if (editor.recording) stopRecording(true);
      else startRecording();
    });

    document.getElementById("editor-back").addEventListener("click", leaveEditor);
    document.getElementById("clear-steps").addEventListener("click", clearAllSteps);
    document.getElementById("reset-macro").addEventListener("click", resetEditor);
    document.getElementById("save-macro").addEventListener("click", saveMacro);

    const fixedDelayToggle = document.getElementById("fixed-delay-toggle");
    const fixedDelayInput = document.getElementById("fixed-delay-value");
    const fixedDelayUnitSelect = document.getElementById("fixed-delay-unit");
    let lastFixedDelayMs = Math.max(
      DelayUnits.MIN_DELAY_MS,
      Math.min(DelayUnits.MAX_DELAY_MS, Number(editor.fixedDelayMs) || DelayUnits.MIN_DELAY_MS),
    );
    const readFixedDelay = () => {
      const result = DelayUnits.evaluateDelayInput(fixedDelayInput.value, editor.fixedDelayUnit);
      return result.valid ? result.ms : null;
    };
    const handleFixedDelayInput = (showError) => {
      const result = DelayUnits.evaluateDelayInput(fixedDelayInput.value, editor.fixedDelayUnit);
      if (!result.valid) {
        fixedDelayInput.classList.add("invalid");
        if (showError) {
          toast(delayErrorText(result.reason), "error");
          fixedDelayInput.value = delayFormat(lastFixedDelayMs, editor.fixedDelayUnit);
          fixedDelayInput.classList.remove("invalid");
        }
        return false;
      }
      fixedDelayInput.classList.remove("invalid");
      lastFixedDelayMs = result.ms;
      editor.fixedDelayMs = result.ms;
      editor.dirty = true;
      if (editor.fixedDelay) applyFixedDelayToActions(editor);
      renderSteps();
      return true;
    };
    fixedDelayToggle.addEventListener("change", () => {
      editor.fixedDelay = fixedDelayToggle.checked;
      editor.dirty = true;
      fixedDelayInput.disabled = !editor.fixedDelay;
      fixedDelayUnitSelect.disabled = !editor.fixedDelay;
      if (editor.fixedDelay) {
        const value = readFixedDelay() ?? lastFixedDelayMs;
        lastFixedDelayMs = value;
        editor.fixedDelayMs = value;
        fixedDelayInput.value = delayFormat(value, editor.fixedDelayUnit);
        rememberFixedDelayOriginals(editor);
        applyFixedDelayToActions(editor);
      } else {
        restoreFixedDelayOriginals(editor);
      }
      renderSteps();
    });
    fixedDelayInput.addEventListener("input", () => {
      handleFixedDelayInput(false);
    });
    fixedDelayInput.addEventListener("change", () => {
      if (handleFixedDelayInput(true)) {
        fixedDelayInput.value = delayFormat(editor.fixedDelayMs, editor.fixedDelayUnit);
      }
    });
    fixedDelayUnitSelect.addEventListener("change", () => {
      editor.fixedDelayUnit = fixedDelayUnitSelect.value;
      const unitLabel = delayUnitAriaLabel(editor.fixedDelayUnit);
      fixedDelayUnitSelect.setAttribute("aria-label", unitLabel);
      fixedDelayUnitSelect.title = unitLabel;
      fixedDelayInput.value = delayFormat(editor.fixedDelayMs, editor.fixedDelayUnit);
      editor.dirty = true;
      if (editor.fixedDelay) applyFixedDelayToActions(editor);
      renderSteps();
    });

    const timelineBox = document.querySelector(".timeline-box");
    if (timelineBox) {
      timelineBox.addEventListener(
        "scroll",
        () => {
          const current = S.editor;
          if (!current?.recording) return;
          current.followRecording = RecordingPreview.isNearBottom(
            timelineBox.scrollTop,
            timelineBox.scrollHeight,
            timelineBox.clientHeight,
          );
        },
        { passive: true },
      );
    }

    renderSteps();
    renderRecordingBanner();
    if (editor.recording) startRecordingPoll();
  }

  function openSystemDialog() {
    const modal = openDialog({
      title: t("editor.systemTitle"),
      subtitle: t("editor.systemSubtitle"),
      body: `<div class="choice-list">
        ${Object.entries(SYSTEM_ACTIONS)
          .map(
            ([key, sys]) => `<button type="button" class="choice" data-system="${key}">
              ${icon(sys.icon)}
              <span><strong>${esc(t(sys.labelKey))}</strong><small>${esc(t(sys.descKey))}</small></span>
            </button>`,
          )
          .join("")}
      </div>`,
      footer: `<button type="button" class="btn btn-secondary" data-close-dialog>${esc(t("common.cancel"))}</button>`,
    });
    modal.querySelector("[data-close-dialog]").addEventListener("click", closeDialog);
    modal.querySelectorAll("[data-system]").forEach((btn) =>
      btn.addEventListener("click", () => {
        S.editor.actions.push({ kind: "system", action: btn.dataset.system });
        S.editor.dirty = true;
        closeDialog();
        renderSteps();
      }),
    );
  }

  function openSpecialKeyDialog(replaceIndex = null) {
    const current = replaceIndex !== null ? S.editor?.actions[replaceIndex] : null;
    const modal = openDialog({
      title: t("editor.specialKeyTitle"),
      subtitle: t("editor.specialKeySubtitle"),
      body: `<div class="special-key-grid">
        ${SpecialKeys.grid()
          .flat()
          .map(
            (key) => `<button type="button" class="choice special-key-btn${current && current.kind === "key" && current.id === key ? " selected" : ""}" data-special-key="${key}">${esc(key)}</button>`,
          )
          .join("")}
      </div>`,
      footer: `<button type="button" class="btn btn-secondary" data-close-dialog>${esc(t("common.cancel"))}</button>`,
    });
    modal.querySelector("[data-close-dialog]").addEventListener("click", closeDialog);
    modal.querySelectorAll("[data-special-key]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const editor = S.editor;
        if (!editor) return;
        const key = btn.dataset.specialKey;
        if (replaceIndex !== null) {
          if (SpecialKeys.replaceKey(editor.actions, replaceIndex, key)) editor.dirty = true;
        } else {
          const steps = SpecialKeys.buildSteps(key);
          if (editor.fixedDelay && steps[1]) {
            editor.fixedDelayOriginal.set(steps[1], { ms: steps[1].ms, unit: steps[1].unit });
            steps[1].ms = editor.fixedDelayMs;
            steps[1].unit = editor.fixedDelayUnit;
          }
          editor.actions.push(...steps);
          editor.dirty = true;
        }
        closeDialog();
        renderSteps();
      }),
    );
  }

  function focusRecordingSurface() {
    // Mantém o foco fora de botões/inputs durante a gravação. A linha do
    // tempo é focável (tabindex=-1) mas não é interativa, então teclas como
    // Espaço/Enter não acionam nenhum controle da interface.
    const timeline = document.getElementById("timeline");
    if (timeline instanceof HTMLElement) {
      timeline.focus({ preventScroll: true });
    } else if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }

  function updateRecordingCount(count) {
    const el = document.getElementById("rec-count");
    if (!el) return;
    el.textContent = t(count === 1 ? "editor.captureCount.one" : "editor.captureCount.many", {
      count,
    });
  }

  function renderRecordingBanner() {
    updateEditorFooterButtons();
    const el = document.getElementById("recording-banner");
    if (!el) return;
    if (!S.editor?.recording) {
      el.innerHTML = "";
      return;
    }
    const count = Array.isArray(S.editor.recordingPreview) ? S.editor.recordingPreview.length : 0;
    const countText = t(count === 1 ? "editor.captureCount.one" : "editor.captureCount.many", {
      count,
    });
    el.innerHTML = `<div class="recording-banner">${t("editor.recordingBanner", { count: countText })}</div>`;
  }

  function updateRecordingPreview(rawActions) {
    const editor = S.editor;
    if (!editor?.recording) return;
    const next = RecordingPreview.normalizeRecordedActions(rawActions || [], editor);
    const previous = Array.isArray(editor.recordingPreview) ? editor.recordingPreview : [];
    const diff = RecordingPreview.diffRecordedActions(previous, next);
    const timeline = document.getElementById("timeline");
    const offset = editor.actions.length;
    const changed = diff.firstChanged < Math.min(previous.length, next.length) || previous.length !== next.length;

    if (timeline && changed) {
      const minLength = Math.min(previous.length, next.length);
      const all = editor.actions.concat(next);
      const firstInfinite = all.findIndex((action) => action && action.kind === "delayInfinite");
      // Remove only the surplus preview rows at the end (for example when the
      // trailing stop click is filtered out).
      for (let index = previous.length - 1; index >= next.length; index -= 1) {
        const row = timeline.querySelector(`.step[data-step-index="${offset + index}"]`);
        if (row) row.remove();
      }
      // Replace only rows whose content changed (the growing last delay or
      // the merged scroll count), keeping all other nodes untouched.
      for (let index = diff.firstChanged; index < minLength; index += 1) {
        const absoluteIndex = offset + index;
        const row = timeline.querySelector(`.step[data-step-index="${absoluteIndex}"]`);
        if (!row) continue;
        const blocked =
          firstInfinite !== -1 && absoluteIndex > firstInfinite && next[index].kind !== "delayInfinite";
        row.outerHTML = stepMarkup(next[index], absoluteIndex, blocked, true);
      }
      // Append new steps in a single batch.
      if (next.length > minLength) {
        const empty = timeline.querySelector(".timeline-empty");
        if (empty) empty.remove();
        const markup = next
          .slice(minLength)
          .map((action, itemIndex) => {
            const absoluteIndex = offset + minLength + itemIndex;
            const blocked =
              firstInfinite !== -1 &&
              absoluteIndex > firstInfinite &&
              action.kind !== "delayInfinite";
            return stepMarkup(action, absoluteIndex, blocked, true);
          })
          .join("");
        timeline.insertAdjacentHTML("beforeend", markup);
      }
      if (!next.length && !editor.actions.length && !timeline.querySelector(".step")) {
        timeline.innerHTML = `<div class="timeline-empty">${icon("playlist_add")}${t("editor.emptyTimeline")}</div>`;
      }
    }

    editor.recordingPreview = next;
    updateRecordingCount(next.length);

    if (changed && editor.followRecording && timeline) {
      const box = timeline.closest(".timeline-box");
      if (box) box.scrollTop = box.scrollHeight;
    }
  }

  function startRecordingPoll() {
    clearInterval(recordingTimer);
    let busy = false;
    recordingTimer = setInterval(async () => {
      if (!S.editor?.recording || busy) return;
      busy = true;
      try {
        const status = await invoke("recording_status");
        if (!S.editor?.recording) return;
        updateRecordingPreview(status.actions || []);
        if (!status.active && S.editor.recording) {
          await stopRecording();
        }
      } catch {
        /* ignora falhas de polling */
      } finally {
        busy = false;
      }
    }, 150);
  }

  function beginEditorRecordingUi(showStartedToast = true) {
    if (!S.editor) return;
    S.editor.recording = true;
    S.editor.recordingPreview = [];
    S.editor.followRecording = true;
    S.editor.capture = null;
    // Remove o foco do botão que iniciou a gravação (que agora é "Parar"),
    // para que Espaço/Enter não encerrem a captura sem querer.
    focusRecordingSurface();
    setTimeout(focusRecordingSurface, 0);
    renderSteps();
    renderRecordingBanner();
    const btn = document.getElementById("record-btn");
    if (btn) {
      btn.classList.add("recording");
      const label = btn.querySelector("span:last-child");
      if (label) label.textContent = t("editor.stop");
    }
    startRecordingPoll();
    if (showStartedToast) toast(t("editor.recordingStarted"));
  }

  async function startRecording() {
    if (!S.editor || S.editor.recording) return;
    try {
      await api("start_recording");
      beginEditorRecordingUi(true);
    } catch {
      /* toast já exibido */
    }
  }

  async function stopRecording(dropStopClick = false) {
    if (!S.editor?.recording || editorRecordingStopPending) return;
    editorRecordingStopPending = true;
    try {
      if (dropStopClick) {
        // Give the webview mouse fallback time to deliver the final mouseup
        // before the backend closes the recording.
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      const actions = await api("stop_recording", { dropStopClick });
      const editor = S.editor;
      if (!editor) return;
      editor.recording = false;
      clearInterval(recordingTimer);
      recordingTimer = null;
      if (actions.length) {
        const incoming = RecordingPreview.normalizeRecordedActions(
          actions,
          editor,
          editor.fixedDelayOriginal,
        );
        editor.actions.push(...incoming);
        editor.dirty = true;
      }
      editor.recordingPreview = [];
      editor.followRecording = true;
      renderSteps();
      renderRecordingBanner();
      const btn = document.getElementById("record-btn");
      if (btn) {
        btn.classList.remove("recording");
        const label = btn.querySelector("span:last-child");
        if (label) label.textContent = t("editor.record");
      }
      toast(
        actions.length
          ? t(
              actions.length === 1 ? "editor.actionsAdded.one" : "editor.actionsAdded.many",
              { count: actions.length },
            )
          : t("editor.noActionsCaptured"),
        actions.length ? "success" : "error",
      );
    } catch {
      /* toast já exibido */
    } finally {
      editorRecordingStopPending = false;
    }
  }

  function nextAutoRecordingName() {
    const names = new Set(S.macros.map((macro) => String(macro.name || "")));
    for (let n = 1; n < 100000; n += 1) {
      const name = t("recording.autoName", { n });
      if (!names.has(name)) return name;
    }
    return t("recording.autoName", { n: Date.now() });
  }

  async function handleShortcutRecordingStopped(payload) {
    if (payload && payload.editor) {
      S.recording = false;
      if (S.editor) {
        await stopRecording(false);
        return;
      }
    }
    let actions = [];
    try {
      actions = await api("stop_recording", { dropStopClick: false });
    } catch {
      S.recording = false;
      return;
    }
    S.recording = false;
    if (!Array.isArray(actions) || !actions.length) {
      toast(t("recording.nothingCaptured"), "error");
      return;
    }
    const name = nextAutoRecordingName();
    try {
      await api("create_macro", {
        name,
        macroType: "once",
        actions,
      });
      await loadState();
      refreshProfileUi();
      toast(t("recording.saved", { name }));
    } catch {
      /* toast já exibido */
    }
  }

  function handleShortcutRecordingStarted(payload) {
    if (payload && payload.editor && S.editor) {
      beginEditorRecordingUi(true);
      return;
    }
    S.recording = true;
    toast(t("recording.started"));
  }

  function clearAllSteps() {
    const editor = S.editor;
    const clearBtn = document.getElementById("clear-steps");
    if (!editor || editor.recording || !editor.actions.length) return;
    if (clearBtn?.getAttribute("aria-disabled") === "true") return;
    confirmAction({
      title: t("editor.clearAllTitle"),
      message: t("editor.clearAllMessage"),
      confirmLabel: t("editor.clearAll"),
      danger: true,
      focusCancel: true,
      onConfirm: () => {
        if (!S.editor || S.editor !== editor || editor.recording || !editor.actions.length) return;
        editor.actions = [];
        editor.dirty = true;
        editor.capture = null;
        renderSteps();
        toast(t("editor.clearAllDone"));
      },
    });
  }

  function resetEditor() {
    const editor = S.editor;
    if (!editor) return;
    confirmAction({
      title: t("editor.resetTitle"),
      message: t("editor.resetMessage"),
      confirmLabel: t("editor.stepBack"),
      onConfirm: async () => {
        editor.name = editor.original.name;
        editor.type = editor.original.type;
        editor.actions = JSON.parse(JSON.stringify(editor.original.actions));
        // Type and actions are restored together and then passed through the
        // shared rule, so the editor never keeps Infinite outside Toggle.
        DelayUnits.ensureDelayUnits(editor.actions);
        DelayUnits.normalizeInfiniteDelays(editor.type, editor.actions);
        editor.dirty = false;
        editor.capture = null;
        editor.fixedDelay = false;
        editor.fixedDelayMs = 1;
        editor.fixedDelayUnit = "ms";
        editor.fixedDelayOriginal = new Map();
        renderEditor();
        toast(t("editor.resetDone"));
      },
    });
  }

  function validateEditor() {
    const editor = S.editor;
    if (!editor.name.trim()) {
      toast(t("editor.nameRequired"), "error");
      document.getElementById("macro-name")?.focus();
      return false;
    }
    if (!editor.actions.length) {
      toast(t("editor.actionsRequired"), "error");
      return false;
    }
    const timeline = document.getElementById("timeline");
    if (timeline) {
      for (const input of timeline.querySelectorAll("[data-delay-index]")) {
        if (input.disabled) continue;
        const index = Number(input.dataset.delayIndex);
        const action = editor.actions[index];
        if (!action || action.kind !== "delay") continue;
        const unit = editor.fixedDelay ? editor.fixedDelayUnit : DelayUnits.unitForAction(action);
        const result = DelayUnits.evaluateDelayInput(input.value, unit);
        if (!result.valid) {
          toast(delayErrorText(result.reason), "error");
          input.focus();
          return false;
        }
        action.ms = result.ms;
      }
    }
    if (editor.fixedDelay) {
      const fixedResult = DelayUnits.evaluateDelayInput(
        document.getElementById("fixed-delay-value")?.value ?? "",
        editor.fixedDelayUnit,
      );
      if (!fixedResult.valid) {
        toast(delayErrorText(fixedResult.reason), "error");
        document.getElementById("fixed-delay-value")?.focus();
        return false;
      }
      editor.fixedDelayMs = fixedResult.ms;
    }
    // Same invariant as the backend: Infinite only exists in Toggle macros.
    if (
      editor.type !== "toggle" &&
      editor.actions.some((action) => action && action.kind === "delayInfinite")
    ) {
      toast(t("editor.infiniteOnlyToggle"), "error");
      return false;
    }
    for (const action of editor.actions) {
      if (
        action &&
        action.kind === "delay" &&
        (!Number.isInteger(action.ms) ||
          action.ms < DelayUnits.MIN_DELAY_MS ||
          action.ms > DelayUnits.MAX_DELAY_MS)
      ) {
        toast(t("editor.delayOutOfRange"), "error");
        return false;
      }
    }
    return true;
  }

  async function saveMacro() {
    const editor = S.editor;
    if (!editor || !validateEditor()) return;
    if (editor.recording) {
      toast(t("editor.stopBeforeSave"), "error");
      return;
    }
    applyInfiniteRuleToEditor(editor, { notify: false });
    let actions = editor.actions;
    if (editor.fixedDelay) {
      const fixedMs = editor.fixedDelayMs;
      // Infinite steps are preserved even with a fixed delay enabled.
      actions = actions.map((action) =>
        action.kind === "delay"
          ? { ...action, ms: fixedMs, unit: editor.fixedDelayUnit }
          : action,
      );
      editor.actions = actions;
    }
    try {
      if (editor.id) {
        await api("update_macro", {
          id: editor.id,
          name: editor.name.trim(),
          macroType: editor.type,
          actions,
        });
        toast(t("editor.updated", { name: editor.name.trim() }));
      } else {
        await api("create_macro", {
          name: editor.name.trim(),
          macroType: editor.type,
          actions,
        });
        toast(t("editor.created", { name: editor.name.trim() }));
      }
      const device = editor.device;
      S.editor = null;
      await loadState();
      nav(`#/device/${device}`);
    } catch {
      /* toast já exibido */
    }
  }

  async function leaveEditor() {
    const editor = S.editor;
    if (!editor) {
      nav(`#/device/${S.device}`);
      return;
    }
    if (editor.recording) {
      try {
        await api("stop_recording", { dropStopClick: false });
      } catch {
        /* ignora */
      }
      editor.recording = false;
      clearInterval(recordingTimer);
      recordingTimer = null;
    }
    const go = () => {
      const device = editor.device;
      S.editor = null;
      nav(`#/device/${device}`);
    };
    if (editor.dirty) {
      confirmAction({
        title: t("editor.discardTitle"),
        message: t("editor.discardMessage"),
        confirmLabel: t("editor.discardConfirm"),
        danger: true,
        onConfirm: go,
      });
    } else {
      go();
    }
  }

  /* ------------------------------------------------------------------ */
  /* Router / lifecycle                                                 */
  /* ------------------------------------------------------------------ */

  function render() {
    syncAutoSwitchBlocked();
    const hash = location.hash || "#/home";
    if (
      S.profiles.length === 0 &&
      (hash.startsWith("#/device/") || hash.startsWith("#/editor"))
    ) {
      redirectHomeWithoutProfile(deviceFromHash(hash));
      return;
    }
    if (hash.startsWith("#/device/")) {
      const device = hash.endsWith("keyboard") ? "keyboard" : "mouse";
      S.device = device;
      renderDevice();
      return;
    }
    if (hash.startsWith("#/editor")) {
      const query = hash.split("?")[1] || "";
      const params = new URLSearchParams(query);
      if (S.device !== "keyboard" && S.device !== "mouse") S.device = "mouse";
      ensureEditor(params);
      if (S.device !== S.editor.device) S.device = S.editor.device;
      renderEditor();
      return;
    }
    renderHome();
  }

  // During shortcut capture the backend hook already swallows every key and
  // mouse event. When the Macrit window is focused the WebView2 hook can
  // deliver the key to the page before our global hook sees it, so the same
  // `record_ui_key`/`record_ui_mouse` fallback used while recording macros
  // reports the event back to the backend. These listeners also prevent any
  // key from reaching the settings UI, opening dialogs or activating buttons.
  function isPauseShortcutCancelPointer(event) {
    return (
      event.button === 0 &&
      event.target instanceof Element &&
      Boolean(event.target.closest("[data-shortcut-cancel]"))
    );
  }

  function isPauseShortcutAreaPointer(event) {
    return (
      event.button === 0 &&
      event.target instanceof Element &&
      Boolean(event.target.closest("[data-settings-area]"))
    );
  }

  function isPauseShortcutClosePointer(event) {
    return (
      event.button === 0 &&
      event.target instanceof Element &&
      Boolean(
        event.target.closest("[data-close-dialog]") ||
          event.target.matches("[data-backdrop]"),
      )
    );
  }

  window.addEventListener(
    "keydown",
    (event) => {
      if (!activeShortcutCaptureKind()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const alone =
        !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey;
      if (alone && (event.key === "Escape" || event.code === "Escape")) {
        cancelActiveShortcutCaptureFromUi();
        return;
      }
      if (event.code) invoke("record_ui_key", { id: event.code, down: true }).catch(() => {});
    },
    true,
  );

  window.addEventListener(
    "keyup",
    (event) => {
      if (!activeShortcutCaptureKind()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.code) invoke("record_ui_key", { id: event.code, down: false }).catch(() => {});
    },
    true,
  );

  window.addEventListener(
    "keypress",
    (event) => {
      if (!activeShortcutCaptureKind()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    true,
  );

  ["pointerdown", "mousedown"].forEach((type) => {
    window.addEventListener(
      type,
      (event) => {
        if (!activeShortcutCaptureKind()) return;
        if (isPauseShortcutClosePointer(event) || isPauseShortcutAreaPointer(event)) {
          // Fechar o painel ou trocar de área encerra a captura e o clique
          // normal segue para o controle acionado.
          cancelActiveShortcutCaptureFromUi();
          return;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        if (isPauseShortcutCancelPointer(event)) {
          // O clique em "Cancelar" não deve virar o atalho M1 nem reabrir a
          // captura pelo clique sintético no botão que volta a ser "Alterar".
          S.suppressClickUntil = Date.now() + 400;
          cancelActiveShortcutCaptureFromUi();
          return;
        }
        const id = MOUSE_EVENT_BUTTONS[event.button];
        if (id) invoke("record_ui_mouse", { button: id, down: true }).catch(() => {});
      },
      true,
    );
  });

  ["pointerup", "mouseup"].forEach((type) => {
    window.addEventListener(
      type,
      (event) => {
        if (!activeShortcutCaptureKind()) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        const id = MOUSE_EVENT_BUTTONS[event.button];
        if (id) invoke("record_ui_mouse", { button: id, down: false }).catch(() => {});
      },
      true,
    );
  });

  ["click", "dblclick", "contextmenu", "wheel"].forEach((type) => {
    window.addEventListener(
      type,
      (event) => {
        if (!activeShortcutCaptureKind()) return;
        event.preventDefault();
        event.stopImmediatePropagation();
      },
      true,
    );
  });

  function isTextInputElement(target) {
    if (!(target instanceof Element)) return false;
    if (target.isContentEditable) return true;
    const tag = target.tagName;
    if (tag === "TEXTAREA") return !target.disabled && !target.readOnly;
    if (tag === "INPUT") {
      const type = String(target.getAttribute("type") || "text").toLowerCase();
      if (["text", "search", "number", "email", "url", "tel", "password"].indexOf(type) === -1) {
        return false;
      }
      return !target.disabled && !target.readOnly;
    }
    return false;
  }

  // Report whether focus is inside an editable text field so the backend can
  // unregister a single-key RegisterHotKey while the user is typing. Window
  // focus/blur also triggers a sync so the registration is removed as soon as
  // Macrit stops being the foreground window.
  function reportPauseShortcutFocus(forceOutside = false) {
    const textFieldFocused =
      !forceOutside &&
      document.hasFocus() &&
      isTextInputElement(document.activeElement);
    invoke("set_pause_shortcut_focus", { textFieldFocused }).catch(() => {});
  }

  window.addEventListener("focus", () => {
    reportPauseShortcutFocus();
    schedulePauseHotkeyStatusRefresh();
    scheduleHotkeyStatusRefresh("recording");
  });
  document.addEventListener("focusin", () => reportPauseShortcutFocus());
  document.addEventListener("focusout", () => {
    setTimeout(() => reportPauseShortcutFocus(), 0);
  });

  window.addEventListener("blur", () => {
    if (activeShortcutCaptureKind()) cancelActiveShortcutCaptureFromUi();
    reportPauseShortcutFocus(true);
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && activeShortcutCaptureKind()) {
      cancelActiveShortcutCaptureFromUi();
    }
  });

  document.addEventListener(
    "mousedown",
    (event) => {
      // Durante a gravação, clicar em um botão não deve movê-lo para o foco:
      // era isso que deixava o botão "Parar" selecionado e fazia a próxima
      // tecla pressionada encerrar a gravação.
      if (!S.editor?.recording) return;
      if (event.target instanceof Element && event.target.closest("button")) {
        event.preventDefault();
      }
    },
    true,
  );

  document.addEventListener(
    "click",
    (event) => {
      // The click that is being used to pick a new key/button must not also
      // activate whatever element happens to be under the cursor.
      if (Date.now() < S.suppressClickUntil) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
      }
    },
    true,
  );

  let keepMenusForClick = false;
  document.addEventListener(
    "click",
    () => {
      // Recorded during capture so a confirmation dialog that closes itself in
      // its click handler can still keep the profile menu open after Cancel.
      keepMenusForClick = modalRoot.dataset.keepMenus === "true";
    },
    true,
  );

  document.addEventListener("click", (event) => {
    if (keepMenusForClick) {
      keepMenusForClick = false;
      return;
    }
    if (Date.now() < suppressProfileMenuCloseUntil) return;
    if (!event.target.closest(".menu-wrap")) {
      document.querySelectorAll(".menu").forEach((menu) => {
        menu.hidden = true;
      });
    }
  });

  document.addEventListener(
    "keydown",
    (event) => {
      if (!S.editor?.capture) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      if (event.key === "Escape") {
        S.editor.capture = null;
        renderSteps();
        toast(t("editor.captureCanceled"), "error");
        return;
      }
      const id = event.code || (event.keyCode ? `vk${event.keyCode}` : "");
      if (!id) return;
      applyCapturedInput(id, keyLabel(id), false);
    },
    true,
  );

  document.addEventListener(
    "mousedown",
    (event) => {
      if (!S.editor?.capture) return;
      const id = MOUSE_EVENT_BUTTONS[event.button];
      if (!id) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      S.suppressClickUntil = Date.now() + 400;
      applyCapturedInput(id, mouseKeyLabel(id), true);
    },
    true,
  );

  document.addEventListener(
    "mousedown",
    (event) => {
      if (!S.editor?.recording) return;
      const id = MOUSE_EVENT_BUTTONS[event.button];
      if (!id) return;
      invoke("record_ui_mouse", { button: id, down: true }).catch(() => {});
    },
    true,
  );

  document.addEventListener(
    "mouseup",
    (event) => {
      if (!S.editor?.recording) return;
      const id = MOUSE_EVENT_BUTTONS[event.button];
      if (!id) return;
      invoke("record_ui_mouse", { button: id, down: false }).catch(() => {});
    },
    true,
  );

  document.addEventListener(
    "keydown",
    (event) => {
      if (!S.editor?.recording) return;
      if (event.key === "F9") {
        event.preventDefault();
        stopRecording();
        return;
      }
      // Fallback de captura via webview. O hook global normalmente registra
      // a tecla, mas o WebView2 pode instalar um hook próprio que consome o
      // evento quando o Macrit está em primeiro plano. O backend deduplica
      // down/up iguais, então os dois caminhos podem coexistir.
      if (!event.code) return;
      invoke("record_ui_key", { id: event.code, down: true }).catch(() => {});
    },
    true,
  );

  document.addEventListener(
    "keyup",
    (event) => {
      if (!S.editor?.recording || !event.code) return;
      invoke("record_ui_key", { id: event.code, down: false }).catch(() => {});
    },
    true,
  );

  document.addEventListener(
    "keydown",
    (event) => {
      // Durante a gravação, as teclas servem para montar a macro. Consome
      // todas elas para não acionar botões, menus, campos de texto ou
      // navegação por foco. A captura em si é feita pelo listener acima.
      if (!S.editor?.recording) return;
      event.preventDefault();
      event.stopPropagation();
    },
    true,
  );

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && modalRoot.childElementCount) {
      const keepMenus = modalRoot.dataset.keepMenus === "true";
      closeDialog();
      if (keepMenus) return;
    }
    if (event.key === "Escape") {
      document.querySelectorAll(".menu").forEach((menu) => {
        menu.hidden = true;
      });
    }
  });

  window.addEventListener("resize", () => {
    syncLeftPanelWidth();
  });

  window.addEventListener("hashchange", () => {
    if (!location.hash.startsWith("#/editor")) {
      if (S.editor?.recording) {
        invoke("stop_recording", { dropStopClick: false }).catch(() => {});
        S.editor.recording = false;
        clearInterval(recordingTimer);
        recordingTimer = null;
      }
      S.editor = null;
    }
    const deviceHash = deviceFromHash(location.hash);
    if (S.profiles.length === 0) {
      if (deviceHash !== null) {
        redirectHomeWithoutProfile(deviceHash);
        return;
      }
      if (location.hash.startsWith("#/editor")) {
        redirectHomeWithoutProfile();
        return;
      }
    }
    const sameDeviceScreen =
      deviceHash !== null &&
      deviceView &&
      deviceView.root?.isConnected &&
      deviceView.device === deviceHash;
    if (sameDeviceScreen) {
      render();
      return;
    }
    withScreenTransition(() => render());
  });

  (async () => {
    try {
      await initialLanguageSync;
      await loadState();
      // Resolve the app version before the first render so dismissible
      // notices are never rendered and then removed in the same frame.
      await refreshAppVersion();
      if (!location.hash) {
        try {
          // replaceState does not fire hashchange, so startup does not kick
          // off a second render inside a view transition.
          history.replaceState(null, "", "#/home");
        } catch {
          location.hash = "#/home";
        }
      }
      render();
      appRenderReady = true;
      listenUpdateProgress();
      checkForUpdates();
      schedulePendingUpdate();
    } catch (error) {
      app.innerHTML = `<div style="padding:40px;font-family:sans-serif;color:var(--on-surface)">
        <h1>Macrit</h1><p>${esc(t("app.loadError", { error }))}</p></div>`;
    }
  })();
})();
