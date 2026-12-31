const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const RecordingPreview = require("../frontend/recording-preview.js");
const DelayUnits = require("../frontend/delay-units.js");

const rootDir = path.join(__dirname, "..");
const FRONTEND = path.join(rootDir, "frontend");
const appJs = fs.readFileSync(path.join(FRONTEND, "app.js"), "utf8");
const indexHtml = fs.readFileSync(path.join(FRONTEND, "index.html"), "utf8");
const stylesCss = fs.readFileSync(path.join(FRONTEND, "styles.css"), "utf8");
const packageJson = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

function key(id, down) {
  return { kind: "key", id, label: id, down };
}

function mouse(button, down) {
  return { kind: "mouse", button, label: button, down };
}

function scroll(direction, clicks) {
  return { kind: "scroll", direction, clicks };
}

function delayAction(ms) {
  return { kind: "delay", ms, unit: "ms" };
}

function buildLongActions(count) {
  const actions = [];
  for (let i = 0; i < count; i += 1) {
    switch (i % 6) {
      case 0:
        actions.push(key("KeyA", true));
        break;
      case 1:
        actions.push(delayAction(10 + (i % 90)));
        break;
      case 2:
        actions.push(key("KeyA", false));
        break;
      case 3:
        actions.push(mouse("M2", true));
        break;
      case 4:
        actions.push(mouse("M2", false));
        break;
      default:
        actions.push(scroll(i % 2 ? "down" : "up", 1 + (i % 5)));
        break;
    }
  }
  return actions;
}

test("normalization mirrors the final commit for delays and units", () => {
  const raw = [
    key("KeyA", true),
    { kind: "delay", ms: 2000 },
    key("KeyA", false),
    scroll("down", 3),
  ];
  const auto = RecordingPreview.normalizeRecordedActions(raw, { fixedDelay: false });
  assert.deepEqual(auto[1], { kind: "delay", ms: 2000, unit: "s" });
  assert.deepEqual(auto[3], scroll("down", 3));

  const originals = new Map();
  const fixed = RecordingPreview.normalizeRecordedActions(
    raw,
    { fixedDelay: true, fixedDelayMs: 250, fixedDelayUnit: "ms" },
    originals,
  );
  assert.deepEqual(fixed[1], { kind: "delay", ms: 250, unit: "ms" });
  assert.equal(originals.size, 1);
  assert.deepEqual(originals.get(fixed[1]), { ms: 250, unit: "ms" });
  // Print and F9 are regular actions in the stream; the preview keeps them.
  assert.deepEqual(
    RecordingPreview.normalizeRecordedActions(
      [key("PrintScreen", true), delayAction(50), key("PrintScreen", false)],
      { fixedDelay: false },
    ),
    [key("PrintScreen", true), { kind: "delay", ms: 50, unit: "ms" }, key("PrintScreen", false)],
  );
});

test("suffix diff only touches the changed tail for long recordings", () => {
  const first = buildLongActions(620);
  const second = first.map((action) => ({ ...action }));
  second[second.length - 1] = scroll("up", 99);
  second.push(key("KeyB", true), key("KeyB", false));
  const diff = RecordingPreview.diffRecordedActions(first, second);
  assert.equal(diff.firstChanged, 619);
  assert.equal(diff.updated, 1);
  assert.equal(diff.appended, 2);
  assert.equal(diff.removed, 0);

  const shorter = second.slice(0, -2);
  const shrink = RecordingPreview.diffRecordedActions(second, shorter);
  assert.equal(shrink.firstChanged, 620);
  assert.equal(shrink.updated, 0);
  assert.equal(shrink.appended, 0);
  assert.equal(shrink.removed, 2);
  assert.equal(RecordingPreview.isNearBottom(700, 1000, 300), true);
  assert.equal(RecordingPreview.isNearBottom(400, 1000, 300), false);
});

