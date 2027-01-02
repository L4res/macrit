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
  const DEFAULT_RECORDING = { ctrl: true, alt: false, shift: true, key: "KeyG" };
  const MOUSE_BUTTONS = new Set(["M1", "M2", "M3", "M4", "M5"]);
  function normalize(value, fallback = DEFAULT) {
    if (!value || typeof value !== "object") return { ...fallback };
    const key = typeof value.key === "string" && value.key ? value.key : fallback.key;
    return {
      ctrl: value.ctrl === true,
      alt: value.alt === true,
      shift: value.shift === true,
      key,
    };
  }

  function isDefault(shortcut, fallback = DEFAULT) {
    const value = normalize(shortcut, fallback);
    return (
      value.ctrl === fallback.ctrl &&
      value.alt === fallback.alt &&
      value.shift === fallback.shift &&
      value.key === fallback.key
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

  // Mirrors the backend rule: the physical button used by the pause shortcut
  // cannot receive a macro, regardless of the shortcut modifiers.
  function blocksBinding(shortcut, device, buttonId) {
    const value = normalize(shortcut);
    return deviceForKey(value.key) === device && value.key === buttonId;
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
    DEFAULT_RECORDING,
    normalize,
    isDefault,
    hasModifiers,
    isMouseButton,
    deviceForKey,
    blocksBinding,
    parts,
    format,
    pressedParts,
  };
});
