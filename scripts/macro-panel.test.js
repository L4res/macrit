const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const stylesCss = fs.readFileSync(path.join(root, "frontend", "styles.css"), "utf8");
const themesCss = fs.readFileSync(path.join(root, "frontend", "themes.css"), "utf8");
const appJs = fs.readFileSync(path.join(root, "frontend", "app.js"), "utf8");

const ORDERED_THEMES = [
  "default", "rubro", "brasa", "madrugada", "oceano",
  "night", "floresta", "deserto", "celta", "doce",
  "pastel", "rosa", "pessego", "pistache", "flashbang",
];

function loadI18n(file) {
  const code = fs.readFileSync(path.join(root, "frontend/i18n", file), "utf8");
  const sandbox = { window: {} };
  vm.runInNewContext(code, sandbox);
  return sandbox.window.MacritI18n[file.replace(/\.js$/, "")];
}

function parseColor(value) {
  const text = String(value).trim();
  const hex = text.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    let h = hex[1];
    if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    return [...[0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)), 1];
  }
  const rgb = text.match(/^rgba?\(([^)]+)\)$/i);
  if (rgb) {
    const parts = rgb[1].split(",").map((part) => Number(part.trim()));
    if (parts.slice(0, 3).every(Number.isFinite)) {
      return [parts[0], parts[1], parts[2], parts.length > 3 ? parts[3] : 1];
    }
  }
  return null;
}

function composite(foreground, background) {
  const alpha = foreground[3];
  return [
    foreground[0] * alpha + background[0] * (1 - alpha),
    foreground[1] * alpha + background[1] * (1 - alpha),
    foreground[2] * alpha + background[2] * (1 - alpha),
    1,
  ];
}

function mix(foreground, background, percentForeground) {
  return [
    foreground[0] * percentForeground + background[0] * (1 - percentForeground),
    foreground[1] * percentForeground + background[1] * (1 - percentForeground),
    foreground[2] * percentForeground + background[2] * (1 - percentForeground),
    1,
  ];
}

function luminance(color) {
  const linear = (value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(color[0]) + 0.7152 * linear(color[1]) + 0.0722 * linear(color[2]);
}

function contrast(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function parseVars(body) {
  const vars = {};
  for (const match of body.matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm)) {
    vars[match[1]] = match[2].trim();
  }
  return vars;
}

function themeVars() {
  const base = parseVars(stylesCss.match(/:root\s*\{([\s\S]*?)\n\}/)[1]);
  const result = {};
  for (const match of themesCss.matchAll(/\[data-theme="([^"]+)"\]\s*\{([\s\S]*?)\n\}/g)) {
    result[match[1]] = { ...base, ...parseVars(match[2]) };
  }
  return result;
}

test("macro panel labels and search placeholders match all three languages", () => {
  const dictionaries = {
    "pt-BR": loadI18n("pt-BR.js"),
    es: loadI18n("es.js"),
    en: loadI18n("en.js"),
  };
  const expected = {
    "pt-BR": ["Criar nova macro", "Pesquisar"],
    es: ["Crear nueva macro", "Buscar"],
    en: ["Create new macro", "Search"],
  };
  for (const [language, [createMacro, search]] of Object.entries(expected)) {
    const dict = dictionaries[language];
    assert.equal(dict["device.createMacro"], createMacro);
    assert.equal(dict["device.searchPlaceholder"], search);
    assert.ok(dict["macro.steps.one"].includes("{count}"));
    assert.ok(dict["macro.steps.many"].includes("{count}"));
    assert.ok(dict["macroType.once.label"]);
    assert.ok(dict["macroType.whilePressed.label"]);
    assert.ok(dict["macroType.toggle.label"]);
  }
});

test("macro panel markup keeps the new controls, labels and type metadata", () => {
  assert.equal(
    /id="create-macro-btn"[^>]*text-transform/.test(appJs),
    false,
    "the create button must not force uppercase",
  );
  assert.ok(appJs.includes('id="create-macro-btn"'));
  assert.ok(appJs.includes('class="macro-badge assigned"'));
  assert.ok(appJs.includes('class="macro-badge-label"'));
  assert.ok(appJs.includes('class="macro-badge empty" aria-hidden="true">—</span>'));
  assert.ok(!appJs.includes("data-reorder-handle"));
  assert.ok(!/class="macro-grip(?:\s|")/.test(appJs));
  assert.ok(!/\.macro-grip(?![-\w])/.test(stylesCss));
  assert.match(appJs, /const minSize = 9;/);
  assert.ok(appJs.includes('class="macro-meta" title="${esc(metaLabel)}" aria-label="${esc(metaLabel)}"'));
  assert.ok(appJs.includes('macroTypeIconMarkup(macro.macroType, "macro-type-icon")'));
  assert.ok(fs.readFileSync(path.join(root, "frontend", "macro-type-icons.js"), "utf8").includes("currentColor"));
  assert.ok(appJs.includes("fitMacroBadgeLabels"));
  assert.ok(appJs.includes("macro.steps.one"));
});

