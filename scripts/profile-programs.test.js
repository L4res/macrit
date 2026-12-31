const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");

function loadProfilePrograms() {
  const code = fs.readFileSync(path.join(root, "frontend", "profile-programs.js"), "utf8");
  const window = {};
  vm.runInNewContext(code, { window });
  return window.MacritProfilePrograms;
}

const ProfilePrograms = loadProfilePrograms();

test("basename extracts the executable file name from Windows and POSIX paths", () => {
  assert.equal(ProfilePrograms.basename("C:\\Jogos\\Meu Jogo\\game.exe"), "game.exe");
  assert.equal(ProfilePrograms.basename("C:/Tools/tool.exe"), "tool.exe");
  assert.equal(ProfilePrograms.basename('"C:\\Tools\\tool.exe"'), "tool.exe");
  assert.equal(ProfilePrograms.basename("tool.exe"), "tool.exe");
  assert.equal(ProfilePrograms.basename(""), "");
});

test("normalizePathKey normalizes slashes, trailing separators, quotes and case", () => {
  assert.equal(
    ProfilePrograms.normalizePathKey("C:/Jogos/Game.EXE"),
    ProfilePrograms.normalizePathKey("c:\\jogos\\game.exe\\"),
  );
  assert.equal(
    ProfilePrograms.normalizePathKey('"C:\\Tools\\tool.exe"'),
    ProfilePrograms.normalizePathKey("C:\\tools\\TOOL.EXE"),
  );
  assert.equal(
    ProfilePrograms.normalizePathKey("\\\\?\\C:\\Tools\\tool.exe"),
    ProfilePrograms.normalizePathKey("C:\\Tools\\tool.exe"),
  );
});

test("sameProgramPath compares the full path case-insensitively", () => {
  assert.equal(
    ProfilePrograms.sameProgramPath("C:\\Games\\game.exe", "c:/games/GAME.EXE"),
    true,
  );
  assert.equal(
    ProfilePrograms.sameProgramPath("C:\\Games\\game.exe", "D:\\Games\\game.exe"),
    false,
  );
});

test("sameProgramPath falls back to the file name when a path has no folder", () => {
  assert.equal(ProfilePrograms.sameProgramPath("game.exe", "C:\\Games\\game.exe"), true);
  assert.equal(ProfilePrograms.sameProgramPath("game.exe", "C:\\Other\\game.exe"), true);
  assert.equal(ProfilePrograms.sameProgramPath("game.exe", "other.exe"), false);
  assert.equal(ProfilePrograms.sameProgramPath("", "C:\\Games\\game.exe"), false);
});

test("sanitizePrograms trims, removes empties and deduplicates preserving order", () => {
  assert.deepEqual(
    Array.from(
      ProfilePrograms.sanitizePrograms([
        " C:\\A\\a.exe ",
        "",
        '"C:\\B\\b.exe"',
        "c:/a/A.EXE",
        null,
        "C:\\A\\a.exe",
      ]),
    ),
    ["C:\\A\\a.exe", "C:\\B\\b.exe"],
  );
});

test("addProgram and removeProgram keep a clean list", () => {
  let list = ProfilePrograms.addProgram([], "C:\\A\\a.exe");
  list = ProfilePrograms.addProgram(list, "C:\\A\\a.exe");
  list = ProfilePrograms.addProgram(list, "C:\\B\\b.exe");
  assert.deepEqual(Array.from(list), ["C:\\A\\a.exe", "C:\\B\\b.exe"]);
  assert.deepEqual(Array.from(ProfilePrograms.removeProgram(list, 0)), ["C:\\B\\b.exe"]);
  assert.deepEqual(Array.from(ProfilePrograms.removeProgram(list, 99)), [
    "C:\\A\\a.exe",
    "C:\\B\\b.exe",
  ]);
  assert.deepEqual(Array.from(ProfilePrograms.addProgram(list, "  ")), [
    "C:\\A\\a.exe",
    "C:\\B\\b.exe",
  ]);
});

