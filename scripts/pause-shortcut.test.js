const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const PauseShortcut = require("../frontend/pause-shortcut.js");

const rootDir = path.join(__dirname, "..");
const appJs = fs.readFileSync(path.join(rootDir, "frontend/app.js"), "utf8");
const stylesCss = fs.readFileSync(path.join(rootDir, "frontend/styles.css"), "utf8");
const indexHtml = fs.readFileSync(path.join(rootDir, "frontend/index.html"), "utf8");
const languages = ["pt-BR", "es", "en"];
const i18n = Object.fromEntries(
  languages.map((language) => {
    const source = fs.readFileSync(
      path.join(rootDir, `frontend/i18n/${language}.js`),
      "utf8",
    );
    const sandbox = { window: {} };
    sandbox.window.MacritI18n = {};
    const vm = require("node:vm");
    vm.runInNewContext(source, sandbox);
    return [language, sandbox.window.MacritI18n[language]];
  }),
);

const shortcut = (ctrl, alt, shift, key) => ({ ctrl, alt, shift, key });

test("default shortcut is Ctrl + Shift + M and recording is Ctrl + Shift + G", () => {
  assert.deepEqual(PauseShortcut.DEFAULT, {
    ctrl: true,
    alt: false,
    shift: true,
    key: "KeyM",
  });
  assert.deepEqual(PauseShortcut.DEFAULT_RECORDING, {
    ctrl: true,
    alt: false,
    shift: true,
    key: "KeyG",
  });
  assert.equal(PauseShortcut.isDefault(PauseShortcut.DEFAULT_RECORDING, PauseShortcut.DEFAULT_RECORDING), true);
  assert.equal(PauseShortcut.isDefault(PauseShortcut.DEFAULT, PauseShortcut.DEFAULT_RECORDING), false);
  assert.equal(PauseShortcut.isDefault(PauseShortcut.DEFAULT), true);
  assert.equal(PauseShortcut.isDefault(shortcut(false, false, false, "KeyM")), false);
  assert.equal(PauseShortcut.isDefault(shortcut(true, false, false, "KeyM")), false);
  assert.equal(PauseShortcut.hasModifiers(shortcut(false, false, false, "KeyJ")), false);
  assert.equal(PauseShortcut.hasModifiers(shortcut(false, true, false, "KeyJ")), true);
});

test("normalize fills missing or malformed values with the default key and false modifiers", () => {
  assert.deepEqual(PauseShortcut.normalize(undefined), PauseShortcut.DEFAULT);
  assert.deepEqual(PauseShortcut.normalize({ ctrl: "yes", key: "" }), {
    ctrl: false,
    alt: false,
    shift: false,
    key: "KeyM",
  });
  assert.deepEqual(PauseShortcut.normalize({ alt: true, key: "M3" }), {
    ctrl: false,
    alt: true,
    shift: false,
    key: "M3",
  });
});

test("formats keyboard and mouse shortcuts with the provided single label function", () => {
  const labels = {
    KeyM: "M",
    KeyJ: "J",
    M2: "Botão direito",
  };
  const label = (id) => labels[id] || id;
  assert.equal(PauseShortcut.format(shortcut(true, false, true, "KeyM"), label), "Ctrl + Shift + M");
  assert.equal(PauseShortcut.format(shortcut(false, false, false, "KeyJ"), label), "J");
  assert.equal(PauseShortcut.format(shortcut(true, false, false, "M2"), label), "Ctrl + Botão direito");
  assert.deepEqual(PauseShortcut.parts(shortcut(false, true, true, "KeyJ"), label), [
    "Alt",
    "Shift",
    "J",
  ]);
});

test("pressed parts show modifiers and the main key in real time", () => {
  const label = (id) => (id === "KeyP" ? "P" : id);
  assert.deepEqual(PauseShortcut.pressedParts(null, label), []);
  assert.deepEqual(
    PauseShortcut.pressedParts({ ctrl: true, alt: false, shift: true, win: false, key: "KeyP" }, label),
    ["Ctrl", "Shift", "P"],
  );
  assert.deepEqual(
    PauseShortcut.pressedParts({ ctrl: false, alt: true, shift: false, win: true }, label),
    ["Alt", "Win"],
  );
});

test("device and reserved binding rules match the backend contract", () => {
  assert.equal(PauseShortcut.deviceForKey("KeyM"), "keyboard");
  assert.equal(PauseShortcut.deviceForKey("M2"), "mouse");
  const combo = shortcut(true, false, true, "KeyM");
  assert.equal(PauseShortcut.blocksBinding(combo, "keyboard", "KeyM"), true);
  assert.equal(PauseShortcut.blocksBinding(combo, "mouse", "KeyM"), false);
  assert.equal(PauseShortcut.blocksBinding(combo, "keyboard", "KeyN"), false);
  const mouse = shortcut(false, false, false, "M3");
  assert.equal(PauseShortcut.blocksBinding(mouse, "mouse", "M3"), true);
  assert.equal(PauseShortcut.blocksBinding(mouse, "keyboard", "M3"), false);
});