test("macro panel CSS uses only theme variables and the requested shape", () => {
  const start = stylesCss.indexOf(".search-row {");
  const end = stylesCss.indexOf(".sidebar-note {");
  assert.ok(start >= 0 && end > start, "macro panel CSS block must exist");
  const block = stylesCss.slice(start, end);
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(block), false, "panel CSS must not use hex colors");
  assert.equal(/\brgba?\(/.test(block), false, "panel CSS must not use rgb()/rgba() colors");
  assert.equal(/\bhsla?\(/.test(block), false, "panel CSS must not use hsl()/hsla() colors");
  assert.equal(/transition\s*:\s*all\b/.test(block), false, "no transition: all");
  assert.match(block, /\.search-row\s*\{[^}]*border:\s*1px solid var\(--outline-variant\)/);
  assert.match(block, /\.search-row\s*\{[^}]*background:\s*var\(--surface-lowest\)/);
  assert.match(block, /\.macro-list\s*\{[^}]*gap:\s*2px/);
  assert.match(block, /\.macro-list\s*\{[^}]*margin-top:\s*-8px/);
  assert.match(block, /\.macro-item\s*\{[^}]*border-radius:\s*var\(--radius\)/);
  assert.match(block, /\.macro-item\s*\{[^}]*border:\s*0/);
  assert.match(block, /\.macro-item\s*\{[^}]*width:\s*100%/);
  assert.match(block, /\.macro-badge\s*\{[^}]*width:\s*44px/);
  const badgeLabelRule = block.match(/\.macro-badge-label\s*\{[^}]*\}/);
  assert.ok(badgeLabelRule, "macro badge label rule must exist");
  assert.match(badgeLabelRule[0], /text-overflow:\s*clip/);
  assert.equal(/text-overflow:\s*ellipsis/.test(badgeLabelRule[0]), false, "badge labels must not use ellipsis");
  assert.match(block, /\.macro-badge\.assigned\s*\{[^}]*border-bottom-width:\s*3px/);
  assert.match(
    block,
    /\.macro-badge\.assigned\s*\{[^}]*color:\s*color-mix\(in oklab, var\(--primary\) 55%, var\(--on-surface\)\)/,
  );
  assert.match(block, /\.macro-badge\.empty\s*\{[^}]*border:\s*1px dashed var\(--outline\)/);
});

test("macro actions show only on hover or keyboard focus and dragging releases focus", () => {
  const actionsRule = stylesCss.match(
    /\.macro-item:hover \.macro-actions,[\s\S]*?\.macro-item:has\(:focus-visible\) \.macro-actions\s*\{[^}]*opacity:\s*1/,
  );
  assert.ok(actionsRule, "actions must be revealed by hover and keyboard focus rules");
  assert.ok(actionsRule[0].includes(".macro-item:focus-visible .macro-actions"));
  assert.equal(/\.macro-item:focus-within/.test(stylesCss), false);
  const finishStart = appJs.indexOf("const finish = () => {");
  assert.ok(finishStart >= 0, "macro drag finish handler must exist");
  const finishBlock = appJs.slice(finishStart, appJs.indexOf("const onMove = ", finishStart));
  assert.ok(
    finishBlock.includes("if (document.activeElement === item) item.blur();"),
    "finishing or cancelling a drag must release focus from the dragged item",
  );
});

test("macro panel text and borders stay legible in all 15 themes", () => {
  const themes = themeVars();
  for (const id of ORDERED_THEMES) {
    const vars = themes[id];
    assert.ok(vars, `missing theme ${id}`);
    const color = (name) => {
      const parsed = parseColor(vars[name]);
      assert.ok(parsed, `[${id}] invalid color ${name}: ${vars[name]}`);
      return parsed;
    };
    const sidebar = color("--surface-low");
    const badge = composite(color("--accent-soft"), sidebar);
    const hover = color("--surface-container");
    const search = color("--surface-lowest");
    const badgeText = mix(color("--primary"), color("--on-surface"), 0.55);
    const checks = [
      ["badge key text", badgeText, badge, 4.5],
      ["empty badge dash", color("--outline-text"), hover, 3],
      ["macro name", color("--on-surface"), sidebar, 4.5],
      ["macro name on hover", color("--on-surface"), hover, 4.5],
      ["macro metadata", color("--on-surface-variant"), sidebar, 4.5],
      ["macro metadata on hover", color("--on-surface-variant"), hover, 4.5],
      ["search placeholder", color("--on-surface-variant"), search, 4.5],
    ];
    for (const [label, foreground, background, minimum] of checks) {
      const ratio = contrast(foreground, background);
      assert.ok(
        ratio >= minimum,
        `[${id}] ${label} is ${ratio.toFixed(2)}:1 (needs ${minimum}:1)`,
      );
    }
  }
});
