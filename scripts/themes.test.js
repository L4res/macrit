const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const rootDir = path.join(__dirname, "..");
const themesCss = fs.readFileSync(path.join(rootDir, "frontend/themes.css"), "utf8");
const stylesCss = fs.readFileSync(path.join(rootDir, "frontend/styles.css"), "utf8");
const appJs = fs.readFileSync(path.join(rootDir, "frontend/app.js"), "utf8");
const indexHtml = fs.readFileSync(path.join(rootDir, "frontend/index.html"), "utf8");

const ORDERED_THEMES = [
  "default", "rubro", "brasa", "madrugada", "oceano",
  "night", "floresta", "deserto", "celta", "doce",
  "pastel", "rosa", "pessego", "pistache", "flashbang",
];
const LIGHT_THEMES = ["flashbang", "pastel", "doce", "pessego", "rosa", "pistache"];

const REQUIRED_VARS = [
  "--primary", "--on-primary", "--primary-container", "--on-primary-container",
  "--primary-hover", "--on-primary-hover", "--secondary", "--secondary-container",
  "--error", "--error-container", "--success", "--success-container",
  "--on-success-container", "--active-profile", "--status-online", "--status-offline",
  "--background", "--surface", "--surface-dim", "--surface-lowest", "--surface-low",
  "--surface-container", "--surface-high", "--surface-highest", "--on-surface",
  "--on-surface-variant", "--outline", "--outline-text", "--outline-variant",
  "--surface-hover", "--accent-soft", "--accent-soft-2", "--accent-soft-3",
  "--accent-border-soft", "--accent-glow", "--success-soft", "--success-soft-2",
  "--danger-soft", "--danger-soft-2", "--danger-soft-3", "--danger-soft-4",
  "--danger-soft-5", "--danger-soft-6", "--danger-soft-7", "--danger-border-soft",
  "--danger-border-soft-2", "--danger-border-soft-3", "--scrim", "--shadow-menu",
  "--shadow-drag", "--shadow-modal", "--shadow-toast", "--shadow-mouse",
  "--lock-border", "--lock-bg", "--lock-color", "--logo-bg", "--logo-border",
  "--logo-mark", "--svg-line", "--svg-body", "--svg-body-stroke", "--svg-m1",
  "--svg-stroke", "--svg-m2", "--svg-wheel", "--svg-wheel-stroke", "--svg-side-default",
  "--svg-side-border", "--svg-side-active", "--svg-side-active-stroke",
  "--svg-side-disabled", "--svg-side-disabled-stroke",
];
const OPTIONAL_EXISTING_VARS = ["--svg-m2-shade", "--svg-m1-shade"];

function parseBlockVars(body) {
  const vars = {};
  for (const match of body.matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm)) {
    vars[match[1]] = match[2].trim();
  }
  return vars;
}

function themeBlocks() {
  const blocks = {};
  for (const match of themesCss.matchAll(/\[data-theme="([^"]+)"\]\s*\{([\s\S]*?)\n\}/g)) {
    blocks[match[1]] = parseBlockVars(match[2]);
  }
  return blocks;
}

function rootVars() {
  const match = stylesCss.match(/:root\s*\{([\s\S]*?)\n\}/);
  assert.ok(match, ":root block must exist in styles.css");
  return parseBlockVars(match[1]);
}

function resolvedThemeVars(blocks, id) {
  if (id === "default") {
    const root = rootVars();
    const merged = {};
    for (const key of REQUIRED_VARS) if (root[key]) merged[key] = root[key];
    return { ...merged, ...blocks.default };
  }
  return blocks[id];
}

function parseColor(value) {
  if (!value) return null;
  const trimmed = value.trim().toLowerCase();
  if (trimmed === "black") return [0, 0, 0];
  if (trimmed === "white") return [255, 255, 255];
  const hex = trimmed.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (hex) {
    let h = hex[1];
    if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  }
  const rgb = trimmed.match(/^rgba?\(([^)]+)\)$/);
  if (rgb) {
    const parts = rgb[1].split(",").map((part) => Number(part.trim()));
    if (parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite)) return parts.slice(0, 3);
  }
  return null;
}

function splitColorMixArgs(body) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (ch === "(") depth += 1;
    else if (ch === ")") depth -= 1;
    else if (ch === "," && depth === 0) {
      parts.push(body.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(body.slice(start).trim());
  return parts;
}

function srgbToLinear(v) {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(v) {
  const c = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(c * 255)));
}

