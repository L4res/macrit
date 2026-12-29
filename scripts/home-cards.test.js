const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const HomeCards = require("../frontend/home-cards.js");
const KeyboardLayout = require("../frontend/keyboard-layout.js");
const MouseLayout = require("../frontend/mouse-layout.js");
const Notices = require("../frontend/notices.js");

const root = path.join(__dirname, "..");
const LANGUAGES = ["pt-BR", "es", "en"];

function loadDictionary(file, key) {
  const code = fs.readFileSync(path.join(root, "frontend", "i18n", file), "utf8");
  const window = { MacritI18n: {} };
  vm.runInNewContext(code, { window });
  return window.MacritI18n[key];
}

const DICTIONARIES = {
  "pt-BR": loadDictionary("pt-BR.js", "pt-BR"),
  es: loadDictionary("es.js", "es"),
  en: loadDictionary("en.js", "en"),
};

function translator(language) {
  const dict = DICTIONARIES[language];
  return (key, vars) => {
    let text = dict[key];
    if (text === undefined) throw new Error(`missing translation ${language}:${key}`);
    if (vars) {
      text = text.replace(/\{(\w+)\}/g, (match, name) =>
        Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match,
      );
    }
    return text;
  };
}

function fixture(bindings, macroNames = {}) {
  const macros = Object.entries(macroNames).map(([id, name]) => ({ id, name }));
  return { bindings, macros, profileId: "default", keyboardLayout: "abnt2" };
}

function keyboardModel(bindings, options = {}) {
  const { language = "pt-BR", macroNames = {}, keyboardLayout = "abnt2" } = options;
  const macros = Object.entries(macroNames).map(([id, name]) => ({ id, name }));
  return HomeCards.buildCardModels({
    bindings,
    macros,
    profileId: "default",
    keyboardLayout,
    t: translator(language),
  }).keyboard;
}

function keyboardBinding(buttonId, macroId = "m1") {
  return { profileId: "default", device: "keyboard", buttonId, macroId, disabled: false };
}

function mouseBinding(buttonId, macroId = "m1") {
  return { profileId: "default", device: "mouse", buttonId, macroId, disabled: false };
}

function mouseModel(bindings, options = {}) {
  const { language = "pt-BR", macroNames = {} } = options;
  const macros = Object.entries(macroNames).map(([id, name]) => ({ id, name }));
  return HomeCards.buildCardModels({
    bindings,
    macros,
    profileId: "default",
    keyboardLayout: "abnt2",
    t: translator(language),
  }).mouse;
}

test("keyboard preview with no bindings shows neutral sample keys and empty legend", () => {
  const model = keyboardModel([]);
  assert.equal(model.count, 0);
  assert.equal(model.badgeText, "Nenhum botão ativo");
  assert.deepEqual(
    model.preview.keys.map((key) => key.label),
    ["Esc", "F1", "Q", "W", "E", "R"],
  );
  assert.ok(model.preview.keys.every((key) => !key.active));
  assert.equal(model.preview.more, 0);
  assert.deepEqual(model.preview.legend, {
    kind: "empty",
    text: "Nenhuma tecla com macro ainda",
  });
});

test("keyboard preview with one binding highlights it first and skips it in the samples", () => {
  const model = keyboardModel([keyboardBinding("KeyE")], {
    macroNames: { m1: "Abrir jogo" },
  });
  assert.equal(model.count, 1);
  assert.equal(model.badgeText, "1 botão ativo");
  assert.equal(model.preview.keys.length, 6);
  assert.deepEqual(
    model.preview.keys.map((key) => [key.label, key.active]),
    [
      ["E", true],
      ["Esc", false],
      ["F1", false],
      ["Q", false],
      ["W", false],
      ["R", false],
    ],
  );
  assert.equal(model.preview.legend.kind, "single");
  assert.equal(model.preview.legend.keyLabel, "E");
  assert.equal(model.preview.legend.macroName, "Abrir jogo");
});

test("keyboard preview with one non-sample binding shows it first plus five neutral keys", () => {
  const model = keyboardModel([keyboardBinding("PrintScreen")], {
    macroNames: { m1: "Print" },
  });
  assert.equal(model.preview.keys.length, 6);
  assert.equal(model.preview.keys[0].label, "PrtSc");
  assert.equal(model.preview.keys[0].active, true);
  assert.deepEqual(
    model.preview.keys.slice(1).map((key) => [key.label, key.active]),
    [
      ["Esc", false],
      ["F1", false],
      ["Q", false],
      ["W", false],
      ["E", false],
    ],
  );
});

