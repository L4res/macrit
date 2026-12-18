/* Pure logic for the resizable macro panel on the device screen. Shared
 * between the UI (browser global) and the Node tests. The chosen width is a
 * UI preference stored in the WebView localStorage, never in profile files or
 * settings.json. Storage failures silently fall back to the default. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.MacritPanelResize = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const STORAGE_KEY = "macrit.ui.leftPanelWidth";
  const DEFAULT_WIDTH = 360;
  const MIN_WIDTH = 300;
  const MAX_WIDTH = 560;
  const MIN_DEVICE_WIDTH = 560;
  const KEYBOARD_STEP = 16;
  const KEYBOARD_STEP_LARGE = 48;

  function toFiniteNumber(value) {
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    if (typeof value === "string" && value.trim() !== "") {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
  }

  // Largest width allowed for the panel in a window of the given width:
  // at most 50% of the window, capped at MAX_WIDTH, and never taking so much
  // that the device area drops below MIN_DEVICE_WIDTH. If both minimums do not
  // fit, the device area keeps its minimum and the panel goes to its own min.
  function maxWidth(windowWidth) {
    const width = toFiniteNumber(windowWidth);
    if (width === null || width <= 0) return MIN_WIDTH;
    const half = Math.floor(width * 0.5);
    const remaining = Math.floor(width - MIN_DEVICE_WIDTH);
    return Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, half, remaining));
  }

  // Clamp to the static bounds (no window context).
  function clampToBounds(width) {
    const value = toFiniteNumber(width);
    if (value === null) return DEFAULT_WIDTH;
    return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(value)));
  }

  // Clamp to the current window limits. Used for display and after a resize;
  // it never touches the stored preference.
  function clampWidth(width, windowWidth) {
    const max = maxWidth(windowWidth);
    const value = toFiniteNumber(width);
    if (value === null) return Math.min(max, Math.max(MIN_WIDTH, DEFAULT_WIDTH));
    return Math.min(max, Math.max(MIN_WIDTH, Math.round(value)));
  }

  // Stored values must be plain non-negative integers inside the static bounds.
  // Anything else (null, empty, fractions, text, out-of-range numbers, objects)
  // is invalid and falls back to the default width.
  function parseStoredWidth(raw) {
    if (typeof raw !== "string") return DEFAULT_WIDTH;
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return DEFAULT_WIDTH;
    const value = Number(trimmed);
    if (!Number.isFinite(value) || value < MIN_WIDTH || value > MAX_WIDTH) {
      return DEFAULT_WIDTH;
    }
    return value;
  }

  function resolveStorage(storage) {
    if (storage !== undefined) return storage;
    try {
      return typeof localStorage !== "undefined" ? localStorage : null;
    } catch {
      return null;
    }
  }

  function readStoredWidth(storage) {
    try {
      const store = resolveStorage(storage);
      if (!store) return DEFAULT_WIDTH;
      return parseStoredWidth(store.getItem(STORAGE_KEY));
    } catch {
      return DEFAULT_WIDTH;
    }
  }

  // Returns true only when the value was persisted. Write failures are silent.
  function saveWidth(width, storage) {
    try {
      const store = resolveStorage(storage);
      if (!store) return false;
      const value = clampToBounds(width);
      store.setItem(STORAGE_KEY, String(value));
      return true;
    } catch {
      return false;
    }
  }

  function resetWidth(windowWidth) {
    return clampWidth(DEFAULT_WIDTH, windowWidth);
  }

  // Returns the next width for a keyboard key, or null when the key is not a
  // resizer shortcut. Home/End jump to the minimum and current maximum.
  function stepWidth(current, key, shiftKey, windowWidth) {
    const max = maxWidth(windowWidth);
    const base = clampWidth(current, windowWidth);
    const step = shiftKey ? KEYBOARD_STEP_LARGE : KEYBOARD_STEP;
    let next;
    if (key === "ArrowLeft") next = base - step;
    else if (key === "ArrowRight") next = base + step;
    else if (key === "Home") next = MIN_WIDTH;
    else if (key === "End") next = max;
    else return null;
    return Math.min(max, Math.max(MIN_WIDTH, next));
  }

  return {
    STORAGE_KEY,
    DEFAULT_WIDTH,
    MIN_WIDTH,
    MAX_WIDTH,
    MIN_DEVICE_WIDTH,
    KEYBOARD_STEP,
    KEYBOARD_STEP_LARGE,
    maxWidth,
    clampToBounds,
    clampWidth,
    parseStoredWidth,
    readStoredWidth,
    saveWidth,
    resetWidth,
    stepWidth,
  };
});
