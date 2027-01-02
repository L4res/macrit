/*
 * Headless regression test for the redesigned Settings dialog:
 * sidebar navigation + Aparência / Geral / Atalhos e sons areas, fixed height,
 * theme tiles in a 5-column grid, segmented language selector, sound lines,
 * shortcut capture cancellation, Esc behavior and narrow layout.
 *
 * Skips when no Chromium/Edge executable is available.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

const FRONTEND = path.join(__dirname, "..", "frontend");
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

function findBrowser() {
  if (process.env.MACRIT_BROWSER && fs.existsSync(process.env.MACRIT_BROWSER)) {
    return process.env.MACRIT_BROWSER;
  }
  const candidates = [];
  if (process.platform === "win32") {
    const roots = [process.env["ProgramFiles"], process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA].filter(Boolean);
    for (const root of roots) {
      candidates.push(
        path.join(root, "Microsoft", "Edge", "Application", "msedge.exe"),
        path.join(root, "Google", "Chrome", "Application", "chrome.exe"),
        path.join(root, "Chromium", "Application", "chrome.exe"),
      );
      const edgeCore = path.join(root, "Microsoft", "EdgeCore");
      if (fs.existsSync(edgeCore)) {
        for (const entry of fs.readdirSync(edgeCore)) {
          candidates.push(path.join(edgeCore, entry, "msedge.exe"));
        }
      }
    }
  } else if (process.platform === "darwin") {
    candidates.push(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
    );
  } else {
    candidates.push(
      "/usr/bin/google-chrome",
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser",
      "/usr/bin/microsoft-edge",
      "/snap/bin/chromium",
    );
  }
  return candidates.find((candidate) => candidate && fs.existsSync(candidate)) || null;
}

function initialState() {
  return {
    profiles: [
      { id: "default", name: "Default", isDefault: true, keyboardSize: "100", keyboardLayout: "abnt2" },
    ],
    activeProfileId: "default",
    macros: [],
    bindings: [],
    enginePaused: false,
    recording: false,
    closeToTray: false,
    startWithWindows: false,
    autoSwitchProfiles: true,
    soundVolume: 50,
    soundLastVolume: 50,
    macroSoundVolume: 50,
    macroSoundLastVolume: 50,
    profileSoundVolume: 50,
    profileSoundLastVolume: 50,
    recordingSoundVolume: 50,
    recordingSoundLastVolume: 50,
    pauseShortcut: { ctrl: true, alt: false, shift: true, key: "KeyM" },
    recordingShortcut: { ctrl: true, alt: false, shift: true, key: "KeyG" },
    warnings: [],
  };
}

function testPageHtml() {
  const source = fs.readFileSync(path.join(FRONTEND, "index.html"), "utf8");
  const mock = `<script>
(() => {
  const state = ${JSON.stringify(initialState())};
  const clone = (value) => JSON.parse(JSON.stringify(value));
  async function invoke(command, args = {}) {
    if (command === "get_state") return clone(state);
    if (command === "get_app_version") return "1.0.10";
    if (command === "check_for_update") return null;
    if (command === "set_ui_language") return null;
    if (command === "set_settings") return { closeToTray: Boolean(args.closeToTray), startWithWindows: Boolean(args.startWithWindows), autoSwitchProfiles: args.autoSwitchProfiles !== false };
    if (command === "set_sound_settings") {
      for (const key of ["soundVolume", "soundLastVolume", "macroSoundVolume", "macroSoundLastVolume", "profileSoundVolume", "profileSoundLastVolume", "recordingSoundVolume", "recordingSoundLastVolume"]) {
        if (key in args) state[key] = args[key];
      }
      return null;
    }
    if (command === "test_sound" || command === "open_data_folder" || command === "set_pause_shortcut_focus" || command === "record_ui_key" || command === "record_ui_mouse" || command === "set_recording_context" || command === "set_auto_switch_blocked" || command === "set_pause_shortcut_focus") return null;
    if (command === "pause_hotkey_status" || command === "recording_hotkey_status") return { failed: false, shortcut: null, error: null };
    if (command === "start_pause_shortcut_capture") return { active: true, pressed: null, error: null };
    if (command === "pause_shortcut_capture_status") return { active: true, pressed: null, error: null };
    if (command === "cancel_pause_shortcut_capture") return null;
    throw new Error("unhandled test command: " + command);
  }
  window.__openedUrls = [];
  window.__TAURI__ = {
    core: { invoke },
    event: { listen() { return Promise.resolve(() => {}); } },
    opener: { openUrl: (url) => { window.__openedUrls.push(url); return Promise.resolve(); } },
  };
})();
</script>
`;
  return source.replace('<script src="app.js"></script>', `${mock}    <script src="app.js"></script>`);
}

function startServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((request, response) => {
      const requestPath = decodeURIComponent(request.url.split("?")[0]);
      if (requestPath === "/__test.html") {
        response.writeHead(200, { "Content-Type": MIME[".html"] });
        response.end(testPageHtml());
        return;
      }
      const filePath = path.resolve(FRONTEND, `.${requestPath}`);
      if (!filePath.startsWith(FRONTEND) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        response.writeHead(404);
        response.end("not found");
        return;
      }
      response.writeHead(200, { "Content-Type": MIME[path.extname(filePath)] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(response);
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

async function waitForPageTarget(port, timeoutMs = 12000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await response.json();
      const page = targets.find((target) => target.type === "page" && target.webSocketDebuggerUrl);
      if (page) return page;
    } catch {
      /* browser still starting */
    }
    await delay(100);
  }
  throw new Error("headless browser did not expose a page target");
}