test("keyboard preview with 2 and 6 bindings shows only the bound keys in reading order", () => {
  const bindings = [
    keyboardBinding("KeyR", "m4"),
    keyboardBinding("KeyQ", "m1"),
    keyboardBinding("Escape", "m2"),
    keyboardBinding("KeyE", "m3"),
  ];
  const four = keyboardModel(bindings, { macroNames: { m1: "a", m2: "b", m3: "c", m4: "d" } });
  assert.equal(four.count, 4);
  assert.equal(four.badgeText, "4 botões ativos");
  assert.deepEqual(
    four.preview.keys.map((key) => key.label),
    ["Esc", "Q", "E", "R"],
  );
  assert.ok(four.preview.keys.every((key) => key.active));
  assert.equal(four.preview.more, 0);
  assert.equal(four.preview.legend.text, "4 teclas com macro");

  const sixBindings = [
    keyboardBinding("KeyR", "m1"),
    keyboardBinding("Escape", "m1"),
    keyboardBinding("KeyT", "m1"),
    keyboardBinding("KeyQ", "m1"),
    keyboardBinding("KeyW", "m1"),
    keyboardBinding("KeyE", "m1"),
  ];
  const six = keyboardModel(sixBindings, { macroNames: { m1: "x" } });
  assert.equal(six.count, 6);
  assert.deepEqual(
    six.preview.keys.map((key) => key.label),
    ["Esc", "Q", "W", "E", "R", "T"],
  );
  assert.equal(six.preview.more, 0);
  assert.equal(six.preview.legend.text, "6 teclas com macro");
});

test("keyboard preview caps at six keys and adds a +N marker for 7 and 23 bindings", () => {
  const order = HomeCards.keyboardReadingOrder("abnt2");
  const seven = [...order.slice(0, 7)].reverse().map((id) => keyboardBinding(id, "m1"));
  const modelSeven = keyboardModel(seven, { macroNames: { m1: "x" } });
  assert.equal(modelSeven.count, 7);
  assert.equal(modelSeven.preview.keys.length, 6);
  assert.equal(modelSeven.preview.more, 1);
  assert.equal(modelSeven.preview.legend.text, "7 teclas com macro");
  assert.equal(modelSeven.preview.legend.moreLabel, "1 tecla com macro");

  const twentyThree = [...order.slice(0, 23)].reverse().map((id) => keyboardBinding(id, "m1"));
  const model23 = keyboardModel(twentyThree, { macroNames: { m1: "x" } });
  assert.equal(model23.count, 23);
  assert.equal(model23.badgeText, "23 botões ativos");
  assert.equal(model23.preview.keys.length, 6);
  assert.equal(model23.preview.more, 17);
  assert.deepEqual(
    model23.preview.keys.map((key) => key.id),
    order.slice(0, 6),
  );
  assert.equal(model23.preview.legend.text, "23 teclas com macro");
  assert.equal(model23.preview.legend.moreLabel, "17 teclas com macro");
});

test("keyboard key labels follow the profile layout", () => {
  for (const [layout, expected] of [
    ["abnt2", "Ç"],
    ["usQwerty", ";"],
    ["latinAmericanQwerty", "Ñ"],
  ]) {
    const model = keyboardModel([keyboardBinding("Semicolon")], {
      macroNames: { m1: "x" },
      keyboardLayout: layout,
    });
    assert.equal(model.preview.keys[0].label, expected, layout);
    assert.equal(model.preview.legend.keyLabel, expected, layout);
  }
});

test("keyboard binding on the navigation cluster sorts after the main block", () => {
  const model = keyboardModel(
    [keyboardBinding("Numpad0", "m1"), keyboardBinding("ArrowUp", "m1"), keyboardBinding("KeyA", "m1")],
    { macroNames: { m1: "x" } },
  );
  assert.deepEqual(
    model.preview.keys.map((key) => key.id),
    ["KeyA", "ArrowUp", "Numpad0"],
  );
});

test("deviceBindings ignores disabled, other profiles, other devices and missing macros", () => {
  const bindings = [
    keyboardBinding("KeyQ", "m1"),
    { ...keyboardBinding("KeyW", "m1"), disabled: true },
    { ...keyboardBinding("KeyE", "m1"), profileId: "outro" },
    mouseBinding("M2", "m1"),
    keyboardBinding("KeyR", "missing"),
    keyboardBinding("KeyQ", "m2"),
  ];
  const list = HomeCards.deviceBindings({
    bindings,
    macros: [{ id: "m1", name: "Um" }, { id: "m2", name: "Dois" }],
    profileId: "default",
    device: "keyboard",
  });
  assert.deepEqual(
    list.map((entry) => [entry.buttonId, entry.macroName]),
    [["KeyQ", "Um"], ["KeyR", ""]],
  );
});

