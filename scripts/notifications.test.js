const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const rootDir = path.join(__dirname, "..");
const appJs = fs.readFileSync(path.join(rootDir, "frontend/app.js"), "utf8");
const languages = ["pt-BR", "es", "en"];
const i18n = Object.fromEntries(
  languages.map((language) => {
    const source = fs.readFileSync(
      path.join(rootDir, `frontend/i18n/${language}.js`),
      "utf8",
    );
    const sandbox = { window: {} };
    sandbox.window.MacritI18n = {};
    vm.runInNewContext(source, sandbox);
    return [language, sandbox.window.MacritI18n[language]];
  }),
);

test("Notifications section and both independent lines exist in all languages", () => {
  const expected = {
    "pt-BR": {
      section: "Notificações",
      pause: "Pausar / Retomar",
      macro: "Ativar macro",
    },
    es: {
      section: "Notificaciones",
      pause: "Pausar / Reanudar",
      macro: "Activar macro",
    },
    en: {
      section: "Notifications",
      pause: "Pause / Resume",
      macro: "Macro activation",
    },
  };
  for (const language of languages) {
    const strings = i18n[language];
    assert.equal(strings["settings.notification"], expected[language].section);
    assert.equal(strings["settings.sound.pause.title"], expected[language].pause);
    assert.equal(strings["settings.sound.macro.title"], expected[language].macro);
    assert.ok(strings["settings.sound.pause.desc"]);
    assert.ok(strings["settings.sound.macro.desc"]);
  }
});

test("both sound lines reuse the same component and test command kinds", () => {
  assert.match(appJs, /const SOUND_LINES = \[/);
  assert.match(appJs, /SOUND_LINES\.map\(soundLineMarkup\)/);
  assert.match(appJs, /testKind: "pause"/);
  assert.match(appJs, /testKind: "macro"/);
  assert.match(appJs, /macroSoundVolume: S\.macroSoundVolume/);
  assert.match(appJs, /macroSoundLastVolume: S\.macroSoundLastVolume/);
  assert.match(appJs, /invoke\("test_sound", \{ kind: line\.testKind \}\)/);
});