function connectCdp(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    let sequence = 0;
    const pending = new Map();
    socket.addEventListener("open", () => {
      resolve({
        send(method, params = {}) {
          return new Promise((res, rej) => {
            const id = (sequence += 1);
            pending.set(id, { res, rej });
            socket.send(JSON.stringify({ id, method, params }));
          });
        },
        close() {
          try {
            socket.close();
          } catch {
            /* already closed */
          }
        },
      });
    });
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (!message.id || !pending.has(message.id)) return;
      const { res, rej } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) rej(new Error(`${message.error.message} (${message.error.code})`));
      else res(message.result);
    });
    socket.addEventListener("error", () => reject(new Error("DevTools WebSocket error")));
  });
}

async function evaluate(cdp, expression) {
  const result = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) {
    const details = result.exceptionDetails;
    throw new Error(details.exception?.description || details.text || "evaluation failed in test page");
  }
  return result.result.value;
}

async function waitFor(cdp, expression, label, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if (await evaluate(cdp, expression)) return;
    } catch {
      /* page may be swapping screens */
    }
    await delay(40);
  }
  throw new Error(`timed out waiting for ${label}`);
}

async function pressKey(cdp, key, code, windowsVirtualKeyCode) {
  const base = { key, code, windowsVirtualKeyCode, nativeVirtualKeyCode: windowsVirtualKeyCode };
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", ...base });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
}

async function clickSelector(cdp, selector) {
  const point = await evaluate(
    cdp,
    `(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`,
  );
  assert.ok(point, `missing element to click: ${selector}`);
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x, y: point.y });
  await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: point.x, y: point.y, button: "left", clickCount: 1 });
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: point.x, y: point.y, button: "left", clickCount: 1 });
}

function openSettings(cdp, expectedTitle) {
  return (async () => {
    await evaluate(cdp, `document.getElementById("open-settings").click()`);
    await waitFor(
      cdp,
      `document.querySelector(".settings-modal #settings-area-title")?.textContent === ${JSON.stringify(expectedTitle)}`,
      `settings modal (${expectedTitle})`,
    );
    await delay(200);
  })();
}

function layoutSnapshot() {
  return `(() => {
    const modal = document.querySelector(".settings-modal");
    if (!modal) return null;
    const panel = modal.querySelector(".settings-panel");
    const activePanel = modal.querySelector(".settings-area-panel:not([hidden])");
    const rect = modal.getBoundingClientRect();
    const panelRect = activePanel.getBoundingClientRect();
    const clipped = [];
    for (const el of activePanel.querySelectorAll("button, .theme-name, .settings-block-title, .settings-toggle-title, .settings-toggle-desc, .settings-area-title, .settings-nav-item")) {
      if (!el.textContent.trim()) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (el.scrollWidth > el.clientWidth + 1) {
        clipped.push({ cls: el.className, text: el.textContent.trim(), sw: el.scrollWidth, cw: el.clientWidth });
      }
      if (r.right > panelRect.right + 1 || r.left < panelRect.left - 1) {
        clipped.push({ cls: el.className, text: el.textContent.trim(), outside: true });
      }
    }
    const sidebar = modal.querySelector(".settings-sidebar");
    const sidebarRect = sidebar.getBoundingClientRect();
    const sidebarClipped = [];
    for (const el of sidebar.querySelectorAll("button, .settings-sidebar-title, .settings-version-value, .settings-report-bug-label, .settings-nav-item")) {
      if (!el.textContent.trim()) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (el.scrollWidth > el.clientWidth + 1) {
        sidebarClipped.push({ cls: el.className, text: el.textContent.trim(), sw: el.scrollWidth, cw: el.clientWidth });
      }
      if (r.right > sidebarRect.right + 1 || r.left < sidebarRect.left - 1) {
        sidebarClipped.push({ cls: el.className, text: el.textContent.trim(), outside: true });
      }
    }
    return {
      title: modal.querySelector("#settings-area-title").textContent,
      height: rect.height,
      width: rect.width,
      top: rect.top,
      bottom: rect.bottom,
      viewportHeight: innerHeight,
      panelOverflowX: panel.scrollWidth - panel.clientWidth,
      panelOverflowY: panel.scrollHeight - panel.clientHeight,
      modalOverflowX: modal.scrollWidth - modal.clientWidth,
      clipped,
      sidebarClipped,
      tabs: Array.from(modal.querySelectorAll("[data-settings-area]")).map((tab) => ({
        id: tab.dataset.settingsArea,
        text: tab.textContent.trim(),
        selected: tab.getAttribute("aria-selected"),
        tabIndex: tab.tabIndex,
      })),
    };
  })()`;
}

