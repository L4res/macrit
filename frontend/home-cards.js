// Lógica pura dos cards da tela inicial ("Qual dispositivo você quer
// configurar?"). Fica em um módulo UMD carregado antes de app.js no navegador
// e exigido pelos testes Node em scripts/home-cards.test.js.
(function (root, factory) {
  const keyboardLayout =
    typeof module === "object" && module.exports
      ? require("./keyboard-layout.js")
      : root.MacritKeyboardLayout;
  const mouseLayout =
    typeof module === "object" && module.exports
      ? require("./mouse-layout.js")
      : root.MacritMouseLayout;
  const api = factory(keyboardLayout, mouseLayout);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.MacritHomeCards = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (KeyboardLayout, MouseLayout) {
  // Teclas neutras da pré-visualização quando ainda não há vínculo (ou quando
  // há só um vínculo e ele precisa de companhia). A ordem é a de exibição.
  const SAMPLE_KEYS = Object.freeze(["Escape", "F1", "KeyQ", "KeyW", "KeyE", "KeyR"]);
  // Botões do mouse que podem receber macros; M1 é protegido e nunca recebe
  // preenchimento de destaque.
  const MOUSE_BUTTONS = Object.freeze(["M2", "M3", "M4", "M5"]);
  const KEYBOARD_PREVIEW_LIMIT = 6;
  const NAME_MAX = 32;

  // Razões medidas no mouse grande da aba Mouse (frontend/mouse-layout.js).
  // Elas são copiadas para o mini em vez de alterar o desenho grande, que
  // continua sendo a fonte da verdade visual. Só o mini usa estes valores.
  const MOUSE_RATIOS = Object.freeze((() => {
    const source = MouseLayout.MOUSE;
    const body = source.body;
    const m5 = source.sideM5;
    const m4 = source.sideM4;
    return {
      bodyWidthOverHeight: body.width / body.height,
      dividerFromTop: (source.splitY - body.y) / body.height,
      wheelWidth: source.wheel.width / body.width,
      wheelHeight: source.wheel.height / body.height,
      wheelTop: (source.wheel.y - body.y) / body.height,
      sideM5Center: (m5.y + m5.height / 2 - body.y) / body.height,
      sideM4Center: (m4.y + m4.height / 2 - body.y) / body.height,
      sideHeight: m5.height / body.height,
      sideGap: (m4.y - (m5.y + m5.height)) / body.height,
      sideWidth: m5.width / body.width,
      sideCenterOffset: (body.x - (m5.x + m5.width / 2)) / body.width,
      cornerRadius: body.rx / body.width,
    };
  })());

  // Geometria única do mini mouse da tela inicial. O viewBox 64x100 é
  // renderizado em 41x64 px; corpo, roda e botões laterais compartilham o
  // eixo x = 32. As coordenadas arredondam as razões do mouse grande para
  // unidades inteiras, o que mantém o traço nítido em 100%, 125% e 150%.
  // Só os preenchimentos mudam entre os estados com 0 a 4 botões ativos.
  const MOUSE_PREVIEW = Object.freeze({
    viewBox: "0 0 64 100",
    width: 41,
    height: 64,
    body: Object.freeze({ x: 8, y: 3, width: 48, height: 94, rx: 24 }),
    dividerY: 42,
    divider: "M8 42H56M32 3V42",
    m2: "M32 3A24 24 0 0 1 56 27V42H32Z",
    wheel: Object.freeze({ x: 27, y: 16, width: 10, height: 18, rx: 5 }),
    sideM5: Object.freeze({ x: 5, y: 36, width: 6, height: 12, rx: 2.5 }),
    sideM4: Object.freeze({ x: 5, y: 54, width: 6, height: 12, rx: 2.5 }),
  });

  function rectAttrs(rect) {
    return `x="${rect.x}" y="${rect.y}" width="${rect.width}" height="${rect.height}" rx="${rect.rx}"`;
  }

  // Markup do mini mouse. A mesma geometria é usada em todos os estados;
  // apenas a classe is-active (cor de destaque) muda conforme os vínculos.
  function mousePreviewSvgMarkup(highlighted) {
    const active = (id) => (highlighted && highlighted[id] ? " is-active" : "");
    const stroke = 'vector-effect="non-scaling-stroke"';
    const button = (id) =>
      `class="home-mouse-button${active(id)}" data-home-mouse-button="${id}"`;
    return `<svg class="home-mouse-svg" width="${MOUSE_PREVIEW.width}" height="${MOUSE_PREVIEW.height}" viewBox="${MOUSE_PREVIEW.viewBox}" preserveAspectRatio="xMidYMid meet" overflow="visible" shape-rendering="geometricPrecision" aria-hidden="true" focusable="false">
      <rect class="home-mouse-body" ${rectAttrs(MOUSE_PREVIEW.body)} ${stroke}/>
      <path ${button("M2")} d="${MOUSE_PREVIEW.m2}" ${stroke}/>
      <path class="home-mouse-divider" d="${MOUSE_PREVIEW.divider}" ${stroke}/>
      <rect ${button("M3")} ${rectAttrs(MOUSE_PREVIEW.wheel)} ${stroke}/>
      <rect ${button("M5")} ${rectAttrs(MOUSE_PREVIEW.sideM5)} ${stroke}/>
      <rect ${button("M4")} ${rectAttrs(MOUSE_PREVIEW.sideM4)} ${stroke}/>
    </svg>`;
  }

  function macroMapOf(macros) {
    const map = new Map();
    (macros || []).forEach((macro) => {
      if (macro && macro.id) map.set(macro.id, macro);
    });
    return map;
  }

  // Vínculos ativos do perfil ativo para um dispositivo: mesma regra do
  // contador da tela do dispositivo (não desativado e com macro definida).
  function deviceBindings({ bindings, macros, profileId, device }) {
    const macroById = macroMapOf(macros);
    const seen = new Set();
    const list = [];
    (bindings || []).forEach((binding) => {
      if (!binding) return;
      if (binding.profileId !== profileId) return;
      if (binding.device !== device) return;
      if (binding.disabled || !binding.macroId) return;
      if (seen.has(binding.buttonId)) return;
      seen.add(binding.buttonId);
      const macro = macroById.get(binding.macroId);
      list.push({
        buttonId: binding.buttonId,
        macroId: binding.macroId,
        macroName: macro && typeof macro.name === "string" ? macro.name : "",
      });
    });
    return list;
  }

  // Ordem de leitura do mapa do teclado para o layout do perfil: bloco
  // principal fileira por fileira (esquerda para a direita), depois o bloco de
  // navegação e o teclado numérico, ambos por linha e coluna.
  function keyboardReadingOrder(layout) {
    const order = [];
    const seen = new Set();
    const push = (id) => {
      if (!id || seen.has(id)) return;
      seen.add(id);
      order.push(id);
    };
    const rows = KeyboardLayout ? KeyboardLayout.keyRowsForLayout(layout) : [];
    rows.forEach((row) => row.forEach((entry) => push(entry[0])));
    const byRowColumn = (a, b) => a[2] - b[2] || a[1] - b[1];
    if (KeyboardLayout) {
      [...KeyboardLayout.NAV_KEYS].sort(byRowColumn).forEach((entry) => push(entry[0]));
      [...KeyboardLayout.NUMPAD_KEYS].sort(byRowColumn).forEach((entry) => push(entry[0]));
    }
    return order;
  }

  function keyLabelFor(id, layout, translate) {
    if (!KeyboardLayout) return id;
    return KeyboardLayout.keyLabel(id, layout, translate);
  }

  // Tamanho de fonte do nome da tecla na pré-visualização do card Teclado.
  // Teclas curtas mantêm a fonte padrão; rótulos maiores reduzem a fonte em
  // degraus até 8 px. A largura da tecla cresce apenas quando necessário.
  function keyFontSize(label) {
    const length = Array.from(String(label ?? "")).length;
    if (length <= 3) return 11;
    if (length === 4) return 10;
    if (length === 5) return 9;
    return 8;
  }

  function truncateName(value, max = NAME_MAX) {
    const text = String(value ?? "");
    const limit = Math.max(1, max);
    if (text.length <= limit) return text;
    if (limit === 1) return "…";
    return `${text.slice(0, limit - 1)}…`;
  }

  function badgeKey(count) {
    if (count <= 0) return "home.badge.none";
    if (count === 1) return "home.badge.one";
    return "home.badge.many";
  }

  function badgeTextFor(count, t) {
    return t(badgeKey(count), { count });
  }

  function buildKeyboardPreview(entries, layout, t) {
    const total = entries.length;
    if (total === 0) {
      return {
        total: 0,
        keys: SAMPLE_KEYS.map((id) => ({
          id,
          label: keyLabelFor(id, layout, t),
          active: false,
        })),
        more: 0,
        legend: { kind: "empty", text: t("home.keyboard.noKeys") },
      };
    }

    const order = keyboardReadingOrder(layout);
    const position = new Map(order.map((id, index) => [id, index]));
    const sorted = entries
      .slice()
      .sort((a, b) => {
        const ai = position.has(a.buttonId) ? position.get(a.buttonId) : Number.MAX_SAFE_INTEGER;
        const bi = position.has(b.buttonId) ? position.get(b.buttonId) : Number.MAX_SAFE_INTEGER;
        return ai - bi;
      });

    if (total === 1) {
      const only = sorted[0];
      const activeLabel = keyLabelFor(only.buttonId, layout, t);
      const keys = [{ id: only.buttonId, label: activeLabel, active: true }];
      SAMPLE_KEYS.forEach((sample) => {
        if (keys.length >= KEYBOARD_PREVIEW_LIMIT) return;
        if (sample === only.buttonId) return;
        keys.push({ id: sample, label: keyLabelFor(sample, layout, t), active: false });
      });
      return {
        total,
        keys,
        more: 0,
        legend: {
          kind: "single",
          keyLabel: activeLabel,
          macroName: truncateName(only.macroName),
          macroFullName: only.macroName,
        },
      };
    }

    const shown = sorted.slice(0, KEYBOARD_PREVIEW_LIMIT).map((entry) => ({
      id: entry.buttonId,
      label: keyLabelFor(entry.buttonId, layout, t),
      active: true,
    }));
    const more = Math.max(0, total - KEYBOARD_PREVIEW_LIMIT);
    const legend = {
      kind: "count",
      count: total,
      text: t(total === 1 ? "home.keyboard.keysWithMacro.one" : "home.keyboard.keysWithMacro.many", {
        count: total,
      }),
    };
    if (more > 0) {
      legend.more = more;
      legend.moreLabel = t(
        more === 1 ? "home.keyboard.keysWithMacro.one" : "home.keyboard.keysWithMacro.many",
        { count: more },
      );
    }
    return { total, keys: shown, more, legend };
  }

  function buildMousePreview(entries, t) {
    const byButton = new Map(entries.map((entry) => [entry.buttonId, entry]));
    const ordered = MOUSE_BUTTONS.filter((id) => byButton.has(id)).map((id) => byButton.get(id));
    const highlighted = {};
    MOUSE_BUTTONS.forEach((id) => {
      highlighted[id] = byButton.has(id);
    });
    const base = {
      total: entries.length,
      highlighted,
      highlightedCount: ordered.length,
    };
    if (ordered.length === 0) {
      return {
        ...base,
        buttons: MOUSE_BUTTONS.map((id) => ({ id, active: false })),
        lines: [{ kind: "empty", text: t("home.mouse.noButtons") }],
      };
    }
    if (ordered.length === 1) {
      const only = ordered[0];
      return {
        ...base,
        buttons: MOUSE_BUTTONS.map((id) => ({ id, active: highlighted[id] })),
        lines: [
          {
            kind: "single",
            button: only.buttonId,
            macroName: truncateName(only.macroName),
            macroFullName: only.macroName,
          },
        ],
      };
    }
    return {
      ...base,
      buttons: MOUSE_BUTTONS.map((id) => ({ id, active: highlighted[id] })),
      lines: [
        { kind: "multiButtons", buttons: ordered.map((entry) => entry.buttonId) },
        {
          kind: "count",
          count: ordered.length,
          text: t("home.mouse.buttonsOf", { count: ordered.length }),
        },
      ],
    };
  }

  // Modelo completo dos dois cards a partir do estado do perfil ativo.
  function buildCardModels({ bindings, macros, profileId, keyboardLayout, t }) {
    const keyboardBindings = deviceBindings({
      bindings,
      macros,
      profileId,
      device: "keyboard",
    });
    const mouseBindings = deviceBindings({
      bindings,
      macros,
      profileId,
      device: "mouse",
    });
    const keyboardBadge = badgeTextFor(keyboardBindings.length, t);
    const mouseBadge = badgeTextFor(mouseBindings.length, t);
    return {
      keyboard: {
        device: "keyboard",
        count: keyboardBindings.length,
        badgeText: keyboardBadge,
        ariaLabel: `${t("device.keyboard")}: ${keyboardBadge}. ${t("device.configureKeyboard")}`,
        preview: {
          type: "keyboard",
          ...buildKeyboardPreview(keyboardBindings, keyboardLayout, t),
        },
      },
      mouse: {
        device: "mouse",
        count: mouseBindings.length,
        badgeText: mouseBadge,
        ariaLabel: `${t("device.mouse")}: ${mouseBadge}. ${t("device.configureMouse")}`,
        preview: {
          type: "mouse",
          ...buildMousePreview(mouseBindings, t),
        },
      },
    };
  }

  function modelSignature(model) {
    return JSON.stringify({
      count: model.count,
      badgeText: model.badgeText,
      ariaLabel: model.ariaLabel,
      preview: model.preview,
    });
  }

  // O aviso de dica só aparece com o perfil Default como único perfil do app
  // e enquanto não tiver sido fechado na versão atual.
  function shouldShowProfilesTip({ profiles, appVersion, dismissed }) {
    if (!appVersion) return false;
    if (dismissed) return false;
    if (!Array.isArray(profiles) || profiles.length !== 1) return false;
    const only = profiles[0];
    if (!only) return false;
    return only.isDefault === true || only.id === "default";
  }

  return {
    SAMPLE_KEYS,
    MOUSE_BUTTONS,
    MOUSE_RATIOS,
    MOUSE_PREVIEW,
    KEYBOARD_PREVIEW_LIMIT,
    NAME_MAX,
    mousePreviewSvgMarkup,
    deviceBindings,
    keyboardReadingOrder,
    truncateName,
    keyFontSize,
    badgeKey,
    badgeTextFor,
    buildKeyboardPreview,
    buildMousePreview,
    buildCardModels,
    modelSignature,
    shouldShowProfilesTip,
  };
});
