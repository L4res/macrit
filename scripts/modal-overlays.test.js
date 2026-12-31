/*
 * Headless regression tests for overlay layering with native modal dialogs:
 * toasts stay visible in the top layer above a modal/settings dialog, menus
 * close cleanly when a dialog opens and keep working afterwards, and controls
 * with tooltips remain visible and clickable inside the dialog.
 *
 * Skips when no Chromium/Edge executable or WebSocket support is available.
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
    soundVolume: 50,
    soundLastVolume: 50,
    macroSoundVolume: 50,
    macroSoundLastVolume: 50,
    profileSoundVolume: 50,
    profileSoundLastVolume: 50,
    pauseShortcut: { ctrl: true, alt: false, shift: true, key: "KeyM" },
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
    if (command === "get_app_version") return "1.0.14";
    if (command === "check_for_update") return null;
    if (command === "set_ui_language" || command === "set_pause_shortcut_focus" || command === "open_data_folder") return null;
    if (command === "set_settings") {
      return { closeToTray: Boolean(args.closeToTray), startWithWindows: Boolean(args.startWithWindows), autoSwitchProfiles: args.autoSwitchProfiles !== false };
    }
    if (command === "set_sound_settings" || command === "test_sound") return null;
    if (command === "pause_hotkey_status") return { failed: false, shortcut: null, error: null };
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
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      if (await evaluate(cdp, expression)) return;
    } catch (error) {
      lastError = error;
    }
    await delay(30);
  }
  throw new Error(`timed out waiting for ${label}${lastError ? ` (${lastError.message})` : ""}`);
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

async function pressEscape(cdp) {
  const base = { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 };
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", ...base });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
}

function hitTestExpression(selector) {
  return `(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      insideViewport: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
      size: r.width > 0 && r.height > 0,
      hitInside: Boolean(hit && (hit === el || el.contains(hit))),
      hitTag: hit ? hit.tagName : null,
      hitClass: hit ? String(hit.className || "") : "",
    };
  })()`;
}

test("toasts, tooltips and menus stay usable with modal dialogs open", { timeout: 180000 }, async (t) => {
  const browserPath = findBrowser();
  if (!browserPath || typeof WebSocket !== "function") {
    t.skip("no Chromium/Edge browser (or WebSocket support) available for DOM test");
    return;
  }
  const server = await startServer();
  const { port } = server.address();
  const browserPort = await freePort();
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), "macrit-overlays-test-"));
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
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${port}/__test.html` });
    await waitFor(cdp, `document.readyState === "complete" && Boolean(document.getElementById("home-screen"))`, "home screen");

    // Open Settings (native modal) and check tooltip-bearing controls inside.
    await clickSelector(cdp, "#open-settings");
    await waitFor(cdp, `Boolean(document.querySelector("#modal-root dialog.settings-modal, #modal-root dialog .settings-modal"))`, "settings dialog");
    const settingsDialog = await evaluate(
      cdp,
      `(() => {
        const dialog = document.querySelector("#modal-root dialog.modal-backdrop");
        const close = dialog && dialog.querySelector(".modal-close");
        const version = dialog && dialog.querySelector("#settings-version-link");
        return {
          open: Boolean(dialog && dialog.open && dialog.matches(":modal")),
          closeTitle: close ? close.getAttribute("title") : "",
          versionTitle: version ? version.getAttribute("title") : "",
        };
      })()`,
    );
    assert.equal(settingsDialog.open, true);
    assert.ok(settingsDialog.closeTitle, "close button must keep its title tooltip");
    assert.ok(settingsDialog.versionTitle, "version link must keep its title tooltip");

    const closeHit = await evaluate(cdp, hitTestExpression("#modal-root .modal-close"));
    assert.equal(closeHit.insideViewport, true);
    assert.equal(closeHit.size, true);
    assert.equal(closeHit.hitInside, true, "close button with tooltip must be clickable while modal is open");

    const versionHit = await evaluate(cdp, hitTestExpression("#settings-version-link"));
    assert.equal(versionHit.insideViewport, true);
    assert.equal(versionHit.size, true);
    assert.equal(versionHit.hitInside, true, "version link with tooltip must be clickable while modal is open");

    // Theme tile click shows a toast while Settings stays open.
    await clickSelector(cdp, '[data-theme-id="oceano"]');
    await waitFor(cdp, `document.querySelectorAll("#toast-root .toast").length === 1`, "first toast");
    await waitFor(
      cdp,
      `(() => {
        const toast = document.querySelector("#toast-root .toast");
        return Boolean(toast) && getComputedStyle(toast).opacity === "1";
      })()`,
      "toast fade-in finished",
    );
    const firstToast = await evaluate(
      cdp,
      `(() => {
        const root = document.getElementById("toast-root");
        const toast = root.querySelector(".toast");
        const rr = root.getBoundingClientRect();
        const tr = toast.getBoundingClientRect();
        const cs = getComputedStyle(root);
        return {
          popoverAttr: root.hasAttribute("popover"),
          popoverOpen: root.matches(":popover-open"),
          display: cs.display,
          position: cs.position,
          rootInsideViewport: rr.left >= 0 && rr.top >= 0 && rr.right <= innerWidth && rr.bottom <= innerHeight,
          toastVisible: tr.width > 0 && tr.height > 0 && getComputedStyle(toast).opacity !== "0",
          toastInsideViewport: tr.left >= 0 && tr.top >= 0 && tr.right <= innerWidth && tr.bottom <= innerHeight,
          text: toast.textContent.trim(),
        };
      })()`,
    );
    assert.equal(firstToast.popoverAttr, true, "toast root must use the popover top layer");
    assert.equal(firstToast.popoverOpen, true, "toast stack must be open in the top layer above the dialog");
    assert.equal(firstToast.display, "flex");
    assert.equal(firstToast.position, "fixed");
    assert.equal(firstToast.rootInsideViewport, true);
    assert.equal(firstToast.toastVisible, true, "toast must stay visible with Settings open");
    assert.equal(firstToast.toastInsideViewport, true);
    assert.ok(firstToast.text.length > 0);

    // A second action keeps stacking new toasts above the still-open modal.
    await clickSelector(cdp, '[data-theme-id="floresta"]');
    await waitFor(cdp, `document.querySelectorAll("#toast-root .toast").length === 2`, "second toast");
    assert.equal(
      await evaluate(cdp, `document.getElementById("toast-root").matches(":popover-open")`),
      true,
      "toast stack must stay in the top layer after new toasts",
    );
    // Dialog buttons still receive clicks with toasts present.
    await clickSelector(cdp, "#settings-version-link");
    await waitFor(cdp, `window.__openedUrls.length === 1`, "version link click with toasts");
    assert.match(await evaluate(cdp, `window.__openedUrls[0]`), /\/releases\/tag\/v1\.0\.14$/);

    // Close Settings with Esc while the toasts are still alive, then reopen it:
    // existing toasts must be raised above the newly opened dialog.
    await pressEscape(cdp);
    await waitFor(cdp, `!document.querySelector("#modal-root dialog")`, "settings closed by Esc");
    assert.equal(await evaluate(cdp, `document.querySelectorAll("#toast-root .toast").length >= 1`), true);
    await clickSelector(cdp, "#open-settings");
    await waitFor(cdp, `Boolean(document.querySelector("#modal-root dialog[open]"))`, "settings reopened");
    const toastAfterReopen = await evaluate(
      cdp,
      `(() => {
        const root = document.getElementById("toast-root");
        return {
          open: root.matches(":popover-open"),
          display: getComputedStyle(root).display,
          count: root.querySelectorAll(".toast").length,
        };
      })()`,
    );
    assert.equal(toastAfterReopen.open, true, "existing toast stack must move above the reopened modal");
    assert.equal(toastAfterReopen.display, "flex");
    assert.ok(toastAfterReopen.count >= 1);
    await pressEscape(cdp);
    await waitFor(cdp, `!document.querySelector("#modal-root dialog")`, "settings closed again");

    // Open the profile menu, then open a dialog from it: the menu must not
    // remain stuck behind the modal and must work again after closing it.
    await clickSelector(cdp, "#profile-menu-btn");
    await waitFor(cdp, `document.getElementById("profile-menu").hidden === false`, "profile menu open");
    const menuHit = await evaluate(cdp, hitTestExpression("#profile-menu [data-open-profile]"));
    assert.equal(menuHit.insideViewport, true);
    assert.equal(menuHit.size, true);
    assert.equal(menuHit.hitInside, true, "menu item must be clickable before opening a dialog");
    await clickSelector(cdp, "#profile-menu [data-open-profile]");
    await waitFor(cdp, `Boolean(document.querySelector("#modal-root dialog[open] #new-profile-name"))`, "create profile dialog");
    const menuAfterModal = await evaluate(
      cdp,
      `({
        hidden: document.getElementById("profile-menu").hidden,
        visibleMenus: document.querySelectorAll(".menu:not([hidden])").length,
        expanded: document.getElementById("profile-menu-btn").getAttribute("aria-expanded"),
      })`,
    );
    assert.equal(menuAfterModal.hidden, true, "menu must close when a modal opens instead of staying behind it");
    assert.equal(menuAfterModal.visibleMenus, 0);
    assert.equal(menuAfterModal.expanded, "false");
    const fieldHit = await evaluate(cdp, hitTestExpression("#new-profile-name"));
    assert.equal(fieldHit.hitInside, true, "dialog input must remain above everything and clickable");
    await pressEscape(cdp);
    await waitFor(cdp, `!document.querySelector("#modal-root dialog")`, "profile dialog closed");
    await clickSelector(cdp, "#profile-menu-btn");
    await waitFor(cdp, `document.getElementById("profile-menu").hidden === false`, "profile menu reopened");
    const reopenedMenuHit = await evaluate(cdp, hitTestExpression("#profile-menu [data-open-profile]"));
    assert.equal(reopenedMenuHit.hitInside, true, "menu must remain clickable after closing the modal");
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
    await delay(300);
    try {
      fs.rmSync(userDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    } catch {
      /* the browser may still be releasing files in its temporary profile */
    }
  }
});
