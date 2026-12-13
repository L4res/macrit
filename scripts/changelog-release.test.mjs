import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { buildRelease, releaseChangelog, validateTag } from "./changelog-release.mjs";

const scriptPath = resolve(dirname(fileURLToPath(import.meta.url)), "changelog-release.mjs");

const PT_LINES = [
  "### pt-BR",
  "- Novo: ação de sistema \"Captura de tela\" nas macros.",
  "- Corrigido: a tecla Alt agora é gravada nas macros.",
];

const ES_LINES = [
  "### es",
  "- Nuevo: acción de sistema \"Captura de pantalla\" en las macros.",
  "- Corregido: la tecla Alt ahora se graba en las macros.",
];

const EN_LINES = [
  "### en",
  "- New: \"Screenshot\" system action in macros.",
  "- Fixed: the Alt key is now recorded in macros.",
];

function changelog({ unreleased = [], released = null, eol = "\n", bom = false } = {}) {
  const lines = ["# Changelog", ""];
  if (unreleased.length > 0) {
    lines.push("## Não lançado", "", ...unreleased, "");
  } else {
    lines.push("## Não lançado", "");
  }
  if (released !== null) {
    lines.push("## Lançado", "", ...released);
  }
  const text = lines.join(eol);
  return `${bom ? "\uFEFF" : ""}${text}`;
}

