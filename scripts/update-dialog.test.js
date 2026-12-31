/*
 * Headless regression tests for the update popup and modal top layer.
 *
 * The real frontend runs in headless Chromium/Edge with the Tauri API mocked
 * and a fake update result. Covers the popup appearing before / during /
 * after the home render, deferral while a view transition is active, the 1s
 * transition timeout, the modal never starting a transition, all close paths
 * (buttons, X, Esc), repeated cycles and 125%/150% scaling.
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
  const params = new URLSearchParams(location.search);
  const updateMode = params.get("update") || "none";
  const updateDelay = Number(params.get("delay") || 60);
  const transitionMode = params.get("transition") || "real";
  const fakeUpdate = {
    currentVersion: "1.0.10",
    version: "1.0.11",
    notes: "Notas de teste da atualiza\\u00e7\\u00e3o.",
  };

  window.__vtCalls = 0;
  window.__vtSkipped = 0;
  window.__vtActive = 0;
  window.__vtFinished = 0;
  window.__resolveUpdate = null;

  const originalStartViewTransition = document.startViewTransition
    ? document.startViewTransition.bind(document)
    : null;
  if (transitionMode === "stuck") {
    document.startViewTransition = (callback) => {
      window.__vtCalls += 1;
      window.__vtActive += 1;
      const updateCallbackDone = Promise.resolve().then(() => callback());
      let resolveFinished;
      const finished = new Promise((resolve) => {
        resolveFinished = resolve;
      });
      let skipped = false;
      return {
        updateCallbackDone,
        ready: updateCallbackDone,
        finished,
        skipTransition() {
          if (skipped) return;
          skipped = true;
          window.__vtSkipped += 1;
          window.__vtActive -= 1;
          resolveFinished();
        },
      };
    };
  } else if (originalStartViewTransition) {
    document.startViewTransition = (callback) => {
      window.__vtCalls += 1;
      window.__vtActive += 1;
      const transition = originalStartViewTransition(callback);
      if (transition && transition.finished) {
        transition.finished.then(
          () => {
            window.__vtActive -= 1;
            window.__vtFinished += 1;
          },
          () => {
            window.__vtActive -= 1;
            window.__vtFinished += 1;
          },
        );
      }
      return transition;
    };
  }

  async function invoke(command, args = {}) {
    if (command === "get_state") return clone(state);
    if (command === "get_app_version") return "1.0.10";
    if (command === "check_for_update") {
      if (updateMode === "immediate") return clone(fakeUpdate);
      if (updateMode === "delay") {
        return new Promise((resolve) => setTimeout(() => resolve(clone(fakeUpdate)), updateDelay));
      }
      if (updateMode === "manual") {
        return new Promise((resolve) => {
          window.__resolveUpdate = () => resolve(clone(fakeUpdate));
        });
      }
      return null;
    }
    if (command === "set_ui_language") return null;
    if (command === "set_settings") {
      return { closeToTray: Boolean(args.closeToTray), startWithWindows: Boolean(args.startWithWindows), autoSwitchProfiles: args.autoSwitchProfiles !== false };
    }
    if (command === "pause_hotkey_status") return { failed: false, shortcut: null, error: null };
    if (command === "set_pause_shortcut_focus" || command === "open_data_folder") return null;
    if (command === "install_update") return null;
    throw new Error("unhandled test command: " + command);
  }

  window.__TAURI__ = {
    core: { invoke },
    event: { listen() { return Promise.resolve(() => {}); } },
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

async function pressEscape(cdp) {
  const base = { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 };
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

function serverUrl(port, query) {
  return `http://127.0.0.1:${port}/__test.html?${query}`;
}

async function navigate(cdp, url) {
  await cdp.send("Page.navigate", { url });
  const search = new URL(url).search;
  await waitFor(
    cdp,
    `location.search === ${JSON.stringify(search)} && document.readyState === "complete" && Boolean(document.getElementById("home-screen"))`,
    `home screen for ${url}`,
  );
}

async function assertUpdateDialogOnTop(cdp) {
  const info = await evaluate(
    cdp,
    `(() => {
      const dialog = document.querySelector("#modal-root dialog.modal-backdrop");
      const modal = dialog && dialog.querySelector(".modal.update-dialog, .modal");
      const later = dialog && dialog.querySelector("[data-update-later]");
      if (!dialog || !modal || !later) return { present: false };
      const dr = dialog.getBoundingClientRect();
      const mr = modal.getBoundingClientRect();
      const br = later.getBoundingClientRect();
      const hit = document.elementFromPoint(br.left + br.width / 2, br.top + br.height / 2);
      const card = document.querySelector(".device-card");
      const cardRect = card && card.getBoundingClientRect();
      const cardHit = cardRect
        ? document.elementFromPoint(cardRect.left + cardRect.width / 2, cardRect.top + cardRect.height / 2)
        : null;
      return {
        present: true,
        tag: dialog.tagName,
        open: dialog.open,
        modalPseudo: dialog.matches(":modal"),
        dialogCoversViewport: dr.left <= 0 && dr.top <= 0 && dr.right >= innerWidth && dr.bottom >= innerHeight,
        modalInsideViewport: mr.left >= 0 && mr.top >= 0 && mr.right <= innerWidth && mr.bottom <= innerHeight,
        laterInsideViewport: br.left >= 0 && br.top >= 0 && br.right <= innerWidth && br.bottom <= innerHeight,
        hitInsideDialog: Boolean(hit && hit.closest("dialog.modal-backdrop")),
        hitIsLater: Boolean(hit && (hit === later || later.contains(hit))),
        cardHitNotCard: Boolean(cardHit && !cardHit.closest(".device-card")),
        activeWithinDialog: Boolean(document.activeElement && dialog.contains(document.activeElement)),
      };
    })()`,
  );
  assert.equal(info.present, true, "update dialog should be mounted");
  assert.equal(info.tag, "DIALOG", "update popup must be a native <dialog>");
  assert.equal(info.open, true, "native dialog should be open");
  assert.equal(info.modalPseudo, true, "dialog should be in the browser top layer (:modal)");
  assert.equal(info.dialogCoversViewport, true, "dialog layer should cover the viewport");
  assert.equal(info.modalInsideViewport, true, "update modal should stay inside the viewport");
  assert.equal(info.laterInsideViewport, true, "Later button should stay inside the viewport");
  assert.equal(info.hitInsideDialog, true, "the Later button must be the topmost hit target");
  assert.equal(info.hitIsLater, true, "the Later button must be directly clickable");
  assert.equal(info.cardHitNotCard, true, "home cards must not intercept clicks while the dialog is open");
  return info;
}

async function waitForUpdateDialogClosed(cdp) {
  await waitFor(
    cdp,
    `!document.querySelector("#modal-root dialog") && !document.querySelector("#modal-root .modal")`,
    "update dialog closed",
  );
}

test("update dialog uses native <dialog>, waits for home/transition and survives stuck transitions at 100%/125%/150%", { timeout: 180000 }, async (t) => {
  const browserPath = findBrowser();
  if (!browserPath || typeof WebSocket !== "function") {
    t.skip("no Chromium/Edge browser (or WebSocket support) available for DOM test");
    return;
  }
  const server = await startServer();
  const { port } = server.address();
  const browserPort = await freePort();
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), "macrit-update-test-"));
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

    const zooms = [
      { label: "100%", width: 1280, height: 800, dsf: 1 },
      { label: "125%", width: 1152, height: 656, dsf: 1.25 },
      { label: "150%", width: 960, height: 547, dsf: 1.5 },
    ];

    // Immediate update (arrives before/at the first paint) and delayed update
    // (after the home mounted), repeated cycles, each close path and zoom.
    let cycle = 0;
    for (const zoom of zooms) {
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: zoom.width,
        height: zoom.height,
        deviceScaleFactor: zoom.dsf,
        mobile: false,
      });
      for (const mode of ["immediate", "delay"]) {
        for (const close of ["later", "x", "escape"]) {
          cycle += 1;
          const query = `update=${mode}&delay=45&transition=real&cycle=${cycle}`;
          await navigate(cdp, serverUrl(port, query));
          await waitFor(cdp, `Boolean(document.querySelector("#modal-root dialog [data-update-later]"))`, `update dialog (${zoom.label}, ${mode}, ${close})`);
          await assertUpdateDialogOnTop(cdp);
          if (close === "later") {
            await clickSelector(cdp, "[data-update-later]");
          } else if (close === "x") {
            await clickSelector(cdp, "#modal-root .modal-close");
          } else {
            await pressEscape(cdp);
          }
          await waitForUpdateDialogClosed(cdp);
          // Reopen the home check: the transition still works after closing.
          const callsBefore = await evaluate(cdp, `window.__vtCalls`);
          await evaluate(cdp, `window.dispatchEvent(new HashChangeEvent("hashchange"))`);
          await waitFor(cdp, `window.__vtCalls >= ${callsBefore + 1}`, "hashchange transition after close");
        }
      }
    }

    // Update arrives while a real view transition is running: the popup waits
    // until the transition finishes before opening, then stays clickable.
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await navigate(cdp, serverUrl(port, "update=manual&transition=real&during=1"));
    await waitFor(cdp, `typeof window.__resolveUpdate === "function"`, "manual update resolver");
    const beforeDuring = await evaluate(
      cdp,
      `(() => {
        window.dispatchEvent(new HashChangeEvent("hashchange"));
        const active = window.__vtActive;
        window.__resolveUpdate();
        return { active, calls: window.__vtCalls };
      })()`,
    );
    assert.equal(beforeDuring.calls, 1, "hashchange should start a real view transition");
    assert.equal(beforeDuring.active, 1, "transition should be active when the update resolves");
    await delay(25);
    const during = await evaluate(
      cdp,
      `({ dialog: Boolean(document.querySelector("#modal-root dialog")), active: window.__vtActive })`,
    );
    assert.equal(during.dialog, false, "update dialog must not open during the view transition");
    await waitFor(cdp, `Boolean(document.querySelector("#modal-root dialog [data-update-later]"))`, "deferred update dialog");
    assert.equal(await evaluate(cdp, `window.__vtActive`), 0, "transition must be finished before the dialog opens");
    await assertUpdateDialogOnTop(cdp);
    await clickSelector(cdp, "[data-update-later]");
    await waitForUpdateDialogClosed(cdp);

    // A transition that never finishes must be forcefully skipped within 1s
    // so the pending update can appear and the UI never stays blocked.
    await navigate(cdp, serverUrl(port, "update=manual&transition=stuck&stuck=1"));
    await waitFor(cdp, `typeof window.__resolveUpdate === "function"`, "manual update resolver (stuck)");
    const stuckStart = Date.now();
    await evaluate(
      cdp,
      `(() => {
        window.dispatchEvent(new HashChangeEvent("hashchange"));
        window.__resolveUpdate();
      })()`,
    );
    assert.equal(await evaluate(cdp, `window.__vtCalls`), 1);
    await delay(300);
    assert.equal(await evaluate(cdp, `window.__vtSkipped`), 0, "transition should still be waiting before 1s");
    assert.equal(await evaluate(cdp, `Boolean(document.querySelector("#modal-root dialog"))`), false);
    await waitFor(cdp, `Boolean(document.querySelector("#modal-root dialog [data-update-later]"))`, "dialog after stuck transition timeout", 4000);
    const stuckElapsed = Date.now() - stuckStart;
    assert.ok(stuckElapsed >= 900, `stuck transition should be skipped near 1s (was ${stuckElapsed}ms)`);
    assert.ok(stuckElapsed < 2500, `stuck transition should not wait much longer than 1s (was ${stuckElapsed}ms)`);
    assert.equal(await evaluate(cdp, `window.__vtActive`), 0);
    assert.ok((await evaluate(cdp, `window.__vtSkipped`)) >= 1, "stuck transition should be skipped");
    await assertUpdateDialogOnTop(cdp);

    // With a modal open, hash changes must not start a view transition.
    await evaluate(cdp, `window.dispatchEvent(new HashChangeEvent("hashchange"))`);
    await delay(80);
    const modalOpen = await evaluate(
      cdp,
      `({ calls: window.__vtCalls, dialog: Boolean(document.querySelector("#modal-root dialog[open]")) })`,
    );
    assert.equal(modalOpen.calls, 1, "no view transition may start while a modal is open");
    assert.equal(modalOpen.dialog, true, "the dialog must remain open and usable");
    await assertUpdateDialogOnTop(cdp);
    await clickSelector(cdp, "[data-update-later]");
    await waitForUpdateDialogClosed(cdp);

    // Once the dialog closes, transitions work again (pending update was shown).
    const afterCloseCalls = await evaluate(cdp, `window.__vtCalls`);
    await evaluate(cdp, `window.dispatchEvent(new HashChangeEvent("hashchange"))`);
    await waitFor(cdp, `window.__vtCalls > ${afterCloseCalls}`, "transition works again after closing the dialog");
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
    fs.rmSync(userDir, { recursive: true, force: true });
  }
});
