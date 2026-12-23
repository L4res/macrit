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

test("default shortcut is Ctrl + Shift + M", () => {
  assert.deepEqual(PauseShortcut.DEFAULT, {
    ctrl: true,
    alt: false,
    shift: true,
    key: "KeyM",
  });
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

test("printable key table matches the backend typing rule", () => {
  for (const id of [
    "KeyA",
    "KeyZ",
    "Digit0",
    "Digit9",
    "Space",
    "Minus",
    "Comma",
    "Period",
    "Slash",
    "Numpad5",
    "NumpadDecimal",
  ]) {
    assert.equal(PauseShortcut.isPrintableKey(id), true, id);
  }
  for (const id of [
    "F1",
    "F12",
    "ArrowUp",
    "Tab",
    "Enter",
    "Escape",
    "Delete",
    "Home",
    "ControlLeft",
    "M2",
  ]) {
    assert.equal(PauseShortcut.isPrintableKey(id), false, id);
  }
});

test("shortcut event policy table covers single key, combo and mouse in foreground, background and text fields", () => {
  const single = shortcut(false, false, false, "KeyJ");
  const fkey = shortcut(false, false, false, "F2");
  const combo = shortcut(true, false, true, "KeyM");
  const mouse = shortcut(false, false, false, "M3");
  const table = [
    // [shortcut, options, expected]
    [single, { id: "KeyJ", device: "keyboard", appFocused: true, textFieldFocused: false }, "toggle"],
    [single, { id: "KeyJ", device: "keyboard", appFocused: true, textFieldFocused: true }, "passthrough"],
    [single, { id: "KeyJ", device: "keyboard", appFocused: false, textFieldFocused: true }, "toggle"],
    [single, { id: "KeyJ", device: "keyboard", appFocused: true, textFieldFocused: false, repeat: true }, "ignore"],
    [fkey, { id: "F2", device: "keyboard", appFocused: true, textFieldFocused: true }, "toggle"],
    [combo, { id: "KeyM", device: "keyboard", appFocused: true, textFieldFocused: false }, "toggle"],
    [combo, { id: "KeyM", device: "keyboard", appFocused: true, textFieldFocused: true }, "toggle"],
    [combo, { id: "KeyM", device: "keyboard", appFocused: false, textFieldFocused: true }, "toggle"],
    [mouse, { id: "M3", device: "mouse", appFocused: true, textFieldFocused: false }, "toggle"],
    [mouse, { id: "M3", device: "mouse", appFocused: true, textFieldFocused: true }, "toggle"],
    [mouse, { id: "M3", device: "mouse", appFocused: false, textFieldFocused: true }, "toggle"],
    [single, { id: "KeyK", device: "keyboard", appFocused: true, textFieldFocused: false }, "ignore"],
    [single, { id: "KeyJ", device: "mouse", appFocused: true, textFieldFocused: false }, "ignore"],
    [combo, { id: "KeyM", device: "keyboard", appFocused: true, textFieldFocused: false, repeat: true }, "ignore"],
  ];
  for (const [value, options, expected] of table) {
    assert.equal(
      PauseShortcut.classifyEvent(value, options),
      expected,
      `${JSON.stringify(value)} ${JSON.stringify(options)}`,
    );
  }
  assert.equal(
    PauseShortcut.eventModifiersMatch(combo, { ctrlKey: true, altKey: false, shiftKey: true, metaKey: false }),
    true,
  );
  assert.equal(
    PauseShortcut.eventModifiersMatch(combo, { ctrlKey: true, altKey: false, shiftKey: false, metaKey: false }),
    false,
  );
  assert.equal(
    PauseShortcut.eventModifiersMatch(combo, { ctrlKey: true, altKey: false, shiftKey: true, metaKey: true }),
    false,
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
    "pauseShortcut.errorBindingReserved",
    "pauseShortcut.warningPrintable",
    "pauseShortcut.warningSystemCombo",
    "pauseShortcut.conflictIntro",
    "pauseShortcut.conflictLine",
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
  assert.equal(i18n["pt-BR"]["settings.shortcuts"], "Atalho");
  assert.equal(i18n.es["settings.shortcuts"], "Atajo");
  assert.equal(i18n.en["settings.shortcuts"], "Shortcut");
  assert.equal(i18n["pt-BR"]["settings.pauseShortcut.title"], "Pausar/Retomar");
  assert.equal(i18n.es["settings.pauseShortcut.title"], "Pausar/Reanudar");
  assert.equal(i18n.en["settings.pauseShortcut.title"], "Pause/Resume");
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
  assert.ok(appJs.includes("start_pause_shortcut_capture"));
  assert.ok(appJs.includes("pause_shortcut_capture_status"));
  assert.ok(appJs.includes("apply_pause_shortcut"));
  assert.ok(appJs.includes("reset_pause_shortcut"));
  assert.ok(appJs.includes("pauseShortcutBlocksBinding"));
  assert.ok(appJs.includes("refreshPauseShortcutLabels"));
  // Foreground fallback for the normal shortcut (single key/combo/mouse).
  assert.ok(appJs.includes("PauseShortcut.classifyEvent"));
  assert.ok(appJs.includes("onPauseShortcutMouseFallback"));
  assert.ok(appJs.includes("isTextInputElement"));
});

test("Atalho uses a single card with separate keycaps and aligned actions", () => {
  assert.ok(appJs.includes('class="settings-shortcut-card"'));
  assert.ok(appJs.includes('class="settings-shortcut-row"'));
  assert.ok(appJs.includes("shortcutKeycapsMarkup"));
  assert.ok(appJs.includes('class="shortcut-keycap"'));
  assert.ok(!appJs.includes("shortcut-capture-state"));
  assert.ok(stylesCss.includes(".settings-shortcut-row"));
  assert.ok(stylesCss.includes(".settings-shortcut-value.is-capturing"));
  assert.ok(stylesCss.includes("border-color: var(--primary)"));
  assert.ok(stylesCss.includes("@media (prefers-reduced-motion: reduce)"));
});

test("pause shortcut capture reuses the webview fallback and ends on blur/cancel", () => {
  assert.ok(appJs.includes('invoke("record_ui_key", { id: event.code, down: true })'));
  assert.ok(appJs.includes('invoke("record_ui_key", { id: event.code, down: false })'));
  assert.ok(appJs.includes('invoke("record_ui_mouse"'));
  assert.ok(appJs.includes('window.addEventListener("blur"'));
  assert.ok(appJs.includes('t(capturing ? "common.cancel" : "settings.pauseShortcut.change")'));
  assert.ok(appJs.includes("cancelActivePauseShortcutCaptureFromUi"));
  assert.ok(appJs.includes('event.key === "Escape" || event.code === "Escape"'));
  assert.ok(appJs.includes('event.target.closest("[data-close-dialog]")'));
});