test("filterOpenPrograms searches name and title ignoring case and accents", () => {
  const items = [
    { name: "notepad.exe", title: "Sem título - Bloco de Notas" },
    { name: "Game.exe", title: "Jogo — Configurações" },
    { name: "Code.exe", title: "projeto — Visual Studio Code" },
  ];
  assert.equal(ProfilePrograms.filterOpenPrograms(items, "").length, 3);
  assert.deepEqual(
    Array.from(ProfilePrograms.filterOpenPrograms(items, "bloco")).map((item) => item.name),
    ["notepad.exe"],
  );
  assert.deepEqual(
    Array.from(ProfilePrograms.filterOpenPrograms(items, "CONFIGURACOES")).map((item) => item.name),
    ["Game.exe"],
  );
  assert.deepEqual(
    Array.from(ProfilePrograms.filterOpenPrograms(items, "code projeto")).map((item) => item.name),
    ["Code.exe"],
  );
  assert.equal(ProfilePrograms.filterOpenPrograms(items, "ausente").length, 0);
});

test("displayName returns the executable file name", () => {
  assert.equal(ProfilePrograms.displayName("C:\\Jogos\\game.exe"), "game.exe");
  assert.equal(ProfilePrograms.displayName(""), "");
});

test("frontend app wires the linked-program dialogs and automatic switch events", () => {
  const app = fs.readFileSync(path.join(root, "frontend", "app.js"), "utf8");
  const html = fs.readFileSync(path.join(root, "frontend", "index.html"), "utf8");
  assert.match(html, /profile-programs\.js/);
  assert.ok(app.includes('ProfilePrograms = window.MacritProfilePrograms'));
  assert.ok(app.includes('api("update_profile"'));
  assert.ok(app.includes('api("pick_executable")'));
  assert.ok(app.includes('invoke("profile_program_conflicts"'));
  assert.ok(app.includes('invoke("list_open_programs"'));
  assert.ok(app.includes('t("profileDialog.openPrograms")'));
  assert.ok(app.includes('ProfilePrograms.filterOpenPrograms'));
  assert.ok(app.includes('invoke("program_icons"'));
  assert.ok(!app.includes("clear_manual_profile_override"));
  assert.ok(!app.includes("manualProfileOverride"));
  assert.ok(app.includes('invoke("set_auto_switch_blocked"'));
  assert.ok(app.includes('listenEnginePaused("profile-switched"'));
  assert.ok(app.includes('t("profileDialog.programsLabel")'));
  assert.ok(app.includes('toggle("autoSwitchProfiles", "settings.autoSwitchProfiles.title"'));
  assert.ok(app.includes('t("import.programConflictItem"'));
  assert.ok(app.includes('t("export.privacyIntroBoth"'));
});

test("all linked-program texts exist in the three languages", () => {
  const keys = [
    "device.autoSwitched",
    "settings.autoSwitchProfiles.title",
    "settings.autoSwitchProfiles.desc",
    "profile.renameTitle",
    "profile.updatedToast",
    "profileDialog.programsLabel",
    "profileDialog.programsHint",
    "profileDialog.programsEmpty",
    "profileDialog.pickProgram",
    "profileDialog.openPrograms",
    "profileDialog.openProgramsSearch",
    "profileDialog.openProgramsRefresh",
    "profileDialog.openProgramsLoading",
    "profileDialog.openProgramsEmpty",
    "profileDialog.openProgramsError",
    "profileDialog.openProgramsUnreadable",
    "profileDialog.removeProgram",
    "profileDialog.programConflictWarning",
    "profileDialog.moveProgram",
    "import.programConflictsTitle",
    "import.programConflictItem",
    "export.privacyProgramsTitle",
    "export.privacyTitlePrograms",
    "export.privacyIntroPrograms",
    "export.privacyIntroBoth",
    "export.privacyCountPrograms.one",
    "export.privacyCountPrograms.many",
  ];
  for (const lang of ["pt-BR", "es", "en"]) {
    const source = fs.readFileSync(path.join(root, "frontend", "i18n", `${lang}.js`), "utf8");
    const window = {};
    vm.runInNewContext(source, { window });
    const messages = window.MacritI18n && window.MacritI18n[lang];
    assert.ok(messages, `${lang}: messages loaded`);
    for (const key of keys) {
      assert.equal(typeof messages[key], "string", `${lang}: missing ${key}`);
      assert.ok(messages[key].length > 0, `${lang}: empty ${key}`);
    }
    for (const key of [
      "device.manualBadge",
      "device.manualOverrideTooltip",
      "device.autoSwitch",
      "device.autoSwitchTooltip",
      "device.autoSwitchRestored",
    ]) {
      assert.equal(messages[key], undefined, `${lang}: stale key ${key}`);
    }
  }
});