test("settings dialog uses the two-column layout with fixed height, tiles, segments and capture cancellation", { timeout: 180000 }, async (t) => {
  const browserPath = findBrowser();
  if (!browserPath || typeof WebSocket !== "function") {
    t.skip("no Chromium/Edge browser (or WebSocket support) available for DOM test");
    return;
  }
  const server = await startServer();
  const { port: serverPort } = server.address();
  const browserPort = await freePort();
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), "macrit-settings-test-"));
  const browser = spawn(
    browserPath,
    [
      "--headless=new",
      "--disable-gpu",
      "--disable-extensions",
      "--disable-background-networking",
      "--no-first-run",
      "--no-default-browser-check",
      `--remote-debugging-port=${browserPort}`,
      `--user-data-dir=${userDir}`,
      "about:blank",
    ],
    { stdio: "ignore", windowsHide: true },
  );
  let cdp = null;
  try {
    const target = await waitForPageTarget(browserPort);
    cdp = await connectCdp(target.webSocketDebuggerUrl);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${serverPort}/__test.html#/device/keyboard` });
    await waitFor(cdp, `document.readyState === "complete" && Boolean(document.getElementById("open-settings"))`, "device screen");

    await openSettings(cdp, "Aparência");
    const initial = await evaluate(
      cdp,
      `(() => {
        const modal = document.querySelector(".settings-modal");
        const tiles = Array.from(modal.querySelectorAll("[data-theme-id]"));
        const names = tiles.map((tile) => tile.querySelector(".theme-name").textContent.trim());
        const rects = tiles.map((tile) => tile.getBoundingClientRect());
        const firstRowYs = new Set(rects.slice(0, 5).map((r) => Math.round(r.top)));
        const xPositions = new Set(rects.slice(0, 5).map((r) => Math.round(r.left)));
        return {
          tabs: Array.from(modal.querySelectorAll("[data-settings-area]")).map((t) => t.dataset.settingsArea),
          tabTexts: Array.from(modal.querySelectorAll("[data-settings-area]")).map((t) => t.textContent.trim()),
          themeCount: tiles.length,
          names,
          fiveColumns: firstRowYs.size === 1 && xPositions.size === 5,
          segments: Array.from(modal.querySelectorAll("[data-language-id]")).map((b) => b.textContent.trim()),
          activeTheme: tiles.find((tile) => tile.getAttribute("aria-pressed") === "true")?.dataset.themeId,
          activeLanguage: modal.querySelector('[data-language-id][aria-pressed="true"]')?.dataset.languageId,
          footerButtons: Array.from(modal.querySelectorAll(".modal-footer button")).map((b) => b.textContent.trim()),
          closeButtons: modal.querySelectorAll("[data-close-dialog]").length,
          closeHasText: Array.from(modal.querySelectorAll("[data-close-dialog]")).some((b) => b.textContent.trim()),
          hasSubtitle: Boolean(modal.querySelector(".modal-head, p")),
          sidebarBg: getComputedStyle(modal.querySelector(".settings-sidebar")).backgroundColor,
          modalBg: getComputedStyle(modal).backgroundColor,
          versionLink: Boolean(modal.querySelector("#settings-version-link")),
          versionText: modal.querySelector("#settings-version-link .settings-version-value")?.textContent.trim(),
          versionIcon: modal.querySelector("#settings-version-link .settings-version-icon")?.textContent.trim(),
          reportBug: Boolean(modal.querySelector("#settings-report-bug")),
          reportBugText: modal.querySelector("#settings-report-bug .settings-report-bug-label")?.textContent.trim(),
          reportBugSvg: modal.querySelectorAll("#settings-report-bug svg").length,
          versionDivider: Boolean(modal.querySelector(".settings-version-divider")),
          buyCoffee: Boolean(modal.querySelector("#settings-buy-coffee")),
          buyCoffeeText: modal.querySelector("#settings-buy-coffee .settings-coffee-label")?.textContent.trim(),
          buyCoffeeSvg: modal.querySelectorAll("#settings-buy-coffee svg").length,
          buyCoffeeTitle: modal.querySelector("#settings-buy-coffee")?.getAttribute("title"),
          buyCoffeeAboveVersion: (() => {
            const coffee = modal.querySelector("#settings-buy-coffee").getBoundingClientRect();
            const version = modal.querySelector("#settings-version-link").getBoundingClientRect();
            return coffee.bottom <= version.top + 1;
          })(),
          buyCoffeeFullWidth: (() => {
            const bar = modal.querySelector(".settings-version-bar").getBoundingClientRect();
            const coffee = modal.querySelector("#settings-buy-coffee").getBoundingClientRect();
            return Math.abs(coffee.left - bar.left) <= 1 && Math.abs(coffee.right - bar.right) <= 1;
          })(),
        };
      })()`,
    );
    assert.deepEqual(initial.tabs, ["appearance", "general", "shortcutSound"]);
    assert.deepEqual(initial.tabTexts, ["Aparência", "Geral", "Atalhos e sons"]);
    assert.equal(initial.themeCount, 15);
    assert.deepEqual(initial.names, [
      "Padrão", "Rubro-negro", "Brasa", "Madrugada", "Oceano",
      "Noite", "Floresta", "Deserto", "Celta", "Ana",
      "Pastel", "Rosa", "Pêssego", "Pistache", "Flashbang",
    ]);
    assert.equal(initial.fiveColumns, true, "theme tiles must form a 5-column grid");
    assert.deepEqual(initial.segments, ["Português", "Español", "English"]);
    assert.equal(initial.activeTheme, "default");
    assert.equal(initial.activeLanguage, "pt-BR");
    assert.deepEqual(initial.footerButtons, [], "footer close button must be gone");
    assert.equal(initial.closeButtons, 1);
    assert.equal(initial.closeHasText, false, "close button should be icon-only with aria-label");
    assert.equal(initial.versionLink, true);
    assert.equal(initial.versionText, "v1.0.10");
    assert.equal(initial.versionIcon, "open_in_new");
    assert.equal(initial.reportBug, true);
    assert.equal(initial.reportBugText, "Reportar um bug");
    assert.equal(initial.reportBugSvg, 1);
    assert.equal(initial.versionDivider, true);
    assert.equal(initial.buyCoffee, true);
    assert.equal(initial.buyCoffeeText, "Buy Me a Coffee");
    assert.equal(initial.buyCoffeeSvg, 1);
    assert.equal(initial.buyCoffeeTitle, "Apoie o Macrit");
    assert.equal(initial.buyCoffeeAboveVersion, true);
    assert.equal(initial.buyCoffeeFullWidth, true);
    await evaluate(cdp, `document.getElementById("settings-version-link").click()`);
    await evaluate(cdp, `document.getElementById("settings-report-bug").click()`);
    await evaluate(cdp, `document.getElementById("settings-buy-coffee").click()`);
    await delay(30);
    assert.deepEqual(
      await evaluate(cdp, `window.__openedUrls.slice()`),
      [
        "https://github.com/L4res/macrit/releases/tag/v1.0.10",
        "https://github.com/L4res/macrit/issues/new",
        "https://buymeacoffee.com/aleque",
      ],
    );
    const appearanceLayout = await evaluate(cdp, layoutSnapshot());
    assert.equal(appearanceLayout.panelOverflowX, 0);
    assert.equal(appearanceLayout.modalOverflowX, 0);
    assert.deepEqual(appearanceLayout.clipped, []);
    assert.deepEqual(appearanceLayout.sidebarClipped, []);
    const fixedHeight = appearanceLayout.height;

    // General area.
    await clickSelector(cdp, '[data-settings-area="general"]');
    await waitFor(cdp, `document.getElementById("settings-area-title").textContent === "Geral"`, "general area");
    const general = await evaluate(
      cdp,
      `(() => {
        const panel = document.querySelector('#settings-panel-general');
        return {
          visible: !panel.hidden,
          appearanceHidden: document.getElementById("settings-panel-appearance").hidden,
          toggles: panel.querySelectorAll("[data-setting-toggle]").length,
          texts: Array.from(panel.querySelectorAll(".settings-toggle-title")).map((e) => e.textContent.trim()),
          dataButton: panel.querySelector("#settings-open-data-folder")?.textContent.trim(),
          dataButtonLabel: panel.querySelector("#settings-open-data-folder")?.getAttribute("title"),
        };
      })()`,
    );
    assert.equal(general.visible, true);
    assert.equal(general.appearanceHidden, true);
    assert.equal(general.toggles, 3);
    assert.deepEqual(general.texts, ["Troca automática de perfis", "Abrir junto com o Windows", "Ir para a bandeja ao clicar em fechar", "Pasta de dados"]);
    assert.equal(general.dataButton, "Abrir");
    assert.equal(general.dataButtonLabel, "Pasta de dados");
    await clickSelector(cdp, '[data-setting-toggle="autoSwitchProfiles"]');
    await waitFor(
      cdp,
      `document.querySelector('[data-setting-toggle="autoSwitchProfiles"]')?.getAttribute("aria-checked") === "false"`,
      "automatic profile switching toggled off",
    );
    await clickSelector(cdp, '[data-setting-toggle="autoSwitchProfiles"]');
    await waitFor(
      cdp,
      `document.querySelector('[data-setting-toggle="autoSwitchProfiles"]')?.getAttribute("aria-checked") === "true"`,
      "automatic profile switching toggled on",
    );
    const generalLayout = await evaluate(cdp, layoutSnapshot());
    assert.ok(Math.abs(generalLayout.height - fixedHeight) < 0.5, "height must not jump between areas");
    assert.equal(generalLayout.panelOverflowX, 0);
    assert.deepEqual(generalLayout.clipped, []);

    // Atalhos e sons area.
    await clickSelector(cdp, '[data-settings-area="shortcutSound"]');
    await waitFor(cdp, `document.getElementById("settings-area-title").textContent === "Atalhos e sons"`, "shortcut/sound area");
    const shortcutSound = await evaluate(
      cdp,
      `(() => {
        const panel = document.querySelector('#settings-panel-shortcutSound');
        const reset = panel.querySelector("#pause-shortcut-reset");
        const testButtons = Array.from(panel.querySelectorAll('[id$="-test"]'));
        return {
          keycaps: Array.from(panel.querySelectorAll("#pause-shortcut-value .shortcut-keycap")).map((e) => e.textContent.trim()),
          recordingKeycaps: Array.from(panel.querySelectorAll("#recording-shortcut-value .shortcut-keycap")).map((e) => e.textContent.trim()),
          recordingResetHidden: panel.querySelector("#recording-shortcut-reset").hidden,
          shortcutsTitle: panel.querySelector("#settings-shortcuts-section .settings-block-title").textContent.trim(),
          resetHidden: reset.hidden,
          soundSectionTitle: panel.querySelector("#settings-sound-section .settings-block-title").textContent.trim(),
          lineTitles: Array.from(panel.querySelectorAll(".settings-sound-line .settings-toggle-title")).map((e) => e.textContent.trim()),
          testIcons: testButtons.map((b) => b.querySelectorAll("svg").length),
          testTexts: testButtons.map((b) => b.textContent.trim()),
          lineCount: panel.querySelectorAll(".settings-sound-line").length,
        };
      })()`,
    );
    assert.deepEqual(shortcutSound.keycaps, ["Ctrl", "Shift", "M"]);
    assert.deepEqual(shortcutSound.recordingKeycaps, ["Ctrl", "Shift", "G"]);
    assert.equal(shortcutSound.recordingResetHidden, true, "reset only shows when shortcut is not default");
    assert.equal(shortcutSound.shortcutsTitle, "Atalhos");
    assert.equal(shortcutSound.resetHidden, true, "reset only shows when shortcut is not default");
    assert.equal(shortcutSound.soundSectionTitle, "Sons");
    assert.deepEqual(shortcutSound.lineTitles, ["Pausar e retomar", "Ativar macro", "Trocar perfil", "Gravação"]);
    assert.equal(shortcutSound.lineCount, 4);
    assert.deepEqual(shortcutSound.testIcons, [1, 1, 1, 1]);
    assert.deepEqual(shortcutSound.testTexts, ["", "", "", ""]);
    const shortcutLayout = await evaluate(cdp, layoutSnapshot());
    assert.ok(Math.abs(shortcutLayout.height - fixedHeight) < 0.5, "height must not jump between areas");
    assert.equal(shortcutLayout.panelOverflowX, 0);
    assert.deepEqual(shortcutLayout.clipped, []);

    // Keyboard navigation in the sidebar.
    await evaluate(cdp, `document.querySelector('[data-settings-area="shortcutSound"]').focus()`);
    await pressKey(cdp, "ArrowDown", "ArrowDown", 40);
    await waitFor(cdp, `document.getElementById("settings-area-title").textContent === "Aparência"`, "arrow wrap to appearance");
    assert.equal(await evaluate(cdp, `document.activeElement?.dataset.settingsArea`), "appearance");
    await pressKey(cdp, "End", "End", 35);
    await waitFor(cdp, `document.getElementById("settings-area-title").textContent === "Atalhos e sons"`, "End to last area");
    await pressKey(cdp, "Home", "Home", 36);
    await waitFor(cdp, `document.getElementById("settings-area-title").textContent === "Aparência"`, "Home to first area");
    const tabState = await evaluate(
      cdp,
      `Array.from(document.querySelectorAll("[data-settings-area]")).map((t) => [t.dataset.settingsArea, t.getAttribute("aria-selected"), t.tabIndex])`,
    );
    assert.deepEqual(tabState, [
      ["appearance", "true", 0],
      ["general", "false", -1],
      ["shortcutSound", "false", -1],
    ]);

    // Esc closes when not capturing.
    await pressKey(cdp, "Escape", "Escape", 27);
    await waitFor(cdp, `!document.querySelector(".settings-modal")`, "modal closed by Esc");

    // Language switching: reopened dialog starts in Aparência with endonyms kept.
    await openSettings(cdp, "Aparência");
    await evaluate(cdp, `document.querySelector('[data-language-id="en"]').click()`);
    await waitFor(cdp, `document.querySelector("#settings-area-title")?.textContent === "Appearance"`, "settings reopened in English");
    const english = await evaluate(
      cdp,
      `({
        tabs: Array.from(document.querySelectorAll("[data-settings-area]")).map((t) => t.textContent.trim()),
        segments: Array.from(document.querySelectorAll("[data-language-id]")).map((b) => b.textContent.trim()),
        activeArea: document.querySelector('[data-settings-area][aria-selected="true"]')?.dataset.settingsArea,
        reportBug: document.querySelector("#settings-report-bug .settings-report-bug-label")?.textContent.trim(),
        buyCoffeeText: document.querySelector("#settings-buy-coffee .settings-coffee-label")?.textContent.trim(),
        buyCoffeeTitle: document.querySelector("#settings-buy-coffee")?.getAttribute("title"),
      })`,
    );
    assert.deepEqual(english.tabs, ["Appearance", "General", "Shortcuts and sounds"]);
    assert.equal(english.reportBug, "Report a bug");
    assert.equal(english.buyCoffeeText, "Buy Me a Coffee");
    assert.equal(english.buyCoffeeTitle, "Support Macrit");
    assert.deepEqual(english.segments, ["Português", "Español", "English"]);
    assert.equal(english.activeArea, "appearance");
    const cleanByArea = async (titles) => {
      for (const [areaId, title] of Object.entries(titles)) {
        await clickSelector(cdp, `[data-settings-area="${areaId}"]`);
        await waitFor(cdp, `document.getElementById("settings-area-title").textContent === ${JSON.stringify(title)}`, `area ${areaId} (${title})`);
        const snap = await evaluate(cdp, layoutSnapshot());
        assert.ok(Math.abs(snap.height - fixedHeight) < 0.5, `${title}: height must stay fixed`);
        assert.equal(snap.panelOverflowX, 0, `${title}: horizontal overflow`);
        assert.deepEqual(snap.clipped, [], `${title}: clipped text or controls`);
        assert.deepEqual(snap.sidebarClipped, [], `${title}: clipped sidebar text or controls`);
      }
    };
    await delay(400);
    await cleanByArea({ appearance: "Appearance", general: "General", shortcutSound: "Shortcuts and sounds" });
    await evaluate(cdp, `document.querySelector('[data-language-id="es"]').click()`);
    await waitFor(cdp, `document.querySelector("#settings-area-title")?.textContent === "Apariencia"`, "settings reopened in Spanish");
    const spanish = await evaluate(
      cdp,
      `({
        tabs: Array.from(document.querySelectorAll("[data-settings-area]")).map((t) => t.textContent.trim()),
        segments: Array.from(document.querySelectorAll("[data-language-id]")).map((b) => b.textContent.trim()),
        reportBug: document.querySelector("#settings-report-bug .settings-report-bug-label")?.textContent.trim(),
        buyCoffeeText: document.querySelector("#settings-buy-coffee .settings-coffee-label")?.textContent.trim(),
        buyCoffeeTitle: document.querySelector("#settings-buy-coffee")?.getAttribute("title"),
      })`,
    );
    assert.deepEqual(spanish.tabs, ["Apariencia", "General", "Atajos y sonidos"]);
    assert.equal(spanish.reportBug, "Reportar un error");
    assert.equal(spanish.buyCoffeeText, "Buy Me a Coffee");
    assert.equal(spanish.buyCoffeeTitle, "Apoya a Macrit");
    await delay(400);
    await cleanByArea({ appearance: "Apariencia", general: "General", shortcutSound: "Atajos y sonidos" });
    await evaluate(cdp, `document.querySelector('[data-language-id="pt-BR"]').click()`);
    await waitFor(cdp, `document.querySelector("#settings-area-title")?.textContent === "Aparência"`, "settings back in Portuguese");
    await delay(400);
    await cleanByArea({ appearance: "Aparência", general: "Geral", shortcutSound: "Atalhos e sons" });

    // Every theme tile applies the theme and keeps the modal stable.
    const themeIds = await evaluate(cdp, `Array.from(document.querySelectorAll("[data-theme-id]")).map((t) => t.dataset.themeId)`);
    for (const themeId of themeIds) {
      await evaluate(cdp, `document.querySelector('[data-theme-id="${themeId}"]').click()`);
      await waitFor(
        cdp,
        `document.documentElement.dataset.theme === ${JSON.stringify(themeId)} && document.querySelector('[data-theme-id="${themeId}"]').getAttribute("aria-pressed") === "true"`,
        `theme ${themeId}`,
      );
      const state = await evaluate(
        cdp,
        `(() => {
          const tile = document.querySelector('[data-theme-id=${JSON.stringify(themeId)}]');
          const swatch = tile.querySelector(".settings-theme-swatch");
          const bar = tile.querySelector(".settings-theme-swatch-bar");
          const css = getComputedStyle(swatch);
          const probe = document.createElement("span");
          probe.style.cssText = "position:absolute;visibility:hidden;background:var(--background);color:var(--primary)";
          swatch.appendChild(probe);
          const probeStyle = getComputedStyle(probe);
          const expectedBg = probeStyle.backgroundColor;
          const expectedPrimary = probeStyle.color;
          probe.remove();
          return {
            activeTiles: document.querySelectorAll("[data-theme-id].active").length,
            pressed: document.querySelectorAll('[data-theme-id][aria-pressed="true"]').length,
            swatchBg: css.backgroundColor,
            swatchBorder: css.borderTopColor,
            barBg: getComputedStyle(bar).backgroundColor,
            expectedBg,
            expectedPrimary,
            panelOverflowX: document.querySelector(".settings-panel").scrollWidth - document.querySelector(".settings-panel").clientWidth,
          };
        })()`,
      );
      assert.equal(state.activeTiles, 1, `${themeId}: one active tile`);
      assert.equal(state.pressed, 1, `${themeId}: one pressed tile`);
      assert.equal(state.swatchBg, state.expectedBg, `${themeId}: swatch background uses theme background`);
      assert.equal(state.barBg, state.expectedPrimary, `${themeId}: swatch bar uses theme primary`);
      assert.equal(state.panelOverflowX, 0, `${themeId}: no horizontal overflow`);
    }
    const afterThemes = await evaluate(cdp, layoutSnapshot());
    assert.ok(Math.abs(afterThemes.height - fixedHeight) < 0.5, "height must stay fixed across themes");
    assert.deepEqual(afterThemes.clipped, []);
    assert.deepEqual(afterThemes.sidebarClipped, []);

    // Shortcut capture: Esc alone cancels capture and keeps the dialog, switching area cancels too.
    await clickSelector(cdp, '[data-settings-area="shortcutSound"]');
    await waitFor(cdp, `document.getElementById("settings-area-title").textContent === "Atalhos e sons"`, "shortcut area for capture");
    await clickSelector(cdp, "#pause-shortcut-change");
    await waitFor(cdp, `document.getElementById("pause-shortcut-value").classList.contains("is-capturing")`, "capture active");
    await pressKey(cdp, "Escape", "Escape", 27);
    await waitFor(cdp, `!document.getElementById("pause-shortcut-value")?.classList.contains("is-capturing")`, "capture cancelled by Esc");
    assert.equal(await evaluate(cdp, `Boolean(document.querySelector(".settings-modal"))`), true, "Esc during capture must not close the dialog");
    assert.equal(await evaluate(cdp, `document.getElementById("settings-area-title").textContent`), "Atalhos e sons");
    await clickSelector(cdp, "#pause-shortcut-change");
    await waitFor(cdp, `document.getElementById("pause-shortcut-value").classList.contains("is-capturing")`, "capture active again");
    await clickSelector(cdp, '[data-settings-area="general"]');
    await waitFor(cdp, `document.getElementById("settings-area-title").textContent === "Geral"`, "area switched during capture");
    await waitFor(cdp, `!document.getElementById("pause-shortcut-value") || !document.getElementById("pause-shortcut-value").classList.contains("is-capturing")`, "capture cancelled on area switch");
    assert.equal(await evaluate(cdp, `Boolean(document.querySelector(".settings-modal"))`), true);

    // Narrow layout stacks the sidebar on top without horizontal overflow.
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 620, height: 760, deviceScaleFactor: 1, mobile: false });
    await delay(150);
    const narrow = await evaluate(
      cdp,
      `(() => {
        const modal = document.querySelector(".settings-modal");
        const layout = modal.querySelector(".settings-layout");
        const sidebar = modal.querySelector(".settings-sidebar");
        const main = modal.querySelector(".settings-main");
        const mr = modal.getBoundingClientRect();
        const sr = sidebar.getBoundingClientRect();
        const mainR = main.getBoundingClientRect();
        return {
          direction: getComputedStyle(layout).flexDirection,
          sidebarTop: sr.top,
          mainTop: mainR.top,
          sidebarWidth: sr.width,
          modalOverflowX: modal.scrollWidth - modal.clientWidth,
          insideViewport: mr.left >= 0 && mr.right <= innerWidth && mr.top >= 0 && mr.bottom <= innerHeight,
        };
      })()`,
    );
    assert.equal(narrow.direction, "column");
    assert.ok(narrow.mainTop >= narrow.sidebarTop + 20, "menu should sit above the content");
    assert.equal(narrow.modalOverflowX, 0);
    assert.equal(narrow.insideViewport, true);

    // Very small window: both version halves stay visible and unclipped.
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 380, height: 640, deviceScaleFactor: 1, mobile: false });
    await delay(150);
    const tiny = await evaluate(
      cdp,
      `(() => {
        const modal = document.querySelector(".settings-modal");
        const sidebar = modal.querySelector(".settings-sidebar");
        const bar = modal.querySelector(".settings-version-bar");
        const buttons = Array.from(bar.querySelectorAll("button"));
        const sr = sidebar.getBoundingClientRect();
        const br = bar.getBoundingClientRect();
        const mr = modal.getBoundingClientRect();
        return {
          modalOverflowX: modal.scrollWidth - modal.clientWidth,
          sidebarOverflowX: sidebar.scrollWidth - sidebar.clientWidth,
          barInsideSidebar: br.left >= sr.left - 1 && br.right <= sr.right + 1,
          buttons: buttons.map((button) => {
            const r = button.getBoundingClientRect();
            return {
              text: button.querySelector(".settings-coffee-label, .settings-version-value, .settings-report-bug-label")?.textContent.trim(),
              clipped: button.scrollWidth > button.clientWidth + 1,
              inside: r.left >= br.left - 1 && r.right <= br.right + 1,
            };
          }),
          insideViewport: mr.left >= 0 && mr.right <= innerWidth && mr.top >= 0 && mr.bottom <= innerHeight,
        };
      })()`,
    );
    assert.equal(tiny.modalOverflowX, 0);
    assert.equal(tiny.sidebarOverflowX, 0);
    assert.equal(tiny.barInsideSidebar, true);
    assert.equal(tiny.insideViewport, true);
    assert.deepEqual(tiny.buttons, [
      { text: "Buy Me a Coffee", clipped: false, inside: true },
      { text: "v1.0.10", clipped: false, inside: true },
      { text: "Reportar um bug", clipped: false, inside: true },
    ]);
  } finally {
    if (cdp) {
      try {
        await cdp.send("Browser.close");
      } catch {
        /* ignore */
      }
      cdp.close();
    }
    browser.kill();
    server.close();
    await delay(150);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        fs.rmSync(userDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
        break;
      } catch {
        await delay(150);
      }
    }
  }
});