test("editor wires incremental live preview, read-only rows and sticky banner", () => {
  assert.match(indexHtml, /<script src="recording-preview\.js"><\/script>\s*<script src="special-keys\.js"><\/script>/);
  assert.match(appJs, /const RecordingPreview = window\.MacritRecordingPreview/);
  assert.match(appJs, /function updateRecordingPreview\(/);
  assert.match(appJs, /RecordingPreview\.diffRecordedActions\(/);
  assert.match(appJs, /timeline\.insertAdjacentHTML\("beforeend", markup\)/);
  assert.match(appJs, /row\.outerHTML = stepMarkup\(/);
  assert.match(appJs, /stepMarkup\([^)]*readOnly/);
  assert.match(appJs, /RecordingPreview\.isNearBottom\(/);
  assert.match(stylesCss, /\.recording-banner\s*\{[^}]*position:\s*sticky;[^}]*top:\s*0;/);
  assert.match(stylesCss, /\.step-readonly/);
  assert.match(packageJson.scripts.test, /scripts\/recording-preview\.test\.js/);
});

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
    macros: [
      {
        id: "m1",
        profileId: "default",
        name: "Gravação longa",
        macroType: "once",
        actions: [],
      },
    ],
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
  window.__recStatus = { active: false, count: 0, actions: [] };
  window.__stopActions = null;
  async function invoke(command, args = {}) {
    if (command === "get_state") return clone(state);
    if (command === "get_app_version") return "1.0.17";
    if (command === "check_for_update") return null;
    if (command === "set_ui_language" || command === "set_pause_shortcut_focus") return null;
    if (command === "pause_hotkey_status") return { failed: false, shortcut: null, error: null };
    if (command === "start_recording") {
      window.__recStatus = { active: true, count: 0, actions: [] };
      window.__stopActions = null;
      return clone(window.__recStatus);
    }
    if (command === "recording_status") return clone(window.__recStatus);
    if (command === "stop_recording") {
      window.__recStatus.active = false;
      const actions = window.__stopActions || window.__recStatus.actions;
      window.__recStatus = { active: false, count: actions.length, actions };
      return clone(actions);
    }
    throw new Error("unhandled test command: " + command);
  }
  window.__TAURI__ = {
    core: { invoke },
    event: { listen() { return Promise.resolve(() => {}); } },
    opener: { openUrl: () => Promise.resolve() },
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

async function waitFor(cdp, expression, label, timeoutMs = 12000) {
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

test("long live recording (>500 steps) appends in batches without redrawing", { timeout: 180000 }, async (t) => {
  const browserPath = findBrowser();
  if (!browserPath || typeof WebSocket !== "function") {
    t.skip("no Chromium/Edge browser (or WebSocket support) available for DOM test");
    return;
  }
  const server = await startServer();
  const { port } = server.address();
  const browserPort = await freePort();
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), "macrit-recording-preview-"));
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
    await cdp.send("Page.navigate", {
      url: `http://127.0.0.1:${port}/__test.html#/editor?device=keyboard&id=m1&type=once`,
    });
    await waitFor(cdp, `document.readyState === "complete" && Boolean(document.getElementById("timeline"))`, "editor");

    // Start with an empty macro: the empty state must be visible during recording.
    await evaluate(cdp, `document.getElementById("record-btn").click()`);
    await waitFor(cdp, `document.querySelector("#record-btn.recording") !== null`, "recording start");
    const initial = await evaluate(
      cdp,
      `({
        empty: Boolean(document.querySelector("#timeline .timeline-empty")),
        emptyText: document.querySelector("#timeline .timeline-empty")?.textContent || "",
        bannerPosition: getComputedStyle(document.querySelector(".recording-banner")).position,
        bannerTop: getComputedStyle(document.querySelector(".recording-banner")).top,
      })`,
    );
    assert.equal(initial.empty, true);
    assert.match(initial.emptyText, /Nenhuma etapa ainda/);
    assert.equal(initial.bannerPosition, "sticky");
    assert.equal(initial.bannerTop, "0px");

    // First small batch: empty state disappears, rows appear read-only.
    const firstActions = [key("KeyA", true), delayAction(120), key("KeyA", false)];
    await evaluate(cdp, `window.__recStatus = ${JSON.stringify({ active: true, count: firstActions.length, actions: firstActions })}`);
    await waitFor(cdp, `document.querySelectorAll("#timeline .step").length === 3`, "first preview batch");
    const firstRows = await evaluate(
      cdp,
      `({
        empty: Boolean(document.querySelector("#timeline .timeline-empty")),
        steps: document.querySelectorAll("#timeline .step").length,
        readonlyRows: document.querySelectorAll("#timeline .step.step-readonly").length,
        removeButtons: document.querySelectorAll("#timeline [data-remove-step]").length,
        editButtons: document.querySelectorAll("#timeline [data-edit-key], #timeline [data-toggle-scroll]").length,
        inputs: document.querySelectorAll("#timeline input, #timeline select").length,
        actions: document.querySelectorAll("#timeline .step-actions").length,
      })`,
    );
    assert.deepEqual(firstRows, {
      empty: false,
      steps: 3,
      readonlyRows: 3,
      removeButtons: 0,
      editButtons: 0,
      inputs: 0,
      actions: 0,
    });

    // Stop the first recording: preview becomes editable, with no duplicate.
    await evaluate(cdp, `window.__stopActions = window.__recStatus.actions; document.getElementById("record-btn").click()`);
    await waitFor(cdp, `document.querySelector("#record-btn.recording") === null`, "first recording stop");
    await waitFor(cdp, `document.querySelectorAll("#timeline .step").length === 3`, "first commit");
    const firstStop = await evaluate(
      cdp,
      `({
        steps: document.querySelectorAll("#timeline .step").length,
        readonlyRows: document.querySelectorAll("#timeline .step.step-readonly").length,
        removeButtons: document.querySelectorAll("#timeline [data-remove-step]").length,
      })`,
    );
    assert.equal(firstStop.steps, 3);
    assert.equal(firstStop.readonlyRows, 0);
    assert.equal(firstStop.removeButtons, 3);

    // Second recording with existing steps: new steps go after the 3 existing ones.
    await evaluate(cdp, `document.getElementById("record-btn").click()`);
    await waitFor(cdp, `document.querySelector("#record-btn.recording") !== null`, "second recording start");
    await evaluate(
      cdp,
      `(() => {
        const timeline = document.getElementById("timeline");
        window.__existingRows = [...timeline.querySelectorAll(".step")].slice(0, 3);
        window.__mutAdded = 0;
        window.__mutRemoved = 0;
        window.__observer = new MutationObserver((records) => {
          for (const record of records) {
            for (const node of record.addedNodes) {
              if (node.nodeType !== 1) continue;
              if (node.matches(".step")) window.__mutAdded += 1;
              else window.__mutAdded += node.querySelectorAll(".step").length;
            }
            for (const node of record.removedNodes) {
              if (node.nodeType !== 1) continue;
              if (node.matches(".step")) window.__mutRemoved += 1;
              else window.__mutRemoved += node.querySelectorAll(".step").length;
            }
          }
        });
        window.__observer.observe(timeline, { childList: true, subtree: true });
      })()`,
    );

    const longActions = buildLongActions(620);
    const batchSizes = [150, 150, 150, 170];
    let sent = 0;
    const batchResults = [];
    for (const size of batchSizes) {
      sent += size;
      await evaluate(
        cdp,
        `(() => {
          window.__mutAdded = 0;
          window.__mutRemoved = 0;
          window.__recStatus = ${JSON.stringify({ active: true, count: sent, actions: longActions.slice(0, sent) })};
        })()`,
      );
      await waitFor(cdp, `document.querySelectorAll("#timeline .step").length === ${3 + sent}`, `batch ${sent}`);
      await delay(30);
      const result = await evaluate(
        cdp,
        `({
          added: window.__mutAdded,
          removed: window.__mutRemoved,
          sameExisting: window.__existingRows.every((row, i) => document.querySelectorAll("#timeline .step")[i] === row),
          lastIndex: document.querySelector("#timeline .step:last-child")?.dataset.stepIndex,
        })`,
      );
      batchResults.push({ size, ...result });
      assert.ok(result.added <= size, `batch ${sent} must not redraw the list (added ${result.added})`);
      assert.equal(result.removed, 0, `batch ${sent} must not remove existing rows`);
      assert.equal(result.sameExisting, true, "existing rows must keep the same DOM nodes");
      assert.equal(result.lastIndex, String(3 + sent - 1));
    }
    assert.deepEqual(
      batchResults.map((entry) => entry.added),
      batchSizes,
      "each poll should only add its own batch",
    );

    // Updating the growing last delay replaces only that one row.
    const updated = longActions.slice();
    updated[updated.length - 1] = delayAction(999);
    await evaluate(
      cdp,
      `(() => {
        window.__mutAdded = 0;
        window.__mutRemoved = 0;
        window.__recStatus = ${JSON.stringify({ active: true, count: updated.length, actions: updated })};
      })()`,
    );
    await waitFor(cdp, `document.querySelector('#timeline .step:last-child .step-readonly-field')?.textContent === "999"`, "last delay update");
    await delay(30);
    const updateResult = await evaluate(
      cdp,
      `({
        added: window.__mutAdded,
        removed: window.__mutRemoved,
        sameExisting: window.__existingRows.every((row, i) => document.querySelectorAll("#timeline .step")[i] === row),
      })`,
    );
    assert.equal(updateResult.added, 1);
    assert.equal(updateResult.removed, 1);
    assert.equal(updateResult.sameExisting, true);

    // Auto-scroll follows the bottom, pauses when the user scrolls up, and
    // resumes when they return to the bottom.
    const scrolled = await evaluate(
      cdp,
      `(() => {
        const box = document.querySelector(".timeline-box");
        box.scrollTop = box.scrollHeight;
        box.dispatchEvent(new Event("scroll"));
        return { scrollTop: box.scrollTop, scrollHeight: box.scrollHeight, clientHeight: box.clientHeight };
      })()`,
    );
    assert.ok(scrolled.scrollHeight > scrolled.clientHeight + 200, "long list should be scrollable");
    await evaluate(
      cdp,
      `(() => {
        const box = document.querySelector(".timeline-box");
        box.scrollTop = 0;
        box.dispatchEvent(new Event("scroll"));
      })()`,
    );
    const pausedActions = updated.concat([key("KeyB", true), key("KeyB", false)]);
    await evaluate(
      cdp,
      `window.__recStatus = ${JSON.stringify({ active: true, count: pausedActions.length, actions: pausedActions })}`,
    );
    await waitFor(cdp, `document.querySelectorAll("#timeline .step").length === ${3 + pausedActions.length}`, "append while scrolled up");
    const pausedScroll = await evaluate(cdp, `document.querySelector(".timeline-box").scrollTop`);
    assert.equal(pausedScroll, 0, "auto-scroll must stay paused while the user is scrolled up");

    await evaluate(
      cdp,
      `(() => {
        const box = document.querySelector(".timeline-box");
        box.scrollTop = box.scrollHeight;
        box.dispatchEvent(new Event("scroll"));
      })()`,
    );
    const resumedActions = pausedActions.concat([key("KeyC", true), key("KeyC", false)]);
    await evaluate(
      cdp,
      `window.__recStatus = ${JSON.stringify({ active: true, count: resumedActions.length, actions: resumedActions })}`,
    );
    await waitFor(cdp, `document.querySelectorAll("#timeline .step").length === ${3 + resumedActions.length}`, "append after returning to bottom");
    await delay(50);
    const resumedScroll = await evaluate(
      cdp,
      `(() => {
        const box = document.querySelector(".timeline-box");
        return { distance: box.scrollHeight - box.scrollTop - box.clientHeight, top: box.scrollTop };
      })()`,
    );
    assert.ok(resumedScroll.top > 0, "auto-scroll should resume at the bottom");
    assert.ok(resumedScroll.distance <= 24, "last step should be visible at the bottom");

    // Banner stays at the top of the frame even with the list scrolled.
    const banner = await evaluate(
      cdp,
      `(() => {
        const box = document.querySelector(".timeline-box").getBoundingClientRect();
        const el = document.querySelector(".recording-banner").getBoundingClientRect();
        return { delta: Math.abs(el.top - box.top), visible: el.bottom > box.top && el.top < box.bottom };
      })()`,
    );
    assert.ok(banner.delta <= 16, "sticky banner should remain at the top of the timeline frame");
    assert.equal(banner.visible, true);

    // Stop: final rows match the preview, no duplicates or reordering.
    await evaluate(cdp, `window.__stopActions = window.__recStatus.actions; document.getElementById("record-btn").click()`);
    await waitFor(cdp, `document.querySelector("#record-btn.recording") === null`, "long recording stop");
    await waitFor(cdp, `document.querySelectorAll("#timeline .step").length === ${3 + resumedActions.length}`, "long commit");
    const final = await evaluate(
      cdp,
      `(() => {
        const rows = [...document.querySelectorAll("#timeline .step")];
        return {
          count: rows.length,
          indices: rows.map((row) => row.dataset.stepIndex),
          readonlyRows: document.querySelectorAll("#timeline .step.step-readonly").length,
          removeButtons: document.querySelectorAll("#timeline [data-remove-step]").length,
          scrollHeight: document.querySelector(".timeline-box").scrollHeight,
        };
      })()`,
    );
    assert.equal(final.count, 3 + resumedActions.length);
    assert.equal(final.indices.every((value, index) => value === String(index)), true);
    assert.equal(final.readonlyRows, 0);
    assert.equal(final.removeButtons, final.count);
    assert.equal(
      await evaluate(cdp, `document.querySelector("#timeline .step:last-child .step-no").textContent`),
      String(final.count),
    );
  } finally {
    if (cdp) cdp.close();
    try {
      browser.kill();
    } catch {
      /* already closed */
    }
    server.close();
    try {
      fs.rmSync(userDir, { recursive: true, force: true });
    } catch {
      /* temp cleanup best effort */
    }
  }
});
