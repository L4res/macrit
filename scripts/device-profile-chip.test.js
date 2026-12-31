/*
 * Regression test for the device top-bar profile chip.
 *
 * It drives the real frontend in a headless Chromium-based browser (Tauri API
 * mocked inside the page) and checks that repeated Keyboard/Mouse tab switches,
 * profile switching, profile renaming, language changes and theme changes keep
 * exactly one visible profile label in the top bar, with the original icon,
 * classes and computed typography.
 *
 * Skips (with a clear message) when no Chromium/Edge executable is available.
 * Set MACRIT_BROWSER to force an executable path.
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
  return {
    profiles: [
      {
        id: "default",
        name: "Default",
        isDefault: true,
        keyboardSize: "100",
        keyboardLayout: "abnt2",
      },
      {
        id: "alex",
        name: "Alex",
        isDefault: false,
        keyboardSize: "100",
        keyboardLayout: "abnt2",
      },
    ],
    activeProfileId: "alex",
    macros: [],
    bindings: [],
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
  async function invoke(command, args = {}) {
    if (command === "get_state") return clone(state);
    if (command === "get_app_version") return "1.0.7";
    if (command === "check_for_update") return null;
    if (command === "set_ui_language") return null;
    if (command === "select_profile") {
      state.activeProfileId = args.profileId;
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
    if (command === "set_settings") {
      state.closeToTray = Boolean(args.closeToTray);
      state.startWithWindows = Boolean(args.startWithWindows);
      state.autoSwitchProfiles = args.autoSwitchProfiles !== false;
      return { closeToTray: state.closeToTray, startWithWindows: state.startWithWindows, autoSwitchProfiles: state.autoSwitchProfiles };
    }
    throw new Error("unhandled test command: " + command);
  }
  window.__MACRIT_TEST__ = { state };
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

function snapshotExpression() {
  return `(() => {
    const topbar = document.querySelector(".topbar");
    const chip = topbar ? topbar.querySelector(".user-chip") : null;
    const label = chip ? chip.querySelector(".user-chip-label") : null;
    const icon = chip ? chip.querySelector(":scope > .material-symbols-outlined") : null;
    if (!chip || !label || !icon) {
      return {
        chipCount: topbar ? topbar.querySelectorAll(".user-chip").length : 0,
        labelCount: topbar ? topbar.querySelectorAll(".user-chip-label").length : 0,
        missing: true,
      };
    }
    const style = getComputedStyle(label);
    const rect = chip.getBoundingClientRect();
    const labelText = label.textContent;
    return {
      missing: false,
      chipCount: topbar.querySelectorAll(".user-chip").length,
      labelCount: topbar.querySelectorAll(".user-chip-label").length,
      chipChildCount: chip.children.length,
      spanCount: chip.querySelectorAll(":scope > span").length,
      iconCount: chip.querySelectorAll(":scope > .material-symbols-outlined").length,
      iconText: icon.textContent,
      iconClass: icon.className,
      labelText,
      labelClass: label.className,
      chipClass: chip.className,
      chipTitle: chip.getAttribute("title"),
      strayTextNodes: Array.from(chip.childNodes).filter(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim(),
      ).length,
      topbarOccurrences: labelText
        ? topbar.textContent.split(labelText).length - 1
        : 0,
      fontFamily: style.fontFamily,
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
      lineHeight: style.lineHeight,
      letterSpacing: style.letterSpacing,
      textTransform: style.textTransform,
      overflow: style.overflow,
      textOverflow: style.textOverflow,
      whiteSpace: style.whiteSpace,
      chipHeight: rect.height,
      chipWidth: rect.width,
      topbarHeight: topbar.getBoundingClientRect().height,
      viewCount: document.querySelectorAll(".canvas-stage > .canvas-view").length,
      hash: location.hash,
    };
  })()`;
}

async function snapshot(cdp) {
  return evaluate(cdp, snapshotExpression());
}

function assertCleanProfileChip(snap, expected, baseline, context) {
  assert.equal(snap.missing, false, `${context}: profile chip/label/icon missing`);
  assert.equal(snap.chipCount, 1, `${context}: expected one profile chip`);
  assert.equal(snap.labelCount, 1, `${context}: expected one profile label`);
  assert.equal(snap.chipChildCount, 2, `${context}: unexpected extra nodes in profile chip`);
  assert.equal(snap.spanCount, 2, `${context}: expected icon + label spans only`);
  assert.equal(snap.iconCount, 1, `${context}: expected one profile icon`);
  assert.equal(snap.iconText, "person", `${context}: profile icon was overwritten`);
  assert.match(snap.iconClass, /\bmaterial-symbols-outlined\b/, `${context}: icon class changed`);
  assert.equal(snap.labelText, expected, `${context}: wrong profile label text`);
  assert.equal(snap.labelClass, "user-chip-label", `${context}: label class changed`);
  assert.equal(snap.chipTitle, expected, `${context}: profile tooltip missing`);
  assert.equal(snap.strayTextNodes, 0, `${context}: stray text node in profile chip`);
  assert.equal(snap.topbarOccurrences, 1, `${context}: profile label duplicated in topbar`);
  assert.equal(snap.overflow, "hidden", `${context}: label should clip overflow`);
  assert.equal(snap.textOverflow, "ellipsis", `${context}: label should use ellipsis`);
  assert.equal(snap.whiteSpace, "nowrap", `${context}: label should stay on one line`);
  for (const key of [
    "fontFamily",
    "fontSize",
    "fontWeight",
    "lineHeight",
    "letterSpacing",
    "textTransform",
  ]) {
    assert.equal(snap[key], baseline[key], `${context}: ${key} changed`);
  }
  assert.ok(
    Math.abs(snap.chipHeight - baseline.chipHeight) < 0.01,
    `${context}: profile chip height changed (${snap.chipHeight} vs ${baseline.chipHeight})`,
  );
  assert.ok(
    Math.abs(snap.topbarHeight - baseline.topbarHeight) < 0.01,
    `${context}: topbar height changed (${snap.topbarHeight} vs ${baseline.topbarHeight})`,
  );
}

test(
  "device topbar keeps a single profile label across tabs, profiles, rename, language and theme",
  { timeout: 120000 },
  async (t) => {
    const browserPath = findBrowser();
    if (!browserPath || typeof WebSocket !== "function") {
      t.skip("no Chromium/Edge browser (or WebSocket support) available for DOM test");
      return;
    }

    const server = await startServer();
    const { port: serverPort } = server.address();
    const browserPort = await freePort();
    const userDir = fs.mkdtempSync(path.join(os.tmpdir(), "macrit-profile-chip-test-"));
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
      await waitFor(
        cdp,
        `document.readyState === "complete" && Boolean(document.querySelector(".topbar .user-chip-label"))`,
        "device screen",
      );

      const baseline = await snapshot(cdp);
      assertCleanProfileChip(baseline, "Perfil: Alex", baseline, "initial render");

      // 20 tab alternations, mixing settled and rapid clicks.
      for (let index = 0; index < 20; index += 1) {
        const target = index % 2 === 0 ? "mouse" : "keyboard";
        await evaluate(
          cdp,
          `document.querySelector('[data-device-tab="${target}"]').click()`,
        );
        await delay(index >= 8 && index <= 12 ? 5 : 25);
        const current = await snapshot(cdp);
        assertCleanProfileChip(
          current,
          "Perfil: Alex",
          baseline,
          `tab switch #${index + 1} -> ${target}`,
        );
      }
      await delay(300);
      const settledTabs = await snapshot(cdp);
      assert.equal(settledTabs.viewCount, 1, "tab transition left extra canvas views");
      assertCleanProfileChip(settledTabs, "Perfil: Alex", baseline, "after 20 tab switches");

      // Switch profile through the home screen and come back.
      await evaluate(cdp, `document.querySelector('[data-nav="#/home"]').click()`);
      await waitFor(cdp, `Boolean(document.getElementById("profile-menu-btn"))`, "home screen");
      await evaluate(cdp, `document.getElementById("profile-menu-btn").click()`);
      await waitFor(
        cdp,
        `!document.getElementById("profile-menu").hidden`,
        "profile menu open",
      );
      await evaluate(cdp, `document.querySelector('[data-profile-id="default"]').click()`);
      await waitFor(
        cdp,
        `document.getElementById("profile-menu-btn")?.textContent.includes("Default")`,
        "profile switch to Default",
      );
      await evaluate(cdp, `document.querySelector('.device-card[data-nav="#/device/keyboard"]').click()`);
      await waitFor(
        cdp,
        `document.querySelector(".topbar .user-chip-label")?.textContent === "Perfil: Default"`,
        "Default profile on device screen",
      );
      const afterProfileSwitch = await snapshot(cdp);
      assertCleanProfileChip(
        afterProfileSwitch,
        "Perfil: Default",
        baseline,
        "after profile switch",
      );

      // Rename Alex -> Alex Pro, then select Alex and return to the device.
      await evaluate(cdp, `document.querySelector('[data-nav="#/home"]').click()`);
      await waitFor(cdp, `Boolean(document.getElementById("profile-menu-btn"))`, "home for rename");
      await evaluate(cdp, `document.getElementById("profile-menu-btn").click()`);
      await waitFor(
        cdp,
        `!document.getElementById("profile-menu").hidden`,
        "profile menu open for rename",
      );
      await evaluate(cdp, `document.querySelector('[data-rename-profile="alex"]').click()`);
      await waitFor(cdp, `Boolean(document.getElementById("rename-profile-name"))`, "rename dialog");
      await evaluate(
        cdp,
        `(() => {
          window.__preRenameScreen = document.querySelector(".screen");
          const input = document.getElementById("rename-profile-name");
          input.value = "Alex Pro";
          input.dispatchEvent(new Event("input", { bubbles: true }));
          document.getElementById("confirm-rename-profile").click();
        })()`,
      );
      await waitFor(
        cdp,
        `window.__MACRIT_TEST__.state.profiles.find((p) => p.id === "alex").name === "Alex Pro" && !document.querySelector("#rename-profile-name") && document.querySelector(".screen") === window.__preRenameScreen && document.querySelector("#profile-menu")?.textContent.includes("Alex Pro")`,
        "rename to Alex Pro",
      );
      await evaluate(cdp, `document.getElementById("profile-menu-btn").click()`);
      await waitFor(
        cdp,
        `!document.getElementById("profile-menu").hidden`,
        "profile menu after rename",
      );
      await evaluate(cdp, `document.querySelector('[data-profile-id="alex"]').click()`);
      await waitFor(
        cdp,
        `document.getElementById("profile-menu-btn")?.textContent.includes("Alex Pro")`,
        "select renamed profile",
      );
      await evaluate(cdp, `document.querySelector('.device-card[data-nav="#/device/keyboard"]').click()`);
      await waitFor(
        cdp,
        `document.querySelector(".topbar .user-chip-label")?.textContent === "Perfil: Alex Pro"`,
        "renamed profile on device screen",
      );
      const afterRename = await snapshot(cdp);
      assertCleanProfileChip(afterRename, "Perfil: Alex Pro", baseline, "after rename");

      // Language changes (device stays open through the settings dialog).
      const languages = [
        { id: "en", label: "Profile: Alex Pro" },
        { id: "es", label: "Perfil: Alex Pro" },
        { id: "pt-BR", label: "Perfil: Alex Pro" },
      ];
      for (const language of languages) {
        await evaluate(cdp, `document.getElementById("open-settings").click()`);
        await waitFor(
          cdp,
          `Boolean(document.querySelector('.settings-panel [data-language-id="${language.id}"]'))`,
          `settings dialog for ${language.id}`,
        );
        await evaluate(
          cdp,
          `document.querySelector('[data-language-id="${language.id}"]').click()`,
        );
        await waitFor(
          cdp,
          `document.querySelector(".topbar .user-chip-label")?.textContent === ${JSON.stringify(language.label)}`,
          `language ${language.id}`,
        );
        const localized = await snapshot(cdp);
        assertCleanProfileChip(localized, language.label, baseline, `language ${language.id}`);
        for (let index = 0; index < 4; index += 1) {
          const target = index % 2 === 0 ? "mouse" : "keyboard";
          await evaluate(
            cdp,
            `document.querySelector('[data-device-tab="${target}"]').click()`,
          );
          await delay(25);
          const current = await snapshot(cdp);
          assertCleanProfileChip(
            current,
            language.label,
            baseline,
            `language ${language.id}, tab -> ${target}`,
          );
        }
        await delay(220);
      }

      // Theme change, then more tab switches.
      await evaluate(cdp, `document.getElementById("open-settings").click()`);
      await waitFor(
        cdp,
        `Boolean(document.querySelector('.settings-panel [data-theme-id="madrugada"]'))`,
        "settings dialog for theme",
      );
      await evaluate(cdp, `document.querySelector('[data-theme-id="madrugada"]').click()`);
      await waitFor(
        cdp,
        `document.documentElement.dataset.theme === "madrugada"`,
        "theme applied",
      );
      await evaluate(cdp, `document.querySelector(".modal [data-close-dialog]")?.click()`);
      await waitFor(cdp, `!document.querySelector(".settings-panel")`, "settings closed");
      for (let index = 0; index < 6; index += 1) {
        const target = index % 2 === 0 ? "mouse" : "keyboard";
        await evaluate(
          cdp,
          `document.querySelector('[data-device-tab="${target}"]').click()`,
        );
        await delay(25);
        const themed = await snapshot(cdp);
        assertCleanProfileChip(
          themed,
          "Perfil: Alex Pro",
          baseline,
          `theme madrugada, tab -> ${target}`,
        );
      }

      // Long profile name: ellipsis in the chip, full text still in the tooltip.
      const longName = `Alex ${"X".repeat(35)}`;
      await evaluate(cdp, `document.querySelector('[data-nav="#/home"]').click()`);
      await waitFor(cdp, `Boolean(document.getElementById("profile-menu-btn"))`, "home for long rename");
      await evaluate(cdp, `document.getElementById("profile-menu-btn").click()`);
      await waitFor(
        cdp,
        `!document.getElementById("profile-menu").hidden`,
        "profile menu for long rename",
      );
      await evaluate(cdp, `document.querySelector('[data-rename-profile="alex"]').click()`);
      await waitFor(cdp, `Boolean(document.getElementById("rename-profile-name"))`, "long rename dialog");
      await evaluate(
        cdp,
        `(() => {
          const input = document.getElementById("rename-profile-name");
          input.value = ${JSON.stringify(longName)};
          input.dispatchEvent(new Event("input", { bubbles: true }));
          document.getElementById("confirm-rename-profile").click();
        })()`,
      );
      await waitFor(
        cdp,
        `document.getElementById("profile-menu-btn")?.textContent.includes(${JSON.stringify(longName)})`,
        "long profile name on home",
      );
      await evaluate(cdp, `document.querySelector('.device-card[data-nav="#/device/keyboard"]').click()`);
      await waitFor(
        cdp,
        `document.querySelector(".topbar .user-chip-label")?.textContent === ${JSON.stringify(`Perfil: ${longName}`)}`,
        "long profile name on device",
      );
      const longSnap = await snapshot(cdp);
      assertCleanProfileChip(
        longSnap,
        `Perfil: ${longName}`,
        baseline,
        "long profile name",
      );
      assert.ok(
        longSnap.chipWidth <= 260.01,
        `profile chip should not grow past 260px (got ${longSnap.chipWidth})`,
      );
    } finally {
      if (cdp) cdp.close();
      try {
        browser.kill();
      } catch {
        /* already stopped */
      }
      server.close();
      try {
        fs.rmSync(userDir, { recursive: true, force: true });
      } catch {
        /* temp folder cleanup is best effort */
      }
    }
  },
);
