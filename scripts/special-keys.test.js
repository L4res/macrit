const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const SpecialKeys = require("../frontend/special-keys.js");

const rootDir = path.join(__dirname, "..");
const appJs = fs.readFileSync(path.join(rootDir, "frontend/app.js"), "utf8");
const indexHtml = fs.readFileSync(path.join(rootDir, "frontend/index.html"), "utf8");
const stylesCss = fs.readFileSync(path.join(rootDir, "frontend/styles.css"), "utf8");
const packageJson = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));
const keyboardLayout = fs.readFileSync(path.join(rootDir, "frontend/keyboard-layout.js"), "utf8");

function loadI18n(language) {
  const source = fs.readFileSync(
    path.join(rootDir, `frontend/i18n/${language}.js`),
    "utf8",
  );
  const sandbox = { window: { MacritI18n: {} } };
  vm.runInNewContext(source, sandbox);
  return sandbox.window.MacritI18n[language];
}

test("grid is 4 columns by 3 rows with F13 through F24 in order", () => {
  assert.equal(SpecialKeys.COLUMNS, 4);
  assert.equal(SpecialKeys.ROWS, 3);
  const expected = Array.from({ length: 12 }, (_, index) => `F${index + 13}`);
  assert.deepEqual(SpecialKeys.KEYS, expected);
  const grid = SpecialKeys.grid();
  assert.equal(grid.length, 3);
  assert.ok(grid.every((row) => row.length === 4));
  assert.deepEqual(grid.flat(), expected);
  assert.deepEqual(grid[0], ["F13", "F14", "F15", "F16"]);
  assert.deepEqual(grid[2], ["F21", "F22", "F23", "F24"]);
});

test("clicking a special key builds press, 50 ms delay and release steps", () => {
  assert.deepEqual(SpecialKeys.buildSteps("F20"), [
    { kind: "key", id: "F20", label: "F20", down: true },
    { kind: "delay", ms: 50, unit: "ms" },
    { kind: "key", id: "F20", label: "F20", down: false },
  ]);
  assert.deepEqual(SpecialKeys.buildSteps("F13").map((step) => step.kind), [
    "key",
    "delay",
    "key",
  ]);
  assert.deepEqual(SpecialKeys.buildSteps("F24")[1], { kind: "delay", ms: 50, unit: "ms" });
  assert.deepEqual(SpecialKeys.buildSteps("KeyA"), []);
  assert.deepEqual(SpecialKeys.buildSteps("F25"), []);
});

test("replaceKey only changes the selected special-key step", () => {
  const actions = SpecialKeys.buildSteps("F13");
  assert.equal(SpecialKeys.replaceKey(actions, 0, "F24"), true);
  assert.deepEqual(actions[0], {
    kind: "key",
    id: "F24",
    label: "F24",
    down: true,
  });
  assert.deepEqual(actions[1], { kind: "delay", ms: 50, unit: "ms" });
  assert.deepEqual(actions[2], { kind: "key", id: "F13", label: "F13", down: false });
  assert.equal(SpecialKeys.replaceKey(actions, 2, "F13"), true);
  assert.equal(actions[2].id, "F13");
  assert.equal(actions[2].down, false);
  assert.equal(SpecialKeys.replaceKey(actions, 1, "F13"), false);
  assert.equal(SpecialKeys.replaceKey(actions, 0, "KeyA"), false);
  assert.equal(SpecialKeys.replaceKey(actions, 9, "F13"), false);
});

test("editor wires the menu, grid dialog and replacement of existing special keys", () => {
  assert.match(indexHtml, /<script src="special-keys\.js"><\/script>\s*<script src="app\.js"><\/script>/);
  assert.match(appJs, /const SpecialKeys = window\.MacritSpecialKeys/);
  assert.match(appJs, /data-add="specialKey"/);
  assert.match(appJs, /openSpecialKeyDialog\(\)/);
  assert.match(appJs, /SpecialKeys\.isSpecialKey\(action\.id\)/);
  assert.match(appJs, /SpecialKeys\.buildSteps\(key\)/);
  assert.match(appJs, /SpecialKeys\.replaceKey\(editor\.actions, replaceIndex, key\)/);
  assert.match(appJs, /editor\.fixedDelayOriginal\.set\(steps\[1\]/);
  assert.match(stylesCss, /\.special-key-grid\s*\{[^}]*grid-template-columns:\s*repeat\(4,/);
});

test("special keys are absent from the keyboard map and present in all notice texts", () => {
  assert.doesNotMatch(keyboardLayout, /\bF(?:1[3-9]|2[0-4])\b/);
  for (const key of SpecialKeys.KEYS) {
    assert.doesNotMatch(keyboardLayout, new RegExp(`"${key}"`));
  }
  assert.match(packageJson.scripts.test, /scripts\/special-keys\.test\.js/);
  const pt = loadI18n("pt-BR");
  assert.equal(pt["editor.addSpecialKey"], "Tecla especial");
  assert.equal(pt["editor.specialKeyTitle"], "Tecla especial");
  assert.equal(
    pt["editor.specialKeySubtitle"],
    "Teclas que quase nenhum teclado tem, úteis como atalho em outros programas.",
  );
  for (const language of ["pt-BR", "es", "en"]) {
    const dict = loadI18n(language);
    for (const key of ["editor.addSpecialKey", "editor.specialKeyTitle", "editor.specialKeySubtitle"]) {
      assert.ok(dict[key] && dict[key].trim().length > 0, `${language}: ${key}`);
    }
  }
});
