/*
 * Counts real DOM mutations on the device screen for binding, unbinding,
 * disabling, list edits, pause updates and tab switches. Runs the real
 * frontend in a headless Chromium-based browser through the DevTools
 * protocol, with the Tauri API mocked inside the test page. No frontend
 * dependency is added and no third-party test package is required.
 *
 * The test skips (with a clear message) when no Chromium/Edge executable is
 * available. Set MACRIT_BROWSER to an executable path to force one.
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
    const roots = [
      process.env["ProgramFiles"],
      process.env["ProgramFiles(x86)"],
      process.env.LOCALAPPDATA,
    ].filter(Boolean);
    for (const root of roots) {
      candidates.push(
        path.join(root, "Microsoft", "Edge", "Application", "msedge.exe"),
        path.join(root, "Google", "Chrome", "Application", "chrome.exe"),
        path.join(root, "Chromium", "Application", "chrome.exe"),
      );
    }
    for (const root of roots) {
      const edgeCore = path.join(root, "Microsoft", "EdgeCore");
      if (!fs.existsSync(edgeCore)) continue;
      for (const entry of fs.readdirSync(edgeCore)) {
        candidates.push(path.join(edgeCore, entry, "msedge.exe"));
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
  const macros = [];
  for (let index = 1; index <= 30; index += 1) {
    const id = `m${index}`;
    macros.push({
      id,
      profileId: "default",
      name: `Macro ${String(index).padStart(2, "0")}`,
      macroType: index % 3 === 0 ? "once" : index % 3 === 1 ? "whilePressed" : "toggle",
      actions: [{ kind: "key", id: "KeyA", down: true }],
    });
  }
  return {
    profiles: [
      {
        id: "default",
        name: "Default",
        isDefault: true,
        keyboardSize: "100",
        keyboardLayout: "abnt2",
      },
    ],
    activeProfileId: "default",
    macros,
    bindings: [
      { profileId: "default", device: "keyboard", buttonId: "KeyQ", macroId: "m1", disabled: false },
    ],
    enginePaused: false,
    recording: false,
    closeToTray: false,
    startWithWindows: false,
    warnings: [],
  };
}

function testPageHtml() {
  const source = fs.readFileSync(path.join(FRONTEND, "index.html"), "utf8");
  const mock = `<script>
(() => {
  const state = ${JSON.stringify(initialState())};
  const listeners = {};
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const active = (device, buttonId) =>
    state.bindings.find(
      (binding) =>
        binding.profileId === state.activeProfileId &&
        binding.device === device &&
        binding.buttonId === buttonId,
    );
  async function invoke(command, args = {}) {
    if (command === "get_state") return clone(state);
    if (command === "get_app_version") return "1.0.7";
    if (command === "check_for_update") return null;
    if (command === "set_ui_language") return null;
    if (command === "set_binding") {
      const existing = active(args.device, args.buttonId);
      if (existing) {
        existing.macroId = args.macroId;
        existing.disabled = false;
      } else {
        state.bindings.push({
          profileId: state.activeProfileId,
          device: args.device,
          buttonId: args.buttonId,
          macroId: args.macroId,
          disabled: false,
        });
      }
      return clone(state);
    }
    if (command === "reset_binding") {
      state.bindings = state.bindings.filter(
        (binding) =>
          !(
            binding.profileId === state.activeProfileId &&
            binding.device === args.device &&
            binding.buttonId === args.buttonId
          ),
      );
      return clone(state);
    }
    if (command === "disable_binding") {
      const existing = active(args.device, args.buttonId);
      if (existing) existing.disabled = true;
      return clone(state);
    }
    if (command === "set_engine_paused") {
      state.enginePaused = Boolean(args.paused);
      return { enginePaused: state.enginePaused };
    }
    if (command === "reorder_macros") {
      const byId = Object.fromEntries(state.macros.map((macro) => [macro.id, macro]));
      state.macros = args.orderedIds.map((id) => byId[id]).filter(Boolean);
      return null;
    }
    if (command === "delete_macro") {
      state.macros = state.macros.filter((macro) => macro.id !== args.id);
      state.bindings = state.bindings.filter((binding) => binding.macroId !== args.id);
      return null;
    }
    if (command === "update_profile_keyboard") {
      Object.assign(state.profiles[0], {
        keyboardSize: args.keyboardSize,
        keyboardLayout: args.keyboardLayout,
      });
      return null;
    }
    if (command === "set_settings") {
      state.closeToTray = Boolean(args.closeToTray);
      state.startWithWindows = Boolean(args.startWithWindows);
      state.autoSwitchProfiles = args.autoSwitchProfiles !== false;
      return { closeToTray: state.closeToTray, startWithWindows: state.startWithWindows, autoSwitchProfiles: state.autoSwitchProfiles };
    }
    throw new Error("unhandled test command: " + command);
  }
  window.__MACRIT_TEST__ = {
    state,
    listeners,
    emit(name, payload) {
      (listeners[name] || []).forEach((listener) => listener({ payload }));
    },
  };
  window.__TAURI__ = {
    core: { invoke },
    event: {
      listen(name, listener) {
        (listeners[name] ||= []).push(listener);
        return Promise.resolve(() => {});
      },
    },
    opener: { openUrl: () => Promise.resolve() },
  };
})();
</script>
`;
  return source.replace(
    '<script src="app.js"></script>',
    `${mock}    <script src="app.js"></script>`,
  );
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
      response.writeHead(200, {
        "Content-Type": MIME[path.extname(filePath)] || "application/octet-stream",
      });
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
  const result = await cdp.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    const details = result.exceptionDetails;
    throw new Error(
      details.exception?.description || details.text || "evaluation failed in test page",
    );
  }
  return result.result.value;
}

const PAGE_HELPERS = `(() => {
  const view = () => document.querySelector(".canvas-stage > .canvas-view:last-child");
  const refs = () => {
    const current = view();
    const keys = {};
    document.querySelectorAll(".kb-key").forEach((element) => {
      keys[element.dataset.deviceKey] = element;
    });
    const macros = {};
    document.querySelectorAll(".macro-item").forEach((element) => {
      macros[element.dataset.macroId] = element;
    });
    const callouts = {};
    document.querySelectorAll(".callout[data-callout-key]").forEach((element) => {
      callouts[element.dataset.calloutKey] = element;
    });
    const shapes = {};
    document.querySelectorAll("[data-mouse-shape]").forEach((element) => {
      shapes[element.dataset.mouseShape] = element;
    });
    return {
      screen: document.querySelector(".screen"),
      topbar: document.querySelector(".topbar"),
      layout: document.querySelector(".device-layout"),
      sidebar: document.querySelector(".device-sidebar"),
      list: document.querySelector("#macro-list"),
      canvas: document.querySelector(".device-canvas"),
      stage: document.querySelector(".canvas-stage"),
      view: current,
      body: current ? current.querySelector(".canvas-body") : null,
      map: current ? current.querySelector(".keyboard-wrap, .mouse-stage") : null,
      foot: current ? current.querySelector(".canvas-foot") : null,
      search: document.querySelector("#macro-search"),
      keys,
      macros,
      callouts,
      shapes,
    };
  };
  window.__T = {
    refs,
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    async measure(label, action, waitMs = 40) {
      const before = refs();
      let mutations = 0;
      let added = 0;
      let removed = 0;
      const observer = new MutationObserver((records) => {
        for (const record of records) {
          mutations += 1;
          added += record.addedNodes.length;
          removed += record.removedNodes.length;
        }
      });
      observer.observe(document.getElementById("app"), {
        childList: true,
        subtree: true,
        attributes: true,
        characterData: true,
      });
      const start = performance.now();
      await action();
      await this.wait(waitMs);
      for (const record of observer.takeRecords()) {
        mutations += 1;
        added += record.addedNodes.length;
        removed += record.removedNodes.length;
      }
      observer.disconnect();
      const elapsed = performance.now() - start;
      const after = refs();
      const same = {};
      for (const key of ["screen", "topbar", "layout", "sidebar", "list", "canvas", "stage", "body", "map", "foot", "search", "view"]) {
        same[key] = Boolean(before[key]) && before[key] === after[key];
      }
      const sameMacros = {};
      for (const id of Object.keys(before.macros)) {
        sameMacros[id] = before.macros[id] === after.macros[id];
      }
      const sameKeys = {};
      for (const id of Object.keys(before.keys)) {
        sameKeys[id] = before.keys[id] === after.keys[id];
      }
      return {
        label,
        mutations,
        added,
        removed,
        elapsed: Math.round(elapsed * 10) / 10,
        same,
        sameMacros,
        sameKeys,
      };
    },
  };
})()`;

async function waitForApp(cdp) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const ready = await evaluate(
        cdp,
        `document.readyState === "complete" && Boolean(document.querySelector("#app .keyboard-wrap"))`,
      );
      if (ready) return;
    } catch {
      /* navigation still in progress */
    }
    await delay(100);
  }
  throw new Error("app did not render the keyboard device screen");
}

