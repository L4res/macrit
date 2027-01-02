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

test("Notifications section and all three independent lines exist in all languages", () => {
  const expected = {
    "pt-BR": {
      section: "Sons",
      pause: "Pausar e retomar",
      macro: "Ativar macro",
      profile: "Trocar perfil",
      recording: "Gravação",
    },
    es: {
      section: "Sonidos",
      pause: "Pausar y reanudar",
      macro: "Activar macro",
      profile: "Cambiar de perfil",
      recording: "Grabación",
    },
    en: {
      section: "Sounds",
      pause: "Pause and resume",
      macro: "Macro activation",
      profile: "Profile switch",
      recording: "Recording",
    },
  };
  for (const language of languages) {
    const strings = i18n[language];
    assert.equal(strings["settings.notification"], expected[language].section);
    assert.equal(strings["settings.sound.pause.title"], expected[language].pause);
    assert.equal(strings["settings.sound.macro.title"], expected[language].macro);
    assert.equal(strings["settings.sound.profile.title"], expected[language].profile);
    assert.equal(strings["settings.sound.recording.title"], expected[language].recording);
    assert.ok(strings["settings.sound.pause.desc"]);
    assert.ok(strings["settings.sound.macro.desc"]);
    assert.ok(strings["settings.sound.profile.desc"]);
    assert.ok(strings["settings.sound.recording.desc"]);
  }
});

test("all sound lines reuse the same component and keep their cues", () => {
  assert.match(appJs, /const SOUND_LINES = \[/);
  assert.match(appJs, /SOUND_LINES\.map\(soundLineMarkup\)/);
  assert.match(appJs, /testKinds: \["resume", "pause"\]/);
  assert.match(appJs, /testKinds: \["macro_activate", "macro_deactivate"\]/);
  assert.match(appJs, /testKinds: \["profile_switch"\]/);
  assert.match(appJs, /testKinds: \["recording_start", "recording_stop"\]/);
  assert.match(appJs, /macroSoundVolume: S\.macroSoundVolume/);
  assert.match(appJs, /macroSoundLastVolume: S\.macroSoundLastVolume/);
  assert.match(appJs, /profileSoundVolume: S\.profileSoundVolume/);
  assert.match(appJs, /profileSoundLastVolume: S\.profileSoundLastVolume/);
  assert.match(appJs, /recordingSoundVolume: S\.recordingSoundVolume/);
  assert.match(appJs, /recordingSoundLastVolume: S\.recordingSoundLastVolume/);
  assert.match(
    appJs,
    /const soundTestIndices = \{ pause: 0, macro: 0, profile: 0, recording: 0 \};/,
  );
  assert.match(appJs, /const index = soundTestIndices\[line\.id\];/);
  assert.match(appJs, /const kind = line\.testKinds\[index\];/);
  assert.match(
    appJs,
    /soundTestIndices\[line\.id\] = \(index \+ 1\) % line\.testKinds\.length;/,
  );
  assert.match(appJs, /invoke\("test_sound", \{ kind \}\)/);
  // O clique bloqueado (volume 0 ou som em andamento) sai antes de avançar o índice.
  const clickStart = appJs.indexOf('test.addEventListener("click"');
  const guard = appJs.indexOf(
    "if (S[line.volumeField] === 0 || soundTestTimers[line.id] !== null) return;",
    clickStart,
  );
  const advance = appJs.indexOf("soundTestIndices[line.id] =", clickStart);
  assert.ok(clickStart >= 0 && guard > clickStart && advance > guard);
  // Fechar as Configurações volta cada linha ao primeiro som.
  const cleanup = appJs.slice(
    appJs.indexOf("function cleanupSoundUiOnClose()"),
    appJs.indexOf("function settingsBodyMarkup()"),
  );
  assert.match(cleanup, /soundTestIndices\[line\.id\] = 0;/);
});

test("test_sound plays one cue at a time using the line volume", () => {
  const libRs = fs.readFileSync(path.join(rootDir, "src-tauri/src/lib.rs"), "utf8");
  const engineRs = fs.readFileSync(path.join(rootDir, "src-tauri/src/engine.rs"), "utf8");
  const soundRs = fs.readFileSync(path.join(rootDir, "src-tauri/src/sound.rs"), "utf8");
  for (const [kind, cue] of [
    ["resume", "Cue::Resume"],
    ["pause", "Cue::Pause"],
    ["macro_activate", "Cue::MacroActivate"],
    ["macro_deactivate", "Cue::MacroDeactivate"],
    ["profile_switch", "Cue::ProfileSwitch"],
    ["recording_start", "Cue::RecordingStart"],
    ["recording_stop", "Cue::RecordingStop"],
    ["recording_error", "Cue::RecordingError"],
  ]) {
    assert.match(libRs, new RegExp(`"${kind}" => sound::${cue}`));
  }
  assert.match(engineRs, /Cue::Resume \| Cue::Pause => data\.sound_volume/);
  assert.match(
    engineRs,
    /Cue::MacroActivate \| Cue::MacroDeactivate => data\.macro_sound_volume/,
  );
  assert.match(engineRs, /Cue::ProfileSwitch => data\.profile_sound_volume/);
  assert.match(
    engineRs,
    /Cue::RecordingStart \| Cue::RecordingStop \| Cue::RecordingError => \{\s*data\.recording_sound_volume\s*\}/,
  );
  assert.match(engineRs, /sound::play_async\(cue, volume\);/);
  assert.doesNotMatch(soundRs, /play_test_sequence_async|play_macro_test_sequence_async/);
});
