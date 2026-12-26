const test = require("node:test");
const assert = require("node:assert/strict");

const kb = require("../frontend/keyboard-layout.js");

const LAYOUTS = ["abnt2", "usQwerty", "latinAmericanQwerty"];
const EPSILON = 1e-9;
const translate = (key) => ({ "key.space": "Space" })[key] ?? key;

function rowUnits(row) {
  return row.reduce((total, [, units]) => total + units, 0);
}

function visibleIds(layout) {
  const ids = [];
  for (const row of kb.keyRowsForLayout(layout)) {
    for (const [id] of row) if (id) ids.push(id);
  }
  for (const [id] of kb.NAV_KEYS) ids.push(id);
  for (const [id] of kb.NUMPAD_KEYS) ids.push(id);
  return ids;
}

function labelOf(id, layout = "latinAmericanQwerty") {
  return kb.keyLabel(id, layout, translate);
}

test("cada fileira soma 15u nos três layouts", () => {
  for (const layout of LAYOUTS) {
    const rows = kb.keyRowsForLayout(layout);
    assert.equal(rows.length, 6, `${layout}: quantidade de fileiras`);
    rows.forEach((row, index) => {
      const units = rowUnits(row);
      assert.ok(
        Math.abs(units - 15) < EPSILON,
        `${layout}: fileira ${index} soma ${units}u em vez de 15u`,
      );
    });
  }
});

test("latino segue a geometria do ABNT2 no Tab, Caps, Shift e Enter", () => {
  const latam = kb.keyRowsForLayout("latinAmericanQwerty");
  const abnt2 = kb.keyRowsForLayout("abnt2");

  assert.deepEqual(latam[2].slice(-3), [
    ["BracketLeft", 1],
    ["BracketRight", 1],
    ["Enter", 1.5],
  ]);
  assert.deepEqual(latam[3].slice(-2), [
    ["Backslash", 1],
    ["", 1.25],
  ]);
  assert.deepEqual(latam[4].slice(-4), [
    ["Comma", 1],
    ["Period", 1],
    ["Slash", 1],
    ["ShiftRight", 2.75],
  ]);
  assert.deepEqual(latam[4][0], ["ShiftLeft", 1.25]);
  assert.deepEqual(latam[4][1], ["IntlBackslash", 1]);

  // O Enter em L usa a mesma fileira de 1,5u e o mesmo espaçador do ABNT2.
  assert.deepEqual(latam[2].at(-1), abnt2[2].at(-1));
  assert.deepEqual(latam[3].at(-1), abnt2[3].at(-1));
});

test("o layout latino não tem a tecla / extra (IntlRo)", () => {
  const latamIds = new Set(visibleIds("latinAmericanQwerty"));
  const abnt2Ids = new Set(visibleIds("abnt2"));
  assert.ok(!latamIds.has("IntlRo"));
  assert.ok(abnt2Ids.has("IntlRo"));
  // Nenhum button_id novo: tudo que o latino usa já existe no ABNT2 ou no US.
  for (const id of latamIds) {
    assert.ok(
      abnt2Ids.has(id) || new Set(visibleIds("usQwerty")).has(id),
      `id novo no layout latino: ${id}`,
    );
  }
});

