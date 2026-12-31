/*
 * DOM tests for the home screen: incremental card updates when switching /
 * creating / deleting profiles, dismissible tip without layout hole, vertical
 * centering, hover/focus stability and the narrow layout. Runs the real
 * frontend in headless Chromium/Edge through the DevTools protocol with the
 * Tauri API mocked, and skips when no browser is available.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const MouseLayout = require("../frontend/mouse-layout.js");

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

function sceneFor(scenario) {
  if (scenario === "empty") {
    return {
      profiles: [],
      activeProfileId: "",
      macros: [],
      bindings: [],
    };
  }
  if (scenario === "single") {
    return {
      profiles: [
        { id: "default", name: "Default", isDefault: true, keyboardSize: "100", keyboardLayout: "abnt2" },
      ],
      activeProfileId: "default",
      macros: [
        { id: "m1", profileId: "default", name: "Abrir jogo", macroType: "once", actions: [] },
      ],
      bindings: [
        { profileId: "default", device: "keyboard", buttonId: "KeyQ", macroId: "m1", disabled: false },
      ],
    };
  }
  return {
    profiles: [
      { id: "default", name: "Default", isDefault: true, keyboardSize: "100", keyboardLayout: "abnt2" },
      { id: "jogos", name: "Jogos", isDefault: false, keyboardSize: "100", keyboardLayout: "abnt2" },
      { id: "todos", name: "Todos", isDefault: false, keyboardSize: "100", keyboardLayout: "abnt2" },
    ],
    activeProfileId: "default",
    macros: [
      { id: "m1", profileId: "default", name: "Abrir jogo", macroType: "once", actions: [] },
      { id: "j1", profileId: "jogos", name: "Abrir jogo", macroType: "once", actions: [] },
      { id: "j2", profileId: "jogos", name: "auto-run", macroType: "once", actions: [] },
      { id: "j3", profileId: "todos", name: "Tudo", macroType: "once", actions: [] },
    ],
    bindings: [
      { profileId: "default", device: "keyboard", buttonId: "KeyQ", macroId: "m1", disabled: false },
      { profileId: "jogos", device: "keyboard", buttonId: "KeyQ", macroId: "j1", disabled: false },
      { profileId: "jogos", device: "mouse", buttonId: "M5", macroId: "j2", disabled: false },
      { profileId: "todos", device: "mouse", buttonId: "M2", macroId: "j3", disabled: false },
      { profileId: "todos", device: "mouse", buttonId: "M3", macroId: "j3", disabled: false },
      { profileId: "todos", device: "mouse", buttonId: "M4", macroId: "j3", disabled: false },
      { profileId: "todos", device: "mouse", buttonId: "M5", macroId: "j3", disabled: false },
    ],
  };
}

function testPageHtml(scenario) {
  const source = fs.readFileSync(path.join(FRONTEND, "index.html"), "utf8");
  const scene = sceneFor(scenario);
  const mock = `<script>
(() => {
  const state = ${JSON.stringify(scene)};
  const listeners = {};
  const reorderCalls = [];
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const snapshot = () => ({
    profiles: clone(state.profiles),
    activeProfileId: state.activeProfileId,
    macros: clone(state.macros.filter((macro) => macro.profileId === state.activeProfileId)),
    bindings: clone(state.bindings.filter((binding) => binding.profileId === state.activeProfileId)),
    enginePaused: false,
    recording: false,
    closeToTray: false,
    startWithWindows: false,
    warnings: [],
  });
  const activeBinding = (device, buttonId) =>
    state.bindings.find(
      (binding) =>
        binding.profileId === state.activeProfileId &&
        binding.device === device &&
        binding.buttonId === buttonId,
    );
  async function invoke(command, args = {}) {
    if (command === "get_state") return snapshot();
    if (command === "get_app_version") return "1.0.8";
    if (command === "check_for_update") return null;
    if (command === "set_ui_language") return null;
    if (command === "set_settings") return { closeToTray: false, startWithWindows: false, autoSwitchProfiles: args.autoSwitchProfiles !== false };
    if (command === "select_profile") {
      if (!state.profiles.some((profile) => profile.id === args.profileId)) {
        throw new Error("unknown profile");
      }
      state.activeProfileId = args.profileId;
      return null;
    }
    if (command === "create_profile") {
      let seq = state.profiles.length + 1;
      while (state.profiles.some((profile) => profile.id === "p" + seq)) seq += 1;
      const id = "p" + seq;
      state.profiles.push({
        id,
        name: args.name,
        isDefault: false,
        keyboardSize: args.keyboardSize || "100",
        keyboardLayout: args.keyboardLayout || "abnt2",
        programs: Array.isArray(args.programs) ? args.programs.slice() : [],
      });
      state.activeProfileId = id;
      return null;
    }
    if (command === "delete_profile") {
      const index = state.profiles.findIndex((profile) => profile.id === args.profileId);
      if (index < 0) throw new Error("unknown profile");
      const wasActive = state.activeProfileId === args.profileId;
      state.profiles.splice(index, 1);
      state.macros = state.macros.filter((macro) => macro.profileId !== args.profileId);
      state.bindings = state.bindings.filter((binding) => binding.profileId !== args.profileId);
      if (wasActive) {
        const next = state.profiles[index] || state.profiles[0];
        state.activeProfileId = next ? next.id : "";
      }
      return null;
    }
    if (command === "reorder_profiles") {
      const ids = args.orderedIds || [];
      const current = state.profiles.map((profile) => profile.id);
      if (
        ids.length !== current.length ||
        new Set(ids).size !== ids.length ||
        ids.some((id) => !current.includes(id))
      ) {
        throw new Error("invalid profile order");
      }
      reorderCalls.push(ids.slice());
      state.profiles.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
      return null;
    }
    if (command === "rename_profile") {
      const profile = state.profiles.find((item) => item.id === args.profileId);
      if (profile) profile.name = args.name;
      return null;
    }
    if (command === "update_profile") {
      const profile = state.profiles.find((item) => item.id === args.profileId);
      if (profile) {
        profile.name = args.name;
        profile.programs = Array.isArray(args.programs) ? args.programs.slice() : [];
      }
      return null;
    }
    if (command === "profile_program_conflicts") return [];
    if (command === "set_binding") {
      const existing = activeBinding(args.device, args.buttonId);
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
      return null;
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
      return null;
    }
    if (command === "disable_binding") {
      const existing = activeBinding(args.device, args.buttonId);
      if (existing) existing.disabled = true;
      return null;
    }
    throw new Error("unhandled test command: " + command);
  }
  window.__MACRIT_TEST__ = { state, snapshot, reorderCalls };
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
      const [rawPath, query = ""] = request.url.split("?");
      const requestPath = decodeURIComponent(rawPath);
      if (requestPath === "/__test.html") {
        const scenario = new URLSearchParams(query).get("scenario") || "single";
        response.writeHead(200, { "Content-Type": MIME[".html"] });
        response.end(testPageHtml(scenario));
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
  const card = (device) => document.querySelector('[data-home-card="' + device + '"]');
  const preview = (device) => document.querySelector('[data-home-preview="' + device + '"]');
  const q = (selector) => document.querySelector(selector);
  const refs = () => ({
    screen: q("#home-screen"),
    topbar: q(".topbar"),
    main: q(".home-main"),
    inner: q(".home-inner"),
    content: q(".home-content"),
    heading: q(".home-heading"),
    grid: q(".device-grid"),
    keyboardCard: card("keyboard"),
    mouseCard: card("mouse"),
    keyboardPreview: preview("keyboard"),
    mousePreview: preview("mouse"),
    keyboardBadge: q('[data-home-card="keyboard"] [data-home-badge]'),
    mouseBadge: q('[data-home-card="mouse"] [data-home-badge]'),
    menu: q("#profile-menu"),
    footer: q(".home-footer"),
    notice: q("#home-profiles-tip"),
  });
  window.__T = {
    refs,
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    centerOffset() {
      const top = q(".topbar").getBoundingClientRect().bottom;
      const bottom = q(".home-footer").getBoundingClientRect().top;
      const rect = q(".home-content").getBoundingClientRect();
      return Math.abs((rect.top + rect.bottom) / 2 - (top + bottom) / 2);
    },
    rectOf(device) {
      const rect = card(device).getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    },
    async measure(label, action, waitMs = 80) {
      const htmlOf = (snapshot) => ({
        keyboardPreview: snapshot.keyboardPreview ? snapshot.keyboardPreview.innerHTML : null,
        mousePreview: snapshot.mousePreview ? snapshot.mousePreview.innerHTML : null,
        keyboardCard: snapshot.keyboardCard ? snapshot.keyboardCard.outerHTML : null,
        mouseCard: snapshot.mouseCard ? snapshot.mouseCard.outerHTML : null,
      });
      const before = refs();
      const beforeHtml = htmlOf(before);
      const records = [];
      const observer = new MutationObserver((list) => {
        for (const record of list) records.push(record);
      });
      observer.observe(document.getElementById("app"), {
        childList: true,
        subtree: true,
        attributes: true,
        characterData: true,
      });
      await action();
      await this.wait(waitMs);
      for (const record of observer.takeRecords()) records.push(record);
      observer.disconnect();
      const after = refs();
      const same = {};
      for (const [key, value] of Object.entries(before)) {
        same[key] = Boolean(value) && value === after[key];
      }
      const afterHtml = htmlOf(after);
      const changed = {
        keyboardPreview: beforeHtml.keyboardPreview !== afterHtml.keyboardPreview,
        mousePreview: beforeHtml.mousePreview !== afterHtml.mousePreview,
        keyboardCard: beforeHtml.keyboardCard !== afterHtml.keyboardCard,
        mouseCard: beforeHtml.mouseCard !== afterHtml.mouseCard,
      };
      const keysOf = (device) => {
        const node = preview(device);
        if (!node) return null;
        return [...node.querySelectorAll(".home-key")]
          .map((key) => (key.classList.contains("is-active") ? "*" : "") + key.textContent)
          .join(",");
      };
      const keyLegendOf = (device) => {
        const node = preview(device);
        const legend = node ? node.querySelector(".home-preview-legend") : null;
        return legend ? legend.textContent : null;
      };
      const mouseLinesOf = () => {
        const node = preview("mouse");
        if (!node) return null;
        return [...node.querySelectorAll(".home-preview-legend, .home-preview-sub")]
          .map((line) => line.textContent)
          .join(" | ");
      };
      const afterText = {
        keyboardBadge: after.keyboardBadge ? after.keyboardBadge.textContent : null,
        mouseBadge: after.mouseBadge ? after.mouseBadge.textContent : null,
        keyboardKeys: keysOf("keyboard"),
        keyboardLegend: keyLegendOf("keyboard"),
        mouseKeys: keysOf("mouse"),
        mouseLegend: keyLegendOf("mouse"),
        mouseLines: mouseLinesOf(),
        keyboardAria: after.keyboardCard ? after.keyboardCard.getAttribute("aria-label") : null,
        mouseAria: after.mouseCard ? after.mouseCard.getAttribute("aria-label") : null,
        profileName: q("[data-home-profile-name]")?.textContent || null,
        notice: Boolean(after.notice),
      };
      return { label, mutations: records.length, same, changed, afterText };
    },
    keysOf: (device) => {
      const node = preview(device);
      if (!node) return null;
      return [...node.querySelectorAll(".home-key")]
        .map((key) => (key.classList.contains("is-active") ? "*" : "") + key.textContent)
        .join(",");
    },
    keyLegendOf: (device) => {
      const node = preview(device);
      const legend = node ? node.querySelector(".home-preview-legend") : null;
      return legend ? legend.textContent : null;
    },
    mouseLinesOf: () => {
      const node = preview("mouse");
      if (!node) return null;
      return [...node.querySelectorAll(".home-preview-legend, .home-preview-sub")]
        .map((line) => line.textContent)
        .join(" | ");
    },
    mouseGeometry() {
      const svg = q(".home-mouse-svg");
      if (!svg) return null;
      const rect = svg.getBoundingClientRect();
      const stripe = preview("mouse").getBoundingClientRect();
      const text = q(".home-mouse-text").getBoundingClientRect();
      const boxOf = (el) => {
        const box = el.getBBox();
        return { x: box.x, y: box.y, width: box.width, height: box.height };
      };
      const body = svg.querySelector(".home-mouse-body");
      const buttons = {};
      for (const el of svg.querySelectorAll("[data-home-mouse-button]")) {
        const style = getComputedStyle(el);
        buttons[el.getAttribute("data-home-mouse-button")] = {
          ...boxOf(el),
          active: el.classList.contains("is-active"),
          fill: style.fill,
          stroke: style.stroke,
        };
      }
      const divider = svg.querySelector(".home-mouse-divider");
      return {
        width: rect.width,
        height: rect.height,
        top: rect.top,
        bottom: rect.bottom,
        left: rect.left,
        right: rect.right,
        preview: { top: stripe.top, bottom: stripe.bottom, left: stripe.left, right: stripe.right },
        textLeft: text.left,
        viewBox: svg.getAttribute("viewBox"),
        overflow: svg.getAttribute("overflow"),
        shapeRendering: svg.getAttribute("shape-rendering"),
        body: boxOf(body),
        divider: { d: divider.getAttribute("d"), strokeWidth: getComputedStyle(divider).strokeWidth },
        buttons,
      };
    },
  };
})()`;

async function waitForHome(cdp) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const ready = await evaluate(
        cdp,
        `document.readyState === "complete" && Boolean(document.querySelector("#home-screen")) && Boolean(document.querySelector('[data-home-card="keyboard"]'))`,
      );
      if (ready) return;
    } catch {
      /* navigation still in progress */
    }
    await delay(100);
  }
  throw new Error("app did not render the home screen");
}

