const test = require("node:test");
const assert = require("node:assert/strict");
const PanelResize = require("../frontend/panel-resize.js");

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, value);
    },
    dump() {
      return Object.fromEntries(data);
    },
  };
}

test("uses the documented storage key and bounds", () => {
  assert.equal(PanelResize.STORAGE_KEY, "macrit.ui.leftPanelWidth");
  assert.equal(PanelResize.DEFAULT_WIDTH, 360);
  assert.equal(PanelResize.MIN_WIDTH, 300);
  assert.equal(PanelResize.MAX_WIDTH, 560);
  assert.equal(PanelResize.MIN_DEVICE_WIDTH, 560);
});

test("maximum width respects 50% of the window, the 560px cap and the device minimum", () => {
  // 1280: half is 640, cap is 560, remaining for the device is 720 -> 560.
  assert.equal(PanelResize.maxWidth(1280), 560);
  // 1024: half is 512, remaining for the device is 464 -> 464.
  assert.equal(PanelResize.maxWidth(1024), 464);
  // 1600: cap 560 wins over half (800) and remaining (1040).
  assert.equal(PanelResize.maxWidth(1600), 560);
  // 1200: half 600, remaining 640, cap 560 -> 560.
  assert.equal(PanelResize.maxWidth(1200), 560);
  // 1000: half 500, remaining 440 -> 440.
  assert.equal(PanelResize.maxWidth(1000), 440);
});

test("too-small windows keep the device minimum and reduce the panel to its own minimum", () => {
  // 800 - 560 = 240, which is below the panel minimum of 300.
  assert.equal(PanelResize.maxWidth(800), 300);
  assert.equal(PanelResize.maxWidth(850), 300);
  // 900 - 560 = 340, still above the panel minimum.
  assert.equal(PanelResize.maxWidth(900), 340);
  assert.equal(PanelResize.maxWidth(0), 300);
  assert.equal(PanelResize.maxWidth(NaN), 300);
});

test("clamps widths to the minimum, to the maximum and to the default when invalid", () => {
  assert.equal(PanelResize.clampWidth(100, 1280), 300);
  assert.equal(PanelResize.clampWidth(999, 1280), 560);
  assert.equal(PanelResize.clampWidth(999, 1024), 464);
  assert.equal(PanelResize.clampWidth(360.4, 1280), 360);
  assert.equal(PanelResize.clampWidth("420", 1280), 420);
  assert.equal(PanelResize.clampWidth("abc", 1280), 360);
  assert.equal(PanelResize.clampWidth(null, 1280), 360);
});

test("refits a saved width when the window shrinks without changing the stored preference", () => {
  const stored = PanelResize.clampToBounds(560);
  assert.equal(stored, 560);
  // Same saved preference, different window widths.
  assert.equal(PanelResize.clampWidth(stored, 1280), 560);
  assert.equal(PanelResize.clampWidth(stored, 1024), 464);
  assert.equal(PanelResize.clampWidth(stored, 900), 340);
  assert.equal(PanelResize.clampWidth(stored, 800), 300);
  // Stored value itself is untouched by the refit.
  assert.equal(stored, 560);
});

test("parses valid stored widths and rejects invalid formats or out-of-range values", () => {
  assert.equal(PanelResize.parseStoredWidth("360"), 360);
  assert.equal(PanelResize.parseStoredWidth(" 420 "), 420);
  assert.equal(PanelResize.parseStoredWidth("300"), 300);
  assert.equal(PanelResize.parseStoredWidth("560"), 560);
  for (const invalid of [
    null,
    undefined,
    "",
    "   ",
    "abc",
    "360px",
    "360.5",
    "-360",
    "299",
    "561",
    "1e3",
    "0x168",
    NaN,
    360,
    {},
    [],
    true,
  ]) {
    assert.equal(PanelResize.parseStoredWidth(invalid), PanelResize.DEFAULT_WIDTH, String(invalid));
  }
});

test("reads from storage and falls back to the default on missing or failing storage", () => {
  assert.equal(PanelResize.readStoredWidth(memoryStorage()), 360);
  assert.equal(
    PanelResize.readStoredWidth(memoryStorage({ "macrit.ui.leftPanelWidth": "410" })),
    410,
  );
  assert.equal(
    PanelResize.readStoredWidth(memoryStorage({ "macrit.ui.leftPanelWidth": "bad" })),
    360,
  );
  const failingRead = {
    getItem() {
      throw new Error("read failed");
    },
  };
  assert.doesNotThrow(() => assert.equal(PanelResize.readStoredWidth(failingRead), 360));
  assert.equal(PanelResize.readStoredWidth(null), 360);
});

test("saves the width and swallows storage write failures", () => {
  const storage = memoryStorage();
  assert.equal(PanelResize.saveWidth(420, storage), true);
  assert.equal(storage.dump()["macrit.ui.leftPanelWidth"], "420");
  assert.equal(PanelResize.saveWidth(999, storage), true);
  assert.equal(storage.dump()["macrit.ui.leftPanelWidth"], "560");
  const failingWrite = {
    setItem() {
      throw new Error("write failed");
    },
  };
  assert.doesNotThrow(() => assert.equal(PanelResize.saveWidth(420, failingWrite), false));
  assert.equal(PanelResize.saveWidth(420, null), false);
});

test("keyboard steps move by 16px, by 48px with Shift, and stop at the limits", () => {
  assert.equal(PanelResize.stepWidth(360, "ArrowLeft", false, 1280), 344);
  assert.equal(PanelResize.stepWidth(360, "ArrowRight", false, 1280), 376);
  assert.equal(PanelResize.stepWidth(360, "ArrowLeft", true, 1280), 312);
  assert.equal(PanelResize.stepWidth(360, "ArrowRight", true, 1280), 408);
  assert.equal(PanelResize.stepWidth(300, "ArrowLeft", false, 1280), 300);
  assert.equal(PanelResize.stepWidth(304, "ArrowLeft", true, 1280), 300);
  assert.equal(PanelResize.stepWidth(548, "ArrowRight", false, 1280), 560);
  assert.equal(PanelResize.stepWidth(420, "ArrowRight", true, 1024), 464);
  // Unknown keys are ignored.
  assert.equal(PanelResize.stepWidth(360, "ArrowUp", false, 1280), null);
  assert.equal(PanelResize.stepWidth(360, "a", false, 1280), null);
});

test("Home and End jump to the minimum and the current maximum", () => {
  assert.equal(PanelResize.stepWidth(420, "Home", false, 1280), 300);
  assert.equal(PanelResize.stepWidth(420, "End", false, 1280), 560);
  assert.equal(PanelResize.stepWidth(420, "End", false, 1024), 464);
  assert.equal(PanelResize.stepWidth(420, "End", false, 900), 340);
  assert.equal(PanelResize.stepWidth(420, "End", false, 800), 300);
});

test("reset restores the default width, fitted to the current window", () => {
  assert.equal(PanelResize.resetWidth(1280), 360);
  assert.equal(PanelResize.resetWidth(1024), 360);
  // In windows where 360 does not fit, the fitted default is used.
  assert.equal(PanelResize.resetWidth(900), 340);
  assert.equal(PanelResize.resetWidth(800), 300);
});
