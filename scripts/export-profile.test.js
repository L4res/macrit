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

test("all profiles, including the default id, export with the same rules", () => {
  assert.equal("defaultProfileNames" in ExportProfile, false);
  assert.equal("nameIsReservedDefault" in ExportProfile, false);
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

test("profileProgramPaths returns unique linked program paths of the profile", () => {
  const paths = ExportProfile.profileProgramPaths({
    id: "p1",
    programs: [
      "C:\\Jogos\\game.exe",
      " C:\\Jogos\\game.exe ",
      "C:\\Tools\\tool.exe",
      "",
      null,
    ],
  });
  assert.deepEqual(Array.from(paths), ["C:\\Jogos\\game.exe", "C:\\Tools\\tool.exe"]);
  assert.deepEqual(Array.from(ExportProfile.profileProgramPaths({ id: "p1" })), []);
  assert.deepEqual(Array.from(ExportProfile.profileProgramPaths(null)), []);
});

test("needsExportPrivacyWarning is true for launch paths or linked programs", () => {
  const profile = { id: "p1", programs: ["C:\\Jogos\\game.exe"] };
  const macrosWithLaunch = [
    { profile_id: "p1", actions: [{ kind: "launch", path: "C:\\App\\app.exe" }] },
  ];
  assert.equal(ExportProfile.needsExportPrivacyWarning([], { id: "p1", programs: [] }), false);
  assert.equal(ExportProfile.needsExportPrivacyWarning(macrosWithLaunch, { id: "p1" }), true);
  assert.equal(ExportProfile.needsExportPrivacyWarning([], profile), true);
  assert.equal(ExportProfile.needsExportPrivacyWarning(macrosWithLaunch, profile), true);
});