async function openPage(cdp, port, scenario) {
  await cdp.send("Page.navigate", {
    url: `http://127.0.0.1:${port}/__test.html?scenario=${scenario}#/home`,
  });
  await waitForHome(cdp);
  await evaluate(cdp, PAGE_HELPERS);
}

async function measure(cdp, label, actionCode, waitMs = 80) {
  return evaluate(
    cdp,
    `window.__T.measure(${JSON.stringify(label)}, async () => {\n${actionCode}\n}, ${waitMs})`,
  );
}

test(
  "home screen updates cards incrementally, hides the tip without leaving space and stays centered",
  { timeout: 180000 },
  async (t) => {
    const browserPath = findBrowser();
    if (!browserPath || typeof WebSocket !== "function") {
      t.skip("no Chromium/Edge browser (or WebSocket support) available for DOM test");
      return;
    }

    const server = await startServer();
    const { port: serverPort } = server.address();
    const browserPort = await freePort();
    const userDir = fs.mkdtempSync(path.join(os.tmpdir(), "macrit-home-test-"));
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
        height: 800,
        deviceScaleFactor: 1,
        mobile: false,
      });

      // ---- Scenario single: only Default, tip visible -------------------
      await openPage(cdp, serverPort, "single");

      const initial = await evaluate(
        cdp,
        `(() => {
          const T = window.__T;
          return {
            title: document.querySelector(".home-heading h1").textContent,
            subtitle: document.querySelector(".home-heading p").textContent,
            profileButton: document.getElementById("profile-menu-btn").textContent.replace(/\\s+/g, " ").trim(),
            notice: Boolean(T.refs().notice),
            centerOffset: T.centerOffset(),
            keyboardBadge: T.refs().keyboardBadge.textContent,
            keyboardKeys: T.keysOf("keyboard"),
            keyboardLegend: T.keyLegendOf("keyboard"),
            mouseBadge: T.refs().mouseBadge.textContent,
            mouseLines: T.mouseLinesOf(),
            keyboardAria: T.refs().keyboardCard.getAttribute("aria-label"),
            cardCount: document.querySelectorAll("[data-home-card]").length,
            cardsHaveNestedInteractive: document.querySelectorAll("[data-home-card] button, [data-home-card] a").length,
          };
        })()`,
      );
      assert.equal(initial.title, "Qual dispositivo você quer configurar?");
      assert.equal(
        initial.subtitle,
        "As macros ficam no perfil e valem para o teclado e para o mouse.",
      );
      assert.ok(initial.profileButton.includes("Default"));
      assert.equal(initial.profileButton.includes("Selecionar perfil"), false);
      assert.equal(initial.notice, true);
      assert.ok(initial.centerOffset <= 2, `content should be vertically centered (${initial.centerOffset}px)`);
      assert.equal(initial.keyboardBadge, "1 botão ativo");
      assert.equal(initial.keyboardKeys, "*Q,Esc,F1,W,E,R");
      assert.equal(initial.keyboardLegend, "Q · Abrir jogo");
      assert.equal(initial.mouseBadge, "Nenhum botão ativo");
      assert.equal(initial.mouseLines, "Nenhum botão com macro ainda");
      assert.equal(initial.keyboardAria, "Teclado: 1 botão ativo. Configurar Teclado");
      assert.equal(initial.cardCount, 2);
      assert.equal(initial.cardsHaveNestedInteractive, 0, "cards must be a single interactive target");

      // Criar perfil: some a dica na hora (sem recriar casca/cards) e o
      // perfil novo fica ativo.
      await evaluate(cdp, `document.getElementById("profile-menu-btn").click()`);
      await evaluate(cdp, `document.querySelector("[data-open-profile]").click()`);
      await delay(60);
      const create = await measure(
        cdp,
        "create profile",
        `
          const input = document.querySelector("#new-profile-name");
          input.value = "Jogos";
          input.dispatchEvent(new Event("input", { bubbles: true }));
          document.querySelector("#confirm-create-profile").click();
          await __T.wait(120);
        `,
        120,
      );
      for (const key of ["screen", "topbar", "main", "inner", "content", "heading", "grid", "keyboardCard", "mouseCard", "footer"]) {
        assert.equal(create.same[key], true, `create profile: ${key} was recreated`);
      }
      assert.equal(create.afterText.profileName, "Jogos");
      assert.equal(create.afterText.keyboardBadge, "Nenhum botão ativo");
      assert.equal(create.afterText.mouseBadge, "Nenhum botão ativo");
      assert.equal(create.afterText.keyboardLegend, "Nenhuma tecla com macro ainda");
      assert.equal(create.afterText.mouseLines, "Nenhum botão com macro ainda");

      // Voltar ao Default (vinculo existente) e apagar Jogos: a dica volta
      // porque só restou o Default e ela não foi dispensada.
      await evaluate(cdp, `document.getElementById("profile-menu-btn").click()`);
      const backDefault = await measure(
        cdp,
        "select Default",
        `document.querySelector('[data-profile-id="default"]').click();`,
        120,
      );
      for (const key of ["screen", "main", "inner", "content", "grid", "keyboardCard", "mouseCard", "footer"]) {
        assert.equal(backDefault.same[key], true, `select Default: ${key} was recreated`);
      }
      assert.equal(backDefault.afterText.profileName, "Default");
      assert.equal(backDefault.afterText.keyboardBadge, "1 botão ativo");

      const createdProfileId = await evaluate(
        cdp,
        `window.__MACRIT_TEST__.state.profiles.find((profile) => profile.name === "Jogos").id`,
      );
      await evaluate(cdp, `document.getElementById("profile-menu-btn").click()`);
      await evaluate(cdp, `document.querySelector('[data-delete-profile="${createdProfileId}"]').click()`);
      await delay(60);
      const remove = await measure(
        cdp,
        "delete Jogos",
        `document.querySelector("#confirm-action").click();`,
        200,
      );
      for (const key of ["screen", "main", "inner", "content", "grid", "keyboardCard", "mouseCard", "footer"]) {
        assert.equal(remove.same[key], true, `delete Jogos: ${key} was recreated`);
      }
      assert.equal(remove.afterText.notice, true, "tip must return when only Default remains");
      const backCenter = await evaluate(cdp, `window.__T.centerOffset()`);
      assert.ok(backCenter <= 3, `content should center with the tip back (${backCenter}px)`);

      // Fechar a dica não recria o contêiner, não recria os cards e mantém a
      // tela centralizada, sem espaço reservado no lugar do aviso.
      const dismiss = await measure(
        cdp,
        "dismiss tip",
        `document.querySelector("#home-profiles-tip [data-dismiss-notice]").click();`,
        220,
      );
      for (const key of ["screen", "topbar", "main", "inner", "content", "heading", "grid", "keyboardCard", "mouseCard", "keyboardPreview", "mousePreview", "footer"]) {
        assert.equal(dismiss.same[key], true, `dismiss tip: ${key} was recreated`);
      }
      assert.equal(dismiss.afterText.notice, false);
      assert.ok(dismiss.mutations <= 6, `dismiss tip should mutate locally (${dismiss.mutations})`);
      const afterDismiss = await evaluate(cdp, `window.__T.centerOffset()`);
      assert.ok(afterDismiss <= 2, `content should stay centered after closing the tip (${afterDismiss}px)`);
      const hole = await evaluate(
        cdp,
        `(() => {
          const footerTop = document.querySelector(".home-footer").getBoundingClientRect().top;
          const contentBottom = document.querySelector(".home-content").getBoundingClientRect().bottom;
          return footerTop - contentBottom;
        })()`,
      );
      assert.ok(hole > 20, "no blank slot should remain where the tip was");

      // ---- Scenario multi: keyboard unchanged, mouse differs ------------
      await openPage(cdp, serverPort, "multi");
      const multiBefore = await evaluate(
        cdp,
        `({ notice: Boolean(window.__T.refs().notice),
            keyboardKeys: window.__T.keysOf("keyboard"),
            keyboardLegend: window.__T.keyLegendOf("keyboard"),
            mouseLines: window.__T.mouseLinesOf(),
            mouseCardAria: window.__T.refs().mouseCard.getAttribute("aria-label") })`,
      );
      assert.equal(multiBefore.notice, false, "tip is hidden with more than one profile");
      assert.equal(multiBefore.keyboardKeys, "*Q,Esc,F1,W,E,R");
      assert.equal(multiBefore.keyboardLegend, "Q · Abrir jogo");
      assert.equal(multiBefore.mouseLines, "Nenhum botão com macro ainda");

      // Mini mouse: geometria renderizada, alinhamento e estados 0/4 ativos.
      const emptyMouse = await evaluate(cdp, `window.__T.mouseGeometry()`);
      assert.equal(emptyMouse.viewBox, "0 0 64 100");
      assert.equal(emptyMouse.overflow, "visible");
      assert.equal(emptyMouse.shapeRendering, "geometricPrecision");
      assert.equal(emptyMouse.divider.strokeWidth, "1.5px");
      assert.equal(emptyMouse.width, 41);
      assert.equal(emptyMouse.height, 64);
      assert.ok(emptyMouse.top >= emptyMouse.preview.top + 1, "mouse must not be clipped at the top");
      assert.ok(emptyMouse.bottom <= emptyMouse.preview.bottom - 1, "mouse must not be clipped at the bottom");
      assert.ok(Math.abs(emptyMouse.textLeft - emptyMouse.right - 14) <= 0.5, "14px between drawing and text");
      assert.equal(
        Math.abs((emptyMouse.preview.top + emptyMouse.preview.bottom) / 2 - (emptyMouse.top + emptyMouse.bottom) / 2) <= 1,
        true,
        "drawing must be vertically centered in the stripe",
      );
      const bigMouse = MouseLayout.MOUSE;
      assert.ok(
        Math.abs(
          emptyMouse.body.width / emptyMouse.body.height -
            bigMouse.body.width / bigMouse.body.height,
        ) <= 0.03,
        "mini body ratio must match the large mouse",
      );
      const miniCenter = (button) =>
        (button.y + button.height / 2 - emptyMouse.body.y) / emptyMouse.body.height;
      const bigCenter = (side) =>
        (side.y + side.height / 2 - bigMouse.body.y) / bigMouse.body.height;
      assert.ok(Math.abs(miniCenter(emptyMouse.buttons.M5) - bigCenter(bigMouse.sideM5)) <= 0.02);
      assert.ok(Math.abs(miniCenter(emptyMouse.buttons.M4) - bigCenter(bigMouse.sideM4)) <= 0.02);
      assert.ok(emptyMouse.buttons.M3.x + emptyMouse.buttons.M3.width / 2 === 32, "wheel centered at x=32");
      assert.equal(emptyMouse.buttons.M4.x, emptyMouse.buttons.M5.x);
      assert.equal(emptyMouse.buttons.M4.width, emptyMouse.buttons.M5.width);
      assert.equal(emptyMouse.buttons.M4.y - (emptyMouse.buttons.M5.y + emptyMouse.buttons.M5.height), 6);
      assert.ok(Object.values(emptyMouse.buttons).every((button) => !button.active));
      assert.equal(new Set(Object.values(emptyMouse.buttons).map((button) => button.fill)).size, 1);

      await evaluate(cdp, `document.getElementById("profile-menu-btn").click()`);
      await measure(
        cdp,
        "select Todos",
        `document.querySelector('[data-profile-id="todos"]').click();`,
        140,
      );
      const allMouse = await evaluate(cdp, `window.__T.mouseGeometry()`);
      assert.equal(allMouse.width, 41);
      assert.equal(allMouse.height, 64);
      assert.deepEqual(allMouse.body, emptyMouse.body, "body geometry must not change with state");
      assert.deepEqual(allMouse.divider, emptyMouse.divider, "divider geometry must not change with state");
      assert.deepEqual(
        Object.fromEntries(Object.entries(allMouse.buttons).map(([id, button]) => [id, {
          x: button.x, y: button.y, width: button.width, height: button.height, active: button.active,
        }])),
        Object.fromEntries(Object.entries(emptyMouse.buttons).map(([id, button]) => [id, {
          x: button.x, y: button.y, width: button.width, height: button.height, active: true,
        }])),
        "only fills may change when all four buttons are active",
      );
      assert.equal(new Set(Object.values(allMouse.buttons).map((button) => button.fill)).size, 1);
      assert.notEqual(allMouse.buttons.M3.fill, emptyMouse.buttons.M3.fill);

      // Escalas do Windows: o SVG mantém o tamanho CSS e a proporção.
      for (const scale of [1.25, 1.5]) {
        await cdp.send("Emulation.setDeviceMetricsOverride", {
          width: 1280,
          height: 800,
          deviceScaleFactor: scale,
          mobile: false,
        });
        await delay(120);
        const scaled = await evaluate(cdp, `window.__T.mouseGeometry()`);
        assert.equal(scaled.width, 41, `scale ${scale}: width`);
        assert.equal(scaled.height, 64, `scale ${scale}: height`);
        assert.deepEqual(scaled.body, allMouse.body, `scale ${scale}: geometry`);
      }
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 1280,
        height: 800,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await delay(120);
      await evaluate(cdp, `document.getElementById("profile-menu-btn").click()`);
      await measure(
        cdp,
        "back to Default",
        `document.querySelector('[data-profile-id="default"]').click();`,
        140,
      );

      await evaluate(cdp, `document.getElementById("profile-menu-btn").click()`);
      const switchToJogos = await measure(
        cdp,
        "switch to Jogos",
        `document.querySelector('[data-profile-id="jogos"]').click();`,
        140,
      );
      for (const key of ["screen", "topbar", "main", "inner", "content", "heading", "grid", "keyboardCard", "mouseCard", "keyboardPreview", "footer"]) {
        assert.equal(switchToJogos.same[key], true, `switch to Jogos: ${key} was recreated`);
      }
      assert.equal(switchToJogos.same.mousePreview, true);
      assert.equal(switchToJogos.changed.mousePreview, true, "affected mouse preview should update " + JSON.stringify(switchToJogos.afterText));
      assert.equal(switchToJogos.changed.keyboardPreview, false, "unchanged keyboard preview should not be touched");
      assert.equal(switchToJogos.changed.keyboardCard, false, "unchanged keyboard card should not be touched");
      assert.equal(switchToJogos.afterText.mouseBadge, "1 botão ativo");
      assert.equal(switchToJogos.afterText.mouseLines, "M5 · auto-run");
      assert.equal(switchToJogos.afterText.keyboardBadge, "1 botão ativo");
      assert.equal(switchToJogos.afterText.keyboardLegend, "Q · Abrir jogo");
      assert.equal(switchToJogos.afterText.keyboardKeys, "*Q,Esc,F1,W,E,R");
      assert.equal(switchToJogos.afterText.mouseAria, "Mouse: 1 botão ativo. Configurar Mouse");
      assert.ok(switchToJogos.mutations <= 10, `profile switch should mutate only what changed (${switchToJogos.mutations})`);

      await evaluate(cdp, `document.getElementById("profile-menu-btn").click()`);
      const switchBack = await measure(
        cdp,
        "switch back to Default",
        `document.querySelector('[data-profile-id="default"]').click();`,
        140,
      );
      for (const key of ["screen", "main", "inner", "content", "grid", "keyboardCard", "mouseCard", "keyboardPreview", "footer"]) {
        assert.equal(switchBack.same[key], true, `switch back: ${key} was recreated`);
      }
      assert.equal(switchBack.same.mousePreview, true);
      assert.equal(switchBack.changed.mousePreview, true);
      assert.equal(switchBack.changed.keyboardPreview, false);
      assert.equal(switchBack.changed.keyboardCard, false);
      assert.equal(switchBack.afterText.mouseBadge, "Nenhum botão ativo");
      assert.equal(switchBack.afterText.mouseLines, "Nenhum botão com macro ainda");

      // Hover e foco não mudam o tamanho do card. Hover aplica destaque.
      const hoverBefore = await evaluate(
        cdp,
        `(() => {
          const rect = window.__T.rectOf("keyboard");
          const r = document.querySelector('[data-home-card="keyboard"]').getBoundingClientRect();
          return { rect, x: r.x + r.width / 2, y: r.y + r.height / 2 };
        })()`,
      );
      await cdp.send("Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x: hoverBefore.x,
        y: hoverBefore.y,
      });
      await delay(220);
      const hoverAfter = await evaluate(
        cdp,
        `(() => {
          const el = document.querySelector('[data-home-card="keyboard"]');
          const style = getComputedStyle(el);
          return {
            rect: window.__T.rectOf("keyboard"),
            hovered: el.matches(":hover"),
            borderColor: style.borderColor,
            backgroundColor: style.backgroundColor,
            arrowTransform: getComputedStyle(el.querySelector(".device-card-foot .material-symbols-outlined")).transform,
          };
        })()`,
      );
      assert.equal(hoverAfter.hovered, true);
      assert.deepEqual(hoverAfter.rect, hoverBefore.rect, "hover must not resize the card");
      assert.notEqual(hoverAfter.borderColor, "");
      assert.notEqual(hoverAfter.arrowTransform, "none");
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 });
      await delay(220);

      const focusBefore = await evaluate(cdp, `window.__T.rectOf("mouse")`);
      for (let step = 0; step < 8; step += 1) {
        await cdp.send("Input.dispatchKeyEvent", {
          type: "keyDown",
          key: "Tab",
          code: "Tab",
          windowsVirtualKeyCode: 9,
        });
        await cdp.send("Input.dispatchKeyEvent", {
          type: "keyUp",
          key: "Tab",
          code: "Tab",
          windowsVirtualKeyCode: 9,
        });
        const activeCard = await evaluate(
          cdp,
          `document.activeElement && document.activeElement.getAttribute("data-home-card")`,
        );
        if (activeCard === "mouse") break;
      }
      const focusState = await evaluate(
        cdp,
        `(() => {
          const el = document.querySelector('[data-home-card="mouse"]');
          const style = getComputedStyle(el);
          return {
            activeCard: document.activeElement && document.activeElement.getAttribute("data-home-card"),
            matchesFocusVisible: el.matches(":focus-visible"),
            rect: window.__T.rectOf("mouse"),
            outlineStyle: style.outlineStyle,
            outlineWidth: style.outlineWidth,
            outlineOffset: style.outlineOffset,
          };
        })()`,
      );
      assert.equal(focusState.activeCard, "mouse");
      assert.equal(focusState.matchesFocusVisible, true);
      assert.equal(focusState.outlineStyle, "solid");
      assert.equal(focusState.outlineWidth, "2px");
      assert.equal(focusState.outlineOffset, "3px");
      assert.deepEqual(focusState.rect, focusBefore, "focus must not resize the card");

      // Janela estreita: cards empilham e o título diminui para 32 px.
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 820,
        height: 720,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await delay(150);
      const narrow = await evaluate(
        cdp,
        `(() => {
          const grid = getComputedStyle(document.querySelector(".device-grid"));
          const h1 = getComputedStyle(document.querySelector(".home-heading h1"));
          const cards = [...document.querySelectorAll("[data-home-card]")].map((card) => card.getBoundingClientRect());
          return {
            columns: grid.gridTemplateColumns.split(" ").filter(Boolean).length,
            h1Size: h1.fontSize,
            stacked: cards.length === 2 && cards[1].top >= cards[0].bottom - 0.5,
          };
        })()`,
      );
      assert.equal(narrow.columns, 1);
      assert.equal(narrow.h1Size, "32px");
      assert.equal(narrow.stacked, true);

      // No cenário multi, vincular uma macro no dispositivo e voltar
      // atualiza o card do dispositivo correspondente.
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 1280,
        height: 800,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await evaluate(cdp, `document.querySelector('[data-home-card="keyboard"]').click()`);
      await delay(300);
      const onDevice = await evaluate(
        cdp,
        `(() => {
          const ready = Boolean(document.querySelector(".keyboard-wrap [data-device-key]"));
          return { ready, hash: location.hash };
        })()`,
      );
      assert.equal(onDevice.ready, true);
      assert.equal(onDevice.hash, "#/device/keyboard");
      const bind = await evaluate(
        cdp,
        `(() => {
          const key = document.querySelector('.keyboard-wrap [data-device-key="KeyE"]');
          const event = new Event("drop", { bubbles: true, cancelable: true });
          event.dataTransfer = { getData: () => "m1" };
          key.dispatchEvent(event);
          return true;
        })()`,
      );
      assert.equal(bind, true);
      await delay(200);
      await evaluate(cdp, `document.querySelector('[data-nav="#/home"]').click()`);
      await waitForHome(cdp);
      const backHome = await evaluate(
        cdp,
        `(() => {
          const refs = window.__T.refs();
          return {
            badge: refs.keyboardBadge.textContent,
            keys: window.__T.keysOf("keyboard"),
            legend: window.__T.keyLegendOf("keyboard"),
            mouseBadge: refs.mouseBadge.textContent,
            mouseLines: window.__T.mouseLinesOf(),
            activeProfile: window.__MACRIT_TEST__.state.activeProfileId,
          };
        })()`,
      );
      assert.equal(backHome.activeProfile, "default");
      assert.equal(backHome.badge, "2 botões ativos");
      assert.equal(backHome.keys, "*Q,*E");
      assert.equal(backHome.legend, "2 teclas com macro");
      assert.equal(backHome.mouseBadge, "Nenhum botão ativo");
      assert.equal(backHome.mouseLines, "Nenhum botão com macro ainda");
      // Reordenar perfis: arrastar o proprio item, com linha de insercao,
      // menu aberto e os mesmos nos de linha depois de soltar.
      await evaluate(cdp, `document.getElementById("profile-menu-btn").click()`);
      await delay(60);
      const dragStart = await evaluate(
        cdp,
        `(() => {
          const list = document.querySelector(".profile-menu-list");
          window.__profileRowsBefore = Object.fromEntries(
            [...list.children].map((row) => [row.dataset.profileRow, row]),
          );
          const source = document.querySelector('[data-profile-row="todos"] .profile-select');
          const target = document.querySelector('[data-profile-row="default"]');
          const s = source.getBoundingClientRect();
          const t = target.getBoundingClientRect();
          window.__dragSetup = {
            source: source.closest(".profile-row"),
            x: s.left + s.width / 2,
            y: s.top + s.height / 2,
            targetX: t.left + t.width / 2,
            targetY: t.top + t.height / 2,
          };
          const fire = (el, type, x, y) =>
            el.dispatchEvent(
              new PointerEvent(type, {
                bubbles: true,
                cancelable: true,
                button: 0,
                pointerId: 9,
                pointerType: "mouse",
                clientX: x,
                clientY: y,
              }),
            );
          const setup = window.__dragSetup;
          fire(setup.source, "pointerdown", setup.x, setup.y);
          fire(document, "pointermove", setup.x + 2, setup.y - 2);
          return {
            draggingBelowThreshold: document.body.classList.contains("profile-dragging"),
            inlineBelowThreshold: Boolean(document.querySelector(".drop-before, .drop-after")),
          };
        })()`,
      );
      assert.equal(dragStart.draggingBelowThreshold, false, "drag starts only after 5 px");
      assert.equal(dragStart.inlineBelowThreshold, false);
      const dragActive = await evaluate(
        cdp,
        `(() => {
          const setup = window.__dragSetup;
          document.dispatchEvent(
            new PointerEvent("pointermove", {
              bubbles: true,
              cancelable: true,
              button: 0,
              pointerId: 9,
              pointerType: "mouse",
              clientX: setup.targetX,
              clientY: setup.targetY - 3,
            }),
          );
          return {
            bodyDragging: document.body.classList.contains("profile-dragging"),
            rowDragging: setup.source.classList.contains("dragging"),
            ghost: Boolean(document.querySelector(".drag-ghost")),
            dropBeforeDefault: document
              .querySelector('[data-profile-row="default"]')
              .classList.contains("drop-before"),
            menuHidden: document.getElementById("profile-menu").hidden,
          };
        })()`,
      );
      assert.equal(dragActive.bodyDragging, true);
      assert.equal(dragActive.rowDragging, true);
      assert.equal(dragActive.ghost, true);
      assert.equal(dragActive.dropBeforeDefault, true);
      assert.equal(dragActive.menuHidden, false);
      await evaluate(
        cdp,
        `(() => {
          const setup = window.__dragSetup;
          document.dispatchEvent(
            new PointerEvent("pointerup", {
              bubbles: true,
              cancelable: true,
              button: 0,
              pointerId: 9,
              pointerType: "mouse",
              clientX: setup.targetX,
              clientY: setup.targetY - 3,
            }),
          );
        })()`,
      );
      await delay(250);
      const afterDrop = await evaluate(
        cdp,
        `({
          order: window.__MACRIT_TEST__.state.profiles.map((profile) => profile.id),
          calls: window.__MACRIT_TEST__.reorderCalls,
          active: window.__MACRIT_TEST__.state.activeProfileId,
          menuHidden: document.getElementById("profile-menu").hidden,
          menuExpanded: document.getElementById("profile-menu-btn").getAttribute("aria-expanded"),
          dragging: document.body.classList.contains("profile-dragging") ||
            Boolean(document.querySelector(".profile-row.dragging, .drop-before, .drop-after, .drag-ghost")),
          domOrder: [...document.querySelectorAll(".profile-menu-list .profile-row")].map(
            (row) => row.dataset.profileRow,
          ),
          reused: ["default", "jogos", "todos"].every(
            (id) =>
              window.__profileRowsBefore[id] === document.querySelector('[data-profile-row="' + id + '"]'),
          ),
        })`,
      );
      assert.deepEqual(afterDrop.order, ["todos", "default", "jogos"]);
      assert.deepEqual(afterDrop.calls, [["todos", "default", "jogos"]]);
      assert.equal(afterDrop.active, "default");
      assert.equal(afterDrop.menuHidden, false, "menu stays open after drop");
      assert.equal(afterDrop.menuExpanded, "true");
      assert.equal(afterDrop.dragging, false, "drag state and insertion line are cleaned up");
      assert.deepEqual(afterDrop.domOrder, ["todos", "default", "jogos"]);
      assert.equal(afterDrop.reused, true, "profile rows must be reused, not recreated");

      // Esc cancela o arrasto sem fechar o menu nem salvar ordem.
      const cancelStart = await evaluate(
        cdp,
        `(() => {
          const source = document.querySelector('[data-profile-row="jogos"] .profile-select');
          const target = document.querySelector('[data-profile-row="todos"]');
          const s = source.getBoundingClientRect();
          const t = target.getBoundingClientRect();
          window.__cancelDrag = {
            source: source.closest(".profile-row"),
            x: s.left + s.width / 2,
            y: s.top + s.height / 2,
            targetX: t.left + t.width / 2,
            targetY: t.top + t.height / 2,
          };
          const fire = (el, type, x, y) =>
            el.dispatchEvent(
              new PointerEvent(type, {
                bubbles: true,
                cancelable: true,
                button: 0,
                pointerId: 10,
                pointerType: "mouse",
                clientX: x,
                clientY: y,
              }),
            );
          const setup = window.__cancelDrag;
          fire(setup.source, "pointerdown", setup.x, setup.y);
          fire(document, "pointermove", setup.targetX, setup.targetY - 3);
          document.body.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
          );
          return {
            dragging: Boolean(document.querySelector(".profile-row.dragging, .drop-before, .drop-after, .drag-ghost")),
            menuHidden: document.getElementById("profile-menu").hidden,
          };
        })()`,
      );
      assert.equal(cancelStart.dragging, false);
      assert.equal(cancelStart.menuHidden, false, "Esc cancels drag without closing the menu");
      await delay(120);
      const afterCancel = await evaluate(
        cdp,
        `({
          order: window.__MACRIT_TEST__.state.profiles.map((profile) => profile.id),
          calls: window.__MACRIT_TEST__.reorderCalls.length,
        })`,
      );
      assert.deepEqual(afterCancel.order, ["todos", "default", "jogos"]);
      assert.equal(afterCancel.calls, 1);

      // Clicar sem arrastar continua selecionando o perfil e fechando o menu.
      // Espera o bloqueio curto de clique posterior ao arrasto cancelado.
      await delay(300);
      await evaluate(
        cdp,
        `(() => {
          const row = document.querySelector('[data-profile-row="jogos"] .profile-select');
          const r = row.getBoundingClientRect();
          const x = r.left + r.width / 2;
          const y = r.top + r.height / 2;
          row.dispatchEvent(new PointerEvent("pointerdown", {
            bubbles: true, cancelable: true, button: 0, pointerId: 11, pointerType: "mouse", clientX: x, clientY: y,
          }));
          document.dispatchEvent(new PointerEvent("pointerup", {
            bubbles: true, cancelable: true, button: 0, pointerId: 11, pointerType: "mouse", clientX: x, clientY: y,
          }));
          row.click();
        })()`,
      );
      for (let attempt = 0; attempt < 40; attempt += 1) {
        if (await evaluate(cdp, `window.__MACRIT_TEST__.state.activeProfileId === "jogos"`)) break;
        await delay(50);
      }
      const afterSelectClick = await evaluate(
        cdp,
        `({
          active: window.__MACRIT_TEST__.state.activeProfileId,
          menuHidden: document.getElementById("profile-menu").hidden,
          calls: window.__MACRIT_TEST__.reorderCalls.length,
          order: window.__MACRIT_TEST__.state.profiles.map((profile) => profile.id),
        })`,
      );
      assert.equal(afterSelectClick.active, "jogos", "a plain click must still select the profile");
      assert.equal(afterSelectClick.menuHidden, true, "selecting closes the menu");
      assert.equal(afterSelectClick.calls, 1, "a plain click must not reorder");
      assert.deepEqual(afterSelectClick.order, ["todos", "default", "jogos"]);

      await evaluate(cdp, `document.getElementById("profile-menu-btn").click()`);
      await delay(60);

      // O lápis e a lixeira não iniciam arrasto.
      const buttonsDrag = await evaluate(
        cdp,
        `(() => {
          const results = [];
          for (const selector of [
            '[data-profile-row="default"] [data-rename-profile]',
            '[data-profile-row="default"] [data-delete-profile]',
          ]) {
            const button = document.querySelector(selector);
            const r = button.getBoundingClientRect();
            const x = r.left + r.width / 2;
            const y = r.top + r.height / 2;
            button.dispatchEvent(new PointerEvent("pointerdown", {
              bubbles: true, cancelable: true, button: 0, pointerId: 12, pointerType: "mouse", clientX: x, clientY: y,
            }));
            document.dispatchEvent(new PointerEvent("pointermove", {
              bubbles: true, cancelable: true, button: 0, pointerId: 12, pointerType: "mouse", clientX: x + 30, clientY: y + 30,
            }));
            results.push({
              selector,
              dragging: document.body.classList.contains("profile-dragging") ||
                Boolean(document.querySelector(".profile-row.dragging, .drag-ghost")),
            });
            document.dispatchEvent(new PointerEvent("pointerup", {
              bubbles: true, cancelable: true, button: 0, pointerId: 12, pointerType: "mouse", clientX: x + 30, clientY: y + 30,
            }));
          }
          return results;
        })()`,
      );
      for (const result of buttonsDrag) {
        assert.equal(result.dragging, false, `${result.selector} must not start a drag`);
      }

      // Perto da borda inferior, o arrasto rola a lista automaticamente.
      const autoScroll = await evaluate(
        cdp,
        `(async () => {
          const list = document.querySelector(".profile-menu-list");
          list.style.maxHeight = "44px";
          list.scrollTop = 0;
          const source = document.querySelector(".profile-row .profile-select");
          const s = source.getBoundingClientRect();
          const l = list.getBoundingClientRect();
          source.dispatchEvent(new PointerEvent("pointerdown", {
            bubbles: true, cancelable: true, button: 0, pointerId: 13, pointerType: "mouse",
            clientX: s.left + s.width / 2, clientY: s.top + s.height / 2,
          }));
          document.dispatchEvent(new PointerEvent("pointermove", {
            bubbles: true, cancelable: true, button: 0, pointerId: 13, pointerType: "mouse",
            clientX: l.left + l.width / 2, clientY: l.bottom - 2,
          }));
          await window.__T.wait(320);
          return {
            scrollTop: list.scrollTop,
            scrollHeight: list.scrollHeight,
            clientHeight: list.clientHeight,
            dragging: document.body.classList.contains("profile-dragging"),
            menuHidden: document.getElementById("profile-menu").hidden,
            calls: window.__MACRIT_TEST__.reorderCalls.length,
          };
        })()`,
      );
      assert.ok(autoScroll.scrollHeight > autoScroll.clientHeight, "test list must overflow");
      assert.ok(autoScroll.scrollTop > 0, "dragging near the bottom edge must auto-scroll the list");
      assert.equal(autoScroll.dragging, true);
      assert.equal(autoScroll.menuHidden, false);
      await evaluate(
        cdp,
        `(() => {
          document.body.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
          );
          const list = document.querySelector(".profile-menu-list");
          list.style.maxHeight = "";
          list.scrollTop = 0;
        })()`,
      );
      assert.equal(
        await evaluate(cdp, `window.__MACRIT_TEST__.reorderCalls.length`),
        1,
        "cancelling the auto-scroll drag must not save an order",
      );

      // Soltar fora da lista cancela sem fechar o menu nem salvar.
      const dropOutside = await evaluate(
        cdp,
        `(() => {
          const list = document.querySelector(".profile-menu-list");
          const source = document.querySelector(".profile-row .profile-select");
          const s = source.getBoundingClientRect();
          const l = list.getBoundingClientRect();
          source.dispatchEvent(new PointerEvent("pointerdown", {
            bubbles: true, cancelable: true, button: 0, pointerId: 14, pointerType: "mouse",
            clientX: s.left + s.width / 2, clientY: s.top + s.height / 2,
          }));
          document.dispatchEvent(new PointerEvent("pointermove", {
            bubbles: true, cancelable: true, button: 0, pointerId: 14, pointerType: "mouse",
            clientX: l.right + 60, clientY: l.top + 10,
          }));
          const during = {
            ghost: Boolean(document.querySelector(".drag-ghost")),
            inline: Boolean(document.querySelector(".drop-before, .drop-after")),
          };
          document.dispatchEvent(new PointerEvent("pointerup", {
            bubbles: true, cancelable: true, button: 0, pointerId: 14, pointerType: "mouse",
            clientX: l.right + 60, clientY: l.top + 10,
          }));
          return {
            during,
            menuHidden: document.getElementById("profile-menu").hidden,
            dragging: document.body.classList.contains("profile-dragging") ||
              Boolean(document.querySelector(".profile-row.dragging, .drop-before, .drop-after, .drag-ghost")),
            order: window.__MACRIT_TEST__.state.profiles.map((profile) => profile.id),
            calls: window.__MACRIT_TEST__.reorderCalls.length,
          };
        })()`,
      );
      assert.deepEqual(dropOutside.during, { ghost: true, inline: false });
      assert.equal(dropOutside.menuHidden, false, "dropping outside keeps the menu open");
      assert.equal(dropOutside.dragging, false, "outside drop cleans up all drag feedback");
      assert.deepEqual(dropOutside.order, ["todos", "default", "jogos"]);
      assert.equal(dropOutside.calls, 1, "dropping outside must not save an order");

      // ---- Scenario empty: sem perfis ------------------------------------
      await evaluate(cdp, `localStorage.removeItem("macrit.notice.profilesTip")`);
      await openPage(cdp, serverPort, "empty");
      const emptyInitial = await evaluate(
        cdp,
        `(() => {
          const T = window.__T;
          return {
            profileName: document.getElementById("profile-menu-btn").textContent.replace(/\\s+/g, " ").trim(),
            notice: Boolean(T.refs().notice),
            keyboardBadge: T.refs().keyboardBadge.textContent,
            mouseBadge: T.refs().mouseBadge.textContent,
            keyboardLegend: T.keyLegendOf("keyboard"),
            mouseLines: T.mouseLinesOf(),
            hash: location.hash,
          };
        })()`,
      );
      assert.ok(emptyInitial.profileName.includes("Nenhum perfil"));
      assert.equal(emptyInitial.notice, true, "tip appears with zero profiles");
      assert.equal(emptyInitial.keyboardBadge, "Nenhum botão ativo");
      assert.equal(emptyInitial.mouseBadge, "Nenhum botão ativo");
      assert.equal(emptyInitial.keyboardLegend, "Nenhuma tecla com macro ainda");
      assert.equal(emptyInitial.mouseLines, "Nenhum botão com macro ainda");

      await evaluate(cdp, `document.getElementById("profile-menu-btn").click()`);
      await delay(40);
      const emptyMenu = await evaluate(
        cdp,
        `({
          rows: document.querySelectorAll(".profile-menu-list .profile-row").length,
          exportDisabled: document.querySelector("[data-export-profile]").disabled,
          create: Boolean(document.querySelector("[data-open-profile]")),
          importButton: Boolean(document.querySelector("[data-import-profile]")),
        })`,
      );
      assert.equal(emptyMenu.rows, 0);
      assert.equal(emptyMenu.exportDisabled, true, "export disabled without profiles");
      assert.equal(emptyMenu.create, true);
      assert.equal(emptyMenu.importButton, true);

      // Clicar em Teclado abre o dialogo de criar perfil; cancelar fica na home.
      await evaluate(cdp, `document.querySelector('[data-home-card="keyboard"]').click()`);
      await delay(60);
      const promptForKeyboard = await evaluate(
        cdp,
        `({
          dialog: Boolean(document.getElementById("new-profile-name")),
          hash: location.hash,
          menuHidden: document.getElementById("profile-menu").hidden,
        })`,
      );
      assert.equal(promptForKeyboard.dialog, true);
      assert.equal(promptForKeyboard.hash, "#/home");
      await evaluate(cdp, `document.querySelector("[data-close-dialog]").click()`);
      await delay(60);
      assert.equal(
        await evaluate(cdp, `Boolean(document.getElementById("new-profile-name"))`),
        false,
      );
      assert.equal(await evaluate(cdp, `location.hash`), "#/home");

      // Clicar em Mouse e criar leva para a aba Mouse.
      await evaluate(cdp, `document.querySelector('[data-home-card="mouse"]').click()`);
      await delay(60);
      await evaluate(
        cdp,
        `(() => {
          const input = document.getElementById("new-profile-name");
          input.value = "Novo";
          input.dispatchEvent(new Event("input", { bubbles: true }));
          document.getElementById("confirm-create-profile").click();
        })()`,
      );
      for (let attempt = 0; attempt < 40; attempt += 1) {
        const navigated = await evaluate(
          cdp,
          `location.hash === "#/device/mouse" && Boolean(document.querySelector(".mouse-wrap")) && Boolean(document.querySelector(".topbar .user-chip-label"))`,
        );
        if (navigated) break;
        await delay(50);
      }
      const afterCreate = await evaluate(
        cdp,
        `({
          hash: location.hash,
          chip: document.querySelector(".topbar .user-chip-label")?.textContent,
          profiles: window.__MACRIT_TEST__.state.profiles.map((profile) => profile.name),
          dialog: Boolean(document.getElementById("new-profile-name")),
        })`,
      );
      assert.equal(afterCreate.hash, "#/device/mouse");
      assert.equal(afterCreate.chip, "Perfil: Novo");
      assert.deepEqual(afterCreate.profiles, ["Novo"]);
      assert.equal(afterCreate.dialog, false);

      // Apagar o unico perfil volta para a home vazia, sem erros.
      await evaluate(cdp, `document.querySelector('[data-nav="#/home"]').click()`);
      await waitForHome(cdp);
      await evaluate(cdp, `document.getElementById("profile-menu-btn").click()`);
      await delay(40);
      const newId = await evaluate(cdp, `window.__MACRIT_TEST__.state.profiles[0].id`);
      await evaluate(cdp, `document.querySelector('[data-delete-profile="${newId}"]').click()`);
      await delay(60);
      await evaluate(cdp, `document.querySelector("#confirm-action").click()`);
      await delay(220);
      const afterDeleteAll = await evaluate(
        cdp,
        `({
          hash: location.hash,
          profiles: window.__MACRIT_TEST__.state.profiles.length,
          active: window.__MACRIT_TEST__.state.activeProfileId,
          profileName: document.getElementById("profile-menu-btn").textContent.replace(/\\s+/g, " ").trim(),
          notice: Boolean(window.__T.refs().notice),
          exportDisabled: document.querySelector("[data-export-profile]").disabled,
          keyboardBadge: window.__T.refs().keyboardBadge.textContent,
        })`,
      );
      assert.equal(afterDeleteAll.hash, "#/home");
      assert.equal(afterDeleteAll.profiles, 0);
      assert.equal(afterDeleteAll.active, "");
      assert.ok(afterDeleteAll.profileName.includes("Nenhum perfil"));
      assert.equal(afterDeleteAll.notice, true);
      assert.equal(afterDeleteAll.exportDisabled, true);
      assert.equal(afterDeleteAll.keyboardBadge, "Nenhum botão ativo");
    } finally {
      if (cdp) cdp.close();
      try {
        browser.kill();
      } catch {
        /* already closed */
      }
      server.close();
      await delay(200);
      try {
        fs.rmSync(userDir, { recursive: true, force: true });
      } catch {
        /* best effort */
      }
    }
  },
);
