const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");

function loadExportProfile() {
  const code = fs.readFileSync(path.join(root, "frontend", "export-profile.js"), "utf8");
  const window = {};
  vm.runInNewContext(code, { window });
  return window.MacritExportProfile;
}

const ExportProfile = loadExportProfile();

const I18N = {
  "pt-BR": { "themes.default": "Padrão" },
  es: { "themes.default": "Predeterminado" },
  en: { "themes.default": "Default" },
};

test("defaultProfileNames includes fixed and translated names in all languages", () => {
  for (const [language, dict] of Object.entries(I18N)) {
    const names = ExportProfile.defaultProfileNames({ [language]: dict });
    assert.ok(names.includes("Default"), `${language}: inclui "Default"`);
    assert.ok(names.includes("default"), `${language}: inclui "default"`);
    assert.ok(names.includes(dict["themes.default"]), `${language}: inclui tradução do tema`);
  }
});

test("defaultProfileNames merges all languages when given the full i18n", () => {
  const names = ExportProfile.defaultProfileNames(I18N);
  assert.ok(names.includes("Padrão"));
  assert.ok(names.includes("Predeterminado"));
  assert.ok(names.includes("Default"));
  assert.ok(names.includes("default"));
});

test("nameIsReservedDefault rejects all Default translations and case variants", () => {
  const i18n = { "pt-BR": I18N["pt-BR"] };
  for (const reserved of ["Default", "default", "DEFAULT", "  default  ", "Padrão", "PADRÃO"]) {
    assert.ok(
      ExportProfile.nameIsReservedDefault(reserved, i18n),
      `deve rejeitar "${reserved}"`,
    );
  }
});

test("nameIsReservedDefault accepts valid non-Default names", () => {
  const i18n = { "pt-BR": I18N["pt-BR"] };
  for (const valid of ["Cópia do Default", "Cópia de Default", "Default copy", "Outro Perfil", "Jogos"]) {
    assert.ok(
      !ExportProfile.nameIsReservedDefault(valid, i18n),
      `deve aceitar "${valid}"`,
    );
  }
});

test("nameIsReservedDefault rejects empty and whitespace-only names", () => {
  const i18n = { "pt-BR": I18N["pt-BR"] };
  assert.ok(!ExportProfile.nameIsReservedDefault("", i18n));
  assert.ok(!ExportProfile.nameIsReservedDefault("   ", i18n));
});

test("profileLaunchPaths detects launch actions", () => {
  const macros = [
    { profile_id: "p1", actions: [{ kind: "launch", path: "C:\\App\\app.exe" }] },
    { profile_id: "p1", actions: [{ kind: "key", id: "KeyA", label: "A", down: true }] },
    { profile_id: "p2", actions: [{ kind: "launch", path: "C:\\Other\\other.exe" }] },
    { profile_id: "p1", actions: [] },
  ];
  const paths = ExportProfile.profileLaunchPaths(macros, "p1");
  assert.strictEqual(paths.length, 1);
  assert.strictEqual(paths[0], "C:\\App\\app.exe");
});

test("profileLaunchPaths returns empty when no profile matches", () => {
  const macros = [
    { profile_id: "p1", actions: [{ kind: "launch", path: "C:\\App\\app.exe" }] },
  ];
  assert.strictEqual(ExportProfile.profileLaunchPaths(macros, "p2").length, 0);
  assert.strictEqual(ExportProfile.profileLaunchPaths([], "p1").length, 0);
});

test("withJsonExtension adds .json when missing", () => {
  assert.strictEqual(ExportProfile.withJsonExtension("Perfil"), "Perfil.json");
  assert.strictEqual(ExportProfile.withJsonExtension("pasta/Perfil"), "pasta/Perfil.json");
});

test("withJsonExtension keeps existing .json and .JSON", () => {
  assert.strictEqual(ExportProfile.withJsonExtension("Perfil.json"), "Perfil.json");
  assert.strictEqual(ExportProfile.withJsonExtension("Perfil.JSON"), "Perfil.JSON");
});

test("withJsonExtension normalizes wrong extensions to .json", () => {
  assert.strictEqual(ExportProfile.withJsonExtension("Perfil.txt"), "Perfil.json");
  assert.strictEqual(ExportProfile.withJsonExtension("perfil.TXT"), "perfil.json");
});
