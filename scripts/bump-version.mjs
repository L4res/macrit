import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function fail(message) {
  console.error(`Erro: ${message}`);
  process.exit(1);
}

function parseVersion(value) {
  const match = versionPattern.exec(value);
  if (!match) return null;
  return match.slice(1).map(Number);
}

function compareVersions(a, b) {
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return 0;
}

function read(relativePath) {
  return readFileSync(join(root, relativePath), "utf8");
}

function replaceExpected(text, pattern, replacement, label, expectedCount) {
  let count = 0;
  const updated = text.replace(pattern, (match, prefix, suffix) => {
    count += 1;
    return `${prefix}${replacement}${suffix}`;
  });
  if (count !== expectedCount) {
    fail(
      `não foi possível localizar a versão em ${label}: esperava ${expectedCount} ocorrência(s), encontrou ${count}.`,
    );
  }
  return updated;
}

const target = process.argv[2];
if (!target) {
  fail("informe a nova versão. Exemplo: npm run bump 1.0.1");
}

const next = parseVersion(target);
if (!next) {
  fail(`versão "${target}" inválida. Use o formato X.Y.Z (ex.: 1.0.1).`);
}

const packageJsonText = read("package.json");
const packageLockText = read("package-lock.json");
const cargoTomlText = read("src-tauri/Cargo.toml");
const tauriConfText = read("src-tauri/tauri.conf.json");

const packageJson = JSON.parse(packageJsonText);
const packageLock = JSON.parse(packageLockText);
const tauriConf = JSON.parse(tauriConfText);
const cargoVersion = /^version\s*=\s*"([^"]+)"/m.exec(cargoTomlText)?.[1];

const currentVersions = {
  "package.json": packageJson.version,
  "package-lock.json": packageLock.version,
  'package-lock.json packages[""]': packageLock.packages?.[""]?.version,
  "src-tauri/Cargo.toml": cargoVersion,
  "src-tauri/tauri.conf.json": tauriConf.version,
};

const uniqueVersions = new Set(Object.values(currentVersions));
if (uniqueVersions.size !== 1) {
  const details = Object.entries(currentVersions)
    .map(([file, version]) => `  - ${file}: ${version ?? "(não encontrada)"}`)
    .join("\n");
  fail(`as versões atuais dos arquivos não coincidem:\n${details}`);
}

const currentVersion = [...uniqueVersions][0];
const current = parseVersion(currentVersion);
if (!current) {
  fail(`a versão atual "${currentVersion}" não está no formato X.Y.Z.`);
}

if (compareVersions(next, current) <= 0) {
  fail(`a nova versão ${target} deve ser maior que a versão atual ${currentVersion}.`);
}

const updates = {
  "package.json": replaceExpected(
    packageJsonText,
    /^(\s*"version":\s*")[^"]+(")/m,
    target,
    "package.json",
    1,
  ),
  "package-lock.json": replaceExpected(
    packageLockText,
    /^(\s*"name":\s*"macrit",\r?\n\s*"version":\s*")[^"]+(")/gm,
    target,
    "package-lock.json",
    2,
  ),
  "src-tauri/Cargo.toml": replaceExpected(
    cargoTomlText,
    /^(version\s*=\s*")[^"]+(")/m,
    target,
    "src-tauri/Cargo.toml",
    1,
  ),
  "src-tauri/tauri.conf.json": replaceExpected(
    tauriConfText,
    /^(\s{2}"version":\s*")[^"]+(")/m,
    target,
    "src-tauri/tauri.conf.json",
    1,
  ),
};

for (const [file, text] of Object.entries(updates)) {
  writeFileSync(join(root, file), text);
}

console.log(`Versão atualizada de ${currentVersion} para ${target}:`);
for (const file of Object.keys(updates)) {
  console.log(`  - ${file}`);
}
console.log("\nNenhum commit ou tag foi criado. Revise as alterações antes de publicar.");