test("rótulos do layout latino batem tecla por tecla", () => {
  const expected = {
    Escape: "Esc",
    F1: "F1",
    F2: "F2",
    F3: "F3",
    F4: "F4",
    F5: "F5",
    F6: "F6",
    F7: "F7",
    F8: "F8",
    F9: "F9",
    F10: "F10",
    F11: "F11",
    F12: "F12",
    Backquote: "º",
    Digit1: "1",
    Digit2: "2",
    Digit3: "3",
    Digit4: "4",
    Digit5: "5",
    Digit6: "6",
    Digit7: "7",
    Digit8: "8",
    Digit9: "9",
    Digit0: "0",
    Minus: "'",
    Equal: "¡",
    Backspace: "Backspace",
    Tab: "Tab",
    KeyQ: "Q",
    KeyW: "W",
    KeyE: "E",
    KeyR: "R",
    KeyT: "T",
    KeyY: "Y",
    KeyU: "U",
    KeyI: "I",
    KeyO: "O",
    KeyP: "P",
    BracketLeft: "`",
    BracketRight: "+",
    Enter: "Intro",
    CapsLock: "Bloq Mayús",
    KeyA: "A",
    KeyS: "S",
    KeyD: "D",
    KeyF: "F",
    KeyG: "G",
    KeyH: "H",
    KeyJ: "J",
    KeyK: "K",
    KeyL: "L",
    Semicolon: "Ñ",
    Quote: "´",
    Backslash: "Ç",
    ShiftLeft: "Shift",
    IntlBackslash: "<",
    KeyZ: "Z",
    KeyX: "X",
    KeyC: "C",
    KeyV: "V",
    KeyB: "B",
    KeyN: "N",
    KeyM: "M",
    Comma: ",",
    Period: ".",
    Slash: "-",
    ShiftRight: "Shift",
    ControlLeft: "Ctrl",
    MetaLeft: "Win",
    AltLeft: "Alt",
    Space: "Espacio",
    AltRight: "Alt Gr",
    Fn: "Fn",
    ContextMenu: "Menu",
    ControlRight: "Ctrl",
    PrintScreen: "Impr Pant",
    ScrollLock: "Bloq Despl",
    Pause: "Pausa",
    Insert: "Insert",
    Home: "Inicio",
    PageUp: "Re Pág",
    Delete: "Supr",
    End: "Fin",
    PageDown: "Av Pág",
    ArrowUp: "↑",
    ArrowLeft: "←",
    ArrowDown: "↓",
    ArrowRight: "→",
    NumLock: "Bloq Num",
    NumpadDivide: "/",
    NumpadMultiply: "*",
    NumpadSubtract: "-",
    Numpad7: "7",
    Numpad8: "8",
    Numpad9: "9",
    NumpadAdd: "+",
    Numpad4: "4",
    Numpad5: "5",
    Numpad6: "6",
    Numpad1: "1",
    Numpad2: "2",
    Numpad3: "3",
    Numpad0: "0",
    NumpadDecimal: ",",
  };

  for (const [id, label] of Object.entries(expected)) {
    assert.equal(labelOf(id), label, id);
  }
  // Toda tecla visível no layout tem um rótulo previsto.
  for (const id of visibleIds("latinAmericanQwerty")) {
    assert.ok(Object.prototype.hasOwnProperty.call(expected, id), `sem rótulo previsto: ${id}`);
  }
  // A Win direita continua resolvível para vínculos antigos e gravação.
  assert.equal(labelOf("MetaRight", "latinAmericanQwerty"), "Win D");
  assert.equal(labelOf("MetaRight", "abnt2"), "Win D");
  assert.equal(labelOf("MetaRight", "usQwerty"), "Win D");
});

test("ABNT2 e US QWERTY mantêm os rótulos atuais", () => {
  assert.equal(labelOf("CapsLock", "abnt2"), "Caps");
  assert.equal(labelOf("Quote", "abnt2"), "~");
  assert.equal(labelOf("Semicolon", "abnt2"), "Ç");
  assert.equal(labelOf("IntlRo", "abnt2"), "/");
  assert.equal(labelOf("NumpadDecimal", "abnt2"), ",");
  assert.equal(labelOf("Space", "abnt2"), "Space");

  assert.equal(labelOf("CapsLock", "usQwerty"), "Caps");
  assert.equal(labelOf("Backquote", "usQwerty"), "`");
  assert.equal(labelOf("NumpadDecimal", "usQwerty"), ".");
  assert.equal(labelOf("Space", "usQwerty"), "Space");
});

test("rótulos latinos não são vazios, não têm reticências e cabem no quadradinho", () => {
  for (const id of visibleIds("latinAmericanQwerty")) {
    const label = labelOf(id);
    assert.ok(label.length > 0, `${id}: rótulo vazio`);
    assert.ok(!label.includes("…") && !label.includes("..."), `${id}: rótulo truncado (${label})`);

    const fit = kb.labelFit(label);
    assert.ok(fit.chars >= 1, `${id}: ajuste inválido`);
    assert.ok(fit.chars <= 9, `${id}: palavra longa demais (${fit.chars})`);

    const badge = kb.keyBadgeLabel(id, "latinAmericanQwerty", translate);
    assert.ok(!badge.includes("…") && !badge.includes("..."), `${id}: badge truncado (${badge})`);
    const full = [...label];
    if (full.length <= 6) {
      assert.equal(badge, label, `${id}: nome curto deveria aparecer inteiro`);
    }
    assert.ok([...badge].length <= 6, `${id}: badge largo demais (${badge})`);
  }
});

