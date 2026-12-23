/* Pure helpers for the configurable global Pause/Resume shortcut. Shared
 * between the UI (browser global) and the Node tests. The backend is the
 * source of truth for validation and persistence; these helpers only format
 * key names and mirror the reserved-button rule in the Device screen. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.MacritPauseShortcut = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const DEFAULT = { ctrl: true, alt: false, shift: true, key: "KeyM" };
  const MOUSE_BUTTONS = new Set(["M1", "M2", "M3", "M4", "M5"]);
  const PRINTABLE_NAMED_KEYS = new Set([
    "Space",
    "Backquote",
    "Minus",
    "Equal",
    "BracketLeft",
    "BracketRight",
    "Backslash",
    "Semicolon",
    "Quote",
    "Comma",
    "Period",
    "Slash",
    "IntlBackslash",
    "IntlRo",
  ]);

  function normalize(value) {
    if (!value || typeof value !== "object") return { ...DEFAULT };
    const key = typeof value.key === "string" && value.key ? value.key : DEFAULT.key;
    return {
      ctrl: value.ctrl === true,
      alt: value.alt === true,
      shift: value.shift === true,
      key,
    };
  }

  function isDefault(shortcut) {
    const value = normalize(shortcut);
    return (
      value.ctrl === DEFAULT.ctrl &&
      value.alt === DEFAULT.alt &&
      value.shift === DEFAULT.shift &&
      value.key === DEFAULT.key
    );
  }

  function hasModifiers(shortcut) {
    const value = normalize(shortcut);
    return value.ctrl || value.alt || value.shift;
  }

  function isMouseButton(id) {
    return MOUSE_BUTTONS.has(id);
  }

  function deviceForKey(key) {
    return isMouseButton(key) ? "mouse" : "keyboard";
  }

  // Mirrors `keys::is_printable_key_id` in the backend: keys that type a
  // character/text while a field has focus.
  function isPrintableKey(id) {
    if (typeof id !== "string") return false;
    if (/^Key[A-Z]$/.test(id) || /^Digit[0-9]$/.test(id)) return true;
    if (/^Numpad([0-9]|Add|Subtract|Multiply|Divide|Decimal)$/.test(id)) return true;
    return PRINTABLE_NAMED_KEYS.has(id);
  }

  // Mirrors the backend rule: the physical button used by the pause shortcut
  // cannot receive a macro, regardless of the shortcut modifiers.
  function blocksBinding(shortcut, device, buttonId) {
    const value = normalize(shortcut);
    return deviceForKey(value.key) === device && value.key === buttonId;
  }

  // Exact logical modifiers match (Win is never part of a valid shortcut).
  function eventModifiersMatch(shortcut, event) {
    const value = normalize(shortcut);
    if (!event) return false;
    return (
      value.ctrl === Boolean(event.ctrlKey) &&
      value.alt === Boolean(event.altKey) &&
      value.shift === Boolean(event.shiftKey) &&
      !event.metaKey
    );
  }

  // Policy shared by the foreground webview fallback and documented for the
  // hook: `ignore` when the event is not the configured shortcut or is an
  // autorepeat; `passthrough` when a single printable key must type in a text
  // field of the focused Macrit window; otherwise `toggle`.
  function classifyEvent(shortcut, options) {
    const value = normalize(shortcut);
    const opts = options || {};
    const device = opts.device || deviceForKey(value.key);
    const id = typeof opts.id === "string" ? opts.id : "";
    if (device !== deviceForKey(value.key) || id !== value.key) return "ignore";
    if (opts.repeat) return "ignore";
    const appFocused = opts.appFocused !== false;
    if (
      appFocused &&
      opts.textFieldFocused === true &&
      !hasModifiers(value) &&
      !isMouseButton(value.key) &&
      isPrintableKey(value.key)
    ) {
      return "passthrough";
    }
    return "toggle";
  }

  function parts(shortcut, keyLabel) {
    const value = normalize(shortcut);
    const list = [];
    if (value.ctrl) list.push("Ctrl");
    if (value.alt) list.push("Alt");
    if (value.shift) list.push("Shift");
    if (value.key) list.push(keyLabel ? keyLabel(value.key) : value.key);
    return list;
  }

  function format(shortcut, keyLabel) {
    return parts(shortcut, keyLabel).join(" + ");
  }

  // Real-time display while capturing: shows each modifier currently held and
  // the main key/button under the fingers.
  function pressedParts(pressed, keyLabel) {
    const value = pressed && typeof pressed === "object" ? pressed : {};
    const list = [];
    if (value.ctrl) list.push("Ctrl");
    if (value.alt) list.push("Alt");
    if (value.shift) list.push("Shift");
    if (value.win) list.push("Win");
    if (typeof value.key === "string" && value.key) {
      list.push(keyLabel ? keyLabel(value.key) : value.key);
    }
    return list;
  }

  return {
    DEFAULT,
    normalize,
    isDefault,
    hasModifiers,
    isMouseButton,
    isPrintableKey,
    deviceForKey,
    blocksBinding,
    eventModifiersMatch,
    classifyEvent,
    parts,
    format,
    pressedParts,
  };
});
