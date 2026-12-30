/* Lógica pura de exportação de perfis (testável no Node). */

(() => {
  "use strict";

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

  function profileProgramPaths(profile) {
    const result = [];
    const seen = new Set();
    for (const raw of (profile && profile.programs) || []) {
      const trimmed = String(raw ?? "").trim();
      if (!trimmed) continue;
      const key = trimmed.replace(/\//g, "\\").toLocaleLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(trimmed);
    }
    return result;
  }

  function needsExportPrivacyWarning(macros, profile) {
    const launchPaths = profileLaunchPaths(macros, profile && profile.id);
    const programPaths = profileProgramPaths(profile);
    return launchPaths.length > 0 || programPaths.length > 0;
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
    profileLaunchPaths,
    profileProgramPaths,
    needsExportPrivacyWarning,
    withJsonExtension,
    truncateMiddle,
  };
})();