test("mouse preview for 0, 1, 2, 3 and 4 bindings", () => {
  const zero = mouseModel([]);
  assert.equal(zero.count, 0);
  assert.equal(zero.badgeText, "Nenhum botão ativo");
  assert.deepEqual(zero.preview.highlighted, {
    M2: false,
    M3: false,
    M4: false,
    M5: false,
  });
  assert.deepEqual(zero.preview.lines, [
    { kind: "empty", text: "Nenhum botão com macro ainda" },
  ]);

  const one = mouseModel([mouseBinding("M5", "m1")], {
    macroNames: { m1: "auto-run" },
  });
  assert.equal(one.count, 1);
  assert.equal(one.badgeText, "1 botão ativo");
  assert.deepEqual(one.preview.highlighted, {
    M2: false,
    M3: false,
    M4: false,
    M5: true,
  });
  assert.equal(one.preview.lines.length, 1);
  assert.equal(one.preview.lines[0].kind, "single");
  assert.equal(one.preview.lines[0].button, "M5");
  assert.equal(one.preview.lines[0].macroName, "auto-run");

  const two = mouseModel(
    [mouseBinding("M5", "m1"), mouseBinding("M2", "m2")],
    { macroNames: { m1: "a", m2: "b" } },
  );
  assert.deepEqual(two.preview.lines[0], {
    kind: "multiButtons",
    buttons: ["M2", "M5"],
  });
  assert.equal(two.preview.lines[1].kind, "count");
  assert.equal(two.preview.lines[1].text, "2 de 4 botões (M1 é protegido)");

  const three = mouseModel(
    [mouseBinding("M4"), mouseBinding("M3"), mouseBinding("M2")],
    { macroNames: { m1: "a" } },
  );
  assert.deepEqual(three.preview.lines[0].buttons, ["M2", "M3", "M4"]);
  assert.equal(three.preview.lines[1].text, "3 de 4 botões (M1 é protegido)");

  const four = mouseModel(
    [mouseBinding("M5"), mouseBinding("M4"), mouseBinding("M3"), mouseBinding("M2")],
    { macroNames: { m1: "a" } },
  );
  assert.equal(four.count, 4);
  assert.equal(four.badgeText, "4 botões ativos");
  assert.deepEqual(four.preview.highlighted, {
    M2: true,
    M3: true,
    M4: true,
    M5: true,
  });
  assert.deepEqual(four.preview.lines[0].buttons, ["M2", "M3", "M4", "M5"]);
  assert.equal(four.preview.lines[1].text, "4 de 4 botões (M1 é protegido)");
});

test("M1 is never highlighted in the mouse preview", () => {
  const model = mouseModel([mouseBinding("M1", "m1")], {
    macroNames: { m1: "x" },
  });
  assert.equal(model.preview.highlighted.M1, undefined);
  assert.ok(Object.values(model.preview.highlighted).every((value) => value === false));
});

test("badges use the right singular and plural in all three languages", () => {
  const expected = {
    "pt-BR": ["Nenhum botão ativo", "1 botão ativo", "5 botões ativos"],
    es: ["Ningún botón activo", "1 botón activo", "5 botones activos"],
    en: ["No active buttons", "1 active button", "5 active buttons"],
  };
  for (const language of LANGUAGES) {
    for (const [index, count] of [0, 1, 5].entries()) {
      assert.equal(
        HomeCards.badgeTextFor(count, translator(language)),
        expected[language][index],
        `${language}:${count}`,
      );
    }
  }
});