async function measure(cdp, label, actionCode, waitMs = 40) {
  return evaluate(
    cdp,
    `window.__T.measure(${JSON.stringify(label)}, async () => {\n${actionCode}\n}, ${waitMs})`,
  );
}

function assertContainers(result, options = {}) {
  const { body = true, map = true, macroCount = 30, removedMacros = [] } = options;
  for (const key of ["screen", "topbar", "layout", "sidebar", "list", "canvas", "stage"]) {
    assert.equal(result.same[key], true, `${result.label}: ${key} was recreated`);
  }
  assert.equal(result.same.search, true, `${result.label}: search input was recreated`);
  assert.equal(result.same.body, body, `${result.label}: canvas body identity`);
  assert.equal(result.same.map, map, `${result.label}: device map identity`);
  assert.ok(
    Object.keys(result.sameMacros).length >= 0,
    `${result.label}: macro identity map missing`,
  );
  for (const [id, same] of Object.entries(result.sameMacros)) {
    if (removedMacros.includes(id)) continue;
    if (macroCount !== null && Number(id.slice(1)) <= macroCount) {
      assert.equal(same, true, `${result.label}: macro ${id} was recreated`);
    }
  }
  assert.ok(result.mutations <= 80, `${result.label}: too many mutations (${result.mutations})`);
}

