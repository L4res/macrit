const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const DelayUnits = require("../frontend/delay-units.js");

test("auto unit picks the largest exact integer unit", () => {
  assert.equal(DelayUnits.autoUnitForMs(60000), "min");
  assert.equal(DelayUnits.autoUnitForMs(120000), "min");
  assert.equal(DelayUnits.autoUnitForMs(2000), "s");
  assert.equal(DelayUnits.autoUnitForMs(1000), "s");
  assert.equal(DelayUnits.autoUnitForMs(1500), "ms");
  assert.equal(DelayUnits.autoUnitForMs(50), "ms");
  assert.equal(DelayUnits.autoUnitForMs(90000), "s");
});

test("parses decimals with comma or dot and rounds to the nearest ms", () => {
  assert.equal(DelayUnits.parseDelayInput("1,5", "s"), 1500);
  assert.equal(DelayUnits.parseDelayInput("1.5", "s"), 1500);
  assert.equal(DelayUnits.parseDelayInput("1,5", "min"), 90000);
  // 0.0004 s rounds to 0 ms, which is below the minimum.
  assert.equal(DelayUnits.evaluateDelayInput("0,0004", "s").valid, false);
  assert.equal(DelayUnits.evaluateDelayInput("0,0016", "s").ms, 2);
  assert.equal(DelayUnits.parseDelayInput("1500", "ms"), 1500);
  assert.equal(DelayUnits.parseDelayInput("1,2344", "s"), 1234);
  assert.equal(DelayUnits.parseDelayInput("1,2345", "s"), 1235);
});

test("enforces minimum and maximum limits", () => {
  assert.equal(DelayUnits.evaluateDelayInput("0", "ms").reason, "range");
  assert.equal(DelayUnits.evaluateDelayInput("-1", "s").reason, "format");
  assert.equal(DelayUnits.evaluateDelayInput("", "s").reason, "format");
  assert.equal(DelayUnits.evaluateDelayInput("abc", "ms").reason, "format");
  assert.equal(DelayUnits.evaluateDelayInput("1,2,3", "s").reason, "format");
  assert.equal(DelayUnits.evaluateDelayInput("1440", "min").valid, true);
  assert.equal(DelayUnits.evaluateDelayInput("1440", "min").ms, 86_400_000);
  assert.equal(DelayUnits.evaluateDelayInput("1440,001", "min").reason, "range");
  assert.equal(DelayUnits.evaluateDelayInput("86400", "s").ms, 86_400_000);
  assert.equal(DelayUnits.evaluateDelayInput("86401", "s").reason, "range");
  assert.equal(DelayUnits.evaluateDelayInput("86400000", "ms").ms, 86_400_000);
  assert.equal(DelayUnits.evaluateDelayInput("86400001", "ms").reason, "range");
  assert.equal(DelayUnits.evaluateDelayInput("0,0004", "min").ms, 24);
  assert.equal(DelayUnits.evaluateDelayInput("0,000001", "min").reason, "range");
});

test("formats durations in the chosen unit without changing the stored value", () => {
  assert.equal(DelayUnits.formatDelayValue(1500, "s", "pt-BR"), "1,5");
  assert.equal(DelayUnits.formatDelayValue(1500, "s", "es"), "1,5");
  assert.equal(DelayUnits.formatDelayValue(1500, "s", "en"), "1.5");
  assert.equal(DelayUnits.formatDelayValue(60000, "min", "pt-BR"), "1");
  assert.equal(DelayUnits.formatDelayValue(50, "min", "en"), "0.001");
  assert.equal(DelayUnits.formatDelayValue(1234, "s", "en"), "1.234");
  assert.equal(DelayUnits.formatDelayValue(2000, "s", "pt-BR"), "2");
  // The stored value is untouched after round-tripping a display value.
  assert.equal(DelayUnits.parseDelayInput(DelayUnits.formatDelayValue(1500, "min", "pt-BR"), "min"), 1500);
});

test("missing units get the automatic unit", () => {
  const actions = [
    { kind: "delay", ms: 60000 },
    { kind: "delay", ms: 2000, unit: "ms" },
    { kind: "delay", ms: 1500 },
    { kind: "delayInfinite" },
  ];
  DelayUnits.ensureDelayUnits(actions);
  assert.equal(DelayUnits.unitForAction(actions[0]), "min");
  assert.equal(DelayUnits.unitForAction(actions[1]), "ms");
  assert.equal(DelayUnits.unitForAction(actions[2]), "ms");
  assert.deepEqual(actions[3], { kind: "delayInfinite" });
});

test("infinite delays are normalized only outside Toggle macros", () => {
  const toggle = [{ kind: "delayInfinite" }, { kind: "delay", ms: 100, unit: "s" }];
  assert.equal(DelayUnits.normalizeInfiniteDelays("toggle", toggle), 0);
  assert.equal(toggle[0].kind, "delayInfinite");

  for (const macroType of ["once", "whilePressed"]) {
    const actions = [
      { kind: "delayInfinite" },
      { kind: "delay", ms: 1000, unit: "s" },
      { kind: "delayInfinite" },
    ];
    assert.equal(DelayUnits.normalizeInfiniteDelays(macroType, actions), 2);
    assert.deepEqual(actions[0], { kind: "delay", ms: 50, unit: "ms" });
    assert.deepEqual(actions[1], { kind: "delay", ms: 1000, unit: "s" });
    assert.deepEqual(actions[2], { kind: "delay", ms: 50, unit: "ms" });
    // Idempotent.
    assert.equal(DelayUnits.normalizeInfiniteDelays(macroType, actions), 0);
  }
});

test("all new translation keys exist in pt-BR, es and en", () => {
  const keys = [
    "editor.delayUnitAria",
    "editor.unitInfinite",
    "editor.delayOutOfRange",
    "editor.delayInvalid",
    "editor.infiniteOnlyToggle",
    "editor.infiniteTooltip",
    "editor.infiniteNextSteps",
    "editor.infiniteFixedDelayNote",
    "editor.infiniteConverted.one",
    "editor.infiniteConverted.many",
    "import.delayOutOfRange",
    "import.invalidDelayUnit",
    "import.normalized.infiniteDelaysAdjusted.one",
    "import.normalized.infiniteDelaysAdjusted.many",
    "warning.infiniteDelayNormalized",
  ];
  for (const file of ["pt-BR.js", "es.js", "en.js"]) {
    const source = fs.readFileSync(path.join(__dirname, "..", "frontend", "i18n", file), "utf8");
    for (const key of keys) {
      assert.ok(source.includes(`"${key}"`), `${file} is missing ${key}`);
    }
  }
});
