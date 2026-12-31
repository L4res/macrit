/* Live recording preview: normalizes captured actions exactly like the final
 * commit and computes the minimal suffix diff to update the timeline in
 * batches. Shared between the editor (browser global) and the Node tests. */
(function (root, factory) {
  const delayUnits =
    (root && root.MacritDelayUnits) ||
    (typeof require === "function" ? require("./delay-units.js") : null);
  const api = factory(delayUnits);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.MacritRecordingPreview = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (DelayUnits) {
  function normalizeRecordedActions(rawActions, options = {}, fixedDelayOriginal = null) {
    const list = Array.isArray(rawActions) ? rawActions : [];
    const fixedDelay = !!options.fixedDelay;
    const incoming = list.map((action) => {
      if (!action || action.kind !== "delay") {
        return action && typeof action === "object" ? { ...action } : action;
      }
      if (fixedDelay) {
        const copy = {
          kind: "delay",
          ms: options.fixedDelayMs,
          unit: options.fixedDelayUnit,
        };
        if (fixedDelayOriginal && typeof fixedDelayOriginal.set === "function") {
          fixedDelayOriginal.set(copy, { ms: copy.ms, unit: copy.unit });
        }
        return copy;
      }
      // Recorded delays get the automatic unit for their duration.
      return { kind: "delay", ms: Number(action.ms) || 50 };
    });
    if (DelayUnits) DelayUnits.ensureDelayUnits(incoming);
    return incoming;
  }

  function actionsEqual(a, b) {
    if (a === b) return true;
    if (!a || !b || a.kind !== b.kind) return false;
    switch (a.kind) {
      case "key":
      case "mouse":
        return a.id === b.id && a.button === b.button && a.label === b.label && a.down === b.down;
      case "delay":
        return a.ms === b.ms && a.unit === b.unit;
      case "delayInfinite":
        return true;
      case "scroll":
        return a.direction === b.direction && a.clicks === b.clicks;
      case "launch":
        return a.path === b.path;
      case "system":
        return a.action === b.action;
      default:
        return JSON.stringify(a) === JSON.stringify(b);
    }
  }

  // Backend changes only touch the tail (a growing delay, a merged scroll,
  // appended steps or the removed trailing stop click), so comparing from the
  // start finds the exact suffix that needs DOM work.
  function diffRecordedActions(previous, next) {
    const prev = Array.isArray(previous) ? previous : [];
    const target = Array.isArray(next) ? next : [];
    const minLength = Math.min(prev.length, target.length);
    let firstChanged = 0;
    while (firstChanged < minLength && actionsEqual(prev[firstChanged], target[firstChanged])) {
      firstChanged += 1;
    }
    return {
      firstChanged,
      previousLength: prev.length,
      nextLength: target.length,
      updated: Math.max(0, minLength - firstChanged),
      appended: Math.max(0, target.length - minLength),
      removed: Math.max(0, prev.length - minLength),
    };
  }

  function isNearBottom(scrollTop, scrollHeight, clientHeight, threshold = 24) {
    const distance = Number(scrollHeight) - Number(scrollTop) - Number(clientHeight);
    return !Number.isFinite(distance) || distance <= threshold;
  }

  return {
    normalizeRecordedActions,
    actionsEqual,
    diffRecordedActions,
    isNearBottom,
  };
});