test("card titles, subtitles, descriptions and count texts match the contract", () => {
  const expected = {
    "pt-BR": {
      title: "Qual dispositivo você quer configurar?",
      subtitle: "As macros ficam no perfil e valem para o teclado e para o mouse.",
      keyboardDescription:
        "Mapeie teclas com macros gravadas, abertura de aplicativos e comandos do sistema.",
      mouseDescription:
        "Mapeie os botões M2 a M5 do mouse com macros, aplicativos e comandos.",
      noKeys: "Nenhuma tecla com macro ainda",
      oneKey: "1 tecla com macro",
      manyKeys: "6 teclas com macro",
      noButtons: "Nenhum botão com macro ainda",
      buttonsOf: "3 de 4 botões (M1 é protegido)",
    },
    es: {
      title: "¿Qué dispositivo quieres configurar?",
      subtitle: "Las macros se guardan en el perfil y valen para el teclado y el mouse.",
      keyboardDescription:
        "Asigna teclas a macros grabadas, apertura de aplicaciones y comandos del sistema.",
      mouseDescription:
        "Asigna los botones M2 a M5 del mouse a macros, aplicaciones y comandos.",
      noKeys: "Ninguna tecla con macro todavía",
      oneKey: "1 tecla con macro",
      manyKeys: "6 teclas con macro",
      noButtons: "Ningún botón con macro todavía",
      buttonsOf: "3 de 4 botones (M1 está protegido)",
    },
    en: {
      title: "Which device do you want to set up?",
      subtitle: "Macros live in the profile and work for both keyboard and mouse.",
      keyboardDescription: "Map keys to recorded macros, app launching and system commands.",
      mouseDescription: "Map mouse buttons M2 to M5 to macros, apps and commands.",
      noKeys: "No keys with a macro yet",
      oneKey: "1 key with a macro",
      manyKeys: "6 keys with a macro",
      noButtons: "No buttons with a macro yet",
      buttonsOf: "3 of 4 buttons (M1 is protected)",
    },
  };
  for (const language of LANGUAGES) {
    const t = translator(language);
    const want = expected[language];
    assert.equal(t("home.title"), want.title, `${language}:title`);
    assert.equal(t("home.subtitle"), want.subtitle, `${language}:subtitle`);
    assert.equal(
      t("home.keyboardDescription"),
      want.keyboardDescription,
      `${language}:keyboardDescription`,
    );
    assert.equal(t("home.mouseDescription"), want.mouseDescription, `${language}:mouseDescription`);
    assert.equal(
      HomeCards.buildKeyboardPreview([], "abnt2", t).legend.text,
      want.noKeys,
      `${language}:noKeys`,
    );
    assert.equal(t("home.keyboard.keysWithMacro.one"), want.oneKey, `${language}:oneKey`);
    assert.equal(
      t("home.keyboard.keysWithMacro.many", { count: 6 }),
      want.manyKeys,
      `${language}:manyKeys`,
    );
    assert.equal(
      HomeCards.buildMousePreview([], t).lines[0].text,
      want.noButtons,
      `${language}:noButtons`,
    );
    assert.equal(
      t("home.mouse.buttonsOf", { count: 3 }),
      want.buttonsOf,
      `${language}:buttonsOf`,
    );
  }
});

test("long macro names are truncated with an ellipsis while the full name stays available", () => {
  assert.equal(HomeCards.truncateName("curto", 10), "curto");
  assert.equal(HomeCards.truncateName("1234567890ABCDEFGHIJ", 10), "123456789…");
  assert.equal(HomeCards.truncateName("1234567890ABCDEFGHIJ", 10).length, 10);
  const longName = "Nome de macro realmente muito comprido para caber";
  assert.ok(longName.length > HomeCards.NAME_MAX);
  const keyboard = keyboardModel([keyboardBinding("KeyQ")], {
    macroNames: { m1: longName },
  });
  assert.equal(keyboard.preview.legend.macroFullName, longName);
  assert.equal(keyboard.preview.legend.macroName.length, HomeCards.NAME_MAX);
  assert.ok(keyboard.preview.legend.macroName.endsWith("…"));

  const mouse = mouseModel([mouseBinding("M2")], { macroNames: { m1: longName } });
  assert.equal(mouse.preview.lines[0].macroFullName, longName);
  assert.ok(mouse.preview.lines[0].macroName.endsWith("…"));
  assert.equal(mouse.preview.lines[0].macroName.length, HomeCards.NAME_MAX);
});

test("card aria labels include the device state and action", () => {
  const both = HomeCards.buildCardModels({
    bindings: [
      keyboardBinding("KeyQ", "m1"),
      keyboardBinding("KeyW", "m1"),
      keyboardBinding("KeyE", "m1"),
      mouseBinding("M2", "m1"),
    ],
    macros: [{ id: "m1", name: "x" }],
    profileId: "default",
    keyboardLayout: "abnt2",
    t: translator("pt-BR"),
  });
  assert.equal(both.keyboard.ariaLabel, "Teclado: 3 botões ativos. Configurar Teclado");
  assert.equal(both.mouse.ariaLabel, "Mouse: 1 botão ativo. Configurar Mouse");
});

