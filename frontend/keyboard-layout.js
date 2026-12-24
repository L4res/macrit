// Tabela e rótulos do mapa do teclado.
//
// Este arquivo é carregado antes de app.js no aplicativo e também pode ser
// exigido pelos testes Node. A geometria e a função de rótulos ficam juntas
// para que o mapa, os quadradinhos das macros, os avisos e o editor usem
// sempre a mesma fonte.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.MacritKeyboardLayout = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  // The physical grid stays the same for every logical layout so macro
  // bindings keep pointing at the same keys. Only the legends change.
  // This is the single source of key labels: every screen, badge and toast
  // resolves a physical key id through keyLabel(id, layout).
  const KEYBOARD_BASE_LABELS = {
    Escape: "Esc",
    Tab: "Tab",
    CapsLock: "Caps",
    ShiftLeft: "Shift",
    ShiftRight: "Shift",
    ControlLeft: "Ctrl",
    ControlRight: "Ctrl",
    AltLeft: "Alt",
    AltRight: "Alt",
    Enter: "Enter",
    Backspace: "Backspace",
    Delete: "Del",
    Insert: "Ins",
    Home: "Home",
    End: "End",
    PageUp: "PgUp",
    PageDown: "PgDn",
    ArrowUp: "↑",
    ArrowDown: "↓",
    ArrowLeft: "←",
    ArrowRight: "→",
    Backquote: "`",
    Minus: "-",
    Equal: "=",
    BracketLeft: "[",
    BracketRight: "]",
    Backslash: "\\",
    Semicolon: ";",
    Quote: "'",
    Comma: ",",
    Period: ".",
    Slash: "/",
    IntlBackslash: "\\",
    IntlRo: "/",
    PrintScreen: "PrtSc",
    ScrollLock: "ScrLk",
    Pause: "Pause",
    NumLock: "Num",
    MetaLeft: "Win",
    // A Win direita continua existindo para gravar/executar macros e para
    // vínculos antigos, mas a posição no mapa passou a ser a tecla Fn.
    MetaRight: "Win D",
    Fn: "Fn",
    ContextMenu: "Menu",
    NumpadAdd: "+",
    NumpadSubtract: "-",
    NumpadMultiply: "*",
    NumpadDivide: "/",
    NumpadDecimal: ".",
  };

  const KEYBOARD_LAYOUT_LABELS = {
    abnt2: {
      Backquote: "'",
      BracketLeft: "´",
      BracketRight: "[",
      Backslash: "]",
      Semicolon: "Ç",
      Quote: "~",
      Slash: ";",
      NumpadDecimal: ",",
      AltRight: "Alt Gr",
    },
    usQwerty: {},
    // Teclado espanhol (Espanha) da foto. O identificador interno continua
    // latinAmericanQwerty para não invalidar perfis já salvos.
    latinAmericanQwerty: {
      Escape: "Esc",
      Tab: "Tab",
      CapsLock: "Bloq Mayús",
      ShiftLeft: "Shift",
      ShiftRight: "Shift",
      ControlLeft: "Ctrl",
      ControlRight: "Ctrl",
      AltLeft: "Alt",
      AltRight: "Alt Gr",
      Enter: "Intro",
      Backspace: "Backspace",
      Space: "Espacio",
      Delete: "Supr",
      Insert: "Insert",
      Home: "Inicio",
      End: "Fin",
      PageUp: "Re Pág",
      PageDown: "Av Pág",
      PrintScreen: "Impr Pant",
      ScrollLock: "Bloq Despl",
      Pause: "Pausa",
      NumLock: "Bloq Num",
      MetaLeft: "Win",
      MetaRight: "Win D",
      ContextMenu: "Menu",
      Backquote: "º",
      Minus: "'",
      Equal: "¡",
      BracketLeft: "`",
      BracketRight: "+",
      Backslash: "Ç",
      Semicolon: "Ñ",
      Quote: "´",
      Comma: ",",
      Period: ".",
      Slash: "-",
      IntlBackslash: "<",
      NumpadDecimal: ",",
    },
  };

  // Bloco principal do teclado: fileiras com posição e tamanho em unidades.
  // O layout ABNT2 substitui as fileiras Tab/Caps/Shift na constante abaixo.
  const KEY_ROWS = [
    [
      ["Escape", 1],
      ["", 2 / 3],
      ["F1", 1],
      ["F2", 1],
      ["F3", 1],
      ["F4", 1],
      ["", 2 / 3],
      ["F5", 1],
      ["F6", 1],
      ["F7", 1],
      ["F8", 1],
      ["", 2 / 3],
      ["F9", 1],
      ["F10", 1],
      ["F11", 1],
      ["F12", 1],
    ],
    [
      ["Backquote", 1],
      ["Digit1", 1],
      ["Digit2", 1],
      ["Digit3", 1],
      ["Digit4", 1],
      ["Digit5", 1],
      ["Digit6", 1],
      ["Digit7", 1],
      ["Digit8", 1],
      ["Digit9", 1],
      ["Digit0", 1],
      ["Minus", 1],
      ["Equal", 1],
      ["Backspace", 2],
    ],
    [
      ["Tab", 1.5],
      ["KeyQ", 1],
      ["KeyW", 1],
      ["KeyE", 1],
      ["KeyR", 1],
      ["KeyT", 1],
      ["KeyY", 1],
      ["KeyU", 1],
      ["KeyI", 1],
      ["KeyO", 1],
      ["KeyP", 1],
      ["BracketLeft", 1],
      ["BracketRight", 1],
      ["Backslash", 1.5],
    ],
    [
      ["CapsLock", 1.75],
      ["KeyA", 1],
      ["KeyS", 1],
      ["KeyD", 1],
      ["KeyF", 1],
      ["KeyG", 1],
      ["KeyH", 1],
      ["KeyJ", 1],
      ["KeyK", 1],
      ["KeyL", 1],
      ["Semicolon", 1],
      ["Quote", 1],
      ["Enter", 2.25],
    ],
    [
      ["ShiftLeft", 2.25],
      ["KeyZ", 1],
      ["KeyX", 1],
      ["KeyC", 1],
      ["KeyV", 1],
      ["KeyB", 1],
      ["KeyN", 1],
      ["KeyM", 1],
      ["Comma", 1],
      ["Period", 1],
      ["Slash", 1],
      ["ShiftRight", 2.75],
    ],
    [
      ["ControlLeft", 1.25],
      ["MetaLeft", 1.25],
      ["AltLeft", 1.25],
      ["Space", 6.25],
      ["AltRight", 1.25],
      ["Fn", 1.25],
      ["ContextMenu", 1.25],
      ["ControlRight", 1.25],
    ],
  ];

  // ABNT2 tem duas teclas extras, Enter alto e a tecla ] na fileira do Caps.
  // As fileiras fecham em 15u, como no teclado físico.
  const ABNT2_KEY_ROWS = [
    KEY_ROWS[0],
    KEY_ROWS[1],
    [
      ["Tab", 1.5],
      ["KeyQ", 1],
      ["KeyW", 1],
      ["KeyE", 1],
      ["KeyR", 1],
      ["KeyT", 1],
      ["KeyY", 1],
      ["KeyU", 1],
      ["KeyI", 1],
      ["KeyO", 1],
      ["KeyP", 1],
      ["BracketLeft", 1],
      ["BracketRight", 1],
      ["Enter", 1.5],
    ],
    [
      ["CapsLock", 1.75],
      ["KeyA", 1],
      ["KeyS", 1],
      ["KeyD", 1],
      ["KeyF", 1],
      ["KeyG", 1],
      ["KeyH", 1],
      ["KeyJ", 1],
      ["KeyK", 1],
      ["KeyL", 1],
      ["Semicolon", 1],
      ["Quote", 1],
      ["Backslash", 1],
      ["", 1.25],
    ],
    [
      ["ShiftLeft", 1.25],
      ["IntlBackslash", 1],
      ["KeyZ", 1],
      ["KeyX", 1],
      ["KeyC", 1],
      ["KeyV", 1],
      ["KeyB", 1],
      ["KeyN", 1],
      ["KeyM", 1],
      ["Comma", 1],
      ["Period", 1],
      ["Slash", 1],
      ["IntlRo", 1],
      ["ShiftRight", 1.75],
    ],
    KEY_ROWS[5],
  ];

  // Teclado espanhol (Espanha): mesma estrutura e mesmo Enter em L do ABNT2,
  // mas sem a tecla "/" extra (IntlRo). O "<" fica na posição do "\" do ABNT2
  // e o Shift direito é maior, porque não há a tecla extra antes dele.
  const LATAM_KEY_ROWS = [
    KEY_ROWS[0],
    KEY_ROWS[1],
    [
      ["Tab", 1.5],
      ["KeyQ", 1],
      ["KeyW", 1],
      ["KeyE", 1],
      ["KeyR", 1],
      ["KeyT", 1],
      ["KeyY", 1],
      ["KeyU", 1],
      ["KeyI", 1],
      ["KeyO", 1],
      ["KeyP", 1],
      ["BracketLeft", 1],
      ["BracketRight", 1],
      ["Enter", 1.5],
    ],
    [
      ["CapsLock", 1.75],
      ["KeyA", 1],
      ["KeyS", 1],
      ["KeyD", 1],
      ["KeyF", 1],
      ["KeyG", 1],
      ["KeyH", 1],
      ["KeyJ", 1],
      ["KeyK", 1],
      ["KeyL", 1],
      ["Semicolon", 1],
      ["Quote", 1],
      ["Backslash", 1],
      ["", 1.25],
    ],
    [
      ["ShiftLeft", 1.25],
      ["IntlBackslash", 1],
      ["KeyZ", 1],
      ["KeyX", 1],
      ["KeyC", 1],
      ["KeyV", 1],
      ["KeyB", 1],
      ["KeyN", 1],
      ["KeyM", 1],
      ["Comma", 1],
      ["Period", 1],
      ["Slash", 1],
      ["ShiftRight", 2.75],
    ],
    KEY_ROWS[5],
  ];

  function keyRowsForLayout(layout) {
    if (layout === "abnt2") return ABNT2_KEY_ROWS;
    if (layout === "latinAmericanQwerty") return LATAM_KEY_ROWS;
    return KEY_ROWS;
  }

  // O Enter em L é o mesmo componente no ABNT2 e no teclado espanhol: a
  // fileira do Tab termina com 1,5u e a do Caps com o espaçador de 1,25u.
  function hasTallEnter(layout) {
    return layout === "abnt2" || layout === "latinAmericanQwerty";
  }

  function hasOwn(object, key) {
    return Object.prototype.hasOwnProperty.call(object, key);
  }

  function keyLabel(id, layout, translate) {
    const layoutLabels = KEYBOARD_LAYOUT_LABELS[layout];
    if (layoutLabels && hasOwn(layoutLabels, id)) {
      return layoutLabels[id];
    }
    if (id === "Space") {
      return typeof translate === "function" ? translate("key.space") : "Space";
    }
    if (hasOwn(KEYBOARD_BASE_LABELS, id)) {
      return KEYBOARD_BASE_LABELS[id];
    }
    if (id.startsWith("Key")) return id.slice(3);
    if (id.startsWith("Digit")) return id.slice(5);
    if (id.startsWith("Numpad")) return id.slice(6);
    if (id.startsWith("vk")) return `VK ${id.slice(2)}`;
    return id;
  }

  // O quadradinho da macro tem 20px. Abreviações fixas preservam o desenho
  // atual do ABNT2/US; o layout espanhol ganha rótulos próprios para nunca
  // depender de reticências. O tooltip sempre usa o rótulo completo.
  const BADGE_KEY_LABELS = {
    Space: "Spc",
    Backspace: "Bksp",
    Enter: "Ent",
    Insert: "Ins",
    ShiftLeft: "Shft",
    ShiftRight: "Shft",
    ScrollLock: "Scrl",
    PrintScreen: "PrtS",
    // Vínculos antigos salvos em MetaRight continuam visíveis e desvinculáveis.
    MetaRight: "Win D",
    Fn: "Fn",
    ContextMenu: "Menu",
  };

  // Teclas desenhadas no mapa que são tratadas pelo próprio teclado e não
  // recebem macros nem vínculos novos.
  const LOCKED_KEY_IDS = ["Fn"];

  function isLockedKey(id) {
    return LOCKED_KEY_IDS.includes(id);
  }

  const BADGE_LAYOUT_LABELS = {
    latinAmericanQwerty: {
      Enter: "Intr",
      CapsLock: "May",
      ScrollLock: "Bloq",
      PrintScreen: "Impr",
      Pause: "Paus",
      Home: "Ini",
      PageUp: "ReP",
      PageDown: "AvP",
      AltRight: "AltG",
      NumLock: "Num",
    },
  };

  function keyBadgeLabel(id, layout, translate) {
    const layoutBadges = BADGE_LAYOUT_LABELS[layout];
    if (layoutBadges && hasOwn(layoutBadges, id)) {
      return layoutBadges[id];
    }
    if (hasOwn(BADGE_KEY_LABELS, id)) {
      return BADGE_KEY_LABELS[id];
    }
    const label = keyLabel(id, layout, translate);
    return label.length <= 4 ? label : `${label.slice(0, 3)}…`;
  }

  // Maior palavra do rótulo, usada para ajustar a fonte ao espaço da tecla.
  // "Bloq Mayús" é dimensionado por "Mayús" (5), não pelo texto inteiro (9).
  function labelFit(label) {
    const words = String(label)
      .split(/\s+/)
      .filter(Boolean);
    return { chars: Math.max(1, ...words.map((word) => word.length)) };
  }

  // Cluster de navegação: [id, coluna, linha, colSpan, rowSpan].
  const NAV_KEYS = [
    ["PrintScreen", 1, 1],
    ["ScrollLock", 2, 1],
    ["Pause", 3, 1],
    ["Insert", 1, 2],
    ["Home", 2, 2],
    ["PageUp", 3, 2],
    ["Delete", 1, 3],
    ["End", 2, 3],
    ["PageDown", 3, 3],
    ["ArrowUp", 2, 5],
    ["ArrowLeft", 1, 6],
    ["ArrowDown", 2, 6],
    ["ArrowRight", 3, 6],
  ];

  // Numpad: [id, coluna, linha, colSpan, rowSpan].
  const NUMPAD_KEYS = [
    ["NumLock", 1, 1],
    ["NumpadDivide", 2, 1],
    ["NumpadMultiply", 3, 1],
    ["NumpadSubtract", 4, 1],
    ["Numpad7", 1, 2],
    ["Numpad8", 2, 2],
    ["Numpad9", 3, 2],
    ["NumpadAdd", 4, 2, 1, 2],
    ["Numpad4", 1, 3],
    ["Numpad5", 2, 3],
    ["Numpad6", 3, 3],
    ["Numpad1", 1, 4],
    ["Numpad2", 2, 4],
    ["Numpad3", 3, 4],
    ["Enter", 4, 4, 1, 2],
    ["Numpad0", 1, 5, 2, 1],
    ["NumpadDecimal", 3, 5],
  ];

  return {
    KEYBOARD_BASE_LABELS,
    KEYBOARD_LAYOUT_LABELS,
    KEY_ROWS,
    ABNT2_KEY_ROWS,
    LATAM_KEY_ROWS,
    NAV_KEYS,
    NUMPAD_KEYS,
    BADGE_KEY_LABELS,
    BADGE_LAYOUT_LABELS,
    LOCKED_KEY_IDS,
    isLockedKey,
    keyRowsForLayout,
    hasTallEnter,
    keyLabel,
    keyBadgeLabel,
    labelFit,
  };
});