function withTempFile(text, callback) {
  const directory = mkdtempSync(join(tmpdir(), "macrit-changelog-"));
  const file = join(directory, "CHANGELOG.md");
  writeFileSync(file, text, "utf8");
  try {
    return callback({ directory, file });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function cliOnCopy(text, ...args) {
  const directory = mkdtempSync(join(tmpdir(), "macrit-changelog-cli-"));
  mkdirSync(join(directory, "scripts"));
  copyFileSync(scriptPath, join(directory, "scripts", "changelog-release.mjs"));
  const file = join(directory, "CHANGELOG.md");
  writeFileSync(file, text, "utf8");
  const result = spawnSync(
    process.execPath,
    [join(directory, "scripts", "changelog-release.mjs"), ...args],
    { encoding: "utf8" },
  );
  return {
    directory,
    file,
    result,
    read: () => readFileSync(file, "utf8"),
    cleanup: () => rmSync(directory, { recursive: true, force: true }),
  };
}

test("move o conteúdo de Não lançado para Lançado e esvazia a seção", () => {
  const source = changelog({
    unreleased: [...PT_LINES, "", ...ES_LINES, "", ...EN_LINES],
  });

  withTempFile(source, ({ file }) => {
    const result = releaseChangelog({ tag: "v1.0.5", file, date: "2026-12-13" });
    assert.equal(result.status, "released");
    assert.equal(result.changed, true);

    const updated = readFileSync(file, "utf8");
    assert.ok(updated.includes("## Não lançado\n\n## Lançado\n\n### v1.0.5 - 2026-12-13\n"));
    for (const line of [...PT_LINES, ...ES_LINES, ...EN_LINES]) {
      assert.ok(updated.includes(line), `linha preservada: ${line}`);
    }
    assert.ok(updated.indexOf("### v1.0.5") < updated.indexOf("### pt-BR"));
    assert.equal(updated.slice(0, updated.indexOf("## Lançado")).includes("- Novo:"), false);
  });
});

test("não cria seção quando Não lançado está vazio", () => {
  const source = changelog({ released: ["### v1.0.4 - 2026-01-01", "", "- Correção antiga."] });

  withTempFile(source, ({ file }) => {
    const result = releaseChangelog({ tag: "v1.0.5", file, date: "2026-12-13" });
    assert.equal(result.status, "empty");
    assert.equal(result.changed, false);
    assert.equal(readFileSync(file, "utf8"), source);
  });
});

test("versão repetida não é duplicada", () => {
  const source = changelog({
    unreleased: ["- Pendente."],
    released: ["### v1.0.5 - 2026-12-01", "", "- Já publicado."],
  });

  withTempFile(source, ({ file }) => {
    const result = releaseChangelog({ tag: "v1.0.5", file, date: "2026-12-13" });
    assert.equal(result.status, "duplicate");
    assert.equal(result.changed, false);
    const updated = readFileSync(file, "utf8");
    assert.equal(updated, source);
    assert.equal(updated.match(/### v1\.0\.5/g).length, 1);
  });
});

test("cria Lançado quando a seção não existe", () => {
  const source = changelog({ unreleased: ["- Novo: primeira nota."] });
  assert.equal(source.includes("## Lançado"), false);

  withTempFile(source, ({ file }) => {
    const result = releaseChangelog({ tag: "v1.0.0", file, date: "2026-12-13" });
    assert.equal(result.status, "released");
    const updated = readFileSync(file, "utf8");
    assert.ok(updated.includes("## Lançado"));
    assert.ok(updated.includes("### v1.0.0 - 2026-12-13\n\n- Novo: primeira nota."));
  });
});

test("versões existentes ficam sob Lançado com a nova no topo", () => {
  const source = changelog({
    unreleased: ["- Novo: nota nova."],
    released: [
      "### v1.0.4 - 2026-11-20",
      "",
      "- Melhoria: nota antiga.",
      "",
      "### v1.0.3 - 2026-11-10",
      "",
      "- Corrigido: nota mais antiga.",
    ],
  });

  withTempFile(source, ({ file }) => {
    releaseChangelog({ tag: "v1.0.5", file, date: "2026-12-13" });
    const updated = readFileSync(file, "utf8");
    const positions = ["### v1.0.5", "### v1.0.4", "### v1.0.3"].map((heading) =>
      updated.indexOf(heading),
    );
    assert.ok(positions.every((position) => position >= 0));
    assert.deepEqual([...positions].sort((a, b) => a - b), positions);
    assert.ok(updated.indexOf("## Lançado") < positions[0]);

    const oldSection = updated.slice(updated.indexOf("### v1.0.4"));
    assert.equal(oldSection.includes("### v1.0.3"), true);
    assert.equal(oldSection.includes("- Melhoria: nota antiga."), true);
  });
});

test("preserva CRLF", () => {
  const source = changelog({
    unreleased: ["- Novo: nota."],
    released: ["### v1.0.4 - 2026-11-20", "", "- Melhoria: antiga."],
    eol: "\r\n",
  });

  withTempFile(source, ({ file }) => {
    releaseChangelog({ tag: "v1.0.5", file, date: "2026-12-13" });
    const updated = readFileSync(file, "utf8");
    assert.equal(updated.includes("\n") && updated.replace(/\r\n/g, "").includes("\n"), false);
    assert.ok(updated.includes("### v1.0.5 - 2026-12-13\r\n\r\n- Novo: nota."));
  });
});

test("preserva LF", () => {
  const source = changelog({ unreleased: ["- Novo: nota."] });

  withTempFile(source, ({ file }) => {
    releaseChangelog({ tag: "v1.0.5", file, date: "2026-12-13" });
    const updated = readFileSync(file, "utf8");
    assert.equal(updated.includes("\r"), false);
  });
});

test("preserva BOM quando o arquivo tem BOM", () => {
  const source = changelog({ unreleased: ["- Novo: nota."], bom: true });

  withTempFile(source, ({ file }) => {
    releaseChangelog({ tag: "v1.0.5", file, date: "2026-12-13" });
    const updated = readFileSync(file, "utf8");
    assert.ok(updated.startsWith("\uFEFF# Changelog"));
    assert.ok(updated.includes("### v1.0.5 - 2026-12-13"));
  });
});

test("arquivo sem o formato esperado não é alterado", () => {
  const cases = [
    "# Outro título\n\n## Não lançado\n\n- Nota.\n",
    "# Changelog\n\n## Versões\n\n- Nota.\n",
    "# Changelog\n\n## Lançado\n\n### v1.0.4 - 2026-01-01\n\n- Nota.\n",
    "# Changelog\n\n## Não lançado\n\n- Nota.\n\n## Outra seção\n",
    "# Changelog\n\n## Não lançado\n\n- Nota.\n\n## Lançado\n\n## Lançado\n",
  ];

  for (const source of cases) {
    withTempFile(source, ({ file }) => {
      assert.throws(() => releaseChangelog({ tag: "v1.0.5", file }), /formato esperado/);
      assert.equal(readFileSync(file, "utf8"), source);
      assert.deepEqual(readdirSync(dirname(file)), ["CHANGELOG.md"]);
    });
  }
});

test("tag inválida é recusada sem alterar o arquivo", () => {
  for (const tag of ["1.0.5", "v1.0", "v1.0.5.1", "v01.0.5", "v1.0.x", ""]) {
    assert.throws(() => validateTag(tag), /inválida/);
  }

  const source = changelog({ unreleased: ["- Nota."] });
  withTempFile(source, ({ file }) => {
    assert.throws(() => releaseChangelog({ tag: "v1.0", file }), /inválida/);
    assert.equal(readFileSync(file, "utf8"), source);
  });
});

test("buildRelease não grava nada e mantém o texto quando não há mudança", () => {
  const source = changelog({});
  const result = buildRelease(source, "v1.0.5", "2026-12-13");
  assert.equal(result.status, "empty");
  assert.equal(result.text, source);
});

test("acentos e texto em espanhol e inglês são preservados exatamente", () => {
  const text = changelog({
    unreleased: ["- Ação com acentuação: ç, ã, ñ, ¿Qué?, ↔.", "", "- New: plain text."],
  });
  withTempFile(text, ({ file }) => {
    releaseChangelog({ tag: "v1.0.5", file, date: "2026-12-13" });
    const updated = readFileSync(file, "utf8");
    assert.ok(updated.includes("- Ação com acentuação: ç, ã, ñ, ¿Qué?, ↔."));
    assert.ok(updated.includes("- New: plain text."));
  });
});

test("CLI move as notas em uma cópia temporária", () => {
  const source = changelog({ unreleased: ["- Novo: nota."] });
  const run = cliOnCopy(source, "v1.0.5");
  try {
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.match(run.result.stdout, /movidas/);
    const updated = run.read();
    assert.ok(updated.includes("### v1.0.5 - "));
    assert.ok(updated.includes("## Não lançado\n\n## Lançado"));
    assert.deepEqual(readdirSync(run.directory).sort(), ["CHANGELOG.md", "scripts"]);
  } finally {
    run.cleanup();
  }
});

test("CLI termina com sucesso quando Não lançado está vazio", () => {
  const run = cliOnCopy(changelog({}), "v1.0.5");
  try {
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.match(run.result.stdout, /vazio/);
    assert.equal(run.read(), changelog({}));
  } finally {
    run.cleanup();
  }
});

test("CLI termina com erro em tag inválida ou formato inesperado", () => {
  const invalidTag = cliOnCopy(changelog({ unreleased: ["- Nota."] }), "v1.0");
  try {
    assert.equal(invalidTag.result.status, 1);
    assert.match(invalidTag.result.stderr, /inválida/);
    assert.equal(invalidTag.read(), changelog({ unreleased: ["- Nota."] }));
  } finally {
    invalidTag.cleanup();
  }

  const broken = "# Sem formato\n\n- Nota.\n";
  const invalidFormat = cliOnCopy(broken, "v1.0.5");
  try {
    assert.equal(invalidFormat.result.status, 1);
    assert.match(invalidFormat.result.stderr, /formato esperado/);
    assert.equal(invalidFormat.read(), broken);
  } finally {
    invalidFormat.cleanup();
  }
});

test("CLI termina com sucesso quando a versão já existe", () => {
  const source = changelog({
    unreleased: ["- Pendente."],
    released: ["### v1.0.5 - 2026-01-01", "", "- Já publicado."],
  });
  const run = cliOnCopy(source, "v1.0.5");
  try {
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.match(run.result.stdout, /já existe/);
    assert.equal(run.read(), source);
  } finally {
    run.cleanup();
  }
});