test("profiles tip is visible with at most one profile, not dismissed and with a version", () => {
  const oneProfile = [{ id: "default", name: "Padrão", isDefault: false }];
  assert.equal(
    HomeCards.shouldShowProfilesTip({
      profiles: oneProfile,
      appVersion: "1.0.8",
      dismissed: false,
    }),
    true,
  );
  assert.equal(
    HomeCards.shouldShowProfilesTip({
      profiles: oneProfile,
      appVersion: "1.0.8",
      dismissed: true,
    }),
    false,
  );
  assert.equal(
    HomeCards.shouldShowProfilesTip({
      profiles: oneProfile,
      appVersion: "",
      dismissed: false,
    }),
    false,
  );
  assert.equal(
    HomeCards.shouldShowProfilesTip({
      profiles: [...oneProfile, { id: "jogos", name: "Jogos", isDefault: false }],
      appVersion: "1.0.8",
      dismissed: false,
    }),
    false,
  );
  assert.equal(
    HomeCards.shouldShowProfilesTip({
      profiles: [{ id: "jogos", name: "Jogos", isDefault: false }],
      appVersion: "1.0.8",
      dismissed: false,
    }),
    true,
  );
  assert.equal(
    HomeCards.shouldShowProfilesTip({
      profiles: [],
      appVersion: "1.0.8",
      dismissed: false,
    }),
    true,
  );
});

test("profiles tip follows the per-version dismissal keys", () => {
  const storage = {
    value: "1.0.7",
    getItem() {
      return this.value;
    },
    setItem(_key, value) {
      this.value = value;
    },
  };
  const profiles = [{ id: "default", name: "Padrão", isDefault: false }];
  const dismissedOld = Notices.isNoticeDismissed("profilesTip", "1.0.8", storage);
  assert.equal(
    HomeCards.shouldShowProfilesTip({
      profiles,
      appVersion: "1.0.8",
      dismissed: dismissedOld,
    }),
    true,
  );
  const dismissedCurrent = Notices.isNoticeDismissed("profilesTip", "1.0.7", storage);
  assert.equal(
    HomeCards.shouldShowProfilesTip({
      profiles,
      appVersion: "1.0.7",
      dismissed: dismissedCurrent,
    }),
    false,
  );
});

test("home key font size steps down by label length and never goes below 8px", () => {
  assert.equal(HomeCards.keyFontSize(""), 11);
  assert.equal(HomeCards.keyFontSize("Q"), 11);
  assert.equal(HomeCards.keyFontSize("Esc"), 11);
  assert.equal(HomeCards.keyFontSize("Ctrl"), 10);
  assert.equal(HomeCards.keyFontSize("PrtSc"), 9);
  assert.equal(HomeCards.keyFontSize("Alt Gr"), 8);
  assert.equal(HomeCards.keyFontSize("Backspace"), 8);
  assert.equal(HomeCards.keyFontSize("Bloq Despl"), 8);
  assert.equal(HomeCards.keyFontSize("Impr Pant"), 8);

  // Todos os rótulos reais dos três layouts cabem em até 56 px com a fonte
  // escolhida, sem corte: largura mono estimada (0,6em) + padding 4 + borda 2.
  const labels = new Set();
  for (const layout of ["abnt2", "usQwerty", "latinAmericanQwerty"]) {
    for (const language of LANGUAGES) {
      const t = translator(language);
      const rows = KeyboardLayout.keyRowsForLayout(layout);
      for (const row of rows) {
        for (const [id] of row) labels.add(KeyboardLayout.keyLabel(id, layout, t));
      }
      for (const [id] of [...KeyboardLayout.NAV_KEYS, ...KeyboardLayout.NUMPAD_KEYS]) {
        labels.add(KeyboardLayout.keyLabel(id, layout, t));
      }
      labels.add(KeyboardLayout.keyLabel("Space", layout, t));
    }
  }
  for (const label of labels) {
    const fontSize = HomeCards.keyFontSize(label);
    assert.ok(fontSize >= 8, `${label}: font size below 8px`);
    const estimatedWidth = Array.from(label).length * fontSize * 0.6 + 6;
    assert.ok(
      estimatedWidth <= 56,
      `${label}: estimated width ${estimatedWidth.toFixed(1)}px exceeds 56px`,
    );
  }
});

test("home card previews use the full key label from the layout as title", () => {
  const fs = require("node:fs");
  const source = fs.readFileSync(path.join(root, "frontend", "app.js"), "utf8");
  assert.ok(source.includes('title="${esc(key.label)}"'));
  assert.ok(source.includes("HomeCards.keyFontSize(key.label)"));
});

