/* Lógica pura dos programas vinculados aos perfis (testável no Node). */

(() => {
  "use strict";

  function basename(value) {
    const text = String(value ?? "").trim().replace(/^"|"$/g, "");
    if (!text) return "";
    const parts = text.split(/[\\/]/).filter((part) => part.length > 0);
    return parts.length ? parts[parts.length - 1] : text;
  }

  function normalizePathKey(value) {
    let text = String(value ?? "").trim().replace(/^"|"$/g, "").replace(/\//g, "\\");
    if (text.startsWith("\\\\?\\")) text = text.slice(4);
    text = text.replace(/\\+$/g, "");
    return text.toLocaleLowerCase();
  }

  function sameProgramPath(a, b) {
    const first = normalizePathKey(a);
    const second = normalizePathKey(b);
    if (!first || !second) return false;
    if (first === second) return true;
    // Caminhos sem pasta guardam apenas o nome do arquivo.
    if (!first.includes("\\") || !second.includes("\\")) {
      return basename(a).toLocaleLowerCase() === basename(b).toLocaleLowerCase();
    }
    return false;
  }

  function sanitizePrograms(programs) {
    const result = [];
    const seen = new Set();
    for (const raw of programs || []) {
      const trimmed = String(raw ?? "").trim().replace(/^"|"$/g, "").trim();
      if (!trimmed) continue;
      const key = normalizePathKey(trimmed);
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(trimmed);
    }
    return result;
  }

  function displayName(program) {
    return basename(program) || String(program ?? "");
  }

  function addProgram(programs, path) {
    const trimmed = String(path ?? "").trim();
    if (!trimmed) return sanitizePrograms(programs);
    return sanitizePrograms([...(programs || []), trimmed]);
  }

  function removeProgram(programs, index) {
    const list = Array.isArray(programs) ? programs.slice() : [];
    if (index < 0 || index >= list.length) return sanitizePrograms(list);
    list.splice(index, 1);
    return sanitizePrograms(list);
  }

  function searchText(value) {
    return String(value ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase()
      .trim();
  }

  // Busca por nome do .exe ou título da janela, sem diferenciar maiúsculas ou
  // acentos. Cada palavra digitada precisa aparecer em algum dos dois campos.
  function filterOpenPrograms(items, query) {
    const list = Array.isArray(items) ? items : [];
    const terms = searchText(query).split(/\s+/).filter(Boolean);
    if (!terms.length) return list.slice();
    return list.filter((item) => {
      const haystack = `${searchText(item?.name)} ${searchText(item?.title)}`;
      return terms.every((term) => haystack.includes(term));
    });
  }

  window.MacritProfilePrograms = {
    basename,
    normalizePathKey,
    sameProgramPath,
    sanitizePrograms,
    displayName,
    addProgram,
    removeProgram,
    filterOpenPrograms,
  };
})();