test("all interface languages define the shortcut strings and dynamic placeholders", () => {
  const required = [
    "settings.shortcutsAndSounds",
    "settings.shortcuts",
    "settings.pauseShortcut.title",
    "settings.pauseShortcut.desc",
    "settings.pauseShortcut.change",
    "settings.pauseShortcut.reset",
    "settings.pauseShortcut.capturing",
    "settings.pauseShortcut.saved",
    "settings.pauseShortcut.resetSaved",
    "settings.pauseShortcut.confirmTitle",
    "pauseShortcut.errorModifierOnly",
    "pauseShortcut.errorForbiddenEnter",
    "pauseShortcut.errorForbiddenWin",
    "pauseShortcut.errorForbiddenEsc",
    "pauseShortcut.errorForbiddenM1",
    "pauseShortcut.errorForbiddenF9",
    "pauseShortcut.errorM2NeedsModifier",
    "pauseShortcut.errorUnknownKey",
    "pauseShortcut.errorSameAsRecording",
    "pauseShortcut.errorBindingReserved",
    "pauseShortcut.errorRegisterFailed",
    "pauseShortcut.warningPrintable",
    "pauseShortcut.warningSystemCombo",
    "pauseShortcut.conflictIntro",
    "pauseShortcut.conflictLine",
    "settings.recordingShortcut.title",
    "settings.recordingShortcut.desc",
    "settings.recordingShortcut.change",
    "settings.recordingShortcut.reset",
    "settings.recordingShortcut.capturing",
    "settings.recordingShortcut.saved",
    "settings.recordingShortcut.resetSaved",
    "settings.recordingShortcut.confirmTitle",
    "recordingShortcut.errorModifierOnly",
    "recordingShortcut.errorForbiddenEnter",
    "recordingShortcut.errorForbiddenWin",
    "recordingShortcut.errorForbiddenEsc",
    "recordingShortcut.errorForbiddenM1",
    "recordingShortcut.errorForbiddenF9",
    "recordingShortcut.errorM2NeedsModifier",
    "recordingShortcut.errorUnknownKey",
    "recordingShortcut.errorSameAsPause",
    "recordingShortcut.errorBindingReserved",
    "recordingShortcut.errorRegisterFailed",
    "recordingShortcut.warningPrintable",
    "recordingShortcut.warningSystemCombo",
    "recordingShortcut.conflictIntro",
    "recording.autoName",
    "recording.started",
    "recording.saved",
    "recording.nothingCaptured",
    "recording.error.noProfile",
    "recording.error.blocked",
    "recording.profileLocked",
  ];
  for (const language of languages) {
    const dict = i18n[language];
    for (const key of required) {
      assert.equal(typeof dict[key], "string", `${language}: ${key}`);
      assert.ok(dict[key].length > 0, `${language}: ${key}`);
    }
    for (const key of [
      "device.pauseTooltip",
      "device.enginePausedEvent",
      "device.engineResumedEvent",
      "editor.infiniteTooltip",
    ]) {
      assert.match(dict[key], /\{shortcut\}/, `${language}: ${key}`);
    }
  }
  assert.equal(i18n["pt-BR"]["settings.shortcutsAndSounds"], "Atalhos e sons");
  assert.equal(i18n.es["settings.shortcutsAndSounds"], "Atajos y sonidos");
  assert.equal(i18n.en["settings.shortcutsAndSounds"], "Shortcuts and sounds");
  assert.equal(i18n["pt-BR"]["settings.shortcuts"], "Atalhos");
  assert.equal(i18n.es["settings.shortcuts"], "Atajos");
  assert.equal(i18n.en["settings.shortcuts"], "Shortcuts");
  assert.equal(i18n["pt-BR"]["settings.pauseShortcut.title"], "Pausar / Retomar");
  assert.equal(i18n.es["settings.pauseShortcut.title"], "Pausar / Reanudar");
  assert.equal(i18n.en["settings.pauseShortcut.title"], "Pause / Resume");
  assert.equal(
    i18n["pt-BR"]["device.pauseTooltip"],
    "Pausar / Retomar todas as macros ({shortcut})",
  );
  assert.equal(
    i18n.es["device.pauseTooltip"],
    "Pausar / Reanudar todas las macros ({shortcut})",
  );
  assert.equal(
    i18n.en["device.pauseTooltip"],
    "Pause / Resume all macros ({shortcut})",
  );
  for (const language of languages) {
    assert.match(i18n[language]["pauseShortcut.errorRegisterFailed"], /\{shortcut\}/);
    assert.match(i18n[language]["recordingShortcut.errorRegisterFailed"], /\{shortcut\}/);
    assert.match(i18n[language]["recording.autoName"], /\{n\}/);
  }
  assert.doesNotMatch(appJs, /Ctrl\+Shift\+M/);
  assert.doesNotMatch(
    [i18n["pt-BR"], i18n.es, i18n.en]
      .map((dict) => [dict["device.pauseTooltip"], dict["editor.infiniteTooltip"]].join(" "))
      .join(" "),
    /Ctrl\+Shift\+M|CTRL \+ SHIFT \+ M/,
  );
});