test("home text colors meet 4.5:1 in all 15 themes, including hover and highlight", () => {
  const ORDERED_THEMES = [
    "default", "rubro", "brasa", "madrugada", "oceano", "night", "floresta",
    "deserto", "celta", "doce", "pastel", "rosa", "pessego", "pistache", "flashbang",
  ];
  const css = fs.readFileSync(path.join(root, "frontend", "themes.css"), "utf8");
  const styles = fs.readFileSync(path.join(root, "frontend", "styles.css"), "utf8");
  const baseBlock = styles.match(/:root\s*\{([\s\S]*?)\n\}/)[1];
  const parseHex = (value) => {
    const match = String(value).trim().match(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/);
    if (!match) return null;
    let hex = match[1];
    if (hex.length === 3) hex = hex.split("").map((char) => char + char).join("");
    return [0, 2, 4].map((index) => parseInt(hex.slice(index, index + 2), 16));
  };
  const luminance = (rgb) => {
    const linear = (value) => {
      const channel = value / 255;
      return channel <= 0.03928 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
  };
  const contrast = (a, b) => {
    const first = luminance(a);
    const second = luminance(b);
    return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
  };
  const mix = (a, b, percentA) => a.map((value, index) => value * percentA + b[index] * (1 - percentA));
  const varsFor = (id) => {
    const block = css.match(new RegExp(`\\[data-theme="${id}"\\]\\s*\\{([\\s\\S]*?)\\}`));
    assert.ok(block, `theme block missing: ${id}`);
    const vars = {};
    for (const line of `${baseBlock}\n${block[1]}`.split(";")) {
      const match = line.match(/(--[\w-]+)\s*:\s*([^;]+)/);
      if (match) vars[match[1]] = match[2].trim();
    }
    return vars;
  };
  for (const id of ORDERED_THEMES) {
    const vars = varsFor(id);
    const color = (name) => {
      const parsed = parseHex(vars[name]);
      assert.ok(parsed, `[${id}] ${name} must be a solid hex color for this check`);
      return parsed;
    };
    const primary = color("--primary");
    const onPrimary = color("--on-primary");
    const onSurface = color("--on-surface");
    const onSurfaceVariant = color("--on-surface-variant");
    const card = color("--surface-container");
    const preview = color("--surface-lowest");
    const hover = mix(primary, card, 0.08);
    const accent = mix(primary, onSurface, 0.6);
    const secondaryOnHover = mix(onSurfaceVariant, onSurface, 0.5);
    const neutralBadge = mix(onSurfaceVariant, onSurface, 0.65);

    const checks = [
      ["on-primary on primary (active key)", onPrimary, primary],
      ["accent text on card", accent, card],
      ["accent text on preview", accent, preview],
      ["accent text on hovered card", accent, hover],
      ["neutral badge on card", neutralBadge, card],
      ["neutral badge on hovered card", neutralBadge, hover],
      ["description on card", onSurfaceVariant, card],
      ["description on hovered card", secondaryOnHover, hover],
      ["primary text on card", onSurface, card],
      ["primary text on hovered card", onSurface, hover],
    ];
    for (const [label, foreground, background] of checks) {
      const ratio = contrast(foreground, background);
      assert.ok(
        ratio >= 4.5,
        `[${id}] ${label} is ${ratio.toFixed(2)}:1 (needs 4.5:1)`,
      );
    }
  }
});

test("the home CSS uses only theme variables and has no fixed colors", () => {
  const css = fs.readFileSync(path.join(root, "frontend", "styles.css"), "utf8");
  const start = css.indexOf("/* ---------------- Home ---------------- */");
  const end = css.indexOf("/* ---------------- Device screen ---------------- */");
  assert.ok(start >= 0 && end > start, "home CSS block must exist");
  const block = css.slice(start, end);
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(block), false, "home CSS must not use hex colors");
  assert.equal(/\brgba?\(/.test(block), false, "home CSS must not use rgb()/rgba() colors");
  assert.equal(/\bhsla?\(/.test(block), false, "home CSS must not use hsl()/hsla() colors");
  assert.equal(/transition\s*:\s*all\b/.test(block), false, "no transition: all");
  assert.ok(block.includes("@media (max-width: 860px)"), "narrow breakpoint must be 860px");
  assert.ok(
    block.includes("prefers-reduced-motion: reduce"),
    "home transitions must respect reduced motion",
  );
});

function svgElements(markup) {
  const elements = [];
  const pattern = /<(svg|rect|path)\b([^>]*?)\/?>/g;
  let match;
  while ((match = pattern.exec(markup))) {
    const attrs = {};
    const attrPattern = /([\w:-]+)="([^"]*)"/g;
    let attr;
    while ((attr = attrPattern.exec(match[2]))) attrs[attr[1]] = attr[2];
    elements.push({ tag: match[1], attrs });
  }
  return elements;
}