test("selos usam o nome inteiro quando cabe a 9 px e abreviação compacta quando não cabe", () => {
  assert.equal(kb.keyBadgeLabel("AltRight", "abnt2", translate), "Alt Gr");
  assert.equal(kb.keyBadgeLabel("AltRight", "latinAmericanQwerty", translate), "Alt Gr");
  assert.equal(kb.keyBadgeLabel("ScrollLock", "abnt2", translate), "ScrLk");
  assert.equal(kb.keyBadgeLabel("ScrollLock", "latinAmericanQwerty", translate), "Bloq");
  assert.equal(kb.keyBadgeLabel("Backspace", "latinAmericanQwerty", translate), "Bksp");
  assert.equal(kb.keyBadgeLabel("CapsLock", "latinAmericanQwerty", translate), "May");
  assert.equal(kb.keyBadgeLabel("PrintScreen", "latinAmericanQwerty", translate), "Impr");
  assert.equal(kb.keyBadgeLabel("Space", "abnt2", translate), "Space");
  assert.equal(kb.keyBadgeLabel("Space", "latinAmericanQwerty", translate), "Spc");
  assert.equal(kb.keyBadgeLabel("PageUp", "latinAmericanQwerty", translate), "Re Pág");

  for (const layout of LAYOUTS) {
    for (const id of visibleIds(layout)) {
      const badge = kb.keyBadgeLabel(id, layout, translate);
      assert.ok(badge.length > 0, `${layout}/${id}: selo vazio`);
      assert.ok(!badge.includes("…") && !badge.includes("..."), `${layout}/${id}: selo com reticências`);
      assert.ok([...badge].length <= 6, `${layout}/${id}: selo longo demais (${badge})`);
    }
  }
});

test("não há rótulo duplicado dentro da mesma fileira (fora os pares intencionais)", () => {
  const intentional = new Set(["Shift", "Ctrl", "Win"]);
  kb.keyRowsForLayout("latinAmericanQwerty").forEach((row, index) => {
    const labels = row.filter(([id]) => id).map(([id]) => labelOf(id));
    const seen = new Set();
    for (const label of labels) {
      if (intentional.has(label)) continue;
      assert.ok(!seen.has(label), `fileira ${index}: rótulo duplicado ${label}`);
      seen.add(label);
    }
  });

  const navLabels = kb.NAV_KEYS.map(([id]) => labelOf(id));
  assert.equal(new Set(navLabels).size, navLabels.length, "bloco de navegação duplicado");
});

test("cada posição física tem um button_id; Enter é a única repetição intencional", () => {
  for (const layout of LAYOUTS) {
    const counts = new Map();
    for (const id of visibleIds(layout)) {
      counts.set(id, (counts.get(id) || 0) + 1);
    }
    for (const [id, count] of counts) {
      if (id === "Enter") continue;
      assert.equal(count, 1, `${layout}: ${id} aparece ${count} vezes`);
    }
    assert.equal(counts.get("Enter"), 2, `${layout}: Enter principal + numérico`);
  }
});

test("o Enter tem o mesmo button_id e a geometria correta nos três layouts", () => {
  for (const layout of LAYOUTS) {
    const ids = visibleIds(layout);
    assert.ok(ids.includes("Enter"));
    assert.ok(kb.NUMPAD_KEYS.some(([id]) => id === "Enter"));
  }

  for (const layout of ["abnt2", "latinAmericanQwerty"]) {
    const rows = kb.keyRowsForLayout(layout);
    assert.deepEqual(rows[2].at(-1), ["Enter", 1.5], `${layout}: topo do Enter`);
    assert.deepEqual(rows[3].at(-1), ["", 1.25], `${layout}: base do Enter`);
    assert.equal(kb.hasTallEnter(layout), true);
  }

  const us = kb.keyRowsForLayout("usQwerty");
  assert.deepEqual(us[3].at(-1), ["Enter", 2.25]);
  assert.equal(kb.hasTallEnter("usQwerty"), false);
});

