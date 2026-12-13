import {
  closeSync,
  existsSync,
  fsyncSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
export const repositoryRoot = resolve(scriptDirectory, "..");
export const changelogPath = resolve(repositoryRoot, "CHANGELOG.md");

const tagPattern = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const FILE_HEADER = "# Changelog";
const UNRELEASED_HEADING = "## Não lançado";
const RELEASED_HEADING = "## Lançado";
const BOM = "\uFEFF";

export class ChangelogError extends Error {}

export function validateTag(tag) {
  if (typeof tag !== "string" || !tagPattern.test(tag)) {
    throw new ChangelogError(
      `tag "${tag ?? ""}" inválida. Use o formato vX.Y.Z (ex.: v1.0.5).`,
    );
  }
  return tag;
}

function localDate(now = new Date()) {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function detectEol(text) {
  const newline = text.indexOf("\n");
  return newline > 0 && text[newline - 1] === "\r" ? "\r\n" : "\n";
}

function h2Title(line) {
  const match = /^##\s+(.+?)\s*$/.exec(line);
  return match ? match[1] : null;
}

function isBlank(line) {
  return line.trim() === "";
}

function trimBlankLines(lines) {
  let start = 0;
  let end = lines.length;
  while (start < end && isBlank(lines[start])) start += 1;
  while (end > start && isBlank(lines[end - 1])) end -= 1;
  return lines.slice(start, end);
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function failFormat(message) {
  throw new ChangelogError(`CHANGELOG.md fora do formato esperado: ${message}`);
}

/**
 * Calcula o novo conteúdo do changelog sem tocar no disco.
 * Retorna { status, text }, onde status é "released", "empty" ou "duplicate".
 */
export function buildRelease(text, tag, date) {
  validateTag(tag);
  if (typeof text !== "string") {
    throw new ChangelogError("o conteúdo do CHANGELOG.md não foi lido.");
  }

  const hasBom = text.startsWith(BOM);
  const content = hasBom ? text.slice(BOM.length) : text;
  const eol = detectEol(content);
  const endsWithNewline = content.endsWith("\n");
  const lines = content.split(/\r?\n/);
  const rebuilt = (body) => `${hasBom ? BOM : ""}${body}`;

  if ((lines[0] ?? "").trim() !== FILE_HEADER) {
    failFormat(`a primeira linha deve ser "${FILE_HEADER}".`);
  }

  const headings = [];
  lines.forEach((line, index) => {
    const title = h2Title(line);
    if (title !== null) headings.push({ index, title });
  });

  const unreleasedHeadings = headings.filter(
    (heading) => heading.title === "Não lançado",
  );
  if (unreleasedHeadings.length === 0) {
    failFormat(`a seção "${UNRELEASED_HEADING}" não existe.`);
  }
  if (unreleasedHeadings.length > 1) {
    failFormat(`a seção "${UNRELEASED_HEADING}" aparece mais de uma vez.`);
  }

  const unreleasedHeading = unreleasedHeadings[0];
  const firstHeading = headings[0];
  if (firstHeading !== unreleasedHeading) {
    failFormat(
      `a primeira seção de nível 2 deve ser "${UNRELEASED_HEADING}" (encontrado "## ${firstHeading.title}").`,
    );
  }

  const releasedHeadings = headings.filter(
    (heading) => heading.title === "Lançado",
  );
  if (releasedHeadings.length > 1) {
    failFormat(`a seção "${RELEASED_HEADING}" aparece mais de uma vez.`);
  }

  const nextHeading = headings.find(
    (heading) => heading.index > unreleasedHeading.index,
  );
  if (nextHeading && nextHeading.title !== "Lançado") {
    failFormat(
      `a seção "${UNRELEASED_HEADING}" deve ser seguida por "${RELEASED_HEADING}" (encontrado "## ${nextHeading.title}").`,
    );
  }

  const releasedHeading = nextHeading ?? null;
  const releasedExists = releasedHeading !== null;
  const unreleasedEnd = releasedExists
    ? releasedHeading.index
    : lines.length;

  // Conteúdo de "Não lançado", sem as linhas em branco das pontas.
  const unreleasedBody = trimBlankLines(
    lines.slice(unreleasedHeading.index + 1, unreleasedEnd),
  );

  const releasedBody = releasedExists
    ? trimBlankLines(lines.slice(releasedHeading.index + 1))
    : [];

  // Idempotência: não duplica uma versão já registrada em "Lançado".
  const versionHeading = new RegExp(`^###\\s+${escapeRegExp(tag)}(\\s|$)`);
  if (releasedBody.some((line) => versionHeading.test(line))) {
    return {
      status: "duplicate",
      text: rebuilt(content),
    };
  }

  if (unreleasedBody.length === 0) {
    return {
      status: "empty",
      text: rebuilt(content),
    };
  }

  const head = lines.slice(0, unreleasedHeading.index + 1);
  const output = [
    ...head,
    "",
    RELEASED_HEADING,
    "",
    `### ${tag} - ${date}`,
    "",
    ...unreleasedBody,
  ];
  if (releasedBody.length > 0) {
    output.push("", ...releasedBody);
  }

  const joined = output.join(eol) + (endsWithNewline ? eol : "");
  return {
    status: "released",
    text: rebuilt(joined),
  };
}

function writeAtomically(file, text) {
  const temporaryFile = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    writeFileSync(temporaryFile, text, "utf8");
    const descriptor = openSync(temporaryFile, "r+");
    try {
      fsyncSync(descriptor);
    } finally {
      closeSync(descriptor);
    }
    renameSync(temporaryFile, file);
  } catch (error) {
    try {
      if (existsSync(temporaryFile)) unlinkSync(temporaryFile);
    } catch {
      // Ignora falha ao limpar o temporário; o erro original é o relevante.
    }
    throw error;
  }
}

/**
 * Lê o CHANGELOG.md, move "Não lançado" para o topo de "Lançado" e grava.
 * Não faz commit, tag nem push: edita apenas o arquivo local.
 */
export function releaseChangelog({ tag, file = changelogPath, date = localDate() } = {}) {
  validateTag(tag);
  if (!existsSync(file)) {
    throw new ChangelogError(`o arquivo não existe: ${file}`);
  }

  const text = readFileSync(file, "utf8");
  const result = buildRelease(text, tag, date);
  if (result.status !== "released") {
    return { ...result, changed: false };
  }

  writeAtomically(file, result.text);
  return { ...result, changed: true };
}

export function main(argv = process.argv.slice(2)) {
  const tag = argv[0];
  if (!tag) {
    console.error("Erro: informe a tag da release. Exemplo: node scripts/changelog-release.mjs v1.0.5");
    return 1;
  }

  try {
    const result = releaseChangelog({ tag });
    if (result.status === "released") {
      console.log(`Notas de ${tag} movidas de "Não lançado" para "Lançado"; "Não lançado" ficou vazio.`);
    } else if (result.status === "empty") {
      console.log('"Não lançado" está vazio; nada foi alterado.');
    } else {
      console.log(`A versão ${tag} já existe em "Lançado"; nada foi alterado.`);
    }
    return 0;
  } catch (error) {
    console.error(`Erro: ${error.message}`);
    return 1;
  }
}

const isDirectRun =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]).toLowerCase() ===
    fileURLToPath(import.meta.url).toLowerCase();

if (isDirectRun) {
  process.exitCode = main();
}