const MOUSE_GEOMETRY_ATTRS = [
  "viewBox",
  "width",
  "height",
  "preserveAspectRatio",
  "overflow",
  "shape-rendering",
  "x",
  "y",
  "rx",
  "d",
];

function geometrySignature(markup) {
  return svgElements(markup).map(({ tag, attrs }) => [
    tag,
    String(attrs.class || "").replace(/\s+is-active\b/, ""),
    ...MOUSE_GEOMETRY_ATTRS.filter((name) => name in attrs).map((name) => attrs[name]),
  ]);
}

test("mini mouse SVG keeps identical geometry for 0, 1, 2, 3 and 4 active buttons", () => {
  const states = [
    {},
    { M5: true },
    { M2: true, M4: true },
    { M2: true, M3: true, M5: true },
    { M2: true, M3: true, M4: true, M5: true },
  ];
  const signatures = states.map((highlighted) =>
    geometrySignature(HomeCards.mousePreviewSvgMarkup(highlighted)),
  );
  for (let index = 1; index < signatures.length; index += 1) {
    assert.deepEqual(signatures[index], signatures[0], `state ${index} changed geometry`);
  }

  const [first] = svgElements(HomeCards.mousePreviewSvgMarkup({}));
  assert.equal(first.tag, "svg");
  assert.equal(first.attrs.viewBox, "0 0 64 100");
  assert.equal(first.attrs.width, "41");
  assert.equal(first.attrs.height, "64");
  assert.equal(first.attrs.preserveAspectRatio, "xMidYMid meet");
  assert.equal(first.attrs.overflow, "visible");
  assert.equal(first.attrs["shape-rendering"], "geometricPrecision");
  assert.equal(
    (HomeCards.mousePreviewSvgMarkup({}).match(/vector-effect="non-scaling-stroke"/g) || []).length,
    6,
  );

  const elementsOf = (highlighted) =>
    Object.fromEntries(
      svgElements(HomeCards.mousePreviewSvgMarkup(highlighted))
        .filter(({ attrs }) => attrs["data-home-mouse-button"])
        .map(({ tag, attrs }) => [attrs["data-home-mouse-button"], { tag, attrs }]),
    );
  const buttons = elementsOf({ M2: true, M3: true, M4: true, M5: true });
  const wheel = buttons.M3.attrs;
  const m4 = buttons.M4.attrs;
  const m5 = buttons.M5.attrs;
  const body = svgElements(HomeCards.mousePreviewSvgMarkup({})).find(({ attrs }) =>
    (attrs.class || "").includes("home-mouse-body"),
  ).attrs;

  assert.deepEqual(
    {
      x: Number(body.x),
      y: Number(body.y),
      width: Number(body.width),
      height: Number(body.height),
      rx: Number(body.rx),
    },
    { x: 8, y: 3, width: 48, height: 94, rx: 24 },
  );
  assert.deepEqual(
    {
      x: Number(wheel.x),
      y: Number(wheel.y),
      width: Number(wheel.width),
      height: Number(wheel.height),
      rx: Number(wheel.rx),
    },
    { x: 27, y: 16, width: 10, height: 18, rx: 5 },
  );
  assert.deepEqual(
    { x: Number(m5.x), y: Number(m5.y), width: Number(m5.width), height: Number(m5.height) },
    { x: 5, y: 36, width: 6, height: 12 },
  );
  assert.deepEqual(
    { x: Number(m4.x), y: Number(m4.y), width: Number(m4.width), height: Number(m4.height) },
    { x: 5, y: 54, width: 6, height: 12 },
  );

  const big = MouseLayout.MOUSE;
  const near = (actual, expected, tolerance, label) =>
    assert.ok(
      Math.abs(actual - expected) <= tolerance,
      `${label}: ${actual} differs from ${expected} by more than ${tolerance}`,
    );
  const bodyRatio = Number(body.width) / Number(body.height);
  near(bodyRatio, big.body.width / big.body.height, 0.03, "body width/height");
  near(bodyRatio, HomeCards.MOUSE_RATIOS.bodyWidthOverHeight, 0.03, "MOUSE_RATIOS body");
  const miniTop = (button) =>
    (Number(button.y) + Number(button.height) / 2 - Number(body.y)) / Number(body.height);
  const bigTop = (side) => (side.y + side.height / 2 - big.body.y) / big.body.height;
  near(miniTop(m5), bigTop(big.sideM5), 0.02, "M5 vertical centre");
  near(miniTop(m4), bigTop(big.sideM4), 0.02, "M4 vertical centre");
  near(miniTop(m5), HomeCards.MOUSE_RATIOS.sideM5Center, 0.02, "MOUSE_RATIOS M5");
  near(miniTop(m4), HomeCards.MOUSE_RATIOS.sideM4Center, 0.02, "MOUSE_RATIOS M4");

  assert.equal(Number(wheel.x) + Number(wheel.width) / 2, 32, "wheel must be centered on x=32");
  assert.equal(Number(body.x) + Number(body.width) / 2, 32, "body must be centered on x=32");
  assert.equal(m4.x, m5.x, "M4 and M5 must share x");
  assert.equal(m4.width, m5.width, "M4 and M5 must share width");
  assert.equal(m4.height, m5.height);
  assert.equal(Number(m4.y) - (Number(m5.y) + Number(m5.height)), 6, "6 units between M5 and M4");
  for (const side of [m4, m5]) {
    assert.ok(Number(side.x) < Number(body.x), "side button must cross the left body edge");
    assert.ok(Number(side.x) + Number(side.width) > Number(body.x), "side button must stay inside the body");
  }
  assert.equal(
    (Number(m5.y) + Number(m5.height) / 2 - Number(body.y)) / Number(body.height),
    (42 - 3) / 94,
    "M5 centre sits on the divider",
  );

  // Nenhuma forma sai do viewBox (nada é cortado).
  const shapes = svgElements(HomeCards.mousePreviewSvgMarkup({ M2: true, M3: true, M4: true, M5: true }))
    .filter(({ tag }) => tag !== "svg");
  for (const { tag, attrs } of shapes) {
    assert.ok(attrs["vector-effect"] === "non-scaling-stroke" || attrs.class === "home-mouse-divider");
    if (tag === "rect") {
      const x = Number(attrs.x);
      const y = Number(attrs.y);
      const w = Number(attrs.width);
      const h = Number(attrs.height);
      assert.ok(x >= 0 && y >= 0 && x + w <= 64 && y + h <= 100, `rect out of viewBox: ${JSON.stringify(attrs)}`);
    } else {
      const numbers = attrs.d.replace(/[A-Za-z]/g, " ").trim().split(/\s+/).map(Number);
      assert.ok(numbers.length > 0);
    }
  }
  const divider = shapes.find(({ attrs }) => attrs.class === "home-mouse-divider");
  assert.equal(divider.attrs.d, "M8 42H56M32 3V42");
  assert.equal(
    buttons.M2.attrs.d,
    "M32 3A24 24 0 0 1 56 27V42H32Z",
  );

  // Só as classes is-active mudam entre os estados.
  for (const count of [0, 1, 2, 3, 4]) {
    const activeIds = HomeCards.MOUSE_BUTTONS.slice(0, count);
    const highlighted = Object.fromEntries(activeIds.map((id) => [id, true]));
    const current = elementsOf(highlighted);
    for (const id of HomeCards.MOUSE_BUTTONS) {
      assert.equal(
        current[id].attrs.class.includes("is-active"),
        highlighted[id] === true,
        `state ${count}: ${id}`,
      );
    }
  }
  assert.equal(
    elementsOf({ M1: true }).M2.attrs.class.includes("is-active"),
    false,
    "M1 must never activate another button",
  );
});

test("the no-profile label exists in all three languages and legacy Default-only texts are gone", () => {
  const expected = {
    "pt-BR": "Nenhum perfil",
    es: "Sin perfil",
    en: "No profile",
  };
  const removedKeys = [
    "device.defaultProfile",
    "device.customProfile",
    "export.defaultTitle",
    "export.defaultText",
    "export.nameLabel",
    "export.namePlaceholder",
    "export.continue",
    "export.sameAsDefault",
    "import.defaultProfile",
    "import.isDefault",
  ];
  for (const language of LANGUAGES) {
    assert.equal(DICTIONARIES[language]["device.noProfile"], expected[language]);
    for (const key of removedKeys) {
      assert.equal(
        Object.prototype.hasOwnProperty.call(DICTIONARIES[language], key),
        false,
        `${language} still defines ${key}`,
      );
    }
  }
});
