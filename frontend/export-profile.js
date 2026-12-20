/* Lógica pura de exportação de perfis (testável no Node). */

(() => {
  "use strict";

  function defaultProfileNames(i18n) {
    const names = new Set(["Default", "default"]);
    for (const dict of Object.values(i18n || {})) {
      if (!dict) continue;
      const theme = dict["themes.default"];
      if (theme) names.add(theme);
    }
    return [...names];
  }

  function nameIsReservedDefault(name, i18n) {
    const trimmed = String(name ?? "").trim();
    if (!trimmed) return false;
    return defaultProfileNames(i18n).some(
      (defaultName) =>
        trimmed.localeCompare(defaultName, undefined, { sensitivity: "base" }) === 0,
    );
  }

  function profileLaunchPaths(macros, profileId) {
    const paths = [];
    for (const macro of macros || []) {
      if (macro.profile_id !== profileId) continue;
      for (const action of macro.actions || []) {
        if (action.kind === "launch" && action.path) paths.push(action.path);
      }
    }
    return paths;
  }

  function withJsonExtension(path) {
    if (!path) return "";
    const parts = String(path).split(".");
    if (parts.length === 1) return `${path}.json`;
    if (parts[parts.length - 1].toLowerCase() === "json") return path;
    parts[parts.length - 1] = "json";
    return parts.join(".");
  }

  function truncateMiddle(value, max = 54) {
    const text = String(value ?? "");
    if (text.length <= max) return text;
    const side = Math.floor((max - 1) / 2);
    return `${text.slice(0, side)}…${text.slice(-side)}`;
  }

  window.MacritExportProfile = {
    defaultProfileNames,
    nameIsReservedDefault,
    profileLaunchPaths,
    withJsonExtension,
    truncateMiddle,
  };
})();