test("settings load the helper before app.js and wire the Atalho section", () => {
  assert.ok(indexHtml.indexOf("pause-shortcut.js") !== -1);
  assert.ok(
    indexHtml.indexOf("pause-shortcut.js") < indexHtml.indexOf("app.js"),
    "pause-shortcut.js must load before app.js",
  );
  assert.ok(appJs.includes("pauseShortcutSettingMarkup"));
  assert.ok(appJs.includes("recordingShortcutSettingMarkup"));
  assert.ok(appJs.includes("start_pause_shortcut_capture"));
  assert.ok(appJs.includes("pause_shortcut_capture_status"));
  assert.ok(appJs.includes('applyCommand: "apply_pause_shortcut"'));
  assert.ok(appJs.includes('resetCommand: "reset_pause_shortcut"'));
  assert.ok(appJs.includes('applyCommand: "apply_recording_shortcut"'));
  assert.ok(appJs.includes('resetCommand: "reset_recording_shortcut"'));
  assert.ok(appJs.includes('statusCommand: "pause_hotkey_status"'));
  assert.ok(appJs.includes('statusCommand: "recording_hotkey_status"'));
  assert.ok(appJs.includes("pauseShortcutBlocksBinding"));
  assert.ok(appJs.includes("recordingShortcutBlocksBinding"));
  assert.ok(appJs.includes("recordingShortcutLabel"));
  assert.ok(appJs.includes("refreshPauseShortcutLabels"));
  // Focus/text-field reporting and registration-failure warning replace the
  // old normal-shortcut webview fallback.
  assert.ok(appJs.includes('invoke("set_pause_shortcut_focus"'));
  assert.ok(appJs.includes("reportPauseShortcutFocus"));
  assert.ok(appJs.includes("schedulePauseHotkeyStatusRefresh"));
  assert.ok(appJs.includes("scheduleHotkeyStatusRefresh"));
  assert.ok(appJs.includes("isTextInputElement"));
  assert.ok(!appJs.includes("PauseShortcut.classifyEvent"));
  assert.ok(!appJs.includes("onPauseShortcutMouseFallback"));
  assert.ok(!appJs.includes("SHORTCUT_MODIFIER_CODES"));
});

test("Atalhos uses cards with separate keycaps and aligned actions", () => {
  assert.ok(appJs.includes('class="settings-shortcut-card"'));
  assert.ok(appJs.includes('class="settings-shortcut-item"'));
  assert.ok(appJs.includes('class="settings-shortcut-row"'));
  assert.ok(appJs.includes("shortcutKeycapsMarkup"));
  assert.ok(appJs.includes('class="shortcut-keycap"'));
  assert.ok(!appJs.includes("shortcut-capture-state"));
  assert.ok(stylesCss.includes(".settings-shortcut-row"));
  assert.ok(stylesCss.includes(".settings-shortcut-value.is-capturing"));
  assert.ok(stylesCss.includes("border-color: var(--primary)"));
  assert.ok(stylesCss.includes("@media (prefers-reduced-motion: reduce)"));
});

test("shortcut capture listeners report keys, mouse and blur cancellation", () => {
  assert.ok(appJs.includes('invoke("record_ui_key", { id: event.code, down: true })'));
  assert.ok(appJs.includes('invoke("record_ui_key", { id: event.code, down: false })'));
  assert.ok(appJs.includes('invoke("record_ui_mouse"'));
  assert.ok(appJs.includes('window.addEventListener("blur"'));
  assert.ok(appJs.includes('t(capturing ? "common.cancel" :'));
  assert.ok(appJs.includes("cancelActiveShortcutCaptureFromUi"));
  assert.ok(appJs.includes("cancelActivePauseShortcutCaptureFromUi"));
  assert.ok(appJs.includes('event.key === "Escape" || event.code === "Escape"'));
  assert.ok(appJs.includes('event.target.closest("[data-close-dialog]")'));
});
