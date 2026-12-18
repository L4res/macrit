/* Pure logic for incremental updates on the device screen. Shared between the
 * UI (browser global) and the Node tests. The device shell (topbar, sidebar,
 * search and macro list) is never recreated for a binding change or a tab
 * switch; these helpers decide exactly which buttons, macros and counters
 * changed between two states. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.MacritDeviceIncremental = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const TAB_TRANSITION_MS = 180;
  const TAB_TRANSITION_DISTANCE_PX = 4;

  function bindingKey(device, buttonId) {
    return `${device}:${buttonId}`;
  }

  function bindingsForProfile(bindings, profileId) {
    return (bindings || []).filter((binding) => binding && binding.profileId === profileId);
  }

  function bindingFingerprint(device, buttonId, bindings, macros, profileId) {
    const binding = (bindings || []).find(
      (item) => item && item.profileId === profileId && item.device === device && item.buttonId === buttonId,
    );
    if (!binding) return "default";
    if (binding.disabled) return "disabled";
    const macro = (macros || []).find((item) => item && item.id === binding.macroId);
    if (!macro) return "default";
    return `macro:${macro.id}:${macro.name}`;
  }

  // Order-preserving list of active bindings of one macro, one per device,
  // matching the badge markup (first active binding found for each device).
  function macroActiveBindings(macroId, bindings, profileId) {
    const seen = {};
    const result = [];
    for (const binding of bindingsForProfile(bindings, profileId)) {
      if (binding.disabled || binding.macroId !== macroId || !binding.device) continue;
      if (seen[binding.device]) continue;
      seen[binding.device] = true;
      result.push(`${binding.device}:${binding.buttonId}`);
    }
    return result;
  }

  function macroItemSignature(macro, bindings, profileId, reorderDisabled) {
    return JSON.stringify({
      name: macro.name,
      macroType: macro.macroType,
      actionCount: Array.isArray(macro.actions) ? macro.actions.length : 0,
      bindings: macroActiveBindings(macro.id, bindings, profileId),
      reorderDisabled: Boolean(reorderDisabled),
    });
  }

  function activeBindingCount(bindings, device, profileId) {
    return bindingsForProfile(bindings, profileId).filter(
      (binding) => binding.device === device && !binding.disabled && binding.macroId,
    ).length;
  }

  function macroListPlan(existingIds, desiredIds) {
    const existing = new Set(existingIds);
    const desired = new Set(desiredIds);
    const keep = desiredIds.filter((id) => existing.has(id));
    const create = desiredIds.filter((id) => !existing.has(id));
    const remove = existingIds.filter((id) => !desired.has(id));
    const existingKept = existingIds.filter((id) => desired.has(id));
    const reordered = existingKept.join("\u0000") !== keep.join("\u0000");
    return { keep, create, remove, reordered };
  }

  function uniqueBindingKeys(bindings, profileId) {
    const keys = [];
    const seen = new Set();
    for (const binding of bindingsForProfile(bindings, profileId)) {
      const key = bindingKey(binding.device, binding.buttonId);
      if (seen.has(key)) continue;
      seen.add(key);
      keys.push({ device: binding.device, buttonId: binding.buttonId });
    }
    return keys;
  }

  // Given the state before and after a command (or backend event), returns
  // only what the device screen has to touch. Everything else keeps its DOM.
  function diffDeviceState(prev, next) {
    const prevProfile = prev.profileId;
    const nextProfile = next.profileId;
    const prevMacros = prev.macros || [];
    const nextMacros = next.macros || [];
    const prevBindings = prev.bindings || [];
    const nextBindings = next.bindings || [];
    const prevSearch = prev.search || "";
    const nextSearch = next.search || "";

    const buttonMap = new Map();
    for (const item of uniqueBindingKeys(prevBindings, prevProfile)) {
      buttonMap.set(bindingKey(item.device, item.buttonId), item);
    }
    for (const item of uniqueBindingKeys(nextBindings, nextProfile)) {
      buttonMap.set(bindingKey(item.device, item.buttonId), item);
    }
    const changedButtons = [];
    for (const item of buttonMap.values()) {
      const before = bindingFingerprint(
        item.device,
        item.buttonId,
        prevBindings,
        prevMacros,
        prevProfile,
      );
      const after = bindingFingerprint(
        item.device,
        item.buttonId,
        nextBindings,
        nextMacros,
        nextProfile,
      );
      if (before !== after) changedButtons.push(item);
    }

    const prevById = new Map(prevMacros.map((macro) => [macro.id, macro]));
    const nextById = new Map(nextMacros.map((macro) => [macro.id, macro]));
    const macroIds = new Set([...prevById.keys(), ...nextById.keys()]);
    const changedMacros = [];
    const addedMacros = [];
    const removedMacros = [];
    for (const id of macroIds) {
      const beforeMacro = prevById.get(id);
      const afterMacro = nextById.get(id);
      if (!beforeMacro) {
        addedMacros.push(id);
        changedMacros.push(id);
        continue;
      }
      if (!afterMacro) {
        removedMacros.push(id);
        changedMacros.push(id);
        continue;
      }
      const before = macroItemSignature(beforeMacro, prevBindings, prevProfile, Boolean(prevSearch.trim()));
      const after = macroItemSignature(afterMacro, nextBindings, nextProfile, Boolean(nextSearch.trim()));
      if (before !== after) changedMacros.push(id);
    }

    const prevOrder = prevMacros.map((macro) => macro.id).join("\u0000");
    const nextOrder = nextMacros.map((macro) => macro.id).join("\u0000");
    const prevQuery = prevSearch.trim().toLowerCase();
    const nextQuery = nextSearch.trim().toLowerCase();
    const prevVisible = prevMacros
      .filter((macro) => macro.name.toLowerCase().includes(prevQuery))
      .map((macro) => macro.id);
    const nextVisible = nextMacros
      .filter((macro) => macro.name.toLowerCase().includes(nextQuery))
      .map((macro) => macro.id);
    const listChanged =
      prevOrder !== nextOrder ||
      prevQuery !== nextQuery ||
      prevVisible.join("\u0000") !== nextVisible.join("\u0000");

    const devices = new Set([prev.device, next.device]);
    for (const binding of [...prevBindings, ...nextBindings]) {
      if (binding && binding.device) devices.add(binding.device);
    }
    const countChanges = {};
    for (const device of devices) {
      if (!device) continue;
      const before = activeBindingCount(prevBindings, device, prevProfile);
      const after = activeBindingCount(nextBindings, device, nextProfile);
      if (before !== after) countChanges[device] = { before, after };
    }

    const hintsChanged = new Set();
    for (const item of changedButtons) hintsChanged.add(item.device);
    for (const device of Object.keys(countChanges)) hintsChanged.add(device);

    return {
      changedButtons,
      changedMacros,
      addedMacros,
      removedMacros,
      listChanged,
      macroOrderChanged: prevOrder !== nextOrder,
      countChanges,
      hintsChanged: Array.from(hintsChanged),
      profileChanged: prevProfile !== nextProfile,
      enginePausedChanged: Boolean(prev.enginePaused) !== Boolean(next.enginePaused),
      searchChanged: prevSearch !== nextSearch,
    };
  }

  function tabSwitchPlan(previousDevice, nextDevice) {
    if (previousDevice === nextDevice) {
      return {
        sameDevice: true,
        reuseShell: true,
        replaceSidebar: false,
        replaceCanvas: false,
        clearSearch: false,
        transition: false,
        durationMs: 0,
        distancePx: 0,
      };
    }
    return {
      sameDevice: false,
      reuseShell: true,
      replaceSidebar: false,
      replaceCanvas: true,
      clearSearch: false,
      transition: true,
      durationMs: TAB_TRANSITION_MS,
      distancePx: TAB_TRANSITION_DISTANCE_PX,
    };
  }

  return {
    TAB_TRANSITION_MS,
    TAB_TRANSITION_DISTANCE_PX,
    bindingKey,
    bindingFingerprint,
    macroActiveBindings,
    macroItemSignature,
    activeBindingCount,
    macroListPlan,
    diffDeviceState,
    tabSwitchPlan,
  };
});