function rgbToOklab(rgb) {
  const [r, g, b] = rgb.map(srgbToLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToRgb([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map(linearToSrgb);
}

function parsePercentToken(token, vars) {
  if (!token) return null;
  const literal = token.match(/^([\d.]+)%$/);
  if (literal) return Number(literal[1]) / 100;
  const ref = token.match(/^var\((--[\w-]+)\)$/);
  if (ref) {
    const raw = vars[ref[1]];
    const pct = raw && raw.match(/([\d.]+)%/);
    if (pct) return Number(pct[1]) / 100;
  }
  return null;
}

function parseMixColor(token, vars, stack) {
  const varRef = token.match(/^var\((--[\w-]+)\)(?:\s+([\d.]+%|var\(--[\w-]+\)))?$/);
  if (varRef) {
    const resolved = resolveVar(vars, varRef[1], stack);
    return { color: parseColor(resolved), pct: parsePercentToken(varRef[2], vars) };
  }
  const plain = token.match(/^(#[0-9a-f]{3,8}|rgba?\([^)]*\)|black|white)(?:\s+([\d.]+%|var\(--[\w-]+\)))?$/i);
  if (!plain) return null;
  return { color: parseColor(plain[1]), pct: parsePercentToken(plain[2], vars) };
}

function resolveVar(vars, key, stack = new Set()) {
  if (!vars[key] || stack.has(key)) return null;
  const nextStack = new Set(stack);
  nextStack.add(key);
  const raw = vars[key].trim();
  const ref = raw.match(/^var\((--[\w-]+)\)$/);
  if (ref) return resolveVar(vars, ref[1], nextStack);
  if (/^color-mix\(/i.test(raw)) {
    const inner = raw.slice(raw.indexOf("(") + 1, raw.lastIndexOf(")"));
    const args = splitColorMixArgs(inner);
    const mode = args[0].replace(/^in\s+/i, "").trim();
    if (mode !== "oklab" || args.length < 3) return null;
    const first = parseMixColor(args[1], vars, nextStack);
    const second = parseMixColor(args[2], vars, nextStack);
    if (!first || !second || !first.color || !second.color) return null;
    let p1 = first.pct;
    let p2 = second.pct;
    if (p1 === null && p2 === null) {
      p1 = 0.5;
      p2 = 0.5;
    } else if (p1 === null) p1 = 1 - p2;
    else if (p2 === null) p2 = 1 - p1;
    const lab1 = rgbToOklab(first.color);
    const lab2 = rgbToOklab(second.color);
    const mixed = oklabToRgb(lab1.map((v, i) => v * p1 + lab2[i] * p2));
    return `rgb(${mixed.join(", ")})`;
  }
  return raw;
}

function luminance([r, g, b]) {
  const lin = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrast(a, b) {
  const la = luminance(parseColor(a));
  const lb = luminance(parseColor(b));
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function colorDistance(a, b) {
  const ca = parseColor(a);
  const cb = parseColor(b);
  return Math.sqrt(ca.reduce((sum, v, i) => sum + (v - cb[i]) ** 2, 0));
}

function loadI18n(file) {
  const code = fs.readFileSync(path.join(rootDir, "frontend/i18n", file), "utf8");
  const sandbox = { window: {} };
  vm.runInNewContext(code, sandbox);
  return sandbox.window.MacritI18n[file.replace(/\.js$/, "")];
}

test("all 15 themes define every required variable and no stray variable", () => {
  const blocks = themeBlocks();
  assert.deepEqual(Object.keys(blocks).sort(), [...ORDERED_THEMES].sort());
  assert.equal(Object.keys(blocks).length, 15);

  const allowed = new Set([...REQUIRED_VARS, ...OPTIONAL_EXISTING_VARS]);
  for (const id of ORDERED_THEMES) {
    const vars = resolvedThemeVars(blocks, id);
    for (const key of REQUIRED_VARS) {
      assert.ok(vars[key], `[${id}] missing ${key}`);
    }
    for (const key of Object.keys(vars)) {
      assert.ok(allowed.has(key), `[${id}] unexpected variable ${key}`);
    }
  }
});

test("theme identifiers are unique and follow the fixed selector order", () => {
  const blocks = themeBlocks();
  const ids = Object.keys(blocks);
  assert.equal(new Set(ids).size, ids.length, "duplicate theme block");

  const themesBlock = appJs.match(/const THEMES = \[([\s\S]*?)\n  \];/);
  assert.ok(themesBlock, "THEMES array must exist in app.js");
  const appOrder = [...themesBlock[1].matchAll(/\{\s*id:\s*"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(appOrder, ORDERED_THEMES);
  assert.equal(new Set(appOrder).size, 15);

  const htmlThemes = indexHtml.match(/const themes = \[([^\]]+)\];/);
  assert.ok(htmlThemes, "inline themes list must exist in index.html");
  const htmlOrder = [...htmlThemes[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(htmlOrder, ORDERED_THEMES);
  assert.equal(new Set(htmlOrder).size, 15);
});

test("every theme has a name in all three languages", () => {
  const dicts = {
    "pt-BR": loadI18n("pt-BR.js"),
    es: loadI18n("es.js"),
    en: loadI18n("en.js"),
  };
  for (const id of ORDERED_THEMES) {
    const key = `themes.${id}`;
    for (const [lang, dict] of Object.entries(dicts)) {
      assert.equal(typeof dict[key], "string", `missing ${key} in ${lang}`);
      assert.ok(dict[key].trim().length > 0, `empty ${key} in ${lang}`);
    }
  }
  const expected = {
    pistache: ["Pistache", "Pistacho", "Pistachio"],
    doce: ["Ana", "Ana", "Ana"],
    madrugada: ["Madrugada", "Madrugada", "Dawn"],
    deserto: ["Deserto", "Desierto", "Desert"],
    oceano: ["Oceano", "Océano", "Ocean"],
    pessego: ["Pêssego", "Durazno", "Peach"],
    rosa: ["Rosa", "Rosa", "Pink"],
    celta: ["Celta", "Celta", "Celtic"],
    floresta: ["Floresta", "Bosque", "Forest"],
  };
  for (const [id, names] of Object.entries(expected)) {
    assert.equal(dicts["pt-BR"][`themes.${id}`], names[0]);
    assert.equal(dicts.es[`themes.${id}`], names[1]);
    assert.equal(dicts.en[`themes.${id}`], names[2]);
  }
});

test("light theme flag is correct for all 15 themes", () => {
  const blocks = themeBlocks();
  for (const id of ORDERED_THEMES) {
    const scheme = themesCss.match(new RegExp(`\\[data-theme="${id}"\\]\\s*\\{\\s*color-scheme:\\s*(light|dark);`));
    assert.ok(scheme, `color-scheme missing for ${id}`);
    const expected = LIGHT_THEMES.includes(id) ? "light" : "dark";
    assert.equal(scheme[1], expected, `color-scheme for ${id}`);

    const appLight = appJs.match(/const LIGHT_THEMES = \[([^\]]+)\]/);
    assert.ok(appLight);
    assert.deepEqual([...appLight[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]), LIGHT_THEMES);

    const htmlLight = indexHtml.match(/const lightThemes = \[([^\]]+)\]/);
    assert.ok(htmlLight);
    assert.deepEqual([...htmlLight[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]), LIGHT_THEMES);
  }

  for (const id of ["doce", "pessego", "rosa", "pistache"]) {
    const vars = resolvedThemeVars(blocks, id);
    const m1 = parseColor(vars["--svg-m1"]);
    const m2 = parseColor(vars["--svg-m2"]);
    assert.ok(m1 && m2, `[${id}] svg m1/m2 must be colors`);
    assert.ok(luminance(m1) < luminance(m2), `[${id}] M1 must be darker than M2`);
  }
});

test("required text and emphasis pairs meet WCAG AA contrast (4.5:1)", () => {
  const blocks = themeBlocks();
  const pairs = [
    ["on-surface", "background"],
    ["on-surface", "surface"],
    ["on-surface", "surface-low"],
    ["on-surface", "surface-container"],
    ["on-surface", "surface-lowest"],
    ["on-surface-variant", "background"],
    ["on-surface-variant", "surface-lowest"],
    ["on-surface-variant", "surface-container"],
    ["on-primary", "primary"],
    ["on-primary-hover", "primary-hover"],
  ];
  for (const id of ORDERED_THEMES) {
    const vars = resolvedThemeVars(blocks, id);
    for (const [fg, bg] of pairs) {
      const value = contrast(vars[`--${fg}`], vars[`--${bg}`]);
      assert.ok(
        value >= 4.5,
        `[${id}] --${fg} on --${bg} is ${value.toFixed(2)}:1 (needs 4.5:1)`,
      );
    }
  }
  // Solid highlight buttons use --primary-container in the new and redesigned themes.
  const redesigned = ["celta", "floresta", "madrugada", "oceano", "deserto", "doce", "pessego", "rosa", "pistache"];
  for (const id of redesigned) {
    const vars = resolvedThemeVars(blocks, id);
    const value = contrast(vars["--on-primary-container"], vars["--primary-container"]);
    assert.ok(
      value >= 4.5,
      `[${id}] --on-primary-container on --primary-container is ${value.toFixed(2)}:1 (needs 4.5:1)`,
    );
  }
});

test("mouse callout lines and button outlines meet 3:1 in all 15 themes", () => {
  const blocks = themeBlocks();
  const pairs = [
    ["--outline-text", "--surface-lowest"],
    ["--primary", "--surface-lowest"],
    ["--outline-text", "--svg-body"],
  ];
  for (const id of ORDERED_THEMES) {
    const vars = resolvedThemeVars(blocks, id);
    for (const [fg, bg] of pairs) {
      const value = contrast(vars[fg], vars[bg]);
      assert.ok(
        value >= 3,
        `[${id}] ${fg} on ${bg} is ${value.toFixed(2)}:1 (needs 3:1)`,
      );
    }
  }
});

test("light themes keep the locked Fn key darker than the other keys with legible border, label and lock", () => {
  const blocks = themeBlocks();
  for (const id of LIGHT_THEMES) {
    const vars = resolvedThemeVars(blocks, id);
    for (const key of ["--lock-bg", "--lock-border", "--lock-color"]) {
      const raw = vars[key];
      assert.ok(raw && raw.includes("var("), `[${id}] ${key} must derive from theme variables`);
      assert.equal(
        /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/i.test(raw),
        false,
        `[${id}] ${key} must not use a fixed color`,
      );
    }
    const bg = resolveVar(vars, "--lock-bg");
    const border = resolveVar(vars, "--lock-border");
    const color = resolveVar(vars, "--lock-color");
    const keyBg = resolveVar(vars, "--surface-container");
    const pane = resolveVar(vars, "--surface-low");
    const m1 = resolveVar(vars, "--svg-m1");
    const m2 = resolveVar(vars, "--svg-m2");
    assert.ok(
      [bg, border, color, keyBg, pane, m1, m2].every(Boolean),
      `[${id}] lock, keyboard and M1/M2 colors must resolve`,
    );
    const mouseContrast = contrast(m1, m2);
    const lockContrast = contrast(bg, keyBg);
    assert.ok(
      luminance(parseColor(bg)) < luminance(parseColor(keyBg)),
      `[${id}] locked Fn background must be darker than regular keys`,
    );
    const ratio = lockContrast / mouseContrast;
    assert.ok(
      ratio >= 1.9 && ratio <= 2.1,
      `[${id}] locked Fn contrast ${lockContrast.toFixed(2)}:1 is ${ratio.toFixed(2)}x the M1/M2 contrast ${mouseContrast.toFixed(2)}:1 (needs about 2x)`,
    );
    assert.ok(
      contrast(color, bg) >= 3,
      `[${id}] locked Fn label/lock contrast is ${contrast(color, bg).toFixed(2)}:1 (needs 3:1)`,
    );
    assert.ok(
      contrast(border, bg) >= 3,
      `[${id}] locked Fn border on key fill is ${contrast(border, bg).toFixed(2)}:1 (needs 3:1)`,
    );
    assert.ok(
      contrast(border, keyBg) >= 3,
      `[${id}] locked Fn border against regular keys is ${contrast(border, keyBg).toFixed(2)}:1 (needs 3:1)`,
    );
    assert.ok(
      contrast(border, pane) >= 3,
      `[${id}] locked Fn border against panel is ${contrast(border, pane).toFixed(2)}:1 (needs 3:1)`,
    );
  }
});

test("mouse anchor dots keep at least 3:1 contrast over every button in all 15 themes", () => {
  const blocks = themeBlocks();
  for (const id of ORDERED_THEMES) {
    const vars = resolvedThemeVars(blocks, id);
    const pairs = [
      [vars["--outline-text"], vars["--svg-side-default"], "unbound side dot"],
      [vars["--on-primary"], vars["--svg-side-active"], "bound side dot"],
      [vars["--primary"], vars["--svg-m2"], "bound M2 dot"],
      [vars["--primary"], vars["--svg-wheel"], "bound M3 dot"],
      [vars["--outline-text"], vars["--svg-m2"], "unbound M2 dot"],
      [vars["--outline-text"], vars["--svg-wheel"], "unbound M3 dot"],
      [vars["--error"], vars["--svg-m2"], "disabled M2 dot"],
      [vars["--error"], vars["--svg-side-disabled"], "disabled side dot"],
    ];
    for (const [fg, bg, label] of pairs) {
      const value = contrast(fg, bg);
      assert.ok(
        value >= 3,
        `[${id}] ${label}: ${fg} on ${bg} is ${value.toFixed(2)}:1 (needs 3:1)`,
      );
    }
  }
  assert.ok(
    stylesCss.includes(
      '.mouse-callout-group.bound .mouse-dot[data-mouse-group="M4"]',
    ),
    "bound side dots must use on-primary",
  );
  assert.ok(
    !stylesCss.includes('[data-theme="night"] .mouse-callout-group.bound'),
    "no per-theme override may hide the bound side dot",
  );
});

test("bound side buttons use the accent of every theme, not the success green", () => {
  const blocks = themeBlocks();
  for (const id of ORDERED_THEMES) {
    const vars = resolvedThemeVars(blocks, id);
    const primary = vars["--primary"].toLowerCase();
    const container = vars["--primary-container"].toLowerCase();
    const fill = vars["--svg-side-active"].toLowerCase();
    const stroke = vars["--svg-side-active-stroke"].toLowerCase();
    assert.ok(
      fill === primary || fill === container,
      `[${id}] --svg-side-active ${fill} must match --primary or --primary-container`,
    );
    assert.equal(
      stroke,
      primary,
      `[${id}] --svg-side-active-stroke must match --primary`,
    );
  }
});

test("madrugada stays dark and meets contrast on background, panels, cards and highlight", () => {
  const blocks = themeBlocks();
  const vars = resolvedThemeVars(blocks, "madrugada");

  assert.equal(vars["--background"], "#040D12");
  assert.equal(vars["--surface-low"], "#06141B");
  assert.equal(vars["--surface-container"], "#11212D");
  assert.equal(vars["--surface-lowest"], "#11212D");
  assert.equal(vars["--on-surface"], "#CCD0CF");
  assert.equal(vars["--on-surface-variant"], "#9BA8AB");
  assert.equal(vars["--primary-container"], "#9BA8AB");
  assert.equal(vars["--on-primary-container"], "#06141B");

  for (const bg of ["--background", "--surface-low", "--surface-container"]) {
    const text = contrast(vars["--on-surface"], vars[bg]);
    assert.ok(text >= 4.5, `madrugada --on-surface on ${bg} is ${text.toFixed(2)}:1`);
    const secondary = contrast(vars["--on-surface-variant"], vars[bg]);
    assert.ok(secondary >= 4.5, `madrugada --on-surface-variant on ${bg} is ${secondary.toFixed(2)}:1`);
  }

  const highlight = contrast(vars["--on-primary-container"], vars["--primary-container"]);
  assert.ok(highlight >= 4.5, `madrugada text on highlight is ${highlight.toFixed(2)}:1`);

  for (const bg of ["--background", "--surface-low", "--surface-container", "--surface-high"]) {
    for (const border of ["--outline", "--outline-variant"]) {
      const value = contrast(vars[border], vars[bg]);
      assert.ok(value >= 3, `madrugada ${border} on ${bg} is ${value.toFixed(2)}:1 (needs 3:1)`);
    }
  }
});

test("semantic colors stay legible and distinct from the highlight", () => {
  const blocks = themeBlocks();
  for (const id of ORDERED_THEMES) {
    const vars = resolvedThemeVars(blocks, id);
    for (const color of ["--error", "--success", "--status-online"]) {
      for (const bg of ["--background", "--surface-container"]) {
        const value = contrast(vars[color], vars[bg]);
        assert.ok(
          value >= 4.5,
          `[${id}] ${color} on ${bg} is ${value.toFixed(2)}:1 (needs 4.5:1)`,
        );
      }
    }
  }
  for (const id of ["pessego", "rosa"]) {
    const vars = resolvedThemeVars(blocks, id);
    assert.ok(
      colorDistance(vars["--error"], vars["--primary"]) > 30,
      `[${id}] error must differ from strong highlight`,
    );
    assert.ok(
      colorDistance(vars["--error"], vars["--primary-container"]) > 30,
      `[${id}] error must differ from solid highlight`,
    );
  }
});
