/* Delay units: conversion, parsing/formatting and the infinite-delay rule.
 * Shared between the editor (browser global) and the Node tests. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.MacritDelayUnits = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const MIN_DELAY_MS = 1;
  // 24 hours, same limit as the backend (model.rs).
  const MAX_DELAY_MS = 86_400_000;
  const INFINITE_FALLBACK_MS = 50;
  const FINITE_UNITS = ["ms", "s", "min"];
  const UNIT_FACTORS = { ms: 1, s: 1000, min: 60000 };

  function isFiniteUnit(unit) {
    return FINITE_UNITS.includes(unit);
  }

  // Largest unit that represents the stored duration as an exact integer.
  function autoUnitForMs(ms) {
    const value = Number(ms);
    if (!Number.isFinite(value) || value < 0) return "ms";
    if (value >= 60000 && value % 60000 === 0) return "min";
    if (value >= 1000 && value % 1000 === 0) return "s";
    return "ms";
  }

  function unitForAction(action) {
    if (!action || action.kind !== "delay") return "ms";
    return isFiniteUnit(action.unit) ? action.unit : autoUnitForMs(action.ms);
  }

  // Accepts both comma and dot as decimal separator, regardless of locale.
  function parseDecimal(raw) {
    if (typeof raw !== "string") return null;
    const text = raw.trim();
    if (!/^\d+(?:[.,]\d+)?$/.test(text)) return null;
    const normalized = text.replace(",", ".");
    const value = Number(normalized);
    return Number.isFinite(value) ? value : null;
  }

  // Returns { valid, ms, reason } where reason is "format" or "range".
  function evaluateDelayInput(raw, unit) {
    if (!isFiniteUnit(unit)) return { valid: false, ms: null, reason: "format" };
    const value = parseDecimal(raw);
    if (value === null) return { valid: false, ms: null, reason: "format" };
    const ms = Math.round(value * UNIT_FACTORS[unit]);
    if (!Number.isFinite(ms) || ms < MIN_DELAY_MS || ms > MAX_DELAY_MS) {
      return { valid: false, ms: null, reason: "range" };
    }
    return { valid: true, ms, reason: "" };
  }

  function parseDelayInput(raw, unit) {
    const result = evaluateDelayInput(raw, unit);
    return result.valid ? result.ms : null;
  }

  function decimalSeparator(locale) {
    return String(locale || "").toLowerCase().startsWith("en") ? "." : ",";
  }

  // Shows the stored duration in the chosen unit with up to 3 decimal places,
  // without trailing zeros. Never changes the stored value.
  function formatDelayValue(ms, unit, locale) {
    const factor = UNIT_FACTORS[unit] || 1;
    const value = Number(ms) / factor;
    if (!Number.isFinite(value)) return "0";
    let text = value.toFixed(3);
    if (text.includes(".")) {
      text = text.replace(/0+$/, "").replace(/\.$/, "");
    }
    if (text === "-0") text = "0";
    return text.replace(".", decimalSeparator(locale));
  }

  // Data invariant: infinite delays only exist in Toggle macros. Converts any
  // infinite delay to a regular 50 ms delay in place and returns the count.
  function normalizeInfiniteDelays(macroType, actions) {
    if (macroType === "toggle" || !Array.isArray(actions)) return 0;
    let converted = 0;
    for (let i = 0; i < actions.length; i += 1) {
      const action = actions[i];
      if (action && action.kind === "delayInfinite") {
        actions[i] = { kind: "delay", ms: INFINITE_FALLBACK_MS, unit: "ms" };
        converted += 1;
      }
    }
    return converted;
  }

  // Ensures every finite delay carries a valid display unit. Missing units
  // (legacy profiles, recorded delays) get the largest exact unit.
  function ensureDelayUnits(actions) {
    if (!Array.isArray(actions)) return;
    for (const action of actions) {
      if (action && action.kind === "delay" && !isFiniteUnit(action.unit)) {
        action.unit = autoUnitForMs(action.ms);
      }
    }
  }

  return {
    MIN_DELAY_MS,
    MAX_DELAY_MS,
    INFINITE_FALLBACK_MS,
    FINITE_UNITS,
    UNIT_FACTORS,
    isFiniteUnit,
    autoUnitForMs,
    unitForAction,
    parseDecimal,
    evaluateDelayInput,
    parseDelayInput,
    formatDelayValue,
    normalizeInfiniteDelays,
    ensureDelayUnits,
  };
});