test(
  "device screen mutations stay local and keep shell/sidebar/map/list nodes",
  { timeout: 120000 },
  async (t) => {
    const browserPath = findBrowser();
    if (!browserPath || typeof WebSocket !== "function") {
      t.skip("no Chromium/Edge browser (or WebSocket support) available for DOM mutation test");
      return;
    }

    const server = await startServer();
    const { port: serverPort } = server.address();
    const browserPort = await freePort();
    const userDir = fs.mkdtempSync(path.join(os.tmpdir(), "macrit-dom-test-"));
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
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 1280,
        height: 720,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await cdp.send("Page.navigate", {
        url: `http://127.0.0.1:${serverPort}/__test.html#/device/keyboard`,
      });
      await waitForApp(cdp);
      await evaluate(cdp, PAGE_HELPERS);

      // Fn replaces MetaRight visually, is locked like mouse M1 and cannot be
      // opened or receive a drag/drop binding.
      const fnCheck = await evaluate(
        cdp,
        `(async () => {
          const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
          const fn = document.querySelector('.keyboard-wrap [data-device-key="Fn"]');
          const before = window.__MACRIT_TEST__.state.bindings.length;
          const tooltip = fn?.dataset.tooltip || "";
          const dragover = new Event("dragover", { bubbles: true, cancelable: true });
          fn.dispatchEvent(dragover);
          const drop = new Event("drop", { bubbles: true, cancelable: true });
          drop.dataTransfer = { getData: () => "m2" };
          fn.dispatchEvent(drop);
          await wait(50);
          fn.click();
          await wait(30);
          const result = {
            exists: Boolean(fn),
            label: fn?.querySelector(".key-main")?.textContent || "",
            locked: Boolean(fn?.classList.contains("locked")),
            ariaDisabled: fn?.getAttribute("aria-disabled"),
            tooltip,
            hasLockIcon: Boolean(fn?.querySelector(".key-lock")),
            cursor: fn ? getComputedStyle(fn).cursor : "",
            flexGrow: fn ? fn.style.flexGrow : "",
            dragoverPrevented: dragover.defaultPrevented,
            bindingsBefore: before,
            bindingsAfter: window.__MACRIT_TEST__.state.bindings.length,
            fnBound: Boolean(fn?.classList.contains("bound")),
            modalOpen: Boolean(document.querySelector("#modal-root .modal")),
            toast: (document.querySelector("#toast-root")?.textContent || "").trim(),
            metaRightVisible: Boolean(document.querySelector('.keyboard-wrap [data-device-key="MetaRight"]')),
          };
          document.getElementById("toast-root").innerHTML = "";
          return result;
        })()`,
      );
      assert.equal(
        fnCheck.toast.includes("A tecla Fn não recebe macros."),
        true,
      );
      delete fnCheck.toast;
      assert.deepEqual(fnCheck, {
        exists: true,
        label: "Fn",
        locked: true,
        ariaDisabled: "true",
        tooltip: "A tecla Fn não recebe macros.",
        hasLockIcon: true,
        cursor: "not-allowed",
        flexGrow: "1.25",
        dragoverPrevented: false,
        bindingsBefore: 1,
        bindingsAfter: 1,
        fnBound: false,
        modalOpen: false,
        metaRightVisible: false,
      });

      // Prepare search and sidebar scroll so every later step can verify that
      // they survive the incremental updates.
      await evaluate(
        cdp,
        `(() => {
          const search = document.getElementById("macro-search");
          search.value = "Macro";
          search.dispatchEvent(new Event("input", { bubbles: true }));
          search.focus();
          search.setSelectionRange(3, 3);
          const sidebar = document.querySelector(".device-sidebar");
          sidebar.scrollTop = 140;
          window.__scrollTop = sidebar.scrollTop;
          window.__hintInitial = document.querySelector(".canvas-hint").textContent;
        })()`,
      );
      const initial = await evaluate(
        cdp,
        `({
          scrollTop: window.__scrollTop,
          sidebarScrollHeight: document.querySelector(".device-sidebar").scrollHeight,
          searchValue: document.getElementById("macro-search").value,
          activeId: document.activeElement && document.activeElement.id,
          hint: window.__hintInitial,
          itemCount: document.querySelectorAll(".macro-item").length,
        })`,
      );
      assert.ok(initial.sidebarScrollHeight > 400, "fixture should make the sidebar scrollable");
      assert.ok(initial.scrollTop > 0, "fixture should scroll the sidebar");
      assert.equal(initial.itemCount, 30);
      const summary = [];

      const state = () =>
        evaluate(
          cdp,
          `(() => {
            const sidebar = document.querySelector(".device-sidebar");
            const search = document.getElementById("macro-search");
            const active = document.activeElement;
            const hint = document.querySelector(".canvas-hint");
            return {
              scrollTop: sidebar.scrollTop,
              searchValue: search.value,
              selectionStart: search.selectionStart,
              activeIsSearch: active === search,
              activeDeviceTab: active && active.dataset ? active.dataset.deviceTab || null : null,
              activeIsBody: active === document.body,
              hint: hint ? hint.textContent : "",
              hash: location.hash,
              viewCount: document.querySelectorAll(".canvas-view").length,
              viewDevice: document.querySelector(".canvas-stage > .canvas-view:last-child")?.dataset.deviceView || null,
              hintText: hint ? hint.textContent : "",
              statusText: document.querySelector(".canvas-head .status-text")?.textContent || "",
              pauseState: document.getElementById("toggle-pause")?.dataset.pauseState || null,
              footOptions: Boolean(document.querySelector(".canvas-stage > .canvas-view:last-child .canvas-foot .keyboard-options")),
              tabMouseClass: document.querySelector('[data-device-tab="mouse"]')?.className || "",
              tabKeyboardClass: document.querySelector('[data-device-tab="keyboard"]')?.className || "",
            };
          })()`,
        );

      // (a1) Bind KeyE to Macro 02 by dragging (drop event).
      const bindKeyE = await measure(
        cdp,
        "(a1) bind KeyE via drop",
        `
          const key = document.querySelector('.keyboard-wrap [data-device-key="KeyE"]');
          const event = new Event("drop", { bubbles: true, cancelable: true });
          event.dataTransfer = { getData: () => "m2" };
          key.dispatchEvent(event);
          await __T.wait(60);
        `,
      );
      summary.push(bindKeyE);
      assertContainers(bindKeyE, { body: true, map: true });
      assert.equal(bindKeyE.sameKeys.KeyE, true, "affected key should be updated in place");
      let current = await state();
      assert.equal(current.searchValue, "Macro");
      assert.equal(current.scrollTop, initial.scrollTop);
      assert.equal(current.activeIsSearch, true, "drag/drop should keep keyboard focus in search");
      assert.equal(current.selectionStart, 3);
      assert.equal(current.hintText.includes("2"), true, "counter should show 2 active links");
      const bindKeyEState = await evaluate(
        cdp,
        `(() => {
          const key = document.querySelector('.keyboard-wrap [data-device-key="KeyE"]');
          const item = document.querySelector('.macro-item[data-macro-id="m2"]');
          return {
            bound: key.classList.contains("bound") && !key.classList.contains("disabled"),
            keyMacro: key.querySelector(".key-macro")?.textContent || "",
            title: key.title,
            hasBadge: Boolean(item.querySelector(".macro-badge.assigned")),
            hasUnbind: Boolean(item.querySelector("[data-unbind-macro]")),
          };
        })()`,
      );
      assert.equal(bindKeyEState.bound, true);
      assert.equal(bindKeyEState.keyMacro, "Macro 02");
      assert.match(bindKeyEState.title, /Macro 02/);
      assert.equal(bindKeyEState.hasBadge, true);
      assert.equal(bindKeyEState.hasUnbind, true);

      // (a2) Replace KeyQ binding through the button dialog + macro picker.
      const bindKeyQ = await measure(
        cdp,
        "(a2) bind KeyQ via picker",
        `
          document.querySelector('.keyboard-wrap [data-device-key="KeyQ"]').click();
          await __T.wait(25);
          document.getElementById("choice-select").click();
          await __T.wait(25);
          document.querySelector('[data-pick-macro="m3"]').click();
          await __T.wait(70);
        `,
      );
      summary.push(bindKeyQ);
      assertContainers(bindKeyQ, { body: true, map: true });
      assert.equal(bindKeyQ.sameKeys.KeyQ, true);
      current = await state();
      assert.equal(current.searchValue, "Macro");
      assert.equal(current.scrollTop, initial.scrollTop);
      assert.equal(current.hintText.includes("2"), true);
      const bindKeyQState = await evaluate(
        cdp,
        `(() => {
          const key = document.querySelector('.keyboard-wrap [data-device-key="KeyQ"]');
          const item1 = document.querySelector('.macro-item[data-macro-id="m1"]');
          const item3 = document.querySelector('.macro-item[data-macro-id="m3"]');
          return {
            keyMacro: key.querySelector(".key-macro")?.textContent || "",
            m1Badge: Boolean(item1.querySelector(".macro-badge.assigned")),
            m1Unbind: Boolean(item1.querySelector("[data-unbind-macro]")),
            m3Badge: Boolean(item3.querySelector(".macro-badge.assigned")),
            m3Unbind: Boolean(item3.querySelector("[data-unbind-macro]")),
          };
        })()`,
      );
      assert.equal(bindKeyQState.keyMacro, "Macro 03");
      assert.equal(bindKeyQState.m3Badge, true);
      assert.equal(bindKeyQState.m3Unbind, true);
      assert.equal(bindKeyQState.m1Badge, false);
      assert.equal(bindKeyQState.m1Unbind, false);

      // (b1) Reset KeyQ.
      const resetKeyQ = await measure(
        cdp,
        "(b1) reset KeyQ via dialog",
        `
          document.querySelector('.keyboard-wrap [data-device-key="KeyQ"]').click();
          await __T.wait(25);
          document.getElementById("choice-reset").click();
          await __T.wait(70);
        `,
      );
      summary.push(resetKeyQ);
      assertContainers(resetKeyQ, { body: true, map: true });
      current = await state();
      assert.equal(current.searchValue, "Macro");
      assert.equal(current.hintText.includes("1"), true);
      const resetState = await evaluate(
        cdp,
        `(() => {
          const key = document.querySelector('.keyboard-wrap [data-device-key="KeyQ"]');
          const item3 = document.querySelector('.macro-item[data-macro-id="m3"]');
          return {
            keyBound: key.classList.contains("bound"),
            keyMacro: Boolean(key.querySelector(".key-macro")),
            m3Badge: Boolean(item3.querySelector(".macro-badge.assigned")),
            m3Unbind: Boolean(item3.querySelector("[data-unbind-macro]")),
          };
        })()`,
      );
      assert.deepEqual(resetState, {
        keyBound: false,
        keyMacro: false,
        m3Badge: false,
        m3Unbind: false,
      });

      // (b2) Disable KeyE.
      const disableKeyE = await measure(
        cdp,
        "(b2) disable KeyE via dialog",
        `
          document.querySelector('.keyboard-wrap [data-device-key="KeyE"]').click();
          await __T.wait(25);
          document.getElementById("choice-disable").click();
          await __T.wait(70);
        `,
      );
      summary.push(disableKeyE);
      assertContainers(disableKeyE, { body: true, map: true });
      current = await state();
      assert.equal(current.searchValue, "Macro");
      assert.equal(/V?NCULO/.test(current.hintText), false, "disabled links are not counted");
      assert.match(current.hintText, /0 /, "disabled link keeps the button counter at zero");
      const zeroHint = current.hintText;
      const disableState = await evaluate(
        cdp,
        `(() => {
          const key = document.querySelector('.keyboard-wrap [data-device-key="KeyE"]');
          const item2 = document.querySelector('.macro-item[data-macro-id="m2"]');
          return {
            keyDisabled: key.classList.contains("disabled"),
            keyMacro: Boolean(key.querySelector(".key-macro")),
            m2Badge: Boolean(item2.querySelector(".macro-badge.assigned")),
            m2Unbind: Boolean(item2.querySelector("[data-unbind-macro]")),
          };
        })()`,
      );
      assert.deepEqual(disableState, {
        keyDisabled: true,
        keyMacro: false,
        m2Badge: false,
        m2Unbind: false,
      });

      // Prepare a binding for the list unbind action.
      const bindKeyR = await measure(
        cdp,
        "setup: bind KeyR via drop",
        `
          const key = document.querySelector('.keyboard-wrap [data-device-key="KeyR"]');
          const event = new Event("drop", { bubbles: true, cancelable: true });
          event.dataTransfer = { getData: () => "m1" };
          key.dispatchEvent(event);
          await __T.wait(70);
        `,
      );
      summary.push(bindKeyR);
      assertContainers(bindKeyR, { body: true, map: true });

      // (b3) Unbind Macro 01 from the list.
      const unbindList = await measure(
        cdp,
        "(b3) unbind macro via list",
        `
          const item = document.querySelector('.macro-item[data-macro-id="m1"]');
          item.querySelector("[data-unbind-macro]").click();
          await __T.wait(90);
        `,
      );
      summary.push(unbindList);
      assertContainers(unbindList, { body: true, map: true });
      current = await state();
      assert.equal(current.searchValue, "Macro");
      assert.equal(current.scrollTop, initial.scrollTop);
      assert.equal(current.hintText, zeroHint);
      assert.equal(current.hash, "#/device/keyboard");
      const unboundState = await evaluate(
        cdp,
        `(() => {
          const key = document.querySelector('.keyboard-wrap [data-device-key="KeyR"]');
          const item = document.querySelector('.macro-item[data-macro-id="m1"]');
          return {
            keyBound: key.classList.contains("bound"),
            keyMacro: Boolean(key.querySelector(".key-macro")),
            badge: Boolean(item.querySelector(".macro-badge.assigned")),
            unbind: Boolean(item.querySelector("[data-unbind-macro]")),
          };
        })()`,
      );
      assert.deepEqual(unboundState, {
        keyBound: false,
        keyMacro: false,
        badge: false,
        unbind: false,
      });

      // With the search filled, dragging the item still binds it to a key; the
      // list never shows insertion markers while the search is active.
      const dragBind = await measure(
        cdp,
        "(r0) drag macro item to key with search filled",
        `
          const item = document.querySelector('.macro-item[data-macro-id="m3"]');
          const target = document.querySelector('.macro-item[data-macro-id="m1"]');
          const key = document.querySelector('.keyboard-wrap [data-device-key="AltRight"]');
          const original = document.elementFromPoint;
          let point = target;
          document.elementFromPoint = () => point;
          const options = { bubbles: true, cancelable: true, button: 0, pointerId: 7, pointerType: "mouse" };
          item.dispatchEvent(new PointerEvent("pointerdown", { ...options, clientX: 20, clientY: 260 }));
          document.dispatchEvent(new PointerEvent("pointermove", { ...options, clientX: 30, clientY: 270 }));
          const markersWhileOverList = document.querySelectorAll(".macro-item.drop-before, .macro-item.drop-after").length;
          const bodyDragging = document.body.classList.contains("macro-dragging");
          point = key;
          document.dispatchEvent(new PointerEvent("pointermove", { ...options, clientX: 40, clientY: 280 }));
          document.dispatchEvent(new PointerEvent("pointerup", { ...options, clientX: 40, clientY: 280 }));
          document.elementFromPoint = original;
          window.__dragItemState = {
            markersWhileOverList,
            bodyDragging,
            hasGrip: Boolean(document.querySelector("[data-reorder-handle], .macro-grip")),
          };
          await __T.wait(140);
        `,
      );
      summary.push(dragBind);
      assertContainers(dragBind, { body: true, map: true });
      const dragBindState = await evaluate(
        cdp,
        `(() => {
          const drag = window.__dragItemState;
          const key = document.querySelector('.keyboard-wrap [data-device-key="AltRight"]');
          const badge = document.querySelector('.macro-item[data-macro-id="m3"] .macro-badge.assigned');
          const label = badge ? badge.querySelector(".macro-badge-label") : null;
          return {
            ...drag,
            bound: key.classList.contains("bound"),
            keyMacro: key.querySelector(".key-macro")?.textContent || "",
            badgeText: label ? label.textContent : "",
            badgeTitle: badge ? badge.getAttribute("title") : "",
            fontSize: label ? parseFloat(getComputedStyle(label).fontSize) : 0,
            fits: label ? label.scrollWidth <= label.clientWidth + 1 : false,
          };
        })()`,
      );
      assert.equal(dragBindState.markersWhileOverList, 0, "search must disable insertion markers");
      assert.equal(dragBindState.bodyDragging, true, "item drag should start after 5 px");
      assert.equal(dragBindState.hasGrip, false, "macro item must not render a drag grip");
      assert.equal(dragBindState.bound, true, "item drag onto a key should bind");
      assert.equal(dragBindState.keyMacro, "Macro 03");
      assert.equal(dragBindState.badgeText, "Alt Gr", "short key name should appear whole");
      assert.equal(dragBindState.badgeTitle, "Alt Gr");
      assert.ok(dragBindState.fontSize >= 9, `badge font should stay at 9 px or more (${dragBindState.fontSize})`);
      assert.equal(dragBindState.fits, true, "badge label must not be clipped");

      const resetDragBind = await measure(
        cdp,
        "(r0b) reset key bound by item drag",
        `
          const key = document.querySelector('.keyboard-wrap [data-device-key="AltRight"]');
          key.click();
          await __T.wait(25);
          document.getElementById("choice-reset").click();
          await __T.wait(70);
        `,
      );
      summary.push(resetDragBind);
      assertContainers(resetDragBind, { body: true, map: true });
      assert.equal(
        await evaluate(cdp, `document.querySelector('.keyboard-wrap [data-device-key="AltRight"]').classList.contains("bound")`),
        false,
      );

      // Clear search so the item drag can reorder; keep a non-zero scroll to
      // prove the list does not jump back to the top. Reorder Macro 30 before
      // Macro 01 by dragging the item itself to the insertion line.
      await evaluate(
        cdp,
        `(() => {
          const search = document.getElementById("macro-search");
          search.value = "";
          search.dispatchEvent(new Event("input", { bubbles: true }));
          search.focus();
          const sidebar = document.querySelector(".device-sidebar");
          sidebar.scrollTop = 20;
          window.__scrollTopBeforeDrag = sidebar.scrollTop;
        })()`,
      );
      await delay(40);
      const reorder = await measure(
        cdp,
        "(r1) reorder macros by dragging the item",
        `
          const item = document.querySelector('.macro-item[data-macro-id="m30"]');
          const target = document.querySelector('.macro-item[data-macro-id="m1"]');
          const targetRect = target.getBoundingClientRect();
          const x = targetRect.left + 10;
          const y = targetRect.top + 1;
          const original = document.elementFromPoint;
          document.elementFromPoint = () => target;
          const options = { bubbles: true, cancelable: true, button: 0, pointerId: 1, pointerType: "mouse" };
          item.dispatchEvent(new PointerEvent("pointerdown", { ...options, clientX: 20, clientY: 300 }));
          document.dispatchEvent(new PointerEvent("pointermove", { ...options, clientX: x, clientY: y }));
          window.__reorderDropState = {
            markers: document.querySelectorAll(".macro-item.drop-before, .macro-item.drop-after").length,
            markerOnTarget: target.classList.contains("drop-before"),
          };
          document.dispatchEvent(new PointerEvent("pointerup", { ...options, clientX: x, clientY: y }));
          document.elementFromPoint = original;
          await __T.wait(120);
        `,
      );
      summary.push(reorder);
      assertContainers(reorder, { body: true, map: true });
      const reorderState = await evaluate(
        cdp,
        `(() => ({
          order: Array.from(document.querySelectorAll(".macro-item")).slice(0, 4).map((item) => item.dataset.macroId),
          scrollTop: document.querySelector(".device-sidebar").scrollTop,
          searchValue: document.getElementById("macro-search").value,
          dropState: window.__reorderDropState,
          lingering: document.querySelectorAll(".macro-item.drop-before, .macro-item.drop-after, .drag-ghost").length,
          bodyDragging: document.body.classList.contains("macro-dragging"),
        }))()`,
      );
      assert.deepEqual(reorderState.order, ["m30", "m1", "m2", "m3"]);
      assert.equal(reorderState.dropState.markers, 1, "one insertion line should be shown");
      assert.equal(reorderState.dropState.markerOnTarget, true, "insertion line should precede the target");
      assert.equal(reorderState.lingering, 0, "drop line and ghost should be removed after drop");
      assert.equal(reorderState.bodyDragging, false);
      assert.ok(reorderState.scrollTop > 0, "reorder should not send the sidebar back to the top");
      assert.equal(reorderState.searchValue, "");
      assert.equal(reorder.sameMacros.m30, true);
      assert.equal(reorder.sameMacros.m1, true);
      assert.equal(reorder.sameMacros.m2, true);

      // Tiny movements below 5 px must not start a drag.
      const belowThreshold = await measure(
        cdp,
        "(r2) movement below 5 px does not drag",
        `
          const item = document.querySelector('.macro-item[data-macro-id="m2"]');
          const original = document.elementFromPoint;
          document.elementFromPoint = () => document.querySelector('.macro-item[data-macro-id="m30"]');
          const options = { bubbles: true, cancelable: true, button: 0, pointerId: 2, pointerType: "mouse" };
          item.dispatchEvent(new PointerEvent("pointerdown", { ...options, clientX: 20, clientY: 260 }));
          document.dispatchEvent(new PointerEvent("pointermove", { ...options, clientX: 23, clientY: 262 }));
          window.__thresholdState = {
            bodyDragging: document.body.classList.contains("macro-dragging"),
            markers: document.querySelectorAll(".macro-item.drop-before, .macro-item.drop-after").length,
            ghosts: document.querySelectorAll(".drag-ghost").length,
          };
          document.dispatchEvent(new PointerEvent("pointerup", { ...options, clientX: 23, clientY: 262 }));
          document.elementFromPoint = original;
        `,
      );
      summary.push(belowThreshold);
      assertContainers(belowThreshold, { body: true, map: true });
      assert.deepEqual(
        await evaluate(
          cdp,
          `({ ...window.__thresholdState, order: Array.from(document.querySelectorAll(".macro-item")).slice(0, 4).map((item) => item.dataset.macroId) })`,
        ),
        { bodyDragging: false, markers: 0, ghosts: 0, order: ["m30", "m1", "m2", "m3"] },
      );

      // Escape cancels an active drag without reordering.
      const cancelWithEscape = await measure(
        cdp,
        "(r3) Escape cancels item drag",
        `
          const item = document.querySelector('.macro-item[data-macro-id="m2"]');
          const target = document.querySelector('.macro-item[data-macro-id="m30"]');
          const targetRect = target.getBoundingClientRect();
          const x = targetRect.left + 10;
          const y = targetRect.top + 1;
          const original = document.elementFromPoint;
          document.elementFromPoint = () => target;
          const options = { bubbles: true, cancelable: true, button: 0, pointerId: 3, pointerType: "mouse" };
          item.dispatchEvent(new PointerEvent("pointerdown", { ...options, clientX: 20, clientY: 300 }));
          document.dispatchEvent(new PointerEvent("pointermove", { ...options, clientX: x, clientY: y }));
          window.__escapeBefore = document.querySelectorAll(".macro-item.drop-before, .macro-item.drop-after").length;
          document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
          document.dispatchEvent(new PointerEvent("pointerup", { ...options, clientX: x, clientY: y }));
          document.elementFromPoint = original;
          await __T.wait(60);
        `,
      );
      summary.push(cancelWithEscape);
      assertContainers(cancelWithEscape, { body: true, map: true });
      assert.deepEqual(
        await evaluate(
          cdp,
          `({
            markersBefore: window.__escapeBefore,
            lingering: document.querySelectorAll(".macro-item.drop-before, .macro-item.drop-after, .drag-ghost").length,
            bodyDragging: document.body.classList.contains("macro-dragging"),
            order: Array.from(document.querySelectorAll(".macro-item")).slice(0, 4).map((item) => item.dataset.macroId),
          })`,
        ),
        { markersBefore: 1, lingering: 0, bodyDragging: false, order: ["m30", "m1", "m2", "m3"] },
      );

      // Dropping outside the sidebar and map does nothing.
      const dropOutside = await measure(
        cdp,
        "(r4) dropping outside does nothing",
        `
          const item = document.querySelector('.macro-item[data-macro-id="m2"]');
          const original = document.elementFromPoint;
          document.elementFromPoint = () => document.body;
          const options = { bubbles: true, cancelable: true, button: 0, pointerId: 4, pointerType: "mouse" };
          item.dispatchEvent(new PointerEvent("pointerdown", { ...options, clientX: 20, clientY: 300 }));
          document.dispatchEvent(new PointerEvent("pointermove", { ...options, clientX: window.innerWidth - 10, clientY: 200 }));
          window.__outsideState = {
            markers: document.querySelectorAll(".macro-item.drop-before, .macro-item.drop-after").length,
          };
          document.dispatchEvent(new PointerEvent("pointerup", { ...options, clientX: window.innerWidth - 10, clientY: 200 }));
          document.elementFromPoint = original;
          await __T.wait(60);
        `,
      );
      summary.push(dropOutside);
      assertContainers(dropOutside, { body: true, map: true });
      assert.deepEqual(
        await evaluate(
          cdp,
          `({
            markers: window.__outsideState.markers,
            lingering: document.querySelectorAll(".macro-item.drop-before, .macro-item.drop-after, .drag-ghost").length,
            order: Array.from(document.querySelectorAll(".macro-item")).slice(0, 4).map((item) => item.dataset.macroId),
          })`,
        ),
        { markers: 0, lingering: 0, order: ["m30", "m1", "m2", "m3"] },
      );

      // (b4) Delete Macro 29 from the list.
      const deleteMacro = await measure(
        cdp,
        "(b4) delete macro via list",
        `
          document.querySelector('[data-delete-macro="m29"]').click();
          await __T.wait(30);
          document.querySelector(".modal-footer .btn-danger").click();
          await __T.wait(110);
        `,
      );
      summary.push(deleteMacro);
      assertContainers(deleteMacro, { body: true, map: true, removedMacros: ["m29"] });
      const afterDelete = await evaluate(
        cdp,
        `({
          exists: Boolean(document.querySelector('.macro-item[data-macro-id="m29"]')),
          count: document.querySelectorAll(".macro-item").length,
          searchValue: document.getElementById("macro-search").value,
        })`,
      );
      assert.equal(afterDelete.exists, false);
      assert.equal(afterDelete.count, 29);
      assert.equal(afterDelete.searchValue, "");

      // Pause toggle updates only the status pill and the pause button.
      const pauseClick = await measure(
        cdp,
        "(p1) pause toggle",
        `document.getElementById("toggle-pause").click(); await __T.wait(80);`,
      );
      summary.push(pauseClick);
      assertContainers(pauseClick, { body: true, map: true });
      const paused = await state();
      assert.equal(paused.pauseState, "true");
      assert.notEqual(paused.statusText, "");

      // Backend engine-paused event updates status without rebuilding.
      const pauseEvent = await measure(
        cdp,
        "(p2) engine-paused event",
        `window.__MACRIT_TEST__.emit("engine-paused", false); await __T.wait(60);`,
      );
      summary.push(pauseEvent);
      assertContainers(pauseEvent, { body: true, map: true });
      const resumed = await state();
      assert.equal(resumed.pauseState, "false");

      // Search and scroll before switching tabs.
      await evaluate(
        cdp,
        `(() => {
          const search = document.getElementById("macro-search");
          search.value = "Macro";
          search.dispatchEvent(new Event("input", { bubbles: true }));
          document.querySelector('.keyboard-wrap [data-device-key="KeyA"]').focus();
          const sidebar = document.querySelector(".device-sidebar");
          sidebar.scrollTop = 140;
          window.__scrollTop = sidebar.scrollTop;
        })()`,
      );
      await delay(30);
      const scrollBeforeTabs = await evaluate(cdp, "window.__scrollTop");

      // (c1) Switch keyboard -> mouse: shell/sidebar/list/search stay, canvas swaps.
      const tabToMouse = await measure(
        cdp,
        "(c1) tab keyboard -> mouse",
        `
          document.querySelector('[data-device-tab="mouse"]').click();
          await __T.wait(25);
        `,
        30,
      );
      summary.push(tabToMouse);
      assertContainers(tabToMouse, { body: false, map: false });
      assert.equal(tabToMouse.same.foot, false);
      const transitionMid = await evaluate(
        cdp,
        `(() => {
          const views = Array.from(document.querySelectorAll(".canvas-stage .canvas-view"));
          return {
            count: views.length,
            leaving: views.some((view) => view.classList.contains("canvas-view-leaving")),
            overlay: views.some((view) => view.classList.contains("canvas-view-overlay")),
            stageHeight: document.querySelector(".canvas-stage").getBoundingClientRect().height,
          };
        })()`,
      );
      assert.equal(transitionMid.count, 2, "old and new views should coexist during fade");
      assert.equal(transitionMid.leaving, true, "old view should fade out");
      assert.equal(transitionMid.overlay, true, "new view should be prepared under the old one");
      assert.ok(transitionMid.stageHeight > 100, "canvas height should be kept during the fade");
      await delay(260);
      const mouseState = await state();
      assert.equal(mouseState.viewCount, 1);
      assert.equal(mouseState.viewDevice, "mouse");
      assert.equal(mouseState.hash, "#/device/mouse");
      assert.equal(mouseState.searchValue, "Macro");
      assert.equal(mouseState.scrollTop, scrollBeforeTabs);
      assert.equal(mouseState.activeDeviceTab, "mouse", "focus should move to the selected tab");
      assert.equal(mouseState.footOptions, false);
      assert.match(mouseState.tabMouseClass, /btn-secondary/);
      assert.doesNotMatch(mouseState.tabKeyboardClass, /btn-secondary/);
      const mouseMap = await evaluate(
        cdp,
        `({
          mouseStage: Boolean(document.querySelector(".canvas-stage > .canvas-view:last-child .mouse-stage")),
          keyboardWrap: Boolean(document.querySelector(".canvas-stage > .canvas-view:last-child .keyboard-wrap")),
          foot: Boolean(document.querySelector(".canvas-stage > .canvas-view:last-child .canvas-foot")),
        })`,
      );
      assert.deepEqual(mouseMap, { mouseStage: true, keyboardWrap: false, foot: true });

      // (c2) Switch mouse -> keyboard back.
      const tabToKeyboard = await measure(
        cdp,
        "(c2) tab mouse -> keyboard",
        `
          const tab = document.querySelector('[data-device-tab="keyboard"]');
          tab.focus();
          tab.click();
          await __T.wait(25);
        `,
        30,
      );
      summary.push(tabToKeyboard);
      assertContainers(tabToKeyboard, { body: false, map: false });
      await delay(260);
      const keyboardState = await state();
      assert.equal(keyboardState.viewCount, 1);
      assert.equal(keyboardState.viewDevice, "keyboard");
      assert.equal(keyboardState.hash, "#/device/keyboard");
      assert.equal(keyboardState.searchValue, "Macro");
      assert.equal(keyboardState.scrollTop, scrollBeforeTabs);
      assert.equal(keyboardState.footOptions, true, "keyboard footer controls should be back");
      assert.equal(keyboardState.activeDeviceTab, "keyboard");
      assert.match(keyboardState.tabKeyboardClass, /btn-secondary/);

      // Keyboard map bind actions after tab switches continue incrementally.
      const bindKeyT = await measure(
        cdp,
        "(a3) bind KeyT via drop after tab return",
        `
          const key = document.querySelector('.keyboard-wrap [data-device-key="KeyT"]');
          const event = new Event("drop", { bubbles: true, cancelable: true });
          event.dataTransfer = { getData: () => "m4" };
          key.dispatchEvent(event);
          await __T.wait(70);
        `,
      );
      summary.push(bindKeyT);
      assertContainers(bindKeyT, { body: true, map: true });
      assert.equal(
        await evaluate(
          cdp,
          `document.querySelector('.keyboard-wrap [data-device-key="KeyT"]').classList.contains("bound")`,
        ),
        true,
      );

      // Reduced motion: tab swap is immediate and does not leave a leaving view.
      await cdp.send("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-reduced-motion", value: "reduce" }],
      });
      await evaluate(
        cdp,
        `document.querySelector(".device-sidebar").scrollTop = 120; window.__scrollTopReduced = document.querySelector(".device-sidebar").scrollTop;`,
      );
      const reducedSwap = await measure(
        cdp,
        "(c3) reduced-motion tab switch",
        `document.querySelector('[data-device-tab="mouse"]').click(); await __T.wait(20);`,
        20,
      );
      summary.push(reducedSwap);
      assertContainers(reducedSwap, { body: false, map: false });
      const reducedState = await evaluate(
        cdp,
        `({
          views: document.querySelectorAll(".canvas-view").length,
          leaving: Boolean(document.querySelector(".canvas-view-leaving")),
          device: document.querySelector(".canvas-view").dataset.deviceView,
          searchValue: document.getElementById("macro-search").value,
          scrollTop: document.querySelector(".device-sidebar").scrollTop,
          hash: location.hash,
        })`,
      );
      assert.equal(reducedState.views, 1);
      assert.equal(reducedState.leaving, false);
      assert.equal(reducedState.device, "mouse");
      assert.equal(reducedState.searchValue, "Macro");
      assert.equal(reducedState.scrollTop, await evaluate(cdp, "window.__scrollTopReduced"));
      assert.equal(reducedState.hash, "#/device/mouse");
      await cdp.send("Emulation.setEmulatedMedia", { features: [] });

      // Mouse bindings, counter and SVG shapes update in place.
      const bindM4 = await measure(
        cdp,
        "(m1) bind mouse M4 via drop",
        `
          const el = document.querySelector('svg [data-device-key="M4"]');
          const event = new Event("drop", { bubbles: true, cancelable: true });
          event.dataTransfer = { getData: () => "m1" };
          el.dispatchEvent(event);
          await __T.wait(70);
        `,
      );
      summary.push(bindM4);
      assertContainers(bindM4, { body: true, map: true });
      const afterM4 = await evaluate(
        cdp,
        `(() => {
          const callout = document.querySelector('.callout[data-callout-key="M4"]');
          const shape = document.querySelector('[data-mouse-shape="M4"]');
          const item = document.querySelector('.macro-item[data-macro-id="m1"]');
          return {
            bound: callout.classList.contains("bound"),
            small: callout.querySelector("small").textContent,
            fill: shape.getAttribute("fill"),
            stroke: shape.getAttribute("stroke"),
            badge: Boolean(item.querySelector(".macro-badge.assigned")),
            hint: document.querySelector(".canvas-hint").textContent,
          };
        })()`,
      );
      assert.equal(afterM4.bound, true);
      assert.equal(afterM4.small, "Macro 01");
      assert.equal(afterM4.fill, "var(--svg-side-active)");
      assert.equal(afterM4.stroke, "var(--svg-side-active-stroke)");
      assert.equal(afterM4.badge, true);
      assert.equal(afterM4.hint.includes("1"), true);

      const bindM5 = await measure(
        cdp,
        "(m2) bind mouse M5 via callout picker",
        `
          document.querySelector('.callout[data-callout-key="M5"]').click();
          await __T.wait(25);
          document.getElementById("choice-select").click();
          await __T.wait(25);
          document.querySelector('[data-pick-macro="m2"]').click();
          await __T.wait(70);
        `,
      );
      summary.push(bindM5);
      assertContainers(bindM5, { body: true, map: true });
      const afterM5 = await evaluate(
        cdp,
        `(() => {
          const callout = document.querySelector('.callout[data-callout-key="M5"]');
          const shape = document.querySelector('[data-mouse-shape="M5"]');
          const item = document.querySelector('.macro-item[data-macro-id="m2"]');
          return {
            bound: callout.classList.contains("bound"),
            small: callout.querySelector("small").textContent,
            fill: shape.getAttribute("fill"),
            badge: Boolean(item.querySelector(".macro-badge.assigned")),
            hint: document.querySelector(".canvas-hint").textContent,
          };
        })()`,
      );
      assert.equal(afterM5.bound, true);
      assert.equal(afterM5.small, "Macro 02");
      assert.equal(afterM5.fill, "var(--svg-side-active)");
      assert.equal(afterM5.badge, true);
      assert.equal(afterM5.hint.includes("2"), true);

      const disableM5 = await measure(
        cdp,
        "(m3) disable mouse M5 via dialog",
        `
          document.querySelector('.callout[data-callout-key="M5"]').click();
          await __T.wait(25);
          document.getElementById("choice-disable").click();
          await __T.wait(70);
        `,
      );
      summary.push(disableM5);
      assertContainers(disableM5, { body: true, map: true });
      const afterDisableM5 = await evaluate(
        cdp,
        `(() => {
          const callout = document.querySelector('.callout[data-callout-key="M5"]');
          const shape = document.querySelector('[data-mouse-shape="M5"]');
          return {
            disabled: callout.classList.contains("disabled"),
            bound: callout.classList.contains("bound"),
            fill: shape.getAttribute("fill"),
            stroke: shape.getAttribute("stroke"),
            hint: document.querySelector(".canvas-hint").textContent,
          };
        })()`,
      );
      assert.equal(afterDisableM5.disabled, true);
      assert.equal(afterDisableM5.bound, false);
      assert.equal(afterDisableM5.fill, "var(--svg-side-disabled)");
      assert.equal(afterDisableM5.stroke, "var(--svg-side-disabled-stroke)");
      assert.equal(afterDisableM5.hint.includes("1"), true);

      const resetM4 = await measure(
        cdp,
        "(m4) reset mouse M4 via dialog",
        `
          document.querySelector('.callout[data-callout-key="M4"]').click();
          await __T.wait(25);
          document.getElementById("choice-reset").click();
          await __T.wait(70);
        `,
      );
      summary.push(resetM4);
      assertContainers(resetM4, { body: true, map: true });
      const afterResetM4 = await evaluate(
        cdp,
        `(() => {
          const callout = document.querySelector('.callout[data-callout-key="M4"]');
          const shape = document.querySelector('[data-mouse-shape="M4"]');
          const item = document.querySelector('.macro-item[data-macro-id="m1"]');
          return {
            bound: callout.classList.contains("bound"),
            disabled: callout.classList.contains("disabled"),
            fill: shape.getAttribute("fill"),
            stroke: shape.getAttribute("stroke"),
            badge: Boolean(item.querySelector(".macro-badge.assigned")),
            hint: document.querySelector(".canvas-hint").textContent,
          };
        })()`,
      );
      assert.equal(afterResetM4.bound, false);
      assert.equal(afterResetM4.disabled, false);
      assert.equal(afterResetM4.fill, "var(--svg-side-default)");
      assert.equal(afterResetM4.stroke, "var(--outline-text)");
      assert.equal(afterResetM4.badge, false);
      assert.equal(afterResetM4.hint.includes("VÍNCULO"), false);

      // Mouse chip bind/unbind keeps the SVG and measures: bind M2, check the
      // chip, unbind using the chip's own button and check the SVG node stays.
      const bindM2 = await measure(
        cdp,
        "(m5) bind mouse M2 via drop",
        `
          window.__mouseSvg = document.querySelector('.mouse-stage svg');
          const el = document.querySelector('.callout[data-callout-key="M2"]');
          const event = new Event("drop", { bubbles: true, cancelable: true });
          event.dataTransfer = { getData: () => "m3" };
          el.dispatchEvent(event);
          await __T.wait(70);
        `,
      );
      summary.push(bindM2);
      assertContainers(bindM2, { body: true, map: true });
      const chipState = await evaluate(
        cdp,
        `(() => {
          const callout = document.querySelector('.callout[data-callout-key="M2"]');
          return {
            sameSvg: document.querySelector('.mouse-stage svg') === window.__mouseSvg,
            bound: callout.classList.contains("bound"),
            chip: callout.querySelector(".callout-chip-name")?.textContent || "",
            chipTitle: callout.querySelector(".callout-chip")?.getAttribute("title") || "",
            unbindButton: Boolean(callout.querySelector("[data-unbind-mouse]")),
          };
        })()`,
      );
      assert.deepEqual(chipState, {
        sameSvg: true,
        bound: true,
        chip: "Macro 03",
        chipTitle: "Macro 03",
        unbindButton: true,
      });

      const unbindChip = await measure(
        cdp,
        "(m6) unbind mouse M2 via chip",
        `
          document.querySelector('.callout[data-callout-key="M2"] [data-unbind-mouse]').click();
          await __T.wait(70);
        `,
      );
      summary.push(unbindChip);
      assertContainers(unbindChip, { body: true, map: true });
      const mouseGeometry = await evaluate(
        cdp,
        `(() => {
          const center = (el) => {
            const r = el.getBoundingClientRect();
            return { x: r.x + r.width / 2, y: r.y + r.height / 2, r };
          };
          const distance = (a, b) => Math.max(
            a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom, 0,
          );
          const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
          const out = {
            sameSvg: document.querySelector('.mouse-stage svg') === window.__mouseSvg,
            m2BoundAfterUnbind: document.querySelector('.callout[data-callout-key="M2"]').classList.contains("bound"),
            stage: document.querySelector(".mouse-stage").getBoundingClientRect(),
            diagram: document.querySelector(".mouse-diagram").getBoundingClientRect(),
            canvasScrollFits: (() => {
              const canvas = document.querySelector(".device-canvas");
              return canvas.scrollHeight <= canvas.clientHeight + 1;
            })(),
            buttons: {},
          };
          for (const key of ["M1", "M2", "M3", "M4", "M5"]) {
            const box = document.querySelector('.callout[data-callout-key="' + key + '"]');
            const line = document.querySelector('.mouse-line[data-mouse-group="' + key + '"]');
            const dot = document.querySelector('.mouse-dot[data-mouse-group="' + key + '"]');
            const lock = document.querySelector('.m1-lock');
            const shape = document.querySelector('[data-mouse-group="' + key + '"].mouse-shape');
            const marker = key === "M1" ? lock : dot;
            const boxRect = box.getBoundingClientRect();
            const lineRect = line.getBoundingClientRect();
            const markerRect = marker.getBoundingClientRect();
            const shapeRect = shape.getBoundingClientRect();
            const bc = center(box);
            const lc = center(line);
            const mc = center(marker);
            const sc = center(shape);
            out.buttons[key] = {
              boxCenter: { x: bc.x, y: bc.y },
              lineCenter: { x: lc.x, y: lc.y },
              markerCenter: { x: mc.x, y: mc.y },
              shapeCenter: { x: sc.x, y: sc.y },
              boxDotGap: distance(boxRect, markerRect),
              lineOutsideBox: !(lineRect.left < boxRect.right - 0.5 && lineRect.right > boxRect.left + 0.5 && lineRect.top < boxRect.bottom - 0.5 && lineRect.bottom > boxRect.top + 0.5),
              boxBoxOverlapShape: overlaps(boxRect, shapeRect),
              markerInsideShape:
                markerRect.left > shapeRect.left &&
                markerRect.right < shapeRect.right &&
                markerRect.top > shapeRect.top &&
                markerRect.bottom < shapeRect.bottom,
              markerOffsetX: Math.abs(mc.x - sc.x),
              markerOffsetY: Math.abs(mc.y - sc.y),
            };
          }
          out.m5m4Gap = distance(
            document.querySelector('.callout[data-callout-key="M5"]').getBoundingClientRect(),
            document.querySelector('.callout[data-callout-key="M4"]').getBoundingClientRect(),
          );
          const d = out.diagram;
          out.boxesInsideDiagram = ["M1", "M2", "M3", "M4", "M5"].every((key) => {
            const r = document.querySelector('.callout[data-callout-key="' + key + '"]').getBoundingClientRect();
            return r.left >= d.left - 0.5 && r.top >= d.top - 0.5 && r.right <= d.right + 0.5 && r.bottom <= d.bottom + 0.5;
          });
          return out;
        })()`,
      );
      assert.equal(mouseGeometry.sameSvg, true);
      assert.equal(mouseGeometry.m2BoundAfterUnbind, false);
      assert.equal(mouseGeometry.boxesInsideDiagram, true);
      assert.equal(mouseGeometry.canvasScrollFits, true, "mouse canvas should not scroll vertically");
      for (const key of ["M1", "M2", "M3", "M4", "M5"]) {
        const b = mouseGeometry.buttons[key];
        const horizontal = key !== "M3";
        const axis = (center) => (horizontal ? center.y : center.x);
        assert.ok(
          Math.abs(axis(b.boxCenter) - axis(b.lineCenter)) <= 0.5,
          `${key}: line axis vs box centre off by ${Math.abs(axis(b.boxCenter) - axis(b.lineCenter))}`,
        );
        assert.ok(
          Math.abs(axis(b.boxCenter) - axis(b.markerCenter)) <= 0.5,
          `${key}: marker axis vs box centre off by ${Math.abs(axis(b.boxCenter) - axis(b.markerCenter))}`,
        );
        assert.ok(
          Math.abs(axis(b.markerCenter) - axis(b.shapeCenter)) <= 0.5,
          `${key}: marker axis vs physical button off by ${Math.abs(axis(b.markerCenter) - axis(b.shapeCenter))}`,
        );
        assert.ok(b.boxDotGap >= 9.5, `${key}: box/dot gap ${b.boxDotGap}`);
        assert.ok(b.boxBoxOverlapShape === false, `${key}: box overlaps physical button ${JSON.stringify(b)}`);
        if (key !== "M1") {
          assert.equal(b.markerInsideShape, true, `${key}: dot must fit inside the physical button`);
          assert.ok(b.markerOffsetX <= 0.5, `${key}: dot x off centre by ${b.markerOffsetX}`);
          assert.ok(b.markerOffsetY <= 0.5, `${key}: dot y off centre by ${b.markerOffsetY}`);
        }
      }
      assert.ok(mouseGeometry.m5m4Gap >= 11.9, `M5/M4 box gap ${mouseGeometry.m5m4Gap}`);

      // Keyboard access (B6): logical Tab order, full aria-labels, M1 is
      // announced as protected and only shows the blocking toast, Enter opens
      // the dialog for other buttons and Escape closes it returning focus.
      const mouseA11y = await evaluate(
        cdp,
        `(async () => {
          const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
          const callouts = [...document.querySelectorAll(".mouse-stage .callout[data-callout-key]")];
          const order = callouts.map((el) => el.dataset.calloutKey);
          const focusables = callouts.filter((el) => el.tabIndex >= 0 && !el.disabled);
          const labels = Object.fromEntries(callouts.map((el) => [el.dataset.calloutKey, el.getAttribute("aria-label")]));
          const ariaDisabledM1 = callouts[0].getAttribute("aria-disabled");
          const m1 = document.querySelector('.callout[data-callout-key="M1"]');
          m1.focus();
          m1.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
          await wait(20);
          const m1Result = {
            modalOpen: Boolean(document.querySelector("#modal-root .modal")),
            toast: (document.querySelector("#toast-root")?.textContent || "").trim(),
            focusClass: document.activeElement === m1 ? "callout" : document.activeElement?.className || "",
          };
          const m2 = document.querySelector('.callout[data-callout-key="M2"]');
          m2.focus();
          m2.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
          await wait(30);
          const dialogOpen = Boolean(document.querySelector("#modal-root .modal"));
          const dialogTitle = document.querySelector("#modal-root .modal h2")?.textContent || "";
          document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
          await wait(30);
          return {
            order,
            focusableCount: focusables.length,
            labels,
            ariaDisabledM1,
            m1Result,
            dialogOpen,
            dialogTitle,
            dialogClosed: !document.querySelector("#modal-root .modal"),
            focusReturned: document.activeElement === m2,
            m1Cursor: getComputedStyle(m1).cursor,
            m2Cursor: getComputedStyle(m2).cursor,
          };
        })()`,
      );
      assert.deepEqual(mouseA11y.order, ["M1", "M2", "M3", "M4", "M5"]);
      assert.equal(mouseA11y.focusableCount, 5);
      assert.deepEqual(mouseA11y.labels, {
        M1: "Clique principal (M1): protegido, não recebe macros",
        M2: "Clique secundário (M2): sem macro. Enter para configurar",
        M3: "Clique do meio (M3): sem macro. Enter para configurar",
        M4: "Retroceder (M4): sem macro. Enter para configurar",
        M5: "Avançar (M5): desativado. Enter para configurar",
      });
      assert.equal(mouseA11y.ariaDisabledM1, "true");
      assert.equal(mouseA11y.m1Result.modalOpen, false);
      assert.ok(mouseA11y.m1Result.toast.length > 0, "M1 Enter should show the blocking toast");
      assert.equal(mouseA11y.dialogOpen, true, "Enter on M2 should open the button dialog");
      assert.ok(mouseA11y.dialogTitle.includes("M2"), "dialog title should identify M2");
      assert.equal(mouseA11y.dialogClosed, true, "Escape should close the dialog");
      assert.equal(mouseA11y.focusReturned, true, "focus should return to the callout");
      assert.equal(mouseA11y.m1Cursor, "not-allowed");
      assert.equal(mouseA11y.m2Cursor, "pointer");

      // Chip unbind only removes the clicked mouse button binding; another
      // binding of the same macro on the keyboard stays linked.
      const chipUnbindSetup = await evaluate(
        cdp,
        `(async () => {
          const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
          document.querySelector('[data-device-tab="keyboard"]').click();
          await wait(300);
          const key = document.querySelector('.keyboard-wrap [data-device-key="KeyU"]');
          const keyDrop = new Event("drop", { bubbles: true, cancelable: true });
          keyDrop.dataTransfer = { getData: () => "m6" };
          key.dispatchEvent(keyDrop);
          await wait(80);
          const keyState = {
            bound: key.classList.contains("bound"),
            macro: key.querySelector(".key-macro")?.textContent || "",
          };
          document.querySelector('[data-device-tab="mouse"]').click();
          await wait(300);
          const callout = document.querySelector('.callout[data-callout-key="M3"]');
          const mouseDrop = new Event("drop", { bubbles: true, cancelable: true });
          mouseDrop.dataTransfer = { getData: () => "m6" };
          callout.dispatchEvent(mouseDrop);
          await wait(80);
          const mouseCallout = document.querySelector('.callout[data-callout-key="M3"]');
          return {
            keyState,
            mouseBound: mouseCallout.classList.contains("bound"),
            chip: mouseCallout.querySelector(".callout-chip-name")?.textContent || "",
          };
        })()`,
      );
      assert.deepEqual(chipUnbindSetup, {
        keyState: { bound: true, macro: "Macro 06" },
        mouseBound: true,
        chip: "Macro 06",
      });

      const unbindChipKeepsKeyboard = await measure(
        cdp,
        "(m7) chip unbind keeps keyboard link",
        `
          document.querySelector('.callout[data-callout-key="M3"] [data-unbind-mouse]').click();
          await __T.wait(80);
        `,
      );
      summary.push(unbindChipKeepsKeyboard);
      assertContainers(unbindChipKeepsKeyboard, { body: true, map: true });
      const afterChipUnbind = await evaluate(
        cdp,
        `(() => {
          const callout = document.querySelector('.callout[data-callout-key="M3"]');
          return {
            mouseBound: callout.classList.contains("bound"),
            bindings: window.__MACRIT_TEST__.state.bindings
              .filter((binding) => binding.macroId === "m6")
              .map((binding) => ({
                device: binding.device,
                buttonId: binding.buttonId,
                macroId: binding.macroId,
              })),
          };
        })()`,
      );
      assert.equal(afterChipUnbind.mouseBound, false);
      assert.deepEqual(afterChipUnbind.bindings, [
        { device: "keyboard", buttonId: "KeyU", macroId: "m6" },
      ]);
      const keyboardAfterChip = await evaluate(
        cdp,
        `(async () => {
          const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
          document.querySelector('[data-device-tab="keyboard"]').click();
          await wait(300);
          const key = document.querySelector('.keyboard-wrap [data-device-key="KeyU"]');
          return {
            bound: key.classList.contains("bound"),
            macro: key.querySelector(".key-macro")?.textContent || "",
          };
        })()`,
      );
      assert.deepEqual(keyboardAfterChip, { bound: true, macro: "Macro 06" });

      // Print the per-action mutation report so failures are easy to diagnose.
      const report = summary
        .map(
          (entry) =>
            `${entry.label}: records=${entry.mutations} added=${entry.added} removed=${entry.removed} time=${entry.elapsed}ms`,
        )
        .join("\n");
      t.diagnostic(report);
    } finally {
      if (cdp) {
        try {
          await Promise.race([cdp.send("Browser.close"), delay(1500)]);
        } catch {
          /* browser may already be gone */
        }
        cdp.close();
      }
      try {
        browser.kill();
      } catch {
        /* already exited */
      }
      await new Promise((resolve) => server.close(resolve));
      await delay(150);
      try {
        fs.rmSync(userDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      } catch {
        /* temporary profile lock on Windows */
      }
    }
  },
);