test("Fn ocupa o lugar da Win direita nos três layouts e tamanhos, bloqueada e com as fileiras intactas", () => {
  for (const layout of LAYOUTS) {
    const rows = kb.keyRowsForLayout(layout);
    assert.deepEqual(rows[5].at(-3), ["Fn", 1.25], `${layout}: posição/largura da Fn`);
    assert.ok(
      !visibleIds(layout).includes("MetaRight"),
      `${layout}: MetaRight não deve mais aparecer como tecla do mapa`,
    );
    assert.equal(kb.keyLabel("Fn", layout, translate), "Fn");
    assert.equal(kb.keyBadgeLabel("Fn", layout, translate), "Fn");
    assert.equal(kb.isLockedKey("Fn"), true);
    assert.equal(kb.isLockedKey("MetaLeft"), false);
    assert.equal(kb.isLockedKey("MetaRight"), false);

    // A mesma fileira inferior aparece nos tamanhos 100%, 80% e 60%.
    for (const size of ["100", "80", "60"]) {
      const visibleRows = size === "60" ? rows.slice(1) : rows;
      const flat = visibleRows.flat();
      assert.deepEqual(
        flat.find(([id]) => id === "Fn"),
        ["Fn", 1.25],
        `${layout} ${size}%: Fn deve estar presente e bloqueada`,
      );
      assert.ok(
        !flat.some(([id]) => id === "MetaRight"),
        `${layout} ${size}%: MetaRight não deve aparecer no mapa`,
      );
      visibleRows.forEach((row, index) => {
        assert.ok(
          Math.abs(rowUnits(row) - 15) < EPSILON,
          `${layout} ${size}%: fileira ${index} alterou a largura`,
        );
      });
    }
  }
});

test("vínculo antigo em MetaRight é preservado e rótulos usam Win D", () => {
  const binding = {
    profileId: "default",
    device: "keyboard",
    buttonId: "MetaRight",
    macroId: "m1",
    disabled: false,
  };
  const snapshot = JSON.stringify(binding);

  for (const layout of LAYOUTS) {
    assert.equal(kb.keyLabel("MetaRight", layout, translate), "Win D");
    assert.equal(kb.keyBadgeLabel("MetaRight", layout, translate), "Win D");
    // O ID antigo continua conhecido e fora da lista de teclas bloqueadas.
    assert.equal(kb.isLockedKey(binding.buttonId), false);
  }

  assert.equal(JSON.stringify(binding), snapshot);
  assert.ok(kb.LOCKED_KEY_IDS.includes("Fn"));
  assert.ok(!kb.LOCKED_KEY_IDS.includes("MetaRight"));
});

test("trocar de layout não altera vínculos e mantém tecla ausente resolvível", () => {
  // Um vínculo antigo pode apontar para a "/" extra do ABNT2. O layout latino
  // não desenha essa tecla, mas o vínculo continua intacto e o rótulo base
  // ainda é resolvido no quadradinho/tooltip.
  const bindings = [
    { profileId: "default", device: "keyboard", buttonId: "IntlRo", macroId: "m1", disabled: false },
    { profileId: "default", device: "keyboard", buttonId: "IntlBackslash", macroId: "m2", disabled: false },
    { profileId: "default", device: "keyboard", buttonId: "Enter", macroId: "m3", disabled: false },
    { profileId: "default", device: "keyboard", buttonId: "Semicolon", macroId: "m4", disabled: false },
  ];
  const snapshot = JSON.stringify(bindings);

  for (const layout of LAYOUTS) {
    kb.keyRowsForLayout(layout);
    for (const binding of bindings) {
      kb.keyLabel(binding.buttonId, layout, translate);
      kb.keyBadgeLabel(binding.buttonId, layout, translate);
    }
  }

  assert.equal(JSON.stringify(bindings), snapshot);
  assert.ok(!new Set(visibleIds("latinAmericanQwerty")).has("IntlRo"));
  assert.equal(labelOf("IntlRo"), "/");
  assert.equal(kb.keyBadgeLabel("IntlRo", "latinAmericanQwerty", translate), "/");
  assert.equal(labelOf("IntlBackslash"), "<");
  assert.equal(labelOf("Enter"), "Intro");
  assert.equal(labelOf("Semicolon"), "Ñ");
});
